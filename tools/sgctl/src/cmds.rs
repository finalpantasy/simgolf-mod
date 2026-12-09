// The commands. Each takes Args and returns JSON; the CLI prints it, scripts
// check it, and the MCP server hands it to the chat.
use serde_json::{json, Map, Value};
use std::fs;
use std::path::PathBuf;
use std::time::{Duration, Instant};

use crate::args::{parse_num, Args};
use crate::bridge::Bridge;
use crate::inst;
use crate::layout::{decode, encode, Layouts, Table};

const SYMBOLS: &str = include_str!("../../../data/symbols.json");
const TEXT_BUF: u32 = 0x51a068; // the game's shared text buffer (golfer and staff names)
const TICK: u32 = 0x834170;
const MONTHS: [&str; 8] = ["March", "April", "May", "June", "July", "August", "September", "October"];

pub struct Spec {
    pub name: &'static str,
    pub usage: &'static str,
    pub about: &'static str,
}

pub const SPECS: &[Spec] = &[
    Spec { name: "launch", usage: "launch [exe=golf.exe] [game=folder] [save=name|path.sve] [newgame=sandbox|easy|...] [mods=file|k=v text] [minutes=10] [env=K=V;K=V]",
        about: "Start a game hidden and muted with the bridge on (below-normal priority, ended after `minutes`). save= loads that .sve from the title menu once it is up; newgame= starts a new course instead. Becomes the current instance." },
    Spec { name: "stop", usage: "stop [id|all]", about: "Quit the current (or named, or every) instance; anything left is ended by PID." },
    Spec { name: "ls", usage: "ls", about: "Instances with pid, bridge port and folder." },
    Spec { name: "use", usage: "use <id>", about: "Make an instance the current one." },
    Spec { name: "state", usage: "state [name ...]", about: "Named values from data/symbols.json (money in dollars, date, tick, holes_built, golfers_on_course, fun_rating, stars, ...). No names: a summary." },
    Spec { name: "set", usage: "set name=value ... [force=1]", about: "Write named values (money=250000, tick=4090, paused_in_game=0). Scale and bit fields are handled; read-only symbols need force=1." },
    Spec { name: "symbols", usage: "symbols [filter]", about: "The symbol table: name, address, type, notes." },
    Spec { name: "rec", usage: "rec <golfer|hole|member|staff> [index|a..b|all] [fields=a,b|all] [where=field<op>value]",
        about: "Read records of a game table. Default: records in use, a summary of fields. One index without fields= dumps every field. Golfers add name and male, members add name and quit_holes." },
    Spec { name: "edit", usage: "edit <table> <index> field=value [field[i]=value ...]", about: "Write record fields (golfer mood=10, member gone=0, hole par=5). Returns each field before and after." },
    Spec { name: "fields", usage: "fields <table>", about: "A table's fields: offset, size, type and what the RE notes say." },
    Spec { name: "golfers", usage: "golfers [all]", about: "Golfers on the course: slot, name, sex, hole, strokes, mood, needs, roster profile." },
    Spec { name: "members", usage: "members [all]", about: "Club profiles in use: name, invite level, gone-for-good byte, rounds, holes they quit on." },
    Spec { name: "holes", usage: "holes", about: "Built holes: par, length, tees and pin, quits." },
    Spec { name: "staff", usage: "staff [all]", about: "Staff records: name, job, tile, wages." },
    Spec { name: "eject", usage: "eject <slot>", about: "Move/Eject a golfer (the flying animation), as the Golfers tool does." },
    Spec { name: "ban", usage: "ban <profile> [resign=1]", about: "Mark a club profile as gone for good (quit); resign=1 also clears its invite level." },
    Spec { name: "unban", usage: "unban <profile>", about: "Clear a profile's gone-for-good byte." },
    Spec { name: "save", usage: "save <name>", about: "Save the running course through the game's own save routine (Saved Games/<name>.sve in the instance)." },
    Spec { name: "load", usage: "load <name|path.sve>", about: "Load a save through the game's load routine (copies a path into the instance first). Works from the title menu or a running course." },
    Spec { name: "month", usage: "month [n=1]", about: "Jump the clock to just before the next month change and run through it (month-end code runs; skipped ticks do not)." },
    Spec { name: "advance", usage: "advance ticks=N | days=N | months=N [stall=8]", about: "Run the game forward in turbo, every tick played; stops with an error if the clock stalls (a report screen is open)." },
    Spec { name: "newgame", usage: "newgame [sandbox|easy|medium|hard|pro]", about: "Start a new course from the title menu (standard games take the first affordable property)." },
    Spec { name: "click", usage: "click <x> <y>", about: "Left click at a point of the 800x600 game canvas." },
    Spec { name: "key", usage: "key <name> [count=n]", about: "Press a key (Escape, Return, Backspace, F1, a, ...)." },
    Spec { name: "pause", usage: "pause", about: "Freeze the whole game between frames." },
    Spec { name: "resume", usage: "resume", about: "Unfreeze." },
    Spec { name: "step", usage: "step [frames=1]", about: "Run N frames, then pause again." },
    Spec { name: "speed", usage: "speed [x=1] [turbo=0|1]", about: "Clock scale (0.01 to 1000) and turbo." },
    Spec { name: "peek", usage: "peek <addr> [type=i32] [count=n] [len=n]", about: "Raw memory (types i8 u8 i16 u16 i32 u32 f32 f64 str bytes); relocated tables are followed." },
    Spec { name: "poke", usage: "poke <addr> <type> <value>", about: "Write raw memory." },
    Spec { name: "call", usage: "call <addr|hook> [arg ...] [async=1]", about: "Call a golf.exe function (or a named mod-side hook, see `hooks`) on the game thread. An argument str:TEXT is passed as a pointer to a game-heap copy of TEXT. async=1 queues the call and returns a ticket at once, so a modal screen it opens (the world map) does not hold the bridge; poll with call_result." },
    Spec { name: "call_result", usage: "call_result <ticket>", about: "State of a queued call: queued, running (a modal loop is still open) or done with its result." },
    Spec { name: "hooks", usage: "hooks", about: "Named mod-side functions that `call` accepts instead of an address." },
    Spec { name: "find", usage: "find <value> [type=i32] [in=addr,addr]", about: "Scan memory for a value; in= narrows an earlier result." },
    Spec { name: "bridge", usage: "bridge <cmd> [key=value ...]", about: "Send any bridge command (docs/BRIDGE.md) and show the raw reply." },
    Spec { name: "shot", usage: "shot [path.png] [fresh=2] [hd=1]", about: "Screenshot of the game's 800x600 frame as PNG; hd=1 takes what the HD presenter shows (Frosted Mint screens), pause first." },
    Spec { name: "log", usage: "log [n=40] [grep=text]", about: "The end of the instance's golf.log." },
    Spec { name: "snapshot", usage: "snapshot <file.json>", about: "Write summary state plus every in-use golfer, hole, member and staff record to a file." },
    Spec { name: "diff", usage: "diff <a.json> [b.json|live]", about: "Field-by-field changes between two snapshots (or a snapshot and the live game)." },
    Spec { name: "expect", usage: "expect <ref> <op> <value>", about: "Check a value; fails the script if false. ref: state.NAME, TABLE[i].FIELD, last.KEY, file:PATH (op line: glob per line, * and ?), count:TABLE. ops: == != < <= > >= contains; for file: and log also line (glob), re (regex per line), !line, !re, !contains." },
    Spec { name: "run", usage: "run <script.sg> | run text=\"cmd; cmd\"", about: "Run commands from a file or text, one per line (or ; separated); # comments; stops at the first failure (continue=1 runs every check). ${name} and ${name:default} take run's key=value arguments. A script that launches stops its game at the end unless keep=1." },
    Spec { name: "soak", usage: "soak [months=6] [max_minutes=10] [save=path.sve | newgame=sandbox] [exe=] [game=] [mods=] [sample=5] [stall=30] [max_ws_mb=3072] [max_commit_mb=3584] [max_growth_mb_month=48] [min_tps=5] [min_golfers=0] [out=report.json]",
        about: "Release soak test: start a hidden game, run it at turbo for N game months, sample working set, committed memory, ticks per second and golfers, then stop it. Exit 1 on a crash, a hang (clock stuck), memory over a limit, committed-memory growth per month, or low speed. Dialogs that stop the clock are dismissed." },
    Spec { name: "sleep", usage: "sleep <ms>", about: "Wait (real time)." },
];

pub struct Ctx {
    pub repo: PathBuf,
    pub home: PathBuf,
    pub sel: Option<String>,
    conn: Option<(String, Bridge)>,
    pub lay: Layouts,
    pub sym: Value,
    pub last: Value,
    pub launched: Vec<String>,
}

fn err<T>(s: impl Into<String>) -> Result<T, String> {
    Err(s.into())
}

/// Milliseconds from the last click to the first game tick of the new course (polled every 20 ms).
static READY_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

impl Ctx {
    pub fn new() -> Ctx {
        let repo = inst::repo_root();
        let home = inst::home(&repo);
        Ctx {
            repo,
            home,
            sel: None,
            conn: None,
            lay: Layouts::load(),
            sym: serde_json::from_str::<Value>(SYMBOLS).map(|v| v["symbols"].clone()).unwrap_or(json!({})),
            last: Value::Null,
            launched: vec![],
        }
    }

    pub fn current(&self) -> Result<String, String> {
        if let Some(s) = &self.sel {
            return Ok(s.clone());
        }
        let live = inst::live_ids(&self.home);
        if let Ok(c) = fs::read_to_string(self.home.join("current")) {
            let c = c.trim().to_string();
            if live.contains(&c) {
                return Ok(c);
            }
        }
        live.last().cloned().ok_or_else(|| "no game running: sgctl launch".to_string())
    }

    pub fn dir(&self) -> Result<PathBuf, String> {
        Ok(self.home.join(self.current()?))
    }

    pub fn b(&mut self) -> Result<&mut Bridge, String> {
        let id = self.current()?;
        if self.conn.as_ref().map(|c| c.0 != id).unwrap_or(true) {
            let info = inst::read_info(&self.home, &id).ok_or("instance has no info.json")?;
            let port = info["port"].as_u64().unwrap_or(0) as u16;
            self.conn = Some((id, Bridge::connect(port)?));
        }
        Ok(&mut self.conn.as_mut().unwrap().1)
    }

    fn set_current(&mut self, id: &str) {
        self.sel = Some(id.to_string());
        let _ = fs::write(self.home.join("current"), id);
        self.conn = None;
    }

    pub fn exec(&mut self, cmd: &str, a: &Args) -> Result<Value, String> {
        let r = self.exec_inner(cmd, a)?;
        self.last = r.clone();
        Ok(r)
    }

    fn exec_inner(&mut self, cmd: &str, a: &Args) -> Result<Value, String> {
        match cmd {
            "launch" => {
                let (id, info) = inst::launch(&self.repo, &self.home, a)?;
                self.set_current(&id);
                self.launched.push(id.clone());
                let ping = self.b()?.request("ping", json!({}))?;
                let mut out = json!({"id": id, "pid": ping["pid"], "port": info["port"], "dir": info["dir"]});
                if let Some(s) = a.get("save") {
                    let name = PathBuf::from(s).file_name().unwrap().to_string_lossy().to_string();
                    self.wait_title()?;
                    out["load"] = self.load(&name)?;
                }
                if let Some(m) = a.get("newgame") {
                    self.wait_title()?;
                    out["newgame"] = self.newgame(m)?;
                }
                Ok(out)
            }
            "stop" => {
                let ids = match a.p(0) {
                    Some("all") => inst::live_ids(&self.home),
                    Some(id) => vec![id.to_string()],
                    None => vec![self.current()?],
                };
                self.conn = None;
                Ok(json!(ids.iter().map(|id| inst::stop(&self.home, id)).collect::<Vec<_>>()))
            }
            "ls" => Ok(inst::list(&self.home)),
            "use" => {
                let id = a.p(0).ok_or("use <id>")?;
                if !inst::live_ids(&self.home).iter().any(|x| x == id) {
                    return err(format!("{id} is not running"));
                }
                self.set_current(id);
                Ok(json!({"current": id}))
            }
            "state" => self.state(a),
            "set" => self.set(a),
            "symbols" => {
                let f = a.p(0).unwrap_or("");
                let mut rows = vec![];
                for (k, v) in self.sym.as_object().unwrap() {
                    if k.contains(f) {
                        rows.push(json!([k, v["addr"], v["type"], v["notes"].as_str().unwrap_or("").chars().take(90).collect::<String>()]));
                    }
                }
                Ok(json!({"columns": ["name", "addr", "type", "notes"], "rows": rows}))
            }
            "rec" => self.rec(a),
            "edit" => self.edit(a),
            "fields" => {
                let t = self.lay.table(a.p(0).ok_or("fields <table>")?)?;
                let rows: Vec<Value> =
                    t.fields.iter().map(|f| json!([f.name, format!("+0x{:x}", f.off), f.size, f.ty, f.note])).collect();
                Ok(json!({"table": t.name, "base": format!("0x{:x}", t.base), "stride": t.stride, "count": t.count,
                          "columns": ["field", "offset", "size", "type", "note"], "rows": rows}))
            }
            "golfers" => self.rec(&preset(a, "golfer", "slot,name,male,hole,strokes,mood,hunger,thirst,fatigue,roster,kind,partner")),
            "members" => self.rec(&preset(a, "member", "index,name,level,gone,rounds,quit_holes")),
            "holes" => self.rec(&preset(a, "hole", "index,par,length,back,fwd,pin,quits,fees")),
            "staff" => self.rec(&preset(a, "staff", "index,name,job,active,tile_x,tile_y,wages")),
            "eject" => {
                let slot = num_pos(a, 0, "eject <slot>")? as i64;
                let b = self.b()?;
                b.poke(0x4c2e10, "u32", (0x80 + slot) as f64)?;
                let r = b.call(0x4038f0, &[])?;
                std::thread::sleep(Duration::from_millis(500));
                let alive = b.request_t("ping", json!({}), Duration::from_secs(5)).is_ok();
                Ok(json!({"slot": slot, "result": r, "alive": alive}))
            }
            "ban" | "unban" => {
                let p = num_pos(a, 0, "ban <profile>")? as usize;
                let mut e = Args::default();
                e.pos = vec!["member".into(), p.to_string()];
                e.named.insert("gone".into(), if cmd == "ban" { "255" } else { "0" }.into());
                if cmd == "ban" && a.flag("resign") {
                    e.named.insert("level".into(), "0".into());
                }
                self.edit(&e)
            }
            "save" => {
                let name = a.p(0).ok_or("save <name>")?.trim_end_matches(".sve").to_string();
                let dir = self.dir()?.join("user/Saved Games");
                let b = self.b()?;
                let p = b.alloc_str(&name)?;
                let r = b.call(0x40b4a0, &[p as i64]);
                b.free_game(p);
                let r = r?;
                let file = dir.join(format!("{name}.sve"));
                Ok(json!({"result": r, "file": file, "exists": file.exists(),
                          "bytes": fs::metadata(&file).map(|m| m.len()).unwrap_or(0)}))
            }
            "load" => {
                let s = a.p(0).ok_or("load <name|path>")?;
                let p = PathBuf::from(s);
                let name = if p.exists() {
                    let n = p.file_name().unwrap().to_string_lossy().to_string();
                    inst::copy_save(&p, &self.dir()?.join("user/Saved Games"))?;
                    n
                } else {
                    s.to_string()
                };
                self.load(&name)
            }
            "month" => {
                let n = a.num("n").or_else(|| a.p(0).and_then(parse_num)).unwrap_or(1.0) as i64;
                let mut out = vec![];
                for _ in 0..n {
                    let t = self.b()?.peek_i(TICK, "u32")?;
                    let boundary = (t / 1024 + 1) * 1024;
                    self.b()?.poke(TICK, "u32", (boundary - 3) as f64)?;
                    self.b()?.request("resume", json!({}))?;
                    let reached = self.wait_tick(boundary + 1, 8.0)?;
                    out.push(json!({"from": t, "boundary": boundary, "now": reached, "date": date_of(reached)}));
                }
                Ok(json!(out))
            }
            "advance" => {
                let t0 = self.b()?.peek_i(TICK, "u32")?;
                let ticks = if let Some(x) = a.num("ticks") {
                    x
                } else if let Some(d) = a.num("days") {
                    d * 1024.0 / 30.0
                } else if let Some(m) = a.num("months") {
                    m * 1024.0
                } else {
                    return err("advance ticks=N | days=N | months=N");
                } as i64;
                let stall = a.num("stall").unwrap_or(8.0);
                let started = Instant::now();
                self.b()?.request("speed", json!({"turbo": 1}))?;
                self.b()?.request("resume", json!({}))?;
                let r = self.wait_tick(t0 + ticks, stall);
                let _ = self.b()?.request("speed", json!({"turbo": 0}));
                let now = r?;
                Ok(json!({"from": t0, "now": now, "date": date_of(now), "seconds": started.elapsed().as_secs_f64()}))
            }
            "newgame" => self.newgame(a.p(0).unwrap_or("sandbox")),
            "click" => {
                let x = num_pos(a, 0, "click <x> <y>")? as i64;
                let y = num_pos(a, 1, "click <x> <y>")? as i64;
                self.click(x, y)
            }
            "key" => {
                let mut o = json!({"name": a.p(0).ok_or("key <name> [count=n]")?});
                if let Some(c) = a.num("count") {
                    o["count"] = json!(c);
                }
                self.b()?.request("key", o)
            }
            "pause" | "resume" => self.b()?.request(cmd, json!({})),
            "step" => {
                let f = a.num("frames").or_else(|| a.p(0).and_then(parse_num)).unwrap_or(1.0);
                self.b()?.request_t("step", json!({"frames": f}), Duration::from_secs(120))
            }
            "speed" => {
                let mut o = json!({});
                if let Some(x) = a.num("x").or_else(|| a.p(0).and_then(parse_num)) {
                    o["speed"] = json!(x);
                }
                if let Some(t) = a.num("turbo") {
                    o["turbo"] = json!(t);
                }
                self.b()?.request("speed", o)
            }
            "peek" => {
                let addr = num_pos(a, 0, "peek <addr> [type]")?;
                let mut o = json!({"addr": addr, "type": a.get("type").or(a.p(1)).unwrap_or("i32")});
                for k in ["count", "len", "stride"] {
                    if let Some(x) = a.num(k) {
                        o[k] = json!(x);
                    }
                }
                self.b()?.request("peek", o)
            }
            "poke" => {
                let addr = num_pos(a, 0, "poke <addr> <type> <value>")?;
                let ty = a.get("type").or(a.p(1)).ok_or("poke <addr> <type> <value>")?.to_string();
                let v = a.get("value").or(a.p(2)).ok_or("poke <addr> <type> <value>")?.to_string();
                let val = if ty == "str" || ty == "bytes" { json!(v) } else { json!(parse_num(&v).ok_or("value: not a number")?) };
                let mut o = json!({"addr": addr, "type": ty, "value": val});
                if let Some(l) = a.num("len") {
                    o["len"] = json!(l);
                }
                self.b()?.request("poke", o)
            }
            "call" => {
                let first = a.pos.first().ok_or("usage: call <addr|hook> [args] [async=1]")?.clone();
                let asynch = a.get("async").map(|v| v != "0").unwrap_or(false);
                let mut args = vec![];
                let mut temps = vec![];
                for s in a.pos.iter().skip(1) {
                    if let Some(t) = s.strip_prefix("str:") {
                        let p = self.b()?.alloc_str(t)?;
                        if !asynch {
                            temps.push(p); // an async call may still read it: it stays allocated
                        }
                        args.push(p as i64);
                    } else {
                        args.push(parse_num(s).ok_or_else(|| format!("call: not a number: {s}"))? as i64);
                    }
                }
                let req = call_request(&first, &args, asynch);
                let r = self.b()?.request_t("call", req, Duration::from_secs(60));
                for p in temps {
                    self.b()?.free_game(p);
                }
                let r = r?;
                if asynch {
                    return Ok(json!({"ticket": r["ticket"], "state": "queued"}));
                }
                Ok(json!({"result": r["result"], "signed": r["result"].as_f64().map(|x| x as u32 as i32), "fret": r["fret"]}))
            }
            "call_result" => {
                let t = num_pos(a, 0, "call_result <ticket>")?;
                let r = self.b()?.request("call_result", json!({"ticket": t}))?;
                Ok(json!({"ticket": r["ticket"], "state": r["state"], "result": r["result"], "signed": r["signed"]}))
            }
            "hooks" => {
                let r = self.b()?.request("hooks", json!({}))?;
                Ok(json!({"hooks": r["hooks"]}))
            }
            "find" => {
                let v = num_pos(a, 0, "find <value>")?;
                let mut o = json!({"value": v, "type": a.get("type").unwrap_or("i32")});
                if let Some(i) = a.get("in") {
                    o["in"] = json!(i.split(',').filter_map(parse_num).collect::<Vec<_>>());
                }
                self.b()?.request_t("find", o, Duration::from_secs(120))
            }
            "bridge" => {
                let c = a.p(0).ok_or("bridge <cmd> [key=value]")?.to_string();
                let mut o = Map::new();
                for (k, v) in &a.named {
                    o.insert(k.clone(), parse_num(v).map(|x| json!(x)).unwrap_or(json!(v)));
                }
                self.b()?.request_t(&c, Value::Object(o), Duration::from_secs(120))
            }
            "shot" => self.shot(a),
            "log" => {
                let n = a.num("n").unwrap_or(40.0) as usize;
                let text = inst::tail(&self.dir()?.join("golf.log"), if a.get("grep").is_some() { 100_000 } else { n });
                let lines: Vec<&str> = match a.get("grep") {
                    Some(g) => text.lines().filter(|l| l.contains(g)).collect(),
                    None => text.lines().collect(),
                };
                let lines = &lines[lines.len().saturating_sub(n)..];
                Ok(json!({"lines": lines}))
            }
            "snapshot" => {
                let snap = self.snapshot()?;
                let file = a.p(0).ok_or("snapshot <file.json>")?;
                fs::write(file, serde_json::to_string_pretty(&snap).unwrap()).map_err(|e| e.to_string())?;
                let counts: Map<String, Value> =
                    ["golfer", "hole", "member", "staff"].iter().map(|t| (t.to_string(), json!(snap[t].as_object().map(|o| o.len())))).collect();
                Ok(json!({"file": file, "records": counts}))
            }
            "diff" => {
                let a1: Value = serde_json::from_str(&fs::read_to_string(a.p(0).ok_or("diff <a.json> [b.json|live]")?).map_err(|e| e.to_string())?)
                    .map_err(|e| e.to_string())?;
                let b1 = match a.p(1) {
                    None | Some("live") => self.snapshot()?,
                    Some(f) => serde_json::from_str(&fs::read_to_string(f).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?,
                };
                let mut changes = vec![];
                diff_values("", &a1, &b1, &mut changes);
                Ok(json!({"changes": changes.len(), "list": changes}))
            }
            "expect" => crate::script::expect(self, a),
            "run" => crate::script::run(self, a),
            "soak" => crate::soak::run(self, a),
            "sleep" => {
                std::thread::sleep(Duration::from_millis(num_pos(a, 0, "sleep <ms>")? as u64));
                Ok(json!({}))
            }
            "help" => Ok(help_value()),
            _ => err(format!("unknown command {cmd}; sgctl help")),
        }
    }

    // ---- title menu (the same clicks a player makes; coordinates are the 800x600 menu) ----
    fn click(&mut self, x: i64, y: i64) -> Result<Value, String> {
        self.b()?.request("click", json!({"x": x, "y": y}))
    }

    fn on_title(&mut self) -> Result<bool, String> {
        let a = self.b()?.request("pixel", json!({"x": 20, "y": 20}))?;
        let c = self.b()?.request("pixel", json!({"x": 560, "y": 110}))?;
        Ok(a["rgb"].as_str() == Some("9494e7") && c["rgb"].as_str().map(|s| s.starts_with("ff")).unwrap_or(false))
    }

    fn wait_title(&mut self) -> Result<(), String> {
        let t0 = Instant::now();
        while t0.elapsed() < Duration::from_secs(90) {
            if self.on_title().unwrap_or(false) {
                std::thread::sleep(Duration::from_millis(800));
                return Ok(());
            }
            std::thread::sleep(Duration::from_millis(300));
        }
        err("the title menu did not come up in 90 s")
    }

    /// Waits for the course view: the game clock moves.
    fn wait_course(&mut self, secs: u64) -> Result<f64, String> {
        let t0 = Instant::now();
        let first = self.b()?.peek_i(TICK, "u32")?;
        while t0.elapsed() < Duration::from_secs(secs) {
            std::thread::sleep(Duration::from_millis(20));
            let t = self.b()?.peek_i(TICK, "u32")?;
            if t != first && t > 0 {
                READY_MS.store(t0.elapsed().as_millis() as u64, std::sync::atomic::Ordering::Relaxed);
                std::thread::sleep(Duration::from_millis(1500));
                return Ok(t0.elapsed().as_secs_f64());
            }
        }
        err("the course view did not start (game clock not moving)")
    }

    fn summary(&mut self) -> Value {
        json!({"date": self.read_symbol("date").unwrap_or(Value::Null), "money": self.read_symbol("money").unwrap_or(Value::Null)})
    }

    /// Continue Saved Game -> the save's row -> Load. The list shows saves in name
    /// order (case-insensitive), 18 rows reachable.
    fn load(&mut self, name: &str) -> Result<Value, String> {
        let base = name.trim_end_matches(".sve").to_string();
        let dir = self.dir()?.join("user/Saved Games");
        if !dir.join(format!("{base}.sve")).exists() {
            return err(format!("no save {base}.sve in {}", dir.display()));
        }
        if !self.on_title()? {
            return err("not on the title menu: load works from the title menu (launch save=NAME loads at start)");
        }
        let mut order: Vec<String> = fs::read_dir(&dir)
            .map_err(|e| e.to_string())?
            .filter_map(|e| e.ok().map(|e| e.file_name().to_string_lossy().to_string()))
            .filter(|f| f.to_lowercase().ends_with(".sve"))
            .map(|f| f[..f.len() - 4].to_string())
            .collect();
        order.sort_by_key(|s| s.to_uppercase());
        let row = order.iter().position(|n| n.eq_ignore_ascii_case(&base)).unwrap_or(usize::MAX);
        if row >= 18 {
            return err(format!("{base} is row {row} of the load list; only 18 rows are reachable"));
        }
        self.click(180, 80)?;
        std::thread::sleep(Duration::from_millis(3000));
        self.click(380, 122 + row as i64 * 16)?;
        std::thread::sleep(Duration::from_millis(1000));
        self.click(632, 553)?;
        let s = self.wait_course(60)?;
        Ok(json!({"loaded": base, "row": row, "seconds": s, "state": self.summary()}))
    }

    /// New game from the title menu: sandbox, or standard at easy/medium/hard/pro
    /// on the first affordable property.
    fn newgame(&mut self, mode: &str) -> Result<Value, String> {
        if !self.on_title()? {
            return err("not on the title menu");
        }
        if mode == "sandbox" {
            self.click(150, 445)?;
            std::thread::sleep(Duration::from_millis(6000));
            self.click(330, 85)?;
        } else {
            let y = match mode {
                "easy" | "standard" => 125,
                "medium" => 233,
                "hard" => 352,
                "pro" => 470,
                _ => return err("newgame sandbox|easy|medium|hard|pro"),
            };
            self.click(560, 110)?;
            std::thread::sleep(Duration::from_millis(5000));
            self.click(390, y)?;
            std::thread::sleep(Duration::from_millis(5000));
            let pins = self.yellow_pins()?;
            let (px, py) = *pins.first().ok_or("no affordable property on the site screen")?;
            self.click(px - 137, py + 8)?;
        }
        let s = self.wait_course(60)?;
        let ready = READY_MS.load(std::sync::atomic::Ordering::Relaxed);
        Ok(json!({"mode": mode, "seconds": s, "ready_ms": ready, "state": self.summary()}))
    }

    /// Yellow price pins on the site screen (blobs of 40..160 pixels right of x=380).
    fn yellow_pins(&mut self) -> Result<Vec<(i64, i64)>, String> {
        let bmp = self.dir()?.join("shots/_pins.bmp");
        self.b()?.request_t("screenshot", json!({"path": bmp, "fresh": 1}), Duration::from_secs(20))?;
        let (w, h, rgb) = crate::png_out::read_bmp(&fs::read(&bmp).map_err(|e| e.to_string())?)?;
        let _ = fs::remove_file(&bmp);
        let (w, h) = (w as usize, h as usize);
        let yellow = |x: usize, y: usize| {
            let o = (y * w + x) * 3;
            rgb[o] > 200 && rgb[o + 1] > 170 && rgb[o + 2] < 90
        };
        let mut seen = vec![false; w * h];
        let mut pins = vec![];
        for y in 0..560.min(h) {
            for x in 380..w {
                if seen[y * w + x] || !yellow(x, y) {
                    continue;
                }
                seen[y * w + x] = true;
                let mut st = vec![(x, y)];
                let (mut n, mut sx, mut sy) = (0usize, 0usize, 0usize);
                while let Some((cx, cy)) = st.pop() {
                    n += 1;
                    sx += cx;
                    sy += cy;
                    for (dx, dy) in [(1i64, 0i64), (-1, 0), (0, 1), (0, -1)] {
                        let (nx, ny) = (cx as i64 + dx, cy as i64 + dy);
                        if nx < 0 || ny < 0 || nx >= w as i64 || ny >= h as i64 {
                            continue;
                        }
                        let (nx, ny) = (nx as usize, ny as usize);
                        if !seen[ny * w + nx] && yellow(nx, ny) {
                            seen[ny * w + nx] = true;
                            st.push((nx, ny));
                        }
                    }
                }
                if (40..=160).contains(&n) {
                    pins.push(((sx as f64 / n as f64).round() as i64, (sy as f64 / n as f64).round() as i64));
                }
            }
        }
        Ok(pins)
    }

    fn wait_tick(&mut self, target: i64, stall_s: f64) -> Result<i64, String> {
        let mut last = self.b()?.peek_i(TICK, "u32")?;
        let mut since = Instant::now();
        loop {
            let t = self.b()?.peek_i(TICK, "u32")?;
            if t >= target {
                return Ok(t);
            }
            if t != last {
                last = t;
                since = Instant::now();
            } else if since.elapsed().as_secs_f64() > stall_s {
                return err(format!(
                    "the clock stopped at tick {t} ({}): a screen is open (report, award, dialog) or the game is paused; target {target}",
                    date_of(t)
                ));
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    // ---- named values ----
    pub(crate) fn read_symbol(&mut self, name: &str) -> Result<Value, String> {
        let s = self.sym.get(name).cloned().ok_or_else(|| format!("no symbol {name}; sgctl symbols"))?;
        let addr = s["addr"].as_str().and_then(parse_num).map(|x| x as u32);
        match s["compute"].as_str() {
            Some("date") => {
                let t = self.b()?.peek_i(TICK, "u32")?;
                return Ok(json!(date_of(t)));
            }
            Some("sum") => {
                let mut sum = 0i64;
                for p in s["parts"].as_array().cloned().unwrap_or_default() {
                    sum += self.b()?.peek_i(p.as_str().and_then(parse_num).unwrap_or(0.0) as u32, "i32")?;
                }
                return Ok(json!(sum));
            }
            Some("count_range") => {
                let (count, stride) = (s["count"].as_u64().unwrap_or(0), s["stride"].as_u64().unwrap_or(1));
                let v = self.b()?.request("peek", json!({"addr": addr, "type": s["type"], "count": count, "stride": stride}))?;
                let (lo, hi) = (s["min"].as_f64().unwrap_or(1.0), s["max"].as_f64().unwrap_or(1e9));
                let n = v["value"].as_array().map(|a| a.iter().filter(|x| x.as_f64().map(|f| f >= lo && f <= hi).unwrap_or(false)).count()).unwrap_or(0);
                return Ok(json!(n));
            }
            Some("map_width") | Some("map_height") => {
                let p = self.b()?.request("perf", json!({}))?;
                return Ok(p[if name == "map_width" { "map_w" } else { "map_h" }].clone());
            }
            Some("golfers") => {
                let raw = self.b()?.peek_bytes(0x5794b8, 152 * 0x100)?;
                return Ok(json!(raw.chunks(0x100).filter(|r| r[0x21] != 0).count()));
            }
            Some(c) => return err(format!("{name} is computed ({c}); not supported here")),
            None => {}
        }
        let addr = addr.ok_or_else(|| format!("{name} has no address"))?;
        if s["grid"].as_bool() == Some(true) {
            return err(format!("{name} is a per-tile grid; use peek or `bridge grid`"));
        }
        let ty = s["type"].as_str().unwrap_or("i32");
        if !["i8", "u8", "i16", "u16", "i32", "u32", "f32", "f64"].contains(&ty) {
            return err(format!("{name} is a {ty} table; use rec or peek"));
        }
        let v = self.b()?.request("peek", json!({"addr": addr, "type": ty}))?["value"].as_f64().unwrap_or(0.0);
        if let Some(bit) = s["bit"].as_u64() {
            return Ok(json!(((v as i64 as u64) >> bit) & 1));
        }
        let v = v * s["scale"].as_f64().unwrap_or(1.0) + s["offset"].as_f64().unwrap_or(0.0);
        Ok(if v.fract() == 0.0 { json!(v as i64) } else { json!(v) })
    }

    fn state(&mut self, a: &Args) -> Result<Value, String> {
        let names: Vec<String> = if a.pos.is_empty() {
            ["date", "tick", "money", "holes_built", "golfers_on_course", "fun_rating", "skill_rating", "stars", "difficulty", "theme", "game_flags"]
                .iter()
                .map(|s| s.to_string())
                .collect()
        } else {
            a.pos.clone()
        };
        let mut o = Map::new();
        for n in names {
            let v = self.read_symbol(&n).unwrap_or_else(|e| json!(format!("error: {e}")));
            o.insert(n, v);
        }
        Ok(Value::Object(o))
    }

    fn set(&mut self, a: &Args) -> Result<Value, String> {
        let mut o = Map::new();
        for (k, v) in &a.named {
            if k == "force" {
                continue;
            }
            let s = self.sym.get(k).cloned().ok_or_else(|| format!("no symbol {k}"))?;
            if !s["writable"].as_bool().unwrap_or(false) && !a.flag("force") {
                return err(format!("{k} is not marked writable; add force=1"));
            }
            let addr = s["addr"].as_str().and_then(parse_num).ok_or_else(|| format!("{k} has no address"))? as u32;
            let ty = s["type"].as_str().unwrap_or("i32").to_string();
            let mut x = parse_num(v).ok_or_else(|| format!("{k}: not a number"))?;
            let before = self.read_symbol(k)?;
            if let Some(bit) = s["bit"].as_u64() {
                let cur = self.b()?.peek_i(addr, &ty)? as u64;
                x = if x != 0.0 { (cur | (1 << bit)) as f64 } else { (cur & !(1 << bit)) as f64 };
            } else {
                x = (x - s["offset"].as_f64().unwrap_or(0.0)) / s["scale"].as_f64().unwrap_or(1.0);
            }
            self.b()?.poke(addr, &ty, x)?;
            o.insert(k.clone(), json!({"before": before, "after": self.read_symbol(k)?}));
        }
        Ok(Value::Object(o))
    }

    // ---- records ----
    fn read_table(&mut self, t: &Table) -> Result<Vec<u8>, String> {
        let (base, len) = (t.base, t.stride * t.count);
        self.b()?.peek_bytes(base, len)
    }

    fn golfer_name(&mut self, slot: usize) -> Result<(String, i64), String> {
        let b = self.b()?;
        let keep = b.peek_bytes(TEXT_BUF, 512)?;
        b.poke(TEXT_BUF, "u8", 0.0)?;
        b.call(0x4676e0, &[slot as i64, 0])?;
        let name = b.peek_str(TEXT_BUF, 64)?;
        b.poke_bytes(TEXT_BUF, &keep)?;
        let male = b.call(0x46c940, &[slot as i64])? as i64;
        Ok((name, male))
    }

    fn staff_name(&mut self, rec: usize) -> Result<String, String> {
        let b = self.b()?;
        let keep = b.peek_bytes(TEXT_BUF, 512)?;
        b.poke(TEXT_BUF, "u8", 0.0)?;
        b.call(0x467600, &[rec as i64])?;
        let name = b.peek_str(TEXT_BUF, 64)?;
        b.poke_bytes(TEXT_BUF, &keep)?;
        Ok(name)
    }

    /// Profile names from the (relocated) people table: 560-byte records, name at +0x10.
    fn people_names(&mut self) -> Result<Vec<String>, String> {
        let raw = self.b()?.peek_bytes(0x4d6088, 65536)?;
        Ok(raw
            .chunks(560)
            .map(|r| {
                let s = &r[0x10.min(r.len())..(0x30).min(r.len())];
                let n = s.iter().position(|&c| c == 0).unwrap_or(s.len());
                String::from_utf8_lossy(&s[..n]).to_string()
            })
            .collect())
    }

    pub(crate) fn rec(&mut self, a: &Args) -> Result<Value, String> {
        let t = self.lay.table(a.p(0).ok_or("rec <golfer|hole|member|staff> [index|a..b|all]")?)?.clone();
        let raw = self.read_table(&t)?;
        let sel = a.p(1).unwrap_or("");
        let (lo, hi, all) = if sel == "all" {
            (0, t.count, true)
        } else if let Some((x, y)) = sel.split_once("..") {
            (parse_num(x).unwrap_or(0.0) as usize, (parse_num(y).unwrap_or(0.0) as usize + 1).min(t.count), true)
        } else if let Some(i) = parse_num(sel) {
            let i = i as usize;
            if i >= t.count {
                return err(format!("{} has records 0..{}", t.name, t.count - 1));
            }
            if a.get("fields").is_none() {
                return self.dump(&t, &raw, i);
            }
            (i, i + 1, true)
        } else {
            (0, t.count, false)
        };
        let fields: Vec<String> = match a.get("fields") {
            Some("all") => std::iter::once("index".to_string()).chain(t.fields.iter().map(|f| f.name.clone())).collect(),
            Some(f) => f.split(',').map(|s| s.trim().to_string()).collect(),
            None => match t.name {
                "golfer" => "slot,name,male,hole,strokes,mood,roster,kind".split(',').map(String::from).collect(),
                "member" => "index,name,level,gone,rounds,quit_holes".split(',').map(String::from).collect(),
                "staff" => "index,name,job,active,tile_x,tile_y".split(',').map(String::from).collect(),
                _ => "index,par,length,back,fwd,pin".split(',').map(String::from).collect(),
            },
        };
        let filter = a.get("where").map(parse_where).transpose()?;
        let names = if t.name == "member" && fields.iter().any(|f| f == "name") { Some(self.people_names()?) } else { None };
        let mut rows = vec![];
        for i in lo..hi {
            let rec = &raw[i * t.stride..(i + 1) * t.stride];
            if !all && !t.active(rec) {
                continue;
            }
            if let Some((f, op, v)) = &filter {
                let x = self.cell(&t, rec, i, f, &names)?;
                if !compare(&x, op, &json!(v)) {
                    continue;
                }
            }
            let mut row = vec![];
            let mut name_male: Option<(String, i64)> = None;
            for f in &fields {
                let v = match f.as_str() {
                    "name" if t.name == "golfer" => {
                        if name_male.is_none() {
                            name_male = Some(self.golfer_name(i).unwrap_or_default());
                        }
                        json!(name_male.as_ref().unwrap().0)
                    }
                    "male" if t.name == "golfer" => {
                        if name_male.is_none() {
                            name_male = Some(self.golfer_name(i).unwrap_or_default());
                        }
                        json!(name_male.as_ref().unwrap().1)
                    }
                    "name" if t.name == "staff" => {
                        let job = rec[0x13] as i8;
                        if rec[0x12] != 0 && job == -6 { json!("Gary (pro)") } else if rec[0x12] != 0 && job < 0 { json!(self.staff_name(i).unwrap_or_default()) } else { decode(t.field("name")?, rec) }
                    }
                    _ => self.cell(&t, rec, i, f, &names)?,
                };
                row.push(v);
            }
            rows.push(Value::Array(row));
        }
        Ok(json!({"table": t.name, "columns": fields, "rows": rows}))
    }

    fn cell(&mut self, t: &Table, rec: &[u8], i: usize, f: &str, names: &Option<Vec<String>>) -> Result<Value, String> {
        Ok(match f {
            "index" | "slot" | "profile" => json!(i),
            "name" if t.name == "member" => json!(names.as_ref().and_then(|n| n.get(i)).cloned().unwrap_or_default()),
            "quit_holes" if t.name == "member" => json!((0..19).filter(|h| rec[3 + h] & 4 != 0).collect::<Vec<_>>()),
            _ => decode(t.field(f)?, rec),
        })
    }

    fn dump(&mut self, t: &Table, raw: &[u8], i: usize) -> Result<Value, String> {
        let rec = &raw[i * t.stride..(i + 1) * t.stride];
        let mut o = Map::new();
        o.insert("index".into(), json!(i));
        o.insert("in_use".into(), json!(t.active(rec)));
        o.insert("addr".into(), json!(format!("0x{:x}", t.base as usize + i * t.stride)));
        if t.name == "golfer" && t.active(rec) {
            let (n, m) = self.golfer_name(i)?;
            o.insert("name".into(), json!(n));
            o.insert("male".into(), json!(m));
        }
        if t.name == "member" {
            let names = self.people_names()?;
            o.insert("name".into(), json!(names.get(i).cloned().unwrap_or_default()));
            o.insert("quit_holes".into(), self.cell(t, rec, i, "quit_holes", &None)?);
        }
        for f in &t.fields {
            o.insert(f.name.clone(), decode(f, rec));
        }
        Ok(json!({"table": t.name, "record": o}))
    }

    fn edit(&mut self, a: &Args) -> Result<Value, String> {
        let t = self.lay.table(a.p(0).ok_or("edit <table> <index> field=value")?)?.clone();
        let i = num_pos(a, 1, "edit <table> <index> field=value")? as usize;
        if i >= t.count {
            return err(format!("{} has records 0..{}", t.name, t.count - 1));
        }
        if a.named.is_empty() {
            return err("nothing to write: field=value");
        }
        let base = t.base + (i * t.stride) as u32;
        let before = self.b()?.peek_bytes(base, t.stride)?;
        for (k, v) in &a.named {
            let (fname, idx) = match k.split_once('[') {
                Some((n, r)) => (n, Some(parse_num(r.trim_end_matches(']')).ok_or("bad index")? as usize)),
                None => (k.as_str(), None),
            };
            let f = t.field(fname)?;
            let (off, bytes) = encode(f, idx, v)?;
            self.b()?.poke_bytes(base + off as u32, &bytes)?;
        }
        let after = self.b()?.peek_bytes(base, t.stride)?;
        let mut o = Map::new();
        for k in a.named.keys() {
            let fname = k.split('[').next().unwrap();
            let f = t.field(fname)?;
            let (b, a2) = (decode(f, &before), decode(f, &after));
            let pick = |v: Value| match k.split_once('[').and_then(|(_, r)| r.trim_end_matches(']').parse::<usize>().ok()) {
                Some(i) if v.is_array() => v[i].clone(),
                _ => v,
            };
            o.insert(k.clone(), json!({"before": pick(b), "after": pick(a2)}));
        }
        Ok(json!({"table": t.name, "index": i, "changed": o}))
    }

    pub fn snapshot(&mut self) -> Result<Value, String> {
        let mut snap = Map::new();
        snap.insert("state".into(), self.state(&Args::default())?);
        for name in ["golfer", "hole", "member", "staff"] {
            let t = self.lay.table(name)?.clone();
            let raw = self.read_table(&t)?;
            let mut recs = Map::new();
            for i in 0..t.count {
                let rec = &raw[i * t.stride..(i + 1) * t.stride];
                if !t.active(rec) {
                    continue;
                }
                let mut o = Map::new();
                for f in &t.fields {
                    o.insert(f.name.clone(), decode(f, rec));
                }
                recs.insert(i.to_string(), Value::Object(o));
            }
            snap.insert(name.into(), Value::Object(recs));
        }
        Ok(Value::Object(snap))
    }

    fn shot(&mut self, a: &Args) -> Result<Value, String> {
        let dir = self.dir()?.join("shots");
        fs::create_dir_all(&dir).ok();
        let png = match a.p(0) {
            Some(p) => PathBuf::from(p),
            None => {
                let mut n = 1;
                while dir.join(format!("shot{n}.png")).exists() {
                    n += 1;
                }
                dir.join(format!("shot{n}.png"))
            }
        };
        let bmp = dir.join("_shot.bmp");
        let fresh = a.num("fresh").unwrap_or(2.0);
        // hd=1: the picture the sharp presenter shows (Frosted Mint screens and the HD course), not the 800x600 game frame.
        let hd = a.flag("hd");
        let reply = if hd {
            self.b()?.request_t("hdshot", json!({"path": bmp}), Duration::from_secs(30))?
        } else {
            self.b()?.request_t("screenshot", json!({"path": bmp, "fresh": fresh}), Duration::from_secs(20))?
        };
        let (w, h) = crate::png_out::bmp_to_png(&bmp, &png)?;
        let _ = fs::remove_file(&bmp);
        Ok(json!({"png": png, "width": w, "height": h, "hd": hd && reply["hd"] == json!(true)}))
    }
}

fn preset(a: &Args, table: &str, fields: &str) -> Args {
    let mut b = a.clone();
    b.pos.insert(0, table.into());
    if !b.named.contains_key("fields") {
        b.named.insert("fields".into(), fields.into());
    }
    b
}

fn num_pos(a: &Args, i: usize, usage: &str) -> Result<f64, String> {
    a.p(i).and_then(parse_num).ok_or_else(|| format!("usage: {usage}"))
}

pub fn date_of(t: i64) -> String {
    let year = 2001 + (t >> 13);
    let month = MONTHS[((t >> 10) & 7) as usize];
    let day = (((t & 1023) * 30) >> 10) + 1;
    format!("{month} {day}, {year}")
}

fn parse_where(s: &str) -> Result<(String, String, f64), String> {
    for op in ["==", "!=", "<=", ">=", "<", ">", "="] {
        if let Some((f, v)) = s.split_once(op) {
            let op = if op == "=" { "==" } else { op };
            return Ok((f.trim().into(), op.into(), parse_num(v).ok_or("where: value must be a number")?));
        }
    }
    err("where=field<op>value, ops == != < <= > >=")
}

pub fn compare(x: &Value, op: &str, v: &Value) -> bool {
    let xb;
    let x = match x {
        Value::Bool(b) => {
            xb = json!(*b as i32);
            &xb
        }
        o => o,
    };
    if let (Some(a), Some(b)) = (x.as_f64(), v.as_f64().or_else(|| v.as_str().and_then(parse_num))) {
        return match op {
            "==" => a == b,
            "!=" => a != b,
            "<" => a < b,
            "<=" => a <= b,
            ">" => a > b,
            ">=" => a >= b,
            "&" => (a as i64 & b as i64) != 0,
            "!&" => (a as i64 & b as i64) == 0,
            _ => false,
        };
    }
    let xs = match x {
        Value::String(s) => s.clone(),
        o => o.to_string(),
    };
    let vs = match v {
        Value::String(s) => s.clone(),
        o => o.to_string(),
    };
    match op {
        "==" => xs == vs,
        "!=" => xs != vs,
        "contains" => xs.contains(&vs),
        _ => false,
    }
}

fn diff_values(path: &str, a: &Value, b: &Value, out: &mut Vec<Value>) {
    match (a, b) {
        (Value::Object(x), Value::Object(y)) => {
            for (k, va) in x {
                let p = if path.is_empty() { k.clone() } else { format!("{path}.{k}") };
                match y.get(k) {
                    Some(vb) => diff_values(&p, va, vb, out),
                    None => out.push(json!({"path": p, "before": va, "after": null})),
                }
            }
            for (k, vb) in y {
                if !x.contains_key(k) {
                    let p = if path.is_empty() { k.clone() } else { format!("{path}.{k}") };
                    out.push(json!({"path": p, "before": null, "after": vb}));
                }
            }
        }
        _ if a != b => out.push(json!({"path": path, "before": a, "after": b})),
        _ => {}
    }
}

pub fn help_value() -> Value {
    json!(SPECS.iter().map(|s| json!({"command": s.usage, "about": s.about})).collect::<Vec<_>>())
}

/// The bridge `call` request for the first word of a call command: a number is
/// an address, anything else the name of a mod-side hook.
pub fn call_request(first: &str, args: &[i64], asynch: bool) -> Value {
    let mut o = Map::new();
    match parse_num(first) {
        Some(addr) => {
            o.insert("addr".into(), json!(addr));
        }
        None => {
            o.insert("name".into(), json!(first));
        }
    }
    o.insert("args".into(), json!(args));
    if asynch {
        o.insert("async".into(), json!(1));
    }
    Value::Object(o)
}

#[cfg(test)]
mod call_tests {
    use super::*;

    #[test]
    fn address_call_is_synchronous_by_default() {
        let v = call_request("0x407d30", &[0], false);
        assert_eq!(v["addr"].as_f64(), Some(0x407d30 as f64));
        assert!(v.get("async").is_none() && v.get("name").is_none());
    }

    #[test]
    fn hook_name_and_async_are_passed_through() {
        let v = call_request("course_switch_prepare_purchase", &[], true);
        assert_eq!(v["name"], "course_switch_prepare_purchase");
        assert_eq!(v["async"], 1);
        assert!(v.get("addr").is_none());
    }
}
