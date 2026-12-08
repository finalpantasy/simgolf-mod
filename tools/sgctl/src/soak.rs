// `sgctl soak`: a release soak test. Starts a hidden, muted game, loads a save
// (or starts a new course), runs it at turbo for N game months, samples memory
// and speed, and fails on a crash, a hang or a threshold breach.
use crate::args::Args;
use crate::cmds::{date_of, Ctx};
use crate::inst;
use serde_json::{json, Value};
use std::time::{Duration, Instant};

const TICKS_PER_MONTH: f64 = 1024.0;

struct Sample {
    wall: f64,
    ticks: i64,
    ws: f64,
    commit: f64,
    fps: f64,
    tps: f64,
    golfers: i64,
}

/// Least-squares slope of y over x (0 when fewer than two distinct x).
fn slope(pts: &[(f64, f64)]) -> f64 {
    let n = pts.len() as f64;
    if pts.len() < 2 {
        return 0.0;
    }
    let (sx, sy) = pts.iter().fold((0.0, 0.0), |a, p| (a.0 + p.0, a.1 + p.1));
    let (mx, my) = (sx / n, sy / n);
    let num: f64 = pts.iter().map(|p| (p.0 - mx) * (p.1 - my)).sum();
    let den: f64 = pts.iter().map(|p| (p.0 - mx) * (p.0 - mx)).sum();
    if den == 0.0 { 0.0 } else { num / den }
}

pub fn run(ctx: &mut Ctx, a: &Args) -> Result<Value, String> {
    let months = a.num("months").unwrap_or(6.0);
    let max_min = a.num("max_minutes").unwrap_or(10.0);
    let every = Duration::from_secs_f64(a.num("sample").unwrap_or(5.0));
    let stall = a.num("stall").unwrap_or(30.0);
    let max_ws = a.num("max_ws_mb").unwrap_or(3072.0);
    let max_commit = a.num("max_commit_mb").unwrap_or(3584.0);
    let max_growth = a.num("max_growth_mb_month").unwrap_or(48.0);
    let min_tps = a.num("min_tps").unwrap_or(5.0);
    let min_golfers = a.num("min_golfers").unwrap_or(0.0);
    let out_path = a.get("out").map(String::from);

    let mut la = a.clone();
    la.named.insert("minutes".into(), format!("{}", max_min as u64 + 3));
    if la.get("save").is_none() && la.get("newgame").is_none() {
        la.named.insert("newgame".into(), "sandbox".into());
    }
    let launched = match ctx.exec("launch", &la) {
        Ok(v) => v,
        Err(e) => {
            for id in ctx.launched.clone() {
                inst::stop(&ctx.home, &id);
            }
            return Err(format!("SOAK FAIL (launch): {e}"));
        }
    };
    let id = launched["id"].as_str().unwrap_or("").to_string();
    let dir = ctx.dir()?;
    let pid = inst::read_info(&ctx.home, &id).and_then(|v| v["pid"].as_u64()).unwrap_or(0) as u32;

    let mut samples: Vec<Sample> = vec![];
    let mut fails: Vec<String> = vec![];
    let t0 = Instant::now();
    let start_tick = ctx.b()?.peek_i(0x834170, "u32")?;
    let target = start_tick + (months * TICKS_PER_MONTH) as i64;
    let start_date = date_of(start_tick);
    let mut last_tick = start_tick;
    let mut last_move = Instant::now();
    let mut last_wall = 0.0;
    let mut dismissed = 0u32;
    let mut peak_ws: f64 = 0.0;
    let mut peak_commit: f64 = 0.0;
    let mut finished = false;

    let _ = ctx.b().and_then(|b| b.request("speed", json!({"turbo": 1})));
    let _ = ctx.b().and_then(|b| b.request("resume", json!({})));

    loop {
        std::thread::sleep(every);
        let wall = t0.elapsed().as_secs_f64();
        let perf = ctx.b().and_then(|b| b.request_t("perf", json!({}), Duration::from_secs(20)));
        let p = match perf {
            Ok(p) => p,
            Err(e) => {
                let gone = pid != 0 && !inst::alive(pid);
                let note = std::fs::read_to_string(dir.join("hold.txt")).unwrap_or_default();
                let tail = inst::tail(&dir.join("golf.log"), 6);
                fails.push(if gone {
                    format!("CRASH at {:.0} s: game process {pid} is gone ({}); {}", wall, note.trim(), tail.replace('\n', " | "))
                } else {
                    format!("HANG at {:.0} s: process alive but the bridge does not answer ({e})", wall)
                });
                break;
            }
        };
        
        let clock = ctx.b().and_then(|b| b.peek_i(0x834170, "u32")).unwrap_or(last_tick);
        let ws = p["working_set_mb"].as_f64().unwrap_or(0.0);
        let commit = p["pagefile_mb"].as_f64().unwrap_or(0.0);
        let golfers = ctx.read_symbol("golfers_on_course").ok().and_then(|v| v.as_i64()).unwrap_or(0);
        let dt = (wall - last_wall).max(0.001);
        let tps = (clock - last_tick).max(0) as f64 / dt;
        peak_ws = peak_ws.max(ws);
        peak_commit = peak_commit.max(commit);
        if clock != last_tick {
            last_tick = clock;
            last_move = Instant::now();
        }
        samples.push(Sample { wall, ticks: clock, ws, commit, fps: p["fps"].as_f64().unwrap_or(0.0), tps, golfers });
        last_wall = wall;

        if ws > max_ws {
            fails.push(format!("MEMORY: working set {ws:.0} MB over the {max_ws:.0} MB limit"));
            break;
        }
        if commit > max_commit {
            fails.push(format!("MEMORY: committed {commit:.0} MB over the {max_commit:.0} MB limit (4096 MB address space)"));
            break;
        }
        if clock >= target {
            finished = true;
            break;
        }
        if last_move.elapsed().as_secs_f64() > 4.0 {
            // A report or dialog stops the clock; dismiss it, then check for a real hang.
            let _ = ctx.b().and_then(|b| b.request("key", json!({"name": "Return"})));
            let _ = ctx.b().and_then(|b| b.request("key", json!({"name": "Escape"})));
            let _ = ctx.b().and_then(|b| b.request("resume", json!({})));
            dismissed += 1;
            if last_move.elapsed().as_secs_f64() > stall {
                fails.push(format!("HANG: game clock stuck at tick {clock} ({}) for {stall:.0} s (modal={})", date_of(clock), p["modal"]));
                break;
            }
        }
        if wall > max_min * 60.0 {
            break;
        }
    }
    let months_done = (last_tick - start_tick) as f64 / TICKS_PER_MONTH;
    // Warm-up: ignore the first 20% of samples for growth and speed.
    let skip = samples.len() / 5;
    let body = &samples[skip.min(samples.len())..];
    let growth = slope(&body.iter().map(|s| (s.ticks as f64 / TICKS_PER_MONTH, s.commit)).collect::<Vec<_>>());
    let ws_growth = slope(&body.iter().map(|s| (s.ticks as f64 / TICKS_PER_MONTH, s.ws)).collect::<Vec<_>>());
    let mut tps: Vec<f64> = body.iter().map(|s| s.tps).filter(|t| *t > 0.0).collect();
    tps.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let med_tps = tps.get(tps.len() / 2).copied().unwrap_or(0.0);
    let min_seen = tps.first().copied().unwrap_or(0.0);
    let max_golf = samples.iter().map(|s| s.golfers).max().unwrap_or(0);
    let mean_fps = if body.is_empty() { 0.0 } else { body.iter().map(|s| s.fps).sum::<f64>() / body.len() as f64 };

    if fails.is_empty() {
        if months_done >= 2.0 && growth > max_growth {
            fails.push(format!("LEAK: committed memory grows {growth:.1} MB per game month (limit {max_growth:.0})"));
        }
        if med_tps < min_tps && !body.is_empty() {
            fails.push(format!("SLOW: median {med_tps:.1} ticks/s (limit {min_tps:.0})"));
        }
        if (max_golf as f64) < min_golfers {
            fails.push(format!("LOAD: only {max_golf} golfers at most (needs {min_golfers:.0})"));
        }
        if !finished {
            fails.push(format!("INCOMPLETE: {months_done:.2} of {months} months in {max_min:.0} min"));
        }
    }
    let end_date = date_of(last_tick);
    let log_errors = inst::tail(&dir.join("golf.log"), 400).lines().filter(|l| l.to_lowercase().contains("error") || l.contains("assert")).count();
    let rows: Vec<Value> = samples.iter().map(|s| json!({"wall_s": (s.wall * 10.0).round() / 10.0, "tick": s.ticks, "ws_mb": s.ws, "commit_mb": s.commit, "fps": s.fps, "tps": (s.tps * 10.0).round() / 10.0, "golfers": s.golfers})).collect();
    let report = json!({
        "pass": fails.is_empty(), "failures": fails,
        "from": start_date, "to": end_date, "months": (months_done * 100.0).round() / 100.0,
        "wall_s": (t0.elapsed().as_secs_f64() * 10.0).round() / 10.0,
        "peak_working_set_mb": peak_ws, "peak_commit_mb": peak_commit,
        "commit_growth_mb_per_month": (growth * 10.0).round() / 10.0,
        "ws_growth_mb_per_month": (ws_growth * 10.0).round() / 10.0,
        "ticks_per_s": {"median": (med_tps * 10.0).round() / 10.0, "min": (min_seen * 10.0).round() / 10.0},
        "mean_fps": (mean_fps * 10.0).round() / 10.0,
        "max_golfers": max_golf, "dialogs_dismissed": dismissed, "log_error_lines": log_errors,
        "limits": {"max_ws_mb": max_ws, "max_commit_mb": max_commit, "max_growth_mb_month": max_growth, "min_tps": min_tps},
        "samples": rows,
    });
    if let Some(p) = out_path {
        let _ = std::fs::write(&p, serde_json::to_string_pretty(&report).unwrap_or_default());
    }
    let _ = ctx.exec("stop", &Args::from_tokens(&[id]));
    let mut report = report;
    if !a.flag("samples") {
        report.as_object_mut().map(|o| o.remove("samples"));
    }
    Ok(report)
}
