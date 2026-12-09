// Game instances: golf.exe on its own hidden Windows desktop, muted, with the
// bridge on, in its own folder under build/sgctl/<id> (log, saves, shots).
//
// `sgctl launch` starts a detached `sgctl hold` process. The holder creates
// the hidden desktop and a kill-on-close job object, starts the game in it at
// below-normal priority and waits: the game ends when it exits, when
// `sgctl stop` ends the holder (by PID), or after `minutes` (default 10).
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::args::Args;
use crate::bridge::Bridge;

pub fn repo_root() -> PathBuf {
    if let Ok(r) = std::env::var("SGCTL_REPO") {
        return PathBuf::from(r);
    }
    let mut starts = vec![];
    if let Ok(e) = std::env::current_exe() {
        starts.push(e);
    }
    if let Ok(c) = std::env::current_dir() {
        starts.push(c);
    }
    for s in starts {
        let mut p = s.as_path();
        loop {
            if p.join("port/src/port/bridge.c").exists() {
                return p.to_path_buf();
            }
            match p.parent() {
                Some(q) => p = q,
                None => break,
            }
        }
    }
    std::env::current_dir().unwrap_or_default()
}

pub fn home(repo: &Path) -> PathBuf {
    if let Ok(h) = std::env::var("SGCTL_HOME") {
        return PathBuf::from(h);
    }
    if repo.join("port/src/port/bridge.c").exists() {
        return repo.join("build").join("sgctl");
    }
    // Run outside a checkout (an MCP server started from another folder): keep
    // instances out of that folder.
    let base = std::env::var("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(|_| std::env::temp_dir());
    base.join("sgctl")
}

pub fn info_path(home: &Path, id: &str) -> PathBuf {
    home.join(id).join("info.json")
}

pub fn read_info(home: &Path, id: &str) -> Option<Value> {
    serde_json::from_str(&fs::read_to_string(info_path(home, id)).ok()?).ok()
}

fn write_info(home: &Path, id: &str, v: &Value) {
    let _ = fs::write(info_path(home, id), serde_json::to_string_pretty(v).unwrap());
}

/// Instance ids with an info.json, oldest first.
pub fn all_ids(home: &Path) -> Vec<String> {
    let mut ids: Vec<(u64, String)> = vec![];
    if let Ok(rd) = fs::read_dir(home) {
        for e in rd.flatten() {
            let id = e.file_name().to_string_lossy().to_string();
            if let Some(v) = read_info(home, &id) {
                ids.push((v["started"].as_u64().unwrap_or(0), id));
            }
        }
    }
    ids.sort();
    ids.into_iter().map(|x| x.1).collect()
}

pub fn alive(pid: u32) -> bool {
    sys::alive(pid)
}

pub fn live_ids(home: &Path) -> Vec<String> {
    all_ids(home)
        .into_iter()
        .filter(|id| read_info(home, id).map(|v| alive(v["pid"].as_u64().unwrap_or(0) as u32)).unwrap_or(false))
        .collect()
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn default_exe(repo: &Path) -> PathBuf {
    for p in ["build/release/golf.exe", "build/native/golf.exe"] {
        if repo.join(p).exists() {
            return repo.join(p);
        }
    }
    repo.join("build/release/golf.exe")
}

fn default_game(repo: &Path, home: &Path) -> Result<PathBuf, String> {
    if let Ok(g) = std::env::var("SGCTL_GAME") {
        return Ok(PathBuf::from(g));
    }
    let src = repo.join("game");
    if !src.join("Data").exists() && !src.join("data").exists() {
        return Err("no game folder: pass game=<folder with the original game's files> or set SGCTL_GAME".into());
    }
    // A mirror, so a run never writes into game/ (same as tools/ghost_run.ps1).
    let mirror = home.join("game-mirror");
    if !mirror.join("Data").exists() {
        let st = std::process::Command::new("robocopy")
            .args([src.to_str().unwrap(), mirror.to_str().unwrap(), "/MIR", "/XD", "Docs", "/XF", "*.exe", "/NFL", "/NDL", "/NJH", "/NJS", "/NP"])
            .status()
            .map_err(|e| format!("robocopy: {e}"))?;
        if st.code().unwrap_or(16) >= 8 {
            return Err("cannot mirror game/ into build/sgctl/game-mirror".into());
        }
    }
    Ok(mirror)
}

fn next_id(home: &Path) -> String {
    let mut n = 1;
    while home.join(format!("s{n}")).exists() {
        n += 1;
    }
    format!("s{n}")
}

/// Starts a hidden game and waits for its bridge. Returns the instance info.
pub fn launch(repo: &Path, home: &Path, a: &Args) -> Result<(String, Value), String> {
    let exe = a.get("exe").filter(|s| !s.is_empty()).map(PathBuf::from).unwrap_or_else(|| default_exe(repo));
    let exe = fs::canonicalize(&exe).map_err(|_| format!("{} missing: build it (tools/build_native.sh) or pass exe=", exe.display()))?;
    let game = match a.get("game").filter(|s| !s.is_empty()) {
        Some(g) => PathBuf::from(g),
        None => default_game(repo, home)?,
    };
    let game = fs::canonicalize(&game).map_err(|_| format!("game folder {} missing", game.display()))?;
    fs::create_dir_all(home).map_err(|e| e.to_string())?;
    // Drop folders of games that ended, keeping the last 8.
    let dead: Vec<String> = all_ids(home).into_iter().filter(|id| !live_ids(home).contains(id)).collect();
    if dead.len() > 8 {
        for id in &dead[..dead.len() - 8] {
            let _ = fs::remove_dir_all(home.join(id));
        }
    }
    let id = next_id(home);
    let dir = home.join(&id);
    fs::create_dir_all(dir.join("user/Saved Games")).map_err(|e| e.to_string())?;
    fs::create_dir_all(dir.join("shots")).map_err(|e| e.to_string())?;
    let mods = dir.join("mods.ini");
    match a.get("mods") {
        Some(m) if m.contains('=') => fs::write(&mods, m.replace("\\n", "\n")).map_err(|e| e.to_string())?,
        Some(m) => {
            fs::copy(m, &mods).map_err(|e| format!("mods {m}: {e}"))?;
        }
        None => {
            let src = repo.join("data/mods.ini");
            if src.exists() {
                fs::copy(&src, &mods).map_err(|e| e.to_string())?;
            } else {
                fs::write(&mods, "; mods for this instance\n").ok();
            }
        }
    }
    if let Some(s) = a.get("save") {
        let src = resolve_save(&game, s)?;
        copy_save(&src, &dir.join("user/Saved Games"))?;
    }
    let minutes: u64 = a.num("minutes").map(|m| m as u64).unwrap_or(10);
    let info = json!({
        "id": id, "dir": dir, "exe": exe, "game": game, "mods": mods, "minutes": minutes,
        "started": now_ms(), "pid": 0, "holder": 0, "port": 0
    });
    write_info(home, &id, &info);
    let me = std::env::current_exe().map_err(|e| e.to_string())?;
    let mut env_pairs: Vec<(String, String)> = vec![];
    if let Some(e) = a.get("env") {
        for kv in e.split(';').filter(|s| !s.is_empty()) {
            if let Some((k, v)) = kv.split_once('=') {
                env_pairs.push((k.trim().into(), v.into()));
            }
        }
    }
    let holder = sys::spawn_detached(&me, &["hold".into(), id.clone()], &env_pairs, home)?;
    let mut info = info;
    info["holder"] = json!(holder);
    write_info(home, &id, &info);

    let portfile = dir.join("bridge.port");
    let t0 = Instant::now();
    loop {
        if portfile.exists() {
            if let Ok(s) = fs::read_to_string(&portfile) {
                if let Ok(p) = s.trim().parse::<u16>() {
                    info["port"] = json!(p);
                    break;
                }
            }
        }
        if !alive(holder) {
            let log = tail(&dir.join("golf.log"), 15);
            let hold = fs::read_to_string(dir.join("hold.txt")).unwrap_or_default();
            return Err(format!("game ended before its bridge started. {hold}\n{log}"));
        }
        if t0.elapsed() > Duration::from_secs(60) {
            sys::kill(holder);
            return Err("bridge did not start in 60 s".into());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    // The holder writes the game pid into info.json; keep its view.
    if let Some(v) = read_info(home, &id) {
        info["pid"] = v["pid"].clone();
    }
    write_info(home, &id, &info);
    Ok((id, info))
}

/// Copies a .sve and the port's companion files (mod record, camera, lights, paths).
pub fn copy_save(src: &Path, dir: &Path) -> Result<(), String> {
    let name = src.file_name().ok_or("save path has no file name")?.to_string_lossy().to_string();
    let dst = dir.join(&name);
    if fs::canonicalize(src).ok() == fs::canonicalize(&dst).ok() {
        return Ok(());
    }
    fs::copy(src, &dst).map_err(|e| format!("copy save: {e}"))?;
    for suf in [".mods.toml", ".camera-tiles", ".course-lights", ".path-styles", ".living-club.json", ".clothing.txt", ".career.txt", ".shared.json"] {
        let c = PathBuf::from(format!("{}{suf}", src.display()));
        let d = PathBuf::from(format!("{}{suf}", dst.display()));
        if c.exists() {
            let _ = fs::copy(&c, &d);
        } else {
            let _ = fs::remove_file(&d);
        }
    }
    Ok(())
}

pub fn resolve_save(game: &Path, s: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(s);
    if p.exists() {
        return Ok(p);
    }
    let q = game.join("Saved Games").join(s);
    if q.exists() {
        return Ok(q);
    }
    let q = game.join("Saved Games").join(format!("{s}.sve"));
    if q.exists() {
        return Ok(q);
    }
    Err(format!("save {s} not found (a path, or a name in {}/Saved Games)", game.display()))
}

pub fn tail(path: &Path, n: usize) -> String {
    let s = fs::read(path).map(|b| String::from_utf8_lossy(&b).to_string()).unwrap_or_default();
    let lines: Vec<&str> = s.lines().collect();
    lines[lines.len().saturating_sub(n)..].join("\n")
}

/// Asks the game to quit, then ends its holder (and so the job) by PID.
pub fn stop(home: &Path, id: &str) -> Value {
    let Some(info) = read_info(home, id) else { return json!({"id": id, "error": "no such instance"}) };
    let pid = info["pid"].as_u64().unwrap_or(0) as u32;
    let holder = info["holder"].as_u64().unwrap_or(0) as u32;
    let port = info["port"].as_u64().unwrap_or(0) as u16;
    let mut how = "not running";
    if alive(pid) {
        how = "killed";
        if port != 0 {
            if let Ok(mut b) = Bridge::connect(port) {
                let _ = b.request_t("quit", json!({"code": 0}), Duration::from_secs(3));
                let t0 = Instant::now();
                while alive(pid) && t0.elapsed() < Duration::from_secs(4) {
                    std::thread::sleep(Duration::from_millis(100));
                }
                if !alive(pid) {
                    how = "quit";
                }
            }
        }
    }
    if alive(holder) {
        sys::kill(holder);
    }
    if alive(pid) {
        sys::kill(pid);
    }
    json!({"id": id, "stopped": how})
}

pub fn list(home: &Path) -> Value {
    let live = live_ids(home);
    let rows: Vec<Value> = all_ids(home)
        .iter()
        .filter_map(|id| read_info(home, id))
        .map(|v| {
            let id = v["id"].as_str().unwrap_or("").to_string();
            json!({"id": id, "running": live.contains(&id), "pid": v["pid"], "port": v["port"],
                   "exe": v["exe"], "dir": v["dir"]})
        })
        .collect();
    json!({"instances": rows})
}

/// `sgctl hold <id>`: runs in the background for the instance's lifetime.
pub fn hold(home: &Path, id: &str) -> i32 {
    let Some(mut info) = read_info(home, id) else { return 2 };
    let dir = PathBuf::from(info["dir"].as_str().unwrap_or(""));
    let exe = info["exe"].as_str().unwrap_or("").to_string();
    let game = info["game"].as_str().unwrap_or("").to_string();
    let mods = info["mods"].as_str().unwrap_or("").to_string();
    let minutes = info["minutes"].as_u64().unwrap_or(10);
    let log = dir.join("golf.log");
    let portfile = dir.join("bridge.port");
    let cmd = format!(
        "\"{exe}\" --headless --mute --log \"{}\" --game \"{game}\" --bridge 0 --bridge-portfile \"{}\" --mods \"{mods}\"",
        log.display(),
        portfile.display()
    );
    let user = dir.join("user");
    let env_defaults = [
        ("SIMGOLF_DIALOGS", "original"),
        ("SIMGOLF_PRO_SETUP", "original"),
        ("SIMGOLF_ART_DEFAULT", "original"),
    ];
    for (k, v) in env_defaults {
        if std::env::var_os(k).is_none() {
            std::env::set_var(k, v);
        }
    }
    std::env::set_var("SIMGOLF_OPTIONS_FILE", dir.join("options.ini"));
    std::env::set_var("SIMGOLF_HEADLESS", "1");
    std::env::set_var("SIMGOLF_MUTE", "1");
    std::env::set_var("SIMGOLF_USER_DIR", &user);
    std::env::remove_var("SIMGOLF_BRIDGE");
    std::env::remove_var("SIMGOLF_MIXWAV");
    let desktop = format!("SgctlGhost-{}-{id}", std::process::id());
    match sys::start_hidden(&desktop, &cmd, &game) {
        Err(e) => {
            let _ = fs::write(dir.join("hold.txt"), format!("cannot start: {e}"));
            1
        }
        Ok(g) => {
            info["pid"] = json!(g.pid);
            write_info(home, id, &info);
            let code = sys::wait_game(&g, minutes * 60_000);
            let note = match code {
                Some(c) => format!("game exited with code {c}"),
                None => format!("stopped after the {minutes}-minute limit"),
            };
            let _ = fs::write(dir.join("hold.txt"), note);
            code.map(|c| c as i32).unwrap_or(124)
        }
    }
}

#[cfg(windows)]
mod sys {
    use std::os::windows::process::CommandExt;
    use std::path::Path;
    use std::ptr::null;
    use windows_sys::Win32::Foundation::*;
    use windows_sys::Win32::System::JobObjects::*;
    use windows_sys::Win32::System::StationsAndDesktops::CreateDesktopW;
    use windows_sys::Win32::System::Threading::*;

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub struct Game {
        pub pid: u32,
        process: HANDLE,
        job: HANDLE,
    }

    pub fn alive(pid: u32) -> bool {
        if pid == 0 {
            return false;
        }
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return false;
            }
            let mut code = 0u32;
            let ok = GetExitCodeProcess(h, &mut code);
            CloseHandle(h);
            ok != 0 && code == STILL_ACTIVE as u32
        }
    }

    /// Ends one process tree by PID (never by image name).
    pub fn kill(pid: u32) {
        let _ = std::process::Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .creation_flags(0x0800_0000)
            .output();
    }

    pub fn spawn_detached(exe: &Path, args: &[String], env: &[(String, String)], cwd: &Path) -> Result<u32, String> {
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        const CREATE_BREAKAWAY_FROM_JOB: u32 = 0x0100_0000;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let mk = |flags: u32| {
            let mut c = std::process::Command::new(exe);
            c.args(args).current_dir(cwd).creation_flags(flags);
            c.stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
            for (k, v) in env {
                c.env(k, v);
            }
            c
        };
        // Rust passes every inheritable handle to the child. Our stdout may be a
        // shell pipe, and a holder keeping it open makes `sgctl launch | tail` hang.
        unsafe {
            use windows_sys::Win32::Foundation::{SetHandleInformation, HANDLE_FLAG_INHERIT};
            use windows_sys::Win32::System::Console::{GetStdHandle, STD_ERROR_HANDLE, STD_INPUT_HANDLE, STD_OUTPUT_HANDLE};
            for h in [STD_INPUT_HANDLE, STD_OUTPUT_HANDLE, STD_ERROR_HANDLE] {
                let x = GetStdHandle(h);
                if !x.is_null() {
                    SetHandleInformation(x, HANDLE_FLAG_INHERIT, 0);
                }
            }
        }
        let base = DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW;
        // Leave the caller's job (a chat's shell kills its job when a command ends) when allowed.
        match mk(base | CREATE_BREAKAWAY_FROM_JOB).spawn() {
            Ok(ch) => Ok(ch.id()),
            Err(_) => mk(base).spawn().map(|ch| ch.id()).map_err(|e| format!("cannot start the holder: {e}")),
        }
    }

    pub fn start_hidden(desktop: &str, cmdline: &str, cwd: &str) -> Result<Game, String> {
        unsafe {
            let dname = wide(desktop);
            let desk = CreateDesktopW(dname.as_ptr(), null(), null(), 0, 0x1000_0000, null());
            if desk.is_null() {
                return Err(format!("no hidden desktop (error {})", GetLastError()));
            }
            let job = CreateJobObjectW(null(), null());
            if job.is_null() {
                return Err("CreateJobObject failed".into());
            }
            let mut li: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            li.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &li as *const _ as *const _,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            let mut lpdesk = wide(&format!("WinSta0\\{desktop}"));
            let mut si: STARTUPINFOW = std::mem::zeroed();
            si.cb = std::mem::size_of::<STARTUPINFOW>() as u32;
            si.lpDesktop = lpdesk.as_mut_ptr();
            let mut pi: PROCESS_INFORMATION = std::mem::zeroed();
            let mut cmd = wide(cmdline);
            let wcwd = wide(cwd);
            let ok = CreateProcessW(
                null(),
                cmd.as_mut_ptr(),
                null(),
                null(),
                0,
                CREATE_SUSPENDED | BELOW_NORMAL_PRIORITY_CLASS,
                null(),
                wcwd.as_ptr(),
                &si,
                &mut pi,
            );
            if ok == 0 {
                return Err(format!("CreateProcess failed (error {})", GetLastError()));
            }
            AssignProcessToJobObject(job, pi.hProcess);
            ResumeThread(pi.hThread);
            CloseHandle(pi.hThread);
            Ok(Game { pid: pi.dwProcessId, process: pi.hProcess, job })
        }
    }

    /// The game's exit code, or None after the time limit (the job is ended).
    pub fn wait_game(g: &Game, ms: u64) -> Option<u32> {
        unsafe {
            let w = WaitForSingleObject(g.process, ms.min(u32::MAX as u64 - 1) as u32);
            if w == WAIT_OBJECT_0 {
                let mut code = 0u32;
                GetExitCodeProcess(g.process, &mut code);
                return Some(code);
            }
            TerminateJobObject(g.job, 124);
            None
        }
    }
}

#[cfg(not(windows))]
mod sys {
    use std::path::Path;
    pub struct Game {
        pub pid: u32,
    }
    pub fn alive(_: u32) -> bool {
        false
    }
    pub fn kill(_: u32) {}
    pub fn spawn_detached(_: &Path, _: &[String], _: &[(String, String)], _: &Path) -> Result<u32, String> {
        Err("Windows only".into())
    }
    pub fn start_hidden(_: &str, _: &str, _: &str) -> Result<Game, String> {
        Err("Windows only".into())
    }
    pub fn wait_game(_: &Game, _: u64) -> Option<u32> {
        None
    }
}
