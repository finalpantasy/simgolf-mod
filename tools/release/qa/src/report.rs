//! report.html (self-contained), report.md, soak.svg and results.json.

use crate::Ctx;
use serde_json::{json, Value};
use std::fmt::Write as _;
use std::path::{Path, PathBuf};

fn read_json(p: &Path) -> Option<Value> {
    serde_json::from_str(&std::fs::read_to_string(p).ok()?).ok()
}

/// The newest build/qa/<version> folder other than `current` that holds a results.json.
pub fn newest_other(qa: &Path, current: &str) -> Option<PathBuf> {
    let mut best: Option<(std::time::SystemTime, PathBuf)> = None;
    for e in std::fs::read_dir(qa).ok()?.filter_map(|e| e.ok()) {
        let p = e.path();
        if e.file_name().to_string_lossy() == current || !p.join("results.json").exists() {
            continue;
        }
        let t = std::fs::metadata(p.join("results.json")).and_then(|m| m.modified()).ok()?;
        if best.as_ref().map(|(b, _)| t > *b).unwrap_or(true) {
            best = Some((t, p));
        }
    }
    best.map(|(_, p)| p)
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

fn b64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut o = String::with_capacity(data.len() * 4 / 3 + 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        o.push(T[(n >> 18) as usize & 63] as char);
        o.push(T[(n >> 12) as usize & 63] as char);
        o.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        o.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    o
}

fn img_tag(p: &Path, alt: &str) -> String {
    match std::fs::read(p) {
        Ok(d) => format!("<img alt=\"{}\" src=\"data:image/png;base64,{}\">", esc(alt), b64(&d)),
        Err(_) => format!("<div class=\"noimg\">{} missing</div>", esc(alt)),
    }
}

fn num(v: &Value, k: &str) -> f64 {
    v[k].as_f64().unwrap_or(0.0)
}

/// One panel of the soak chart: polylines over wall time with a left axis.
fn panel(title: &str, x0: f64, y0: f64, w: f64, h: f64, xs: &[f64], series: &[(&str, &str, Vec<f64>)], unit: &str) -> String {
    let xmax = xs.iter().cloned().fold(1.0, f64::max);
    let ymax_raw = series.iter().flat_map(|s| s.2.iter().cloned()).fold(1.0, f64::max);
    let step = nice_step(ymax_raw / 4.0);
    let ymax = (ymax_raw / step).ceil().max(1.0) * step;
    let mut o = String::new();
    let _ = write!(o, "<text x=\"{x0}\" y=\"{}\" class=\"t\">{}</text>", y0 - 10.0, esc(title));
    let mut g = 0.0;
    while g <= ymax + 1e-9 {
        let y = y0 + h - g / ymax * h;
        let _ = write!(o, "<line x1=\"{x0}\" y1=\"{y:.1}\" x2=\"{:.1}\" y2=\"{y:.1}\" class=\"g\"/><text x=\"{:.1}\" y=\"{:.1}\" class=\"a\" text-anchor=\"end\">{}</text>", x0 + w, x0 - 6.0, y + 4.0, fmt_num(g));
        g += step;
    }
    let mut t = 0.0;
    let tstep = nice_step(xmax / 6.0);
    while t <= xmax + 1e-9 {
        let x = x0 + t / xmax * w;
        let _ = write!(o, "<text x=\"{x:.1}\" y=\"{:.1}\" class=\"a\" text-anchor=\"middle\">{}s</text>", y0 + h + 16.0, fmt_num(t));
        t += tstep;
    }
    for (i, (name, color, ys)) in series.iter().enumerate() {
        let pts: Vec<String> = xs.iter().zip(ys).map(|(x, y)| format!("{:.1},{:.1}", x0 + x / xmax * w, y0 + h - y / ymax * h)).collect();
        let _ = write!(o, "<polyline fill=\"none\" stroke=\"{color}\" stroke-width=\"2\" points=\"{}\"/>", pts.join(" "));
        let lx = x0 + 8.0 + i as f64 * 150.0;
        let _ = write!(o, "<rect x=\"{lx}\" y=\"{:.1}\" width=\"12\" height=\"4\" fill=\"{color}\"/><text x=\"{:.1}\" y=\"{:.1}\" class=\"a\">{}</text>", y0 + 8.0, lx + 17.0, y0 + 13.0, esc(name));
    }
    let _ = write!(o, "<text x=\"{:.1}\" y=\"{:.1}\" class=\"a\" text-anchor=\"end\">{}</text>", x0 + w, y0 - 10.0, esc(unit));
    o
}

fn nice_step(raw: f64) -> f64 {
    let raw = raw.max(1e-9);
    let p = 10f64.powf(raw.log10().floor());
    for m in [1.0, 2.0, 5.0, 10.0] {
        if raw <= m * p {
            return m * p;
        }
    }
    10.0 * p
}

fn fmt_num(v: f64) -> String {
    if (v - v.round()).abs() < 1e-9 { format!("{}", v.round() as i64) } else { format!("{v:.1}") }
}

pub fn soak_svg(soak: &Value) -> Option<String> {
    let rows = soak["samples"].as_array()?;
    if rows.len() < 2 {
        return None;
    }
    let xs: Vec<f64> = rows.iter().map(|r| num(r, "wall_s")).collect();
    let col = |k: &str| rows.iter().map(|r| num(r, k)).collect::<Vec<f64>>();
    let a = panel("Memory", 60.0, 40.0, 780.0, 150.0, &xs, &[("working set", "#2f9e8f", col("ws_mb")), ("committed", "#c2410c", col("commit_mb"))], "MB");
    let b = panel("Speed and load", 60.0, 250.0, 780.0, 150.0, &xs, &[("ticks per second", "#4f46e5", col("tps")), ("golfers", "#a16207", col("golfers"))], "");
    Some(format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 880 430\" width=\"880\" height=\"430\" font-family=\"Segoe UI, Arial, sans-serif\">\
<style>.g{{stroke:#d8dee4;stroke-width:1}}.a{{font-size:11px;fill:#57606a}}.t{{font-size:14px;font-weight:600;fill:#1f2328}}</style>\
<rect width=\"880\" height=\"430\" fill=\"#fff\"/>{a}{b}</svg>"
    ))
}

fn status_class(s: &str) -> &'static str {
    match s {
        "PASS" | "UPDATED" => "ok",
        "FAIL" | "TIMEOUT" => "bad",
        "KNOWN" => "warn",
        _ => "skip",
    }
}

pub fn write(ctx: &Ctx, summary: &Value) -> std::io::Result<()> {
    let out = &ctx.out;
    let newgame = read_json(&out.join("newgame.json"));
    let soak = read_json(&out.join("soak.json"));
    let shots = read_json(&out.join("shots.json"));
    let prev_dir = ctx.prev.clone();
    let prev = prev_dir.as_ref().and_then(|d| read_json(&d.join("results.json")));
    let prev_ng = prev_dir.as_ref().and_then(|d| read_json(&d.join("newgame.json")));
    let prev_soak = prev_dir.as_ref().and_then(|d| read_json(&d.join("soak.json")));
    let prev_ver = prev.as_ref().and_then(|p| p["version"].as_str()).unwrap_or("").to_string();

    let mut full = summary.clone();
    full["newgame"] = newgame.clone().unwrap_or(Value::Null);
    full["soak"] = soak.as_ref().map(|s| { let mut s = s.clone(); s.as_object_mut().map(|o| o.remove("samples")); s }).unwrap_or(Value::Null);
    full["shots"] = shots.clone().unwrap_or(Value::Null);
    full["previous"] = json!(prev_ver);
    std::fs::write(out.join("results.json"), serde_json::to_string_pretty(&full).unwrap())?;
    let svg = soak.as_ref().and_then(soak_svg);
    if let Some(s) = &svg {
        std::fs::write(out.join("soak.svg"), s)?;
    }

    let steps = summary["steps"].as_array().cloned().unwrap_or_default();
    let count = |s: &str| steps.iter().filter(|x| x["status"] == s).count();
    let pass = summary["pass"].as_bool().unwrap_or(false);
    let verdict = if pass { "PASS" } else { "FAIL" };

    // new-course comparison rows: (label, now, prev, delta %)
    let mut ng_rows: Vec<(String, Option<f64>, Option<f64>, Option<f64>)> = vec![];
    for label in ["50x50", "158x158"] {
        let now = newgame.as_ref().and_then(|n| n[label]["min_ms"].as_f64());
        let before = prev_ng.as_ref().and_then(|n| n[label]["min_ms"].as_f64());
        if now.is_some() || before.is_some() {
            let d = match (now, before) {
                (Some(a), Some(b)) if b > 0.0 => Some((a - b) / b * 100.0),
                _ => None,
            };
            ng_rows.push((label.to_string(), now, before, d));
        }
    }

    // ---------------- markdown
    let mut md = String::new();
    let _ = writeln!(md, "# SimGolf release QA {} - {}\n", summary["version"].as_str().unwrap_or(""), verdict);
    let _ = writeln!(md, "- git `{}`, started {}, total {:.0} s", summary["git"].as_str().unwrap_or(""), summary["started"].as_str().unwrap_or(""), num(summary, "duration_s"));
    let _ = writeln!(md, "- {} pass, {} fail, {} timeout, {} known, {} skipped\n", count("PASS"), count("FAIL"), count("TIMEOUT"), count("KNOWN"), count("SKIP"));
    let _ = writeln!(md, "| Step | Result | Time | Required | Detail |\n|---|---|---:|---|---|");
    for s in &steps {
        let _ = writeln!(md, "| {} | {} | {:.1} s | {} | {} |", s["title"].as_str().unwrap_or(""), s["status"].as_str().unwrap_or(""), num(s, "secs"), if s["required"] == true { "yes" } else { "no" }, s["note"].as_str().unwrap_or("").replace('|', "/"));
    }
    if !ng_rows.is_empty() {
        let _ = writeln!(md, "\n## New course time (sandbox ready_ms, best of {} runs)\n", ctx.runs);
        let _ = writeln!(md, "| Map | This build | Previous{} | Change |\n|---|---:|---:|---:|", if prev_ver.is_empty() { String::new() } else { format!(" ({prev_ver})") });
        for (l, n, p, d) in &ng_rows {
            let _ = writeln!(md, "| {} | {} | {} | {} |", l, n.map(|v| format!("{v:.0} ms")).unwrap_or("-".into()), p.map(|v| format!("{v:.0} ms")).unwrap_or("-".into()), d.map(|v| format!("{v:+.1}%")).unwrap_or("-".into()));
        }
    }
    if let Some(s) = &soak {
        let _ = writeln!(md, "\n## Soak\n");
        let _ = writeln!(md, "{} to {}, {} months in {} s. Peak working set {} MB, peak committed {} MB, committed growth {} MB per month, ticks per second median {} (min {}), up to {} golfers.\n", s["from"].as_str().unwrap_or(""), s["to"].as_str().unwrap_or(""), s["months"], s["wall_s"], s["peak_working_set_mb"], s["peak_commit_mb"], s["commit_growth_mb_per_month"], s["ticks_per_s"]["median"], s["ticks_per_s"]["min"], s["max_golfers"]);
        if svg.is_some() {
            let _ = writeln!(md, "![soak chart](soak.svg)\n");
        }
    }
    if let Some(rows) = shots.as_ref().and_then(|s| s.as_array()) {
        let _ = writeln!(md, "## Screenshots\n\n| Shot | Result | Changed pixels | Limit | Mean dE |\n|---|---|---:|---:|---:|");
        for r in rows {
            let _ = writeln!(md, "| {} | {} | {} | {}% | {} |", r["what"].as_str().unwrap_or(""), r["status"].as_str().unwrap_or(""), r["changed_pct"].as_f64().map(|v| format!("{v:.3}%")).unwrap_or("-".into()), r["tolerance_pct"], r["mean_de"].as_f64().map(|v| format!("{v:.2}")).unwrap_or("-".into()));
        }
        let _ = writeln!(md, "\nBefore (baseline), after (this build) and diff images: `shots/<name>.cur.png`, `shots/<name>.diff.png`; open report.html for the grid.");
    }
    let _ = writeln!(md, "\nLogs: `logs/<step>.log` in this folder.");
    std::fs::write(out.join("report.md"), md)?;

    // ---------------- html
    let mut h = String::new();
    let _ = write!(h, "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>SimGolf release QA {}</title><style>{}</style></head><body><div class=\"wrap\">", esc(summary["version"].as_str().unwrap_or("")), CSS);
    let _ = write!(h, "<header><div><h1>SimGolf Remastered release QA</h1><div class=\"sub\">version {} &middot; git {} &middot; {} &middot; {:.0} s total</div></div><div class=\"badge {}\">{}</div></header>", esc(summary["version"].as_str().unwrap_or("")), esc(summary["git"].as_str().unwrap_or("")), esc(summary["started"].as_str().unwrap_or("")), num(summary, "duration_s"), if pass { "ok" } else { "bad" }, verdict);
    let _ = write!(h, "<div class=\"cards\"><div class=\"card ok\"><b>{}</b>pass</div><div class=\"card bad\"><b>{}</b>fail / timeout</div><div class=\"card warn\"><b>{}</b>known failures</div><div class=\"card skip\"><b>{}</b>skipped</div></div>", count("PASS"), count("FAIL") + count("TIMEOUT"), count("KNOWN"), count("SKIP"));
    let _ = write!(h, "<h2>Checks</h2><table><tr><th>Step</th><th>Result</th><th class=\"r\">Time</th><th>Detail</th></tr>");
    for s in &steps {
        let st = s["status"].as_str().unwrap_or("");
        let _ = write!(h, "<tr><td>{}{}</td><td><span class=\"pill {}\">{}</span></td><td class=\"r\">{:.1} s</td><td class=\"d\">{}</td></tr>", esc(s["title"].as_str().unwrap_or("")), if s["required"] == true { "" } else { " <i>(optional)</i>" }, status_class(st), st, num(s, "secs"), esc(s["note"].as_str().unwrap_or("")));
    }
    let _ = write!(h, "</table>");
    if !ng_rows.is_empty() {
        let _ = write!(h, "<h2>New course time</h2><p class=\"sub\">Sandbox, ready_ms from <code>sgctl newgame</code>, best of {} runs. Compared with {}.</p><table><tr><th>Map</th><th class=\"r\">This build</th><th class=\"r\">Previous</th><th class=\"r\">Change</th></tr>", ctx.runs, if prev_ver.is_empty() { "no earlier QA run".to_string() } else { format!("release {}", esc(&prev_ver)) });
        for (l, n, p, d) in &ng_rows {
            let cls = match d { Some(v) if *v > 25.0 => "bad", Some(v) if *v < -5.0 => "ok", _ => "" };
            let _ = write!(h, "<tr><td>{}</td><td class=\"r\">{}</td><td class=\"r\">{}</td><td class=\"r {}\">{}</td></tr>", l, n.map(|v| format!("{v:.0} ms")).unwrap_or("-".into()), p.map(|v| format!("{v:.0} ms")).unwrap_or("-".into()), cls, d.map(|v| format!("{v:+.1}%")).unwrap_or("-".into()));
        }
        let _ = write!(h, "</table>");
        if let Some(n) = &newgame {
            let _ = write!(h, "<p class=\"sub\">All runs: {}</p>", esc(&n.to_string()));
        }
    }
    if let Some(s) = &soak {
        let _ = write!(h, "<h2>Soak</h2><p class=\"sub\">{} to {} &middot; {} game months in {} s &middot; peak committed {} MB &middot; growth {} MB per month &middot; median {} ticks/s{}</p>", esc(s["from"].as_str().unwrap_or("")), esc(s["to"].as_str().unwrap_or("")), s["months"], s["wall_s"], s["peak_commit_mb"], s["commit_growth_mb_per_month"], s["ticks_per_s"]["median"], match &prev_soak { Some(p) => format!(" (previous {} ticks/s, {} MB per month)", p["ticks_per_s"]["median"], p["commit_growth_mb_per_month"]), None => String::new() });
        if let Some(svg) = &svg {
            let _ = write!(h, "<div class=\"chart\">{svg}</div>");
        }
    }
    if let Some(rows) = shots.as_ref().and_then(|s| s.as_array()) {
        let _ = write!(h, "<h2>Screenshots</h2><p class=\"sub\">Baseline (tests/qa/baseline) &middot; this build &middot; perceptual diff (changed pixels in red). Compared at 400 px width in CIE Lab; a pixel counts as changed above delta E 8.</p>");
        for r in rows {
            let name = r["name"].as_str().unwrap_or("");
            let st = r["status"].as_str().unwrap_or("");
            let _ = write!(h, "<div class=\"shot\"><div class=\"sh\"><b>{}</b> <span class=\"pill {}\">{}</span> <span class=\"sub\">{}</span></div><div class=\"tri\">", esc(r["what"].as_str().unwrap_or(name)), status_class(st), st,
                match r["changed_pct"].as_f64() { Some(c) => format!("{c:.3}% changed (limit {}%), mean dE {}", r["tolerance_pct"], r["mean_de"]), None => esc(r["note"].as_str().unwrap_or("")) });
            let base = ctx.repo.join("tests/qa/baseline").join(format!("{name}.png"));
            let _ = write!(h, "<figure>{}<figcaption>baseline</figcaption></figure>", img_tag(&base, "baseline"));
            let _ = write!(h, "<figure>{}<figcaption>this build</figcaption></figure>", img_tag(&out.join("shots").join(format!("{name}.cur.png")), "this build"));
            let _ = write!(h, "<figure>{}<figcaption>diff</figcaption></figure></div></div>", img_tag(&out.join("shots").join(format!("{name}.diff.png")), "diff"));
        }
    }
    let _ = write!(h, "<footer>Generated by tools/release/qa (sgqa). Step logs: <code>build/qa/{}/logs/</code></footer></div></body></html>", esc(summary["version"].as_str().unwrap_or("")));
    std::fs::write(out.join("report.html"), h)
}

const CSS: &str = "body{margin:0;background:#f6f8fa;font:14px/1.45 'Segoe UI',Arial,sans-serif;color:#1f2328}.wrap{max-width:1100px;margin:0 auto;padding:24px}\
header{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px}h1{margin:0;font-size:24px}h2{margin:28px 0 8px;font-size:18px}.sub{color:#57606a;font-size:13px}\
.badge{font-size:28px;font-weight:700;padding:10px 28px;border-radius:10px;color:#fff}.badge.ok{background:#1a7f37}.badge.bad{background:#cf222e}\
.cards{display:flex;gap:12px;margin:12px 0}.card{flex:1;background:#fff;border:1px solid #d0d7de;border-left-width:5px;border-radius:8px;padding:10px 14px;color:#57606a}.card b{display:block;font-size:26px;color:#1f2328}\
.card.ok{border-left-color:#1a7f37}.card.bad{border-left-color:#cf222e}.card.warn{border-left-color:#bf8700}.card.skip{border-left-color:#8c959f}\
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #d0d7de;border-radius:8px}th,td{padding:6px 10px;border-bottom:1px solid #eaeef2;text-align:left;vertical-align:top}th{background:#f6f8fa;font-size:12px;text-transform:uppercase;color:#57606a}\
.r{text-align:right}.d{color:#57606a;font-size:13px;word-break:break-word}.pill{display:inline-block;padding:1px 9px;border-radius:10px;font-size:12px;font-weight:600;color:#fff}\
.pill.ok{background:#1a7f37}.pill.bad{background:#cf222e}.pill.warn{background:#bf8700}.pill.skip{background:#8c959f}td.bad{color:#cf222e;font-weight:600}td.ok{color:#1a7f37;font-weight:600}\
.chart{background:#fff;border:1px solid #d0d7de;border-radius:8px;padding:8px;overflow:auto}.chart svg{max-width:100%;height:auto}\
.shot{background:#fff;border:1px solid #d0d7de;border-radius:8px;margin:10px 0;padding:10px}.sh{margin-bottom:6px}.tri{display:flex;gap:8px}figure{margin:0;flex:1;min-width:0}figure img{width:100%;border:1px solid #d0d7de;border-radius:4px;display:block}figcaption{text-align:center;font-size:12px;color:#57606a}\
.noimg{background:#eaeef2;padding:40px 8px;text-align:center;color:#57606a;font-size:12px}footer{margin-top:28px;color:#8c959f;font-size:12px}code{background:#eaeef2;padding:0 4px;border-radius:3px}";
