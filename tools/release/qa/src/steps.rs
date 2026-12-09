//! The release checks, in the order docs/RELEASING.md lists them.
//!
//! Phase 0  build (native build, sgctl)            parallel
//! Phase 1  unit tests and static checks            parallel (4 at a time)
//! Phase 2  package, sha256, setup.sh, updates.json serial
//! Phase 3  game scenarios on sgctl's hidden desktop serial, one game at a time

use crate::imgdiff;
use crate::{run_cmd, Ctx, Run, Status, StepDef, StepOut};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

const GEN_ENV: &str = ". tools/env.sh";

pub fn all() -> Vec<StepDef> {
    macro_rules! s {
        ($id:expr, $title:expr, $phase:expr, $req:expr, $known:expr, $timeout:expr, $f:expr) => {
            StepDef { id: $id, title: $title, phase: $phase, required: $req, known: $known, timeout_s: $timeout, run: $f }
        };
    }
    vec![
        s!("build", "Native build (gen_patches + cmake build/release)", 0, true, None, 1500, build),
        s!("sgctl-build", "Build sgctl and the QA tool's partner binaries", 0, true, None, 900, sgctl_build),
        s!("cargo-sgctl", "cargo test: sgctl", 1, true, None, 600, |c| cargo_test(c, "cargo-sgctl", "tools/sgctl")),
        s!("cargo-genpatch", "cargo test: genpatch", 1, true, None, 600, |c| cargo_test(c, "cargo-genpatch", "tools/genpatch")),
        s!("cargo-qa", "cargo test: this QA tool", 1, true, None, 600, |c| cargo_test(c, "cargo-qa", "tools/release/qa")),
        s!("purchase-guard", "port/tests/course_purchase_guard.sh", 1, true, None, 300, |c| shell_test(c, "purchase-guard", "port/tests/course_purchase_guard.sh")),
        s!("clothing-rgb", "port/tests/clothing_rgb.sh", 1, true, None, 300, |c| shell_test(c, "clothing-rgb", "port/tests/clothing_rgb.sh")),
        s!("fast-scan", "fast_scan equivalence (fast_scan.h vs the original loops)", 1, true, None, 300, fast_scan),
        s!("t-mods", "mods_tests", 1, true, None, 120, |c| native(c, "t-mods", "mods_tests", &[])),
        s!("t-modconfig", "modconfig_tests catalog", 1, true, None, 120, |c| native(c, "t-modconfig", "modconfig_tests", &["catalog"])),
        s!("t-data", "data_tests", 1, true, None, 120, |c| native(c, "t-data", "data_tests", &[])),
        s!("t-living", "living_tests (content + continuity)", 1, true, None, 300, |c| native(c, "t-living", "living_tests", &["data/living_club.json", "build/tmp"])),
        s!("t-modmgr", "modmgr_tests", 1, true, None, 120, |c| native(c, "t-modmgr", "modmgr_tests", &[])),
        s!("t-ui", "ui_tests", 1, true, None, 120, |c| native(c, "t-ui", "ui_tests", &[])),
        s!("t-ui-rounded", "ui_rounded_image_tests", 1, true, None, 120, |c| native(c, "t-ui-rounded", "ui_rounded_image_tests", &[])),
        s!("t-ui-text", "ui_text_tests", 1, true, None, 300, |c| native(c, "t-ui-text", "ui_text_tests", &["data/fonts/plus-jakarta-sans"])),
        s!("t-place-drag", "place_drag_tests", 1, true, None, 300, |c| native(c, "t-place-drag", "place_drag_tests", &[])),
        s!("t-roster", "roster_tests", 1, true, None, 300, |c| native(c, "t-roster", "roster_tests", &[])),
        s!("t-environment", "environment_tests", 1, true, None, 300, |c| native(c, "t-environment", "environment_tests", &[])),
        s!("t-modrepo", "modrepo_tests (shipped mod zips match mods/index.json)", 1, true, None, 300, modrepo),
        s!("t-sgcourse", "sgcourse_tests", 1, true, None, 300, |c| native(c, "t-sgcourse", "sgcourse_tests", &[])),
        s!("controller-map", "port/tests/controller_map.sh", 1, true, None, 300, |c| shell_test(c, "controller-map", "port/tests/controller_map.sh")),
        s!("career-unit", "port/tests/career.sh", 1, true, None, 300, |c| shell_test(c, "career-unit", "port/tests/career.sh")),
        s!("package", "Package the Windows zip (tools/release/package.sh)", 2, true, None, 900, package),
        s!("package-check", "Zip checks: sha256, setup.sh LF, updates.json, no game files", 2, true, None, 300, package_check),
        s!("arrival-slots", "sgctl script: port/tests/sgctl/arrival_slots.sg", 3, true, None, 240, arrival_slots),
        s!("tournament", "sgctl script: port/tests/sgctl/tournament.sg (when present)", 3, true, None, 560, tournament),
        s!("career", "sgctl script: port/tests/sgctl/career.sg", 3, true, None, 420, career),
        s!("controller", "sgctl script: port/tests/sgctl/controller.sg", 3, true, None, 240, controller),
        s!("modbrowser", "sgctl script: port/tests/sgctl/modbrowser.sg", 3, true, None, 300, modbrowser),
        s!("course-share", "port/tests/course_share_live.sh (export, import, open, play)", 3, true, None, 540, course_share),
        s!("newgame-50", "New course ready_ms, sandbox 50x50", 3, true, None, 300, |c| newgame(c, "newgame-50", "50x50", None)),
        s!("newgame-158", "New course ready_ms, sandbox 158x158", 3, true, None, 420, |c| newgame(c, "newgame-158", "158x158", Some("10"))),
        s!("soak", "sgctl soak, Showcase Resort v3, 3 game months", 3, true, None, 600, soak),
        s!("screenshots", "Hidden screenshots vs tests/qa/baseline", 3, true, None, 600, screenshots),
    ]
}

fn sv(v: &[&str]) -> Vec<String> {
    v.iter().map(|s| s.to_string()).collect()
}

fn bash(ctx: &Ctx, tag: &str, script: &str, timeout: u64, env: &[(String, String)]) -> Run {
    run_cmd(ctx, tag, &ctx.bash, &sv(&["-c", script]), &ctx.repo, env, timeout)
}

fn toolenv(ctx: &Ctx) -> Vec<(String, String)> {
    let mut v = vec![];
    for k in ["TOOLS_EXT", "SIMGOLF_LLVM"] {
        if let Ok(x) = std::env::var(k) {
            v.push((k.to_string(), x));
        }
    }
    v.push(("SIMGOLF_ROOT".into(), ctx.repo.to_string_lossy().replace('\\', "/")));
    v
}

fn finish(r: &Run, what: &str) -> StepOut {
    if r.timed_out {
        StepOut { status: Status::Timeout, note: format!("{what} timed out") }
    } else if r.ok() {
        StepOut::pass(format!("{what} ok"))
    } else {
        StepOut::fail(format!("{what} failed (exit {:?}): {}", r.code, r.tail(2)))
    }
}

// ---------------------------------------------------------------- phase 0

fn build(ctx: &Ctx) -> StepOut {
    let script = format!("set -e; {GEN_ENV}; tools/gen_patches.sh >/dev/null; cmake --build build/release 2>&1 | tail -n 4; test -f build/release/golf.exe");
    finish(&bash(ctx, "build", &script, 1500, &toolenv(ctx)), "native build")
}

fn sgctl_build(ctx: &Ctx) -> StepOut {
    let r = run_cmd(ctx, "sgctl-build", "cargo", &sv(&["build", "--release", "--manifest-path", "tools/sgctl/Cargo.toml"]), &ctx.repo, &[], 900);
    if !r.ok() {
        return finish(&r, "cargo build sgctl");
    }
    if ctx.sgctl.exists() { StepOut::pass(format!("sgctl built ({})", ctx.sgctl.display())) } else { StepOut::fail("sgctl.exe missing after build") }
}

// ---------------------------------------------------------------- phase 1

fn cargo_test(ctx: &Ctx, tag: &str, dir: &str) -> StepOut {
    let r = run_cmd(ctx, tag, "cargo", &sv(&["test", "--release", "--manifest-path", &format!("{dir}/Cargo.toml")]), &ctx.repo, &[], 600);
    if !r.ok() {
        return finish(&r, "cargo test");
    }
    let log = std::fs::read_to_string(&r.log).unwrap_or_default();
    let (mut p, mut f) = (0u32, 0u32);
    for l in log.lines().filter(|l| l.starts_with("test result:")) {
        let num = |key: &str| l.split(key).next().and_then(|s| s.trim_end().rsplit(' ').next()).and_then(|n| n.parse::<u32>().ok()).unwrap_or(0);
        p += num(" passed");
        f += num(" failed");
    }
    if f > 0 { StepOut::fail(format!("{f} tests failed")) } else { StepOut::pass(format!("{p} tests passed")) }
}

fn shell_test(ctx: &Ctx, tag: &str, script: &str) -> StepOut {
    let r = run_cmd(ctx, tag, &ctx.bash, &sv(&[script]), &ctx.repo, &toolenv(ctx), 300);
    if r.ok() {
        StepOut::pass(r.tail(1))
    } else {
        finish(&r, "script")
    }
}

fn fast_scan(ctx: &Ctx) -> StepOut {
    let script = "set -e; . tools/env.sh; CC=${CC:-$TOOLS_EXT/llvm/bin/clang}; command -v \"$CC\" >/dev/null 2>&1 || CC=gcc; mkdir -p build/tmp; \
        \"$CC\" -std=c11 -O2 -Iport/src -D_CRT_SECURE_NO_WARNINGS port/tests/fast_scan_equiv.c -o build/tmp/fast_scan_equiv.exe; build/tmp/fast_scan_equiv.exe";
    let r = bash(ctx, "fast-scan", script, 300, &toolenv(ctx));
    if r.ok() { StepOut::pass(r.tail(1)) } else { finish(&r, "fast_scan_equiv") }
}

fn native(ctx: &Ctx, tag: &str, exe: &str, args: &[&str]) -> StepOut {
    let p = ctx.repo.join("build/release").join(format!("{exe}.exe"));
    if !p.exists() {
        return StepOut::fail(format!("{} missing: the build step did not produce it", p.display()));
    }
    let _ = std::fs::create_dir_all(ctx.repo.join("build/tmp")); // ui_tests writes build/tmp/ui_test.png
    let r = run_cmd(ctx, tag, &p.to_string_lossy(), &sv(args), &ctx.repo, &[], 300);
    if r.ok() { StepOut::pass(r.tail(1)) } else { finish(&r, exe) }
}

// ---------------------------------------------------------------- phase 2

fn zip_path(ctx: &Ctx) -> PathBuf {
    ctx.repo.join(format!("dist/release/SimGolf-Remastered-v{}-windows.zip", ctx.version))
}

fn package(ctx: &Ctx) -> StepOut {
    let script = format!("set -e; {GEN_ENV}; bash tools/release/package.sh {}", ctx.version);
    let r = bash(ctx, "package", &script, 900, &toolenv(ctx));
    if !r.ok() {
        return finish(&r, "package.sh");
    }
    let mb = std::fs::metadata(zip_path(ctx)).map(|m| m.len() as f64 / 1048576.0).unwrap_or(0.0);
    StepOut::pass(format!("zip built, {mb:.0} MB"))
}

fn tar(ctx: &Ctx, tag: &str, args: &[&str]) -> (Run, Vec<u8>) {
    let r = run_cmd(ctx, tag, "C:/Windows/System32/tar.exe", &sv(args), &ctx.repo, &[], 240);
    let b = std::fs::read(&r.log).unwrap_or_default();
    (r, b)
}

fn package_check(ctx: &Ctx) -> StepOut {
    let zip = zip_path(ctx);
    let zs = zip.to_string_lossy().to_string();
    let Ok(meta) = std::fs::metadata(&zip) else { return StepOut::fail(format!("{} missing", zip.display())) };
    let mut bad: Vec<String> = vec![];
    if meta.len() >= 2_147_483_648 {
        bad.push("zip is 2 GiB or more (GitHub asset limit)".into());
    }
    // sha256 file matches the zip
    let r = bash(ctx, "package-sha", &format!("cd dist/release && sha256sum -c 'SimGolf-Remastered-v{}-windows.zip.sha256'", ctx.version), 240, &[]);
    if !r.ok() {
        bad.push(format!("sha256 does not match: {}", r.tail(1)));
    }
    let sha_ok = r.ok();
    let root = format!("SimGolf-Remastered-v{}", ctx.version);
    // listing: required files present, no game files shipped
    let (lr, listing) = tar(ctx, "package-list", &["-tf", &zs]);
    let text = String::from_utf8_lossy(&listing).to_string();
    let files: Vec<&str> = text.lines().filter(|l| l.contains('/')).map(|l| l.trim()).collect();
    if !lr.ok() {
        bad.push("tar could not list the zip".into());
    }
    for must in ["setup.sh", "Setup.cmd", "setup.ps1", "app/golf.exe", "app/sgsetup.exe", "app/sgupdate.exe", "app/version.txt", "app/golf.ini.template", "app/ui/updates.json", "README.txt", "LICENSE.txt"] {
        let want = format!("{root}/{must}");
        if !files.iter().any(|f| *f == want) {
            bad.push(format!("missing {must}"));
        }
    }
    for f in &files {
        let l = f.to_lowercase();
        if l.ends_with("/golf.bin") || l.ends_with("/jgld.bin") || l.contains("/app/image/") || l.ends_with(".sve") {
            bad.push(format!("game file in the zip: {f}"));
            break;
        }
    }
    // setup.sh must have LF line endings
    let (_, sh) = tar(ctx, "package-setup-sh", &["-xOf", &zs, &format!("{root}/setup.sh")]);
    let sh_body = sh;
    let body = strip_log_header(&sh_body);
    if body.is_empty() {
        bad.push("setup.sh could not be read from the zip".into());
    } else if body.contains(&b'\r') {
        bad.push("setup.sh has CR characters (CRLF); bash on Linux rejects it".into());
    }
    let crlf_ok = !body.is_empty() && !body.contains(&b'\r');
    // updates.json: parses, newest release is this version, same as the public changelog
    let (_, uj) = tar(ctx, "package-updates", &["-xOf", &zs, &format!("{root}/app/ui/updates.json")]);
    let want_ver = ctx.version.split('-').next().unwrap_or("").to_string();
    let mut uj_note = String::new();
    match serde_json::from_slice::<Value>(strip_log_header(&uj)) {
        Ok(v) => {
            let top = v["releases"][0]["version"].as_str().unwrap_or("").to_string();
            uj_note = format!("ui/updates.json newest {top}");
            if v["format"] != json!(1) {
                bad.push("updates.json format is not 1".into());
            }
            if top != want_ver {
                bad.push(format!("ui/updates.json newest release is {top}, this is {want_ver}"));
            }
            // the zip's copy must be the one package.sh just regenerated from the changelog
            let repo_copy = std::fs::read(ctx.repo.join("data/updates.json")).unwrap_or_default();
            let norm = |b: &[u8]| b.iter().copied().filter(|c| *c != b'\r').collect::<Vec<u8>>();
            if norm(&repo_copy) != norm(strip_log_header(&uj)) {
                bad.push("app/ui/updates.json in the zip differs from data/updates.json".into());
            }
            let st = std::process::Command::new("git").args(["diff", "--quiet", "--", "data/updates.json"]).current_dir(&ctx.repo).status();
            if st.map(|s| !s.success()).unwrap_or(false) {
                bad.push("package.sh changed data/updates.json: commit the regenerated file".into());
            }
            let cl = std::fs::read_to_string(ctx.repo.join("tools/release/public/CHANGELOG.md")).unwrap_or_default();
            let cl_top = cl.lines().find_map(|l| l.strip_prefix("## ")).map(|l| l.trim_start_matches('v').split_whitespace().next().unwrap_or("").to_string()).unwrap_or_default();
            if cl_top != want_ver {
                bad.push(format!("tools/release/public/CHANGELOG.md newest heading is {cl_top}, this is {want_ver}"));
            }
        }
        Err(e) => bad.push(format!("updates.json does not parse: {e}")),
    }
    // version.txt names this version
    let (_, vt) = tar(ctx, "package-version", &["-xOf", &zs, &format!("{root}/app/version.txt")]);
    if !String::from_utf8_lossy(strip_log_header(&vt)).contains(&want_ver) {
        bad.push("app/version.txt does not name this version".into());
    }
    if bad.is_empty() {
        StepOut::pass(format!("{} files, {:.0} MB, sha256 {}, setup.sh LF {}, {uj_note}", files.len(), meta.len() as f64 / 1048576.0, if sha_ok { "ok" } else { "BAD" }, if crlf_ok { "ok" } else { "BAD" }))
    } else {
        StepOut::fail(bad.join("; "))
    }
}

/// run_cmd writes a "$ cmd" header line and a blank line first; drop it.
fn strip_log_header(b: &[u8]) -> &[u8] {
    match b.windows(2).position(|w| w == b"\n\n") {
        Some(i) if b.starts_with(b"$ ") => &b[i + 2..],
        _ => b,
    }
}

// ---------------------------------------------------------------- phase 3: game

/// The exe the game steps drive: --exe, else the packaged app (what players get), else build/release.
fn app_exe(ctx: &Ctx) -> Result<PathBuf, String> {
    if let Some(e) = &ctx.exe {
        return Ok(e.clone());
    }
    let app = ctx.repo.join(format!("dist/release/stage/SimGolf-Remastered-v{}/app", ctx.version));
    let rel = ctx.repo.join("build/release");
    let (dir, from_stage) = if app.join("golf.exe").exists() { (app, true) } else { (rel.clone(), false) };
    if from_stage {
        // The zip has no game files (Setup builds image/ from the player's disc): borrow build/release/image.
        if !dir.join("image").exists() {
            copy_dir(&rel.join("image"), &dir.join("image")).map_err(|e| format!("image/ for the packaged app: {e}"))?;
        }
        if !dir.join("golf.ini").exists() {
            std::fs::copy(dir.join("golf.ini.template"), dir.join("golf.ini")).map_err(|e| e.to_string())?;
        }
    }
    let exe = dir.join("golf.exe");
    if !exe.exists() {
        return Err(format!("{} missing: run the build step", exe.display()));
    }
    if !dir.join("image").exists() {
        return Err(format!("{}/image missing: the exe needs the game's image/ folder next to it", dir.display()));
    }
    Ok(exe)
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for e in std::fs::read_dir(from)? {
        let e = e?;
        let t = to.join(e.file_name());
        if e.file_type()?.is_dir() {
            copy_dir(&e.path(), &t)?;
        } else {
            std::fs::copy(e.path(), t)?;
        }
    }
    Ok(())
}

fn fwd(p: &Path) -> String {
    p.to_string_lossy().replace('\\', "/").trim_start_matches("//?/").to_string()
}

struct Sg<'a> {
    ctx: &'a Ctx,
    exe: PathBuf,
    game: PathBuf,
}

impl<'a> Sg<'a> {
    fn new(ctx: &'a Ctx) -> Result<Sg<'a>, String> {
        let exe = app_exe(ctx)?;
        if !ctx.sgctl.exists() {
            return Err(format!("{} missing: run the sgctl-build step", ctx.sgctl.display()));
        }
        let game = ctx.game.clone().ok_or("no original game folder: pass --game DIR or set QA_GAME (the folder with the original game's files)")?;
        Ok(Sg { ctx, exe, game })
    }
    fn env(&self) -> Vec<(String, String)> {
        vec![
            ("SGCTL_HOME".into(), fwd(&self.ctx.out.join("sgctl"))),
            ("SGCTL_REPO".into(), fwd(&self.ctx.repo)),
            ("SGCTL_GAME".into(), fwd(&self.game)),
        ]
    }
    fn run(&self, tag: &str, args: &[String], timeout: u64) -> Run {
        run_cmd(self.ctx, tag, &self.ctx.sgctl.to_string_lossy(), args, &self.ctx.repo, &self.env(), timeout)
    }
    fn launch_args(&self, extra: &[&str]) -> Vec<String> {
        let mut a = sv(&["--json", "launch"]);
        a.push(format!("exe={}", fwd(&self.exe)));
        a.push(format!("game={}", fwd(&self.game)));
        a.extend(extra.iter().map(|s| s.to_string()));
        a
    }
    fn stop(&self, tag: &str) {
        let _ = self.run(tag, &sv(&["stop", "all"]), 60);
    }
}

fn arrival_slots(ctx: &Ctx) -> StepOut {
    let sg = match Sg::new(ctx) { Ok(s) => s, Err(e) => return StepOut::fail(e) };
    let save = &match plain_save_as(ctx, Some("Showcase Resort.sve")) { Ok(s) => s, Err(e) => return StepOut::fail(e) };
    let mut a = sv(&["run", "port/tests/sgctl/arrival_slots.sg"]);
    a.push(format!("exe={}", fwd(&sg.exe)));
    a.push(format!("game={}", fwd(&sg.game)));
    a.push(format!("save={}", fwd(save)));
    a.push("fix=1".into());
    let r = sg.run("arrival-slots", &a, 240);
    sg.stop("arrival-slots-stop");
    if !r.ok() {
        return finish(&r, "arrival_slots.sg");
    }
    // The newest instance folder holds the game's log: no overwrite, and the skip was logged.
    let newest = std::fs::read_dir(ctx.out.join("sgctl")).ok().and_then(|d| {
        d.filter_map(|e| e.ok()).filter(|e| e.path().join("golf.log").exists()).max_by_key(|e| e.metadata().and_then(|m| m.modified()).ok())
    });
    let log = newest.map(|e| std::fs::read_to_string(e.path().join("golf.log")).unwrap_or_default()).unwrap_or_default();
    let over = log.lines().filter(|l| l.contains("arrival: OVERWRITE")).count();
    let skipped = log.lines().filter(|l| l.contains("arrival: skipped")).count();
    if over > 0 {
        StepOut::fail(format!("{over} arrivals overwrote a golfer still on the course"))
    } else if skipped == 0 {
        StepOut::fail("no \"arrival: skipped\" line in the game log: the fix did not run")
    } else {
        StepOut::pass(format!("{skipped} arrivals skipped slots in use, 0 overwrites"))
    }
}

fn tournament(ctx: &Ctx) -> StepOut {
    let script = ctx.repo.join("port/tests/sgctl/tournament.sg");
    if !script.exists() {
        return StepOut::skip("port/tests/sgctl/tournament.sg is not on this branch");
    }
    let sg = match Sg::new(ctx) { Ok(s) => s, Err(e) => return StepOut::fail(e) };
    let save = &match plain_save(ctx) { Ok(s) => s, Err(e) => return StepOut::fail(e) };
    let mut a = sv(&["run", "port/tests/sgctl/tournament.sg"]);
    a.push(format!("exe={}", fwd(&sg.exe)));
    a.push(format!("game={}", fwd(&sg.game)));
    a.push(format!("save={}", fwd(save)));
    let r = sg.run("tournament", &a, 560);
    sg.stop("tournament-stop");
    finish(&r, "tournament.sg")
}

fn first_json(text: &str) -> Option<Value> {
    let i = text.find('{')?;
    let mut de = serde_json::Deserializer::from_str(&text[i..]).into_iter::<Value>();
    de.next()?.ok()
}

fn newgame(ctx: &Ctx, tag: &str, label: &str, scale: Option<&str>) -> StepOut {
    let sg = match Sg::new(ctx) { Ok(s) => s, Err(e) => return StepOut::fail(e) };
    let mut runs: Vec<f64> = vec![];
    let mut fails: Vec<String> = vec![];
    for i in 0..ctx.runs {
        let mut extra = vec!["minutes=5".to_string()];
        if let Some(s) = scale {
            extra.push(format!("env=SIMGOLF_MAP_SCALE={s}"));
        }
        let ex: Vec<&str> = extra.iter().map(|s| s.as_str()).collect();
        let l = sg.run(&format!("{tag}-launch{i}"), &sg.launch_args(&ex), 90);
        if !l.ok() {
            fails.push(format!("launch: {}", l.tail(1)));
            sg.stop(&format!("{tag}-stop{i}"));
            continue;
        }
        // The title menu is not clickable while the game still shows its loading screen: wait, and retry.
        let _ = sg.run(&format!("{tag}-wait{i}"), &sv(&["sleep", "8000"]), 30);
        let mut n = sg.run(&format!("{tag}-run{i}"), &sv(&["--json", "newgame", "sandbox"]), 150);
        for retry in 0..3 {
            if n.ok() || !n.tail(3).contains("not on the title menu") {
                break;
            }
            let _ = sg.run(&format!("{tag}-wait{i}-{retry}"), &sv(&["sleep", "5000"]), 30);
            n = sg.run(&format!("{tag}-run{i}-{retry}"), &sv(&["--json", "newgame", "sandbox"]), 150);
        }
        let ready = std::fs::read_to_string(&n.log).ok().and_then(|t| first_json(&t)).and_then(|v| v["ready_ms"].as_f64());
        sg.stop(&format!("{tag}-stop{i}"));
        match (n.ok(), ready) {
            (true, Some(ms)) => runs.push(ms),
            _ => fails.push(format!("newgame: {}", n.tail(1))),
        }
    }
    // keep results of every size in one file for the report
    let path = ctx.out.join("newgame.json");
    let mut all: Value = std::fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(json!({}));
    let min = runs.iter().cloned().fold(f64::MAX, f64::min);
    all[label] = json!({"runs_ms": runs, "min_ms": if runs.is_empty() { Value::Null } else { json!(min) }, "map_scale": scale.unwrap_or("1")});
    let _ = std::fs::write(&path, serde_json::to_string_pretty(&all).unwrap());
    if runs.is_empty() {
        return StepOut::fail(format!("no run finished: {}", fails.join("; ")));
    }
    if !fails.is_empty() {
        return StepOut::fail(format!("{} of {} runs failed: {}", fails.len(), ctx.runs, fails.join("; ")));
    }
    StepOut::pass(format!("{label} ready_ms {} (min {:.0})", runs.iter().map(|r| format!("{r:.0}")).collect::<Vec<_>>().join(", "), min))
}

fn soak(ctx: &Ctx) -> StepOut {
    let sg = match Sg::new(ctx) { Ok(s) => s, Err(e) => return StepOut::fail(e) };
    let mut a = sv(&["soak"]);
    a.push(format!("months={}", ctx.soak_months));
    a.push("max_minutes=9".into());
    a.push("min_golfers=5".into());
    a.push(format!("exe={}", fwd(&sg.exe)));
    a.push(format!("game={}", fwd(&sg.game)));
    a.push(format!("out={}", fwd(&ctx.out.join("soak.json"))));
    let note_save = match &plain_save(ctx).ok() {
        Some(s) => {
            a.push(format!("save={}", fwd(s)));
            "Showcase Resort v3"
        }
        None => {
            a.push("newgame=sandbox".into());
            "sandbox (no save found)"
        }
    };
    let r = sg.run("soak", &a, 600);
    sg.stop("soak-stop");
    let rep: Option<Value> = std::fs::read_to_string(ctx.out.join("soak.json")).ok().and_then(|t| serde_json::from_str(&t).ok());
    let detail = rep
        .as_ref()
        .map(|v| format!("{} months in {}s, peak commit {} MB, growth {} MB/month, median {} ticks/s", v["months"], v["wall_s"], v["peak_commit_mb"], v["commit_growth_mb_per_month"], v["ticks_per_s"]["median"]))
        .unwrap_or_default();
    if r.ok() {
        StepOut::pass(format!("{note_save}: {detail}"))
    } else {
        let why = rep.as_ref().map(|v| v["failures"].to_string()).unwrap_or_else(|| r.tail(2));
        let mut o = finish(&r, "soak");
        o.note = format!("{} {why}", o.note);
        o
    }
}

// ---------------------------------------------------------------- screenshots

/// Rectangles (x0, y0, x1, y1 as fractions of the frame) left out of the comparison: the popup message card
/// that fades in at the top right on some runs, and the update toast over the Frosted start menu.
type Mask = &'static [(f64, f64, f64, f64)];
const CARD: Mask = &[(0.54, 0.05, 1.0, 0.25)];
const CARD_ORIGINAL: Mask = &[(0.25, 0.0, 1.0, 0.28), (0.6, 0.58, 1.0, 0.85)]; // message card and the hover hint
const TOAST: Mask = &[(0.25, 0.20, 0.75, 0.28)];

/// The fixed screenshots: (name, what, changed-pixel limit in percent, ignored areas, scene).
pub const SHOTS: &[(&str, &str, f64, Mask, &str)] = &[
    ("title_frosted", "Frosted main screen (start menu)", 2.0, TOAST, "title_frosted"),
    ("title_original", "Original main screen (start menu)", 2.0, &[], "title_original"),
    ("course_frosted", "Frosted course screen with the HUD", 5.0, CARD, "course_frosted"),
    ("course_original", "Original course screen with the HUD", 5.0, CARD_ORIGINAL, "course_original"),
    ("profile", "Golfer profile page", 2.0, &[], "course_frosted"),
    ("closeup", "Course close-up", 5.0, CARD, "course_frosted"),
    ("worldmap", "World map", 2.0, &[], "course_frosted"),
];

/// Scenes: sgctl scripts under tests/qa/scenes; each writes the shots it owns to ${out}.
const SCENES: &[&str] = &["title_frosted", "title_original", "course_original", "course_frosted"];

fn screenshots(ctx: &Ctx) -> StepOut {
    let sg = match Sg::new(ctx) { Ok(s) => s, Err(e) => return StepOut::fail(e) };
    let save = &match plain_save(ctx) { Ok(s) => s, Err(e) => return StepOut::fail(e) };
    let shots_dir = ctx.out.join("shots");
    let _ = std::fs::remove_dir_all(&shots_dir);
    let _ = std::fs::create_dir_all(shots_dir.join("raw"));
    let mut problems: Vec<String> = vec![];
    for scene in SCENES {
        // A scene is tried up to three times: on a loaded PC a game start now and then misses its clock.
        let mut last = String::new();
        for attempt in 0..3 {
            let mut a = sv(&["run", &format!("tests/qa/scenes/{scene}.sg")]);
            a.push(format!("exe={}", fwd(&sg.exe)));
            a.push(format!("game={}", fwd(&sg.game)));
            a.push(format!("save={}", fwd(save)));
            a.push(format!("out={}", fwd(&shots_dir.join("raw"))));
            let r = sg.run(&format!("shots-{scene}-{attempt}"), &a, 200);
            sg.stop(&format!("shots-{scene}-stop{attempt}"));
            let all = SHOTS.iter().filter(|s| s.4 == *scene).all(|s| shots_dir.join("raw").join(format!("{}.png", s.0)).exists());
            if r.ok() && all {
                last.clear();
                break;
            }
            last = format!("scene {scene} (attempt {}): {}", attempt + 1, r.tail(1));
        }
        if !last.is_empty() {
            problems.push(last);
        }
    }
    let base_dir = ctx.repo.join("tests/qa/baseline");
    let mut rows: Vec<Value> = vec![];
    let (mut worst, mut ok_n) = (0f64, 0);
    for (name, what, tol, mask, _scene) in SHOTS {
        let raw = shots_dir.join("raw").join(format!("{name}.png"));
        let base = base_dir.join(format!("{name}.png"));
        let mut row = json!({"name": name, "what": what, "tolerance_pct": tol});
        let cur = match imgdiff::load(&raw) {
            Ok(mut i) => {
                if ctx.break_shot.as_deref() == Some(*name) {
                    imgdiff::paint_box(&mut i);
                }
                imgdiff::shrink(&i)
            }
            Err(e) => {
                row["status"] = json!("FAIL");
                row["note"] = json!(format!("no screenshot: {e}"));
                problems.push(format!("{name}: no screenshot"));
                rows.push(row);
                continue;
            }
        };
        let _ = imgdiff::save(&shots_dir.join(format!("{name}.cur.png")), &cur);
        if ctx.update_baseline {
            let _ = std::fs::create_dir_all(&base_dir);
            match imgdiff::save(&base, &cur) {
                Ok(_) => row["status"] = json!("UPDATED"),
                Err(e) => {
                    row["status"] = json!("FAIL");
                    row["note"] = json!(e);
                    problems.push(format!("{name}: {}", e));
                }
            }
            rows.push(row);
            continue;
        }
        let Ok(b) = imgdiff::load(&base) else {
            row["status"] = json!("FAIL");
            row["note"] = json!("no baseline in tests/qa/baseline: review the screenshot, then run with --update-baseline");
            problems.push(format!("{name}: no baseline"));
            rows.push(row);
            continue;
        };
        let (d, pic) = imgdiff::compare(&b, &imgdiff::masked(&b, &cur, mask));
        let _ = imgdiff::save(&shots_dir.join(format!("{name}.diff.png")), &pic);
        let pct = d.changed_frac * 100.0;
        worst = worst.max(pct);
        let pass = !d.size_mismatch && pct <= *tol && d.mean_de <= 2.0;
        row["status"] = json!(if pass { "PASS" } else { "FAIL" });
        row["changed_pct"] = json!((pct * 1000.0).round() / 1000.0);
        row["mean_de"] = json!((d.mean_de * 1000.0).round() / 1000.0);
        row["max_block_de"] = json!((d.max_block_de * 100.0).round() / 100.0);
        row["size_mismatch"] = json!(d.size_mismatch);
        if pass {
            ok_n += 1;
        } else {
            problems.push(format!("{name}: {:.2}% of pixels changed (limit {tol}%), mean dE {:.2}", pct, d.mean_de));
        }
        rows.push(row);
    }
    let _ = std::fs::write(ctx.out.join("shots.json"), serde_json::to_string_pretty(&rows).unwrap());
    if ctx.update_baseline && problems.is_empty() {
        return StepOut::pass(format!("baselines written to tests/qa/baseline ({} files)", rows.len()));
    }
    if problems.is_empty() {
        StepOut::pass(format!("{ok_n}/{} within tolerance, worst {:.3}% changed", SHOTS.len(), worst))
    } else {
        StepOut::fail(problems.join("; "))
    }
}

/// The Showcase save copied to a plain name under build/qa/<version>/save: sgctl scripts split
/// `save=${save}` on spaces and parentheses, and the original file name has both.
fn plain_save(ctx: &Ctx) -> Result<PathBuf, String> {
    plain_save_as(ctx, None)
}

/// `sibling`: a save in the same folder to use instead (arrival_slots.sg was written against the plain Showcase Resort.sve).
fn plain_save_as(ctx: &Ctx, sibling: Option<&str>) -> Result<PathBuf, String> {
    let v3 = ctx.save.as_ref().ok_or("no Showcase Resort save: pass --save FILE or set QA_SAVE")?;
    let alt = sibling.and_then(|s| v3.parent().map(|p| p.join(s))).filter(|p| p.exists());
    let src = alt.as_ref().unwrap_or(v3);
    let base = if alt.is_some() { "showcase_plain" } else { "showcase_v3" };
    let dir = ctx.out.join("save");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let stem = src.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let stem = stem.strip_suffix(".sve").unwrap_or(&stem).to_string();
    let parent = src.parent().ok_or("save has no folder")?;
    let mut found = false;
    for e in std::fs::read_dir(parent).map_err(|e| e.to_string())?.filter_map(|e| e.ok()) {
        let name = e.file_name().to_string_lossy().to_string();
        if let Some(rest) = name.strip_prefix(&stem) {
            if rest.starts_with('.') {
                std::fs::copy(e.path(), dir.join(format!("{base}{rest}"))).map_err(|e| e.to_string())?;
                found |= rest == ".sve";
            }
        }
    }
    if !found {
        return Err(format!("{} not found", src.display()));
    }
    Ok(dir.join(format!("{base}.sve")))
}

// ---------------------------------------------------------------- 0.1.45 steps

fn modrepo(ctx: &Ctx) -> StepOut {
    let p = ctx.repo.join("build/release/modrepo_tests.exe");
    if !p.exists() {
        return StepOut::fail(format!("{} missing: the build step did not produce it", p.display()));
    }
    let scratch = ctx.repo.join("build/tmp/modrepo");
    let _ = std::fs::create_dir_all(&scratch);
    let args = vec![fwd(&ctx.repo), fwd(&scratch)];
    let r = run_cmd(ctx, "t-modrepo", &p.to_string_lossy(), &args, &ctx.repo, &[], 300);
    if r.ok() { StepOut::pass(r.tail(1)) } else { finish(&r, "modrepo_tests") }
}

fn career(ctx: &Ctx) -> StepOut {
    let sg = match Sg::new(ctx) { Ok(s) => s, Err(e) => return StepOut::fail(e) };
    let save = &match plain_save(ctx) { Ok(s) => s, Err(e) => return StepOut::fail(e) };
    let mut a = sv(&["run", "port/tests/sgctl/career.sg"]);
    a.push(format!("exe={}", fwd(&sg.exe)));
    a.push(format!("game={}", fwd(&sg.game)));
    a.push(format!("save={}", fwd(save)));
    let r = sg.run("career", &a, 420);
    sg.stop("career-stop");
    finish(&r, "career.sg")
}

fn controller(ctx: &Ctx) -> StepOut {
    let sg = match Sg::new(ctx) { Ok(s) => s, Err(e) => return StepOut::fail(e) };
    let mut a = sv(&["run", "port/tests/sgctl/controller.sg"]);
    a.push(format!("exe={}", fwd(&sg.exe)));
    a.push(format!("game={}", fwd(&sg.game)));
    let r = sg.run("controller", &a, 240);
    sg.stop("controller-stop");
    finish(&r, "controller.sg")
}

fn modbrowser(ctx: &Ctx) -> StepOut {
    let sg = match Sg::new(ctx) { Ok(s) => s, Err(e) => return StepOut::fail(e) };
    let work = ctx.out.join("modbrowser");
    let _ = std::fs::remove_dir_all(&work);
    let setup = run_cmd(ctx, "modbrowser-setup", &ctx.bash, &sv(&["port/tests/sgctl/modbrowser_setup.sh", &fwd(&work)]), &ctx.repo, &[], 120);
    if !setup.ok() {
        return finish(&setup, "modbrowser_setup.sh");
    }
    let mut a = sv(&["run", "port/tests/sgctl/modbrowser.sg"]);
    a.push(format!("exe={}", fwd(&sg.exe)));
    a.push(format!("game={}", fwd(&sg.game)));
    a.push(format!("work={}", fwd(&work)));
    let r = sg.run("modbrowser", &a, 300);
    sg.stop("modbrowser-stop");
    finish(&r, "modbrowser.sg")
}

fn course_share(ctx: &Ctx) -> StepOut {
    let sg = match Sg::new(ctx) { Ok(s) => s, Err(e) => return StepOut::fail(e) };
    let save = &match plain_save(ctx) { Ok(s) => s, Err(e) => return StepOut::fail(e) };
    let pics = ctx.out.join("share_pics");
    let _ = std::fs::create_dir_all(&pics);
    let args = vec![
        "port/tests/course_share_live.sh".to_string(),
        fwd(&sg.exe),
        fwd(&sg.game),
        fwd(save),
        fwd(&ctx.sgctl),
        fwd(&pics),
    ];
    let r = run_cmd(ctx, "course-share", &ctx.bash, &args, &ctx.repo, &sg.env(), 540);
    sg.stop("course-share-stop");
    finish(&r, "course_share_live.sh")
}
