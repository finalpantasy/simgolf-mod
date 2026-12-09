// Scenario scripts: one command per line (or ; separated), # comments, and
// `expect` checks. A script stops at its first failure; games it launched are
// stopped at the end unless `run ... keep=1`.
use serde_json::{json, Value};
use std::fs;
use std::path::PathBuf;

use crate::args::{parse_num, split_line, Args};
use crate::cmds::{compare, Ctx};
use crate::inst;

/// Splits script text into commands: newlines and `;` outside quotes.
pub fn commands(text: &str) -> Vec<String> {
    let mut out = vec![];
    for line in text.lines() {
        let mut cur = String::new();
        let mut q = false;
        for c in line.chars() {
            if c == '"' {
                q = !q;
            }
            if !q && c == '#' && cur.trim().is_empty() {
                cur.clear();
                break;
            }
            if !q && c == ';' {
                if !cur.trim().is_empty() {
                    out.push(cur.trim().to_string());
                }
                cur.clear();
            } else {
                cur.push(c);
            }
        }
        if !cur.trim().is_empty() {
            out.push(cur.trim().to_string());
        }
    }
    out
}

/// Tokens of one command to (name, args). `expect` keeps every word positional
/// so values like Type=* stay whole.
pub fn parse(tokens: &[String]) -> (String, Args) {
    let cmd = tokens.first().cloned().unwrap_or_default();
    let rest = &tokens[tokens.len().min(1)..];
    if cmd == "expect" {
        return (cmd, Args { pos: rest.to_vec(), ..Default::default() });
    }
    (cmd, Args::from_tokens(rest))
}

fn short(v: &Value) -> String {
    let s = v.to_string();
    if s.len() > 160 {
        format!("{}...", &s[..s.char_indices().nth(157).map(|x| x.0).unwrap_or(s.len())])
    } else {
        s
    }
}

pub fn run(ctx: &mut Ctx, a: &Args) -> Result<Value, String> {
    let (text, base) = match (a.get("text"), a.p(0)) {
        (Some(t), _) => (t.replace("\\n", "\n"), None),
        (None, Some(f)) => {
            let p = PathBuf::from(f);
            (fs::read_to_string(&p).map_err(|e| format!("{f}: {e}"))?, p.parent().map(|d| d.to_path_buf()))
        }
        _ => return Err("run <script.sg> | run text=\"cmd; cmd\"".into()),
    };
    let text = substitute(&text, a)?;
    let keep_going = a.flag("continue");
    let first_launch = ctx.launched.len();
    let mut steps = vec![];
    let mut failed: Option<String> = None;
    let mut fails = 0;
    let saved_base = std::env::var("SGCTL_SCRIPT_DIR").ok();
    if let Some(b) = &base {
        std::env::set_var("SGCTL_SCRIPT_DIR", b);
    }
    let cmds = commands(&text);
    let mut i = 0;
    let mut n = 0;
    'script: while i < cmds.len() {
        let line = &cmds[i];
        let toks = split_line(line);
        // `repeat N [until <expect words>]` ... `end`: runs the block up to N times, and stops early
        // once the `until` check passes (tried after each pass). A block line starting with `?` may fail
        // (a stalled clock behind a dialog, an extra click); nothing else in a block is forgiven.
        if toks.first().map(String::as_str) == Some("repeat") {
            let count = toks.get(1).and_then(|t| parse_num(t)).ok_or("repeat <count> [until <ref> <op> <value>]")? as usize;
            let until: Vec<String> = match toks.iter().position(|t| t == "until") {
                Some(p) => toks[p + 1..].to_vec(),
                None => vec![],
            };
            let end = (i + 1..cmds.len()).find(|&k| cmds[k] == "end").ok_or("repeat without end")?;
            let body = &cmds[i + 1..end];
            let mut passes = 0;
            for _ in 0..count {
                passes += 1;
                for bl in body {
                    let (soft, bl) = match bl.strip_prefix('?') {
                        Some(r) => (true, r.trim()),
                        None => (false, bl.as_str()),
                    };
                    let (cmd, args) = parse(&split_line(bl));
                    if let Err(e) = ctx.exec(&cmd, &args) {
                        if !soft {
                            steps.push(format!("FAIL repeat `{bl}`  ->  {e}"));
                            fails += 1;
                            if failed.is_none() {
                                failed = Some(format!("repeat step `{bl}`: {e}"));
                            }
                            if !keep_going {
                                break 'script;
                            }
                        }
                    }
                }
                if !until.is_empty() {
                    let (cmd, args) = parse(&[vec!["expect".to_string()], until.clone()].concat());
                    if ctx.exec(&cmd, &args).is_ok() {
                        break;
                    }
                }
            }
            n += 1;
            steps.push(format!("ok   {:>3} {line}  ->  {passes} passes", n));
            i = end + 1;
            continue;
        }
        n += 1;
        i += 1;
        let soft = line.starts_with('?');
        let toks = if soft { split_line(line[1..].trim()) } else { toks };
        let (cmd, args) = parse(&toks);
        match ctx.exec(&cmd, &args) {
            Err(e) if soft => steps.push(format!("soft {:>3} {line}  ->  {e}", n)),
            Ok(v) => steps.push(format!("ok   {:>3} {line}  ->  {}", n, short(&v))),
            Err(e) => {
                steps.push(format!("FAIL {:>3} {line}  ->  {e}", n));
                fails += 1;
                if failed.is_none() {
                    failed = Some(format!("step {} `{line}`: {e}", n));
                }
                // continue=1 goes on past failed checks, never past a failed launch.
                if !keep_going || cmd == "launch" {
                    break;
                }
            }
        }
    }
    match saved_base {
        Some(b) => std::env::set_var("SGCTL_SCRIPT_DIR", b),
        None => std::env::remove_var("SGCTL_SCRIPT_DIR"),
    }
    if !a.flag("keep") {
        let ids: Vec<String> = ctx.launched.drain(first_launch..).collect();
        for id in ids {
            let r = inst::stop(&ctx.home, &id);
            steps.push(format!("stop {id}: {}", short(&r)));
        }
    }
    match failed {
        None => Ok(json!({"passed": true, "steps": steps})),
        Some(f) => Err(format!("script failed ({fails} failed) first at {f}\n{}", steps.join("\n"))),
    }
}

/// ${name} and ${name:default} from the run's key=value arguments.
fn substitute(text: &str, a: &Args) -> Result<String, String> {
    let mut out = String::new();
    let mut rest = text;
    while let Some(i) = rest.find("${") {
        out += &rest[..i];
        let end = rest[i..].find('}').ok_or("script: ${ without }")? + i;
        let inner = &rest[i + 2..end];
        let (name, def) = match inner.split_once(':') {
            Some((n, d)) => (n, Some(d)),
            None => (inner, None),
        };
        match (a.get(name), def) {
            (Some(v), _) => out += v,
            (None, Some(d)) => out += d,
            (None, None) => return Err(format!("the script needs {name}=... (run FILE {name}=VALUE)")),
        }
        rest = &rest[end + 1..];
    }
    out += rest;
    Ok(out)
}

fn glob(p: &[u8], s: &[u8]) -> bool {
    match (p.first(), s.first()) {
        (None, None) => true,
        (Some(b'*'), _) => glob(&p[1..], s) || (!s.is_empty() && glob(p, &s[1..])),
        (Some(b'?'), Some(_)) => glob(&p[1..], &s[1..]),
        (Some(a), Some(b)) if a == b => glob(&p[1..], &s[1..]),
        _ => false,
    }
}

/// a.b[2].c inside a JSON value.
fn path_get(v: &Value, path: &str) -> Value {
    let mut cur = v.clone();
    for part in path.split('.').filter(|s| !s.is_empty()) {
        let (key, idx) = match part.split_once('[') {
            Some((k, r)) => (k, r.trim_end_matches(']').parse::<usize>().ok()),
            None => (part, None),
        };
        if !key.is_empty() {
            cur = match key.parse::<usize>() {
                Ok(i) if cur.is_array() => cur[i].clone(),
                _ => cur[key].clone(),
            };
        }
        if let Some(i) = idx {
            cur = cur[i].clone();
        }
    }
    cur
}

fn resolve_file(ctx: &Ctx, f: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(f);
    if p.is_absolute() {
        return Ok(p);
    }
    let inst = ctx.dir()?;
    for root in [inst.join("user"), inst.clone()] {
        if root.join(&p).exists() {
            return Ok(root.join(&p));
        }
    }
    Ok(inst.join("user").join(p))
}

pub fn expect(ctx: &mut Ctx, a: &Args) -> Result<Value, String> {
    let r = a.p(0).ok_or("expect <ref> <op> <value>")?.to_string();
    let op = a.p(1).ok_or("expect <ref> <op> <value>")?.to_string();
    let want = a.pos[2.min(a.pos.len())..].join(" ");
    let wantv = parse_num(&want).map(|x| json!(x)).unwrap_or(json!(want));

    let text_of = |ctx: &Ctx, r: &str| -> Result<Option<String>, String> {
        if let Some(f) = r.strip_prefix("file:") {
            let p = resolve_file(ctx, f)?;
            return Ok(Some(fs::read(&p).map(|b| String::from_utf8_lossy(&b).to_string()).unwrap_or_default()));
        }
        if r == "log" {
            return Ok(Some(inst::tail(&ctx.dir()?.join("golf.log"), 1_000_000)));
        }
        Ok(None)
    };

    // Text refs: whole file or log, matched by line glob or substring.
    if let Some(text) = text_of(ctx, &r)? {
        let pass = match op.as_str() {
            "line" => text.lines().any(|l| glob(want.as_bytes(), l.trim_end().as_bytes())),
            "!line" => !text.lines().any(|l| glob(want.as_bytes(), l.trim_end().as_bytes())),
            "contains" => text.contains(&want),
            "!contains" => !text.contains(&want),
            "exists" => !text.is_empty(),
            "re" | "!re" => {
                let re = regex_lite::Regex::new(&format!("(?m){want}")).map_err(|e| format!("re: {e}"))?;
                re.is_match(&text) == (op == "re")
            }
            _ => return Err(format!("{r}: use line, !line, re, !re, contains, !contains or exists")),
        };
        let shown = if text.is_empty() { "(missing or empty)".to_string() } else { format!("{} lines", text.lines().count()) };
        return if pass {
            Ok(json!({"ref": r, "op": op, "want": want, "pass": true}))
        } else {
            Err(format!("expect failed: {r} ({shown}) {op} {want}"))
        };
    }

    let got: Value = if let Some(n) = r.strip_prefix("state.") {
        ctx.read_symbol(n)?
    } else if let Some(p) = r.strip_prefix("last") {
        path_get(&ctx.last, p.trim_start_matches('.'))
    } else if let Some(t) = r.strip_prefix("count:") {
        let mut q = Args::default();
        q.pos = vec![t.to_string()];
        q.named.insert("fields".into(), "index".into());
        if let Some(w) = a.get("where") {
            q.named.insert("where".into(), w.into());
        }
        json!(ctx.rec(&q)?["rows"].as_array().map(|x| x.len()).unwrap_or(0))
    } else if let Some((tbl, rest)) = r.split_once('[') {
        // golfer[3].mood, member[12].quit_holes
        let (idx, field) = rest.split_once("].").ok_or("ref: TABLE[i].FIELD")?;
        let mut q = Args::default();
        q.pos = vec![tbl.to_string(), idx.to_string()];
        q.named.insert("fields".into(), field.split('.').next().unwrap().to_string());
        let row = ctx.rec(&q)?;
        let v = row["rows"][0][0].clone();
        match field.split_once('.') {
            Some((_, sub)) => path_get(&v, sub),
            None => v,
        }
    } else {
        return Err(format!("expect: unknown ref {r} (state.X, TABLE[i].FIELD, last.KEY, count:TABLE, file:PATH, log)"));
    };
    if compare(&got, &op, &wantv) || (op == "contains" && got.to_string().contains(&want)) {
        Ok(json!({"ref": r, "value": got, "op": op, "want": want, "pass": true}))
    } else {
        Err(format!("expect failed: {r} = {} ; wanted {op} {want}", short(&got)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn split_and_glob() {
        assert_eq!(commands("a 1; b \"x;y\"\n# c\n  d"), vec!["a 1", "b \"x;y\"", "d"]);
        assert!(glob(b"Type=*", b"Type=Pro"));
        assert!(glob(b"*FunRating=?*", b"  FunRating=42"));
        assert!(!glob(b"Type=?", b"Type="));
        let (c, a) = parse(&split_line("expect file:\"Saved Games\\x.srf\" line Type=*"));
        assert_eq!(c, "expect");
        assert_eq!(a.pos, vec!["file:Saved Games\\x.srf", "line", "Type=*"]);
        let v = json!({"a": [{"b": 3}]});
        assert_eq!(path_get(&v, "a[0].b"), json!(3));
        assert_eq!(path_get(&v, "a.0.b"), json!(3));
    }
}
