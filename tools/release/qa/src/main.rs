//! sgqa: one-command release QA for SimGolf Remastered.
//!
//!   cargo run --release --manifest-path tools/release/qa/Cargo.toml -- [options]
//!   tools/release/qa.sh [options]
//!
//! Runs the release checks in order (build, unit tests in parallel, game
//! scenarios on sgctl's hidden desktop one at a time, package checks), takes the
//! fixed screenshots and compares them with tests/qa/baseline, then writes
//! build/qa/<version>/report.html and report.md. Exit code 1 when a required
//! step fails. See docs/RELEASING.md.

mod imgdiff;
mod report;
mod steps;

use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Status {
    Pass,
    Fail,
    Timeout,
    Known, // failed, but listed as a known pre-existing failure: does not fail the gate
    Skip,
}

impl Status {
    pub fn label(self) -> &'static str {
        match self {
            Status::Pass => "PASS",
            Status::Fail => "FAIL",
            Status::Timeout => "TIMEOUT",
            Status::Known => "KNOWN",
            Status::Skip => "SKIP",
        }
    }
}

pub struct StepOut {
    pub status: Status,
    pub note: String,
}

impl StepOut {
    pub fn pass(note: impl Into<String>) -> Self {
        StepOut { status: Status::Pass, note: note.into() }
    }
    pub fn fail(note: impl Into<String>) -> Self {
        StepOut { status: Status::Fail, note: note.into() }
    }
    pub fn skip(note: impl Into<String>) -> Self {
        StepOut { status: Status::Skip, note: note.into() }
    }
}

pub struct StepDef {
    pub id: &'static str,
    pub title: &'static str,
    pub phase: u8,
    pub required: bool,
    pub known: Option<&'static str>,
    pub timeout_s: u64,
    pub run: fn(&Ctx) -> StepOut,
}

pub struct StepResult {
    pub id: String,
    pub title: String,
    pub phase: u8,
    pub required: bool,
    pub status: Status,
    pub secs: f64,
    pub note: String,
    pub known: Option<String>,
}

pub struct Ctx {
    pub repo: PathBuf,
    pub out: PathBuf,
    pub version: String,
    pub exe: Option<PathBuf>,
    pub game: Option<PathBuf>,
    pub save: Option<PathBuf>,
    pub sgctl: PathBuf,
    pub runs: usize,
    pub soak_months: u32,
    pub update_baseline: bool,
    pub path_prepend: Vec<String>,
    pub bash: String,
    pub prev: Option<PathBuf>,
    pub timeout_scale: f64,
    pub break_shot: Option<String>,
}

impl Ctx {
    pub fn logs(&self) -> PathBuf {
        self.out.join("logs")
    }
    pub fn path_env(&self) -> String {
        let mut v = self.path_prepend.clone();
        v.push(std::env::var("PATH").unwrap_or_default());
        v.join(";")
    }
}

pub struct Run {
    pub code: Option<i32>,
    pub timed_out: bool,
    pub secs: f64,
    pub log: PathBuf,
}

impl Run {
    pub fn ok(&self) -> bool {
        self.code == Some(0) && !self.timed_out
    }
    pub fn tail(&self, n: usize) -> String {
        let t = std::fs::read_to_string(&self.log).unwrap_or_default();
        let lines: Vec<&str> = t.lines().filter(|l| !l.trim().is_empty()).collect();
        lines[lines.len().saturating_sub(n)..].join(" | ")
    }
}

/// Run a program at below-normal priority with a timeout; stdout and stderr go to logs/<tag>.log.
/// The whole process tree is ended by PID on a timeout (never by image name).
pub fn run_cmd(ctx: &Ctx, tag: &str, prog: &str, args: &[String], cwd: &Path, env: &[(String, String)], timeout_s: u64) -> Run {
    use std::os::windows::process::CommandExt;
    let _ = std::fs::create_dir_all(ctx.logs());
    let log = ctx.logs().join(format!("{tag}.log"));
    let t0 = Instant::now();
    let f = match std::fs::File::create(&log) {
        Ok(f) => f,
        Err(_) => return Run { code: None, timed_out: false, secs: 0.0, log },
    };
    use std::io::Write;
    let mut f2 = f.try_clone().unwrap();
    let _ = writeln!(f2, "$ {} {}\n", prog, args.join(" "));
    let mut c = Command::new(prog);
    c.args(args).current_dir(cwd).stdin(Stdio::null()).stdout(f.try_clone().unwrap()).stderr(f);
    c.env("PATH", ctx.path_env());
    for (k, v) in env {
        c.env(k, v);
    }
    // BELOW_NORMAL_PRIORITY_CLASS | CREATE_NO_WINDOW; children inherit the class.
    c.creation_flags(0x0000_4000 | 0x0800_0000);
    let mut child = match c.spawn() {
        Ok(ch) => ch,
        Err(e) => {
            let _ = writeln!(f2, "spawn failed: {e}");
            return Run { code: None, timed_out: false, secs: 0.0, log };
        }
    };
    let limit = Duration::from_secs_f64(timeout_s as f64 * ctx.timeout_scale);
    loop {
        match child.try_wait() {
            Ok(Some(st)) => return Run { code: st.code(), timed_out: false, secs: t0.elapsed().as_secs_f64(), log },
            Ok(None) => {}
            Err(_) => break,
        }
        if t0.elapsed() > limit {
            let pid = child.id().to_string();
            let _ = Command::new("taskkill").args(["/PID", &pid, "/T", "/F"]).stdout(Stdio::null()).stderr(Stdio::null()).status();
            let _ = child.wait();
            let _ = writeln!(f2, "\n[sgqa] timed out after {timeout_s} s, process tree ended by PID {pid}");
            return Run { code: None, timed_out: true, secs: t0.elapsed().as_secs_f64(), log };
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    Run { code: None, timed_out: false, secs: t0.elapsed().as_secs_f64(), log }
}

fn git_head(repo: &Path) -> String {
    let o = Command::new("git").args(["rev-parse", "--short", "HEAD"]).current_dir(repo).output();
    let mut s = o.ok().map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).unwrap_or_default();
    let dirty = Command::new("git").args(["status", "--porcelain", "--untracked-files=no"]).current_dir(repo).output();
    if dirty.map(|o| !o.stdout.is_empty()).unwrap_or(false) {
        s.push_str("+dirty");
    }
    s
}

fn find_repo() -> Result<PathBuf, String> {
    let mut d = std::env::current_dir().map_err(|e| e.to_string())?;
    loop {
        if d.join("tools/release/VERSION").exists() {
            return Ok(d);
        }
        if !d.pop() {
            break;
        }
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let mut d = exe.parent().map(|p| p.to_path_buf()).unwrap_or_default();
    loop {
        if d.join("tools/release/VERSION").exists() {
            return Ok(d);
        }
        if !d.pop() {
            return Err("not inside the simgolf repo (no tools/release/VERSION): run from the checkout or pass --repo".into());
        }
    }
}

const HELP: &str = "sgqa: one-command release QA (docs/RELEASING.md)
usage: sgqa [options]
  --list               print the steps and exit
  --only a,b           run only these step ids (build and sgctl-build are added when a game step is selected)
  --skip a,b           skip these step ids
  --version V          release version for build/qa/<V> and the package (default tools/release/VERSION)
  --repo DIR           repo root (default: found from the current directory)
  --exe PATH           game exe (default build/release/golf.exe; needs image/ and data/ beside it)
  --game DIR           the original game's files (or env QA_GAME / SGCTL_GAME, or <repo>/game)
  --save FILE          the Showcase Resort v3 save (or env QA_SAVE, or fixtures/saves/Showcase Resort v3*.sve)
  --sgctl PATH         sgctl.exe (default: built from tools/sgctl)
  --runs N             new-course timing runs per size (default 2)
  --soak-months N      soak length in game months (default 3)
  --prev DIR           an earlier build/qa/<version> folder for the comparison (default: newest other one)
  --path-prepend DIR   put DIR first on PATH for the children (cmake, cargo, ...); repeatable; env QA_PATH
  --update-baseline    write the screenshots as the new tests/qa/baseline (review the diff in git first)
  --timeout-scale X    multiply every step timeout (default 1)
  --break-shot NAME    self-test: paint a white box into that screenshot before the comparison (the gate must fail)
Exit code 1 when a required step fails or times out.";

fn main() {
    let code = match real_main() {
        Ok(c) => c,
        Err(e) => {
            eprintln!("sgqa: {e}");
            2
        }
    };
    std::process::exit(code);
}

fn real_main() -> Result<i32, String> {
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    let mut opt = |name: &str| -> Option<String> {
        let i = args.iter().position(|a| a == name)?;
        if i + 1 >= args.len() {
            return None;
        }
        let v = args.remove(i + 1);
        args.remove(i);
        Some(v)
    };
    let mut path_prepend: Vec<String> = vec![];
    while let Some(v) = opt("--path-prepend") {
        path_prepend.push(v);
    }
    if let Ok(p) = std::env::var("QA_PATH") {
        path_prepend.extend(p.split(';').filter(|s| !s.is_empty()).map(String::from));
    }
    let only = opt("--only");
    let skip = opt("--skip");
    let version_arg = opt("--version");
    let repo_arg = opt("--repo");
    let exe_arg = opt("--exe");
    let game_arg = opt("--game");
    let save_arg = opt("--save");
    let sgctl_arg = opt("--sgctl");
    let runs = opt("--runs").and_then(|v| v.parse().ok()).unwrap_or(2usize);
    let soak_months = opt("--soak-months").and_then(|v| v.parse().ok()).unwrap_or(3u32);
    let prev_arg = opt("--prev");
    let timeout_scale = opt("--timeout-scale").and_then(|v| v.parse().ok()).unwrap_or(1.0f64);
    let break_shot = opt("--break-shot");
    let update_baseline = args.iter().any(|a| a == "--update-baseline");
    let list = args.iter().any(|a| a == "--list");
    if let Some(bad) = args.iter().find(|a| !matches!(a.as_str(), "--update-baseline" | "--list" | "-h" | "--help" | "help")) {
        return Err(format!("unknown argument {bad} (see --help)"));
    }
    if args.iter().any(|a| a == "-h" || a == "--help" || a == "help") {
        println!("{HELP}");
        return Ok(0);
    }

    let defs = steps::all();
    if list {
        for d in &defs {
            println!("{:<18} phase {} {:<9} {:>5} s  {}", d.id, d.phase, if d.required { "required" } else { "optional" }, d.timeout_s, d.title);
        }
        return Ok(0);
    }

    let repo = match repo_arg {
        Some(r) => PathBuf::from(r),
        None => find_repo()?,
    };
    let version = version_arg
        .or_else(|| std::fs::read_to_string(repo.join("tools/release/VERSION")).ok().map(|s| s.trim().to_string()))
        .ok_or("no version: tools/release/VERSION missing and no --version")?;
    let out = repo.join("build/qa").join(&version);
    let exe = exe_arg.map(PathBuf::from);
    let game = game_arg
        .map(PathBuf::from)
        .or_else(|| std::env::var("QA_GAME").ok().map(PathBuf::from))
        .or_else(|| std::env::var("SGCTL_GAME").ok().map(PathBuf::from))
        .or_else(|| Some(repo.join("game")).filter(|p| p.exists()));
    let save = save_arg
        .map(PathBuf::from)
        .or_else(|| std::env::var("QA_SAVE").ok().map(PathBuf::from))
        .or_else(|| {
            let d = repo.join("fixtures/saves");
            std::fs::read_dir(d).ok()?.filter_map(|e| e.ok()).map(|e| e.path()).find(|p| {
                p.file_name().map(|n| n.to_string_lossy().starts_with("Showcase Resort v3")).unwrap_or(false)
            })
        });
    let sgctl = sgctl_arg.map(PathBuf::from).unwrap_or_else(|| repo.join("tools/sgctl/target/release/sgctl.exe"));
    let bash = if Command::new("bash").arg("--version").stdout(Stdio::null()).status().is_ok() {
        "bash".to_string()
    } else {
        "C:/Program Files/Git/bin/bash.exe".to_string()
    };
    let prev = prev_arg.map(PathBuf::from).or_else(|| report::newest_other(&repo.join("build/qa"), &version));
    let _ = std::fs::remove_dir_all(out.join("logs"));
    std::fs::create_dir_all(&out).map_err(|e| e.to_string())?;
    let ctx = Ctx { repo, out, version, exe, game, save, sgctl, runs, soak_months, update_baseline, path_prepend, bash, prev, timeout_scale, break_shot };

    let want = |id: &str| -> bool {
        if let Some(s) = &skip {
            if s.split(',').any(|x| x == id) {
                return false;
            }
        }
        match &only {
            None => true,
            Some(o) => {
                let ids: Vec<&str> = o.split(',').collect();
                let game_sel = defs.iter().any(|d| d.phase == 3 && ids.contains(&d.id));
                ids.contains(&id) || ((id == "build" || id == "sgctl-build") && game_sel)
            }
        }
    };

    // modmgr_tests leaves a modmgr_fixture folder in the repo root; remove it unless it was there before.
    let fixture = ctx.repo.join("modmgr_fixture");
    let fixture_before = fixture.exists();
    let started = chrono_now();
    let t0 = Instant::now();
    let mut results: Vec<StepResult> = vec![];
    println!("sgqa {}  repo {}  out {}", ctx.version, ctx.repo.display(), ctx.out.display());
    for phase in 0..=3u8 {
        let group: Vec<&StepDef> = defs.iter().filter(|d| d.phase == phase && want(d.id)).collect();
        if group.is_empty() {
            continue;
        }
        let parallel = phase <= 1;
        let width = if parallel { if phase == 0 { 2 } else { 4 } } else { 1 };
        // A failed build makes the later phases meaningless: they are reported as skipped.
        let build_failed = results.iter().any(|r| r.id == "build" && matches!(r.status, Status::Fail | Status::Timeout));
        let next = std::sync::atomic::AtomicUsize::new(0);
        let sink = std::sync::Mutex::new(vec![]);
        std::thread::scope(|s| {
            for _ in 0..width.min(group.len()) {
                s.spawn(|| loop {
                    let i = next.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                    let Some(d) = group.get(i) else { break };
                    let r = if build_failed && phase >= 1 {
                        StepResult { id: d.id.into(), title: d.title.into(), phase, required: d.required, status: Status::Skip, secs: 0.0, note: "skipped: build failed".into(), known: None }
                    } else {
                        execute(&ctx, d)
                    };
                    println!("  [{:<7}] {:<18} {:>6.1}s  {}", r.status.label(), r.id, r.secs, r.note);
                    sink.lock().unwrap().push((i, r));
                });
            }
        });
        let mut got = sink.into_inner().unwrap();
        got.sort_by_key(|(i, _)| *i);
        results.extend(got.into_iter().map(|(_, r)| r));
    }
    let total = t0.elapsed().as_secs_f64();
    if !fixture_before {
        let _ = std::fs::remove_dir_all(&fixture);
    }

    let failed: Vec<&StepResult> = results.iter().filter(|r| r.required && matches!(r.status, Status::Fail | Status::Timeout)).collect();
    let summary = json!({
        "version": ctx.version,
        "git": git_head(&ctx.repo),
        "started": started,
        "duration_s": (total * 10.0).round() / 10.0,
        "pass": failed.is_empty(),
        "steps": results.iter().map(|r| json!({
            "id": r.id, "title": r.title, "phase": r.phase, "required": r.required, "status": r.status.label(),
            "secs": (r.secs * 10.0).round() / 10.0, "note": r.note, "known": r.known,
        })).collect::<Vec<Value>>(),
    });
    report::write(&ctx, &summary).map_err(|e| format!("report: {e}"))?;
    println!("\nreport: {}", ctx.out.join("report.html").display());
    if failed.is_empty() {
        println!("QA PASS in {:.0} s", total);
        Ok(0)
    } else {
        println!("QA FAIL in {:.0} s: {}", total, failed.iter().map(|r| r.id.as_str()).collect::<Vec<_>>().join(", "));
        Ok(1)
    }
}

fn execute(ctx: &Ctx, d: &StepDef) -> StepResult {
    let t0 = Instant::now();
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| (d.run)(ctx)));
    let secs = t0.elapsed().as_secs_f64();
    let mut out = match r {
        Ok(o) => o,
        Err(_) => StepOut::fail("the step panicked"),
    };
    let known = d.known.map(String::from);
    if let (Some(k), Status::Fail | Status::Timeout) = (d.known, out.status) {
        out.status = Status::Known;
        out.note = format!("{} (known: {k})", out.note);
    }
    StepResult { id: d.id.into(), title: d.title.into(), phase: d.phase, required: d.required, status: out.status, secs, note: out.note, known }
}

fn chrono_now() -> String {
    // UTC timestamp without a date crate: seconds since the epoch converted by hand.
    let s = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let (days, rem) = (s / 86400, s % 86400);
    let (mut y, mut d) = (1970u64, days);
    loop {
        let len = if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 { 366 } else { 365 };
        if d < len {
            break;
        }
        d -= len;
        y += 1;
    }
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    let ml = [31, if leap { 29 } else { 28 }, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let mut m = 0;
    while d >= ml[m] {
        d -= ml[m];
        m += 1;
    }
    format!("{y:04}-{:02}-{:02} {:02}:{:02}:{:02} UTC", m + 1, d + 1, rem / 3600, rem % 3600 / 60, rem % 60)
}
