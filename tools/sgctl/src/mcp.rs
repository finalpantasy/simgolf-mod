// MCP server over stdio (JSON-RPC 2.0, one message per line): every sgctl
// command is a tool named sg_<command> taking the same arguments as the CLI.
use serde_json::{json, Value};
use std::io::{BufRead, Write};

use crate::args::Args;
use crate::cmds::{Ctx, SPECS};
use crate::inst;

fn tools() -> Value {
    let list: Vec<Value> = SPECS
        .iter()
        .map(|s| {
            json!({
                "name": format!("sg_{}", s.name),
                "description": format!("{}\nUsage: {}", s.about, s.usage),
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "args": {"type": "array", "items": {"type": "string"},
                                 "description": "Positional words, as on the command line (e.g. [\"golfer\", \"3\"]). key=value words work here too."},
                        "instance": {"type": "string", "description": "Instance id (s1, s2...); default the current one."}
                    },
                    "additionalProperties": {"description": "Named arguments, e.g. {\"mood\": 10} or {\"fields\": \"slot,name,hole\"}"}
                }
            })
        })
        .collect();
    json!({"tools": list})
}

fn call(ctx: &mut Ctx, p: &Value) -> Value {
    let name = p["name"].as_str().unwrap_or("");
    let cmd = name.strip_prefix("sg_").unwrap_or(name).to_string();
    let mut argv = p["arguments"].clone();
    if let Some(i) = argv.get("instance").and_then(Value::as_str) {
        ctx.sel = Some(i.to_string());
    }
    if let Some(o) = argv.as_object_mut() {
        o.remove("instance");
    }
    let mut a = Args::from_json(&argv);
    // key=value words inside args become named, as on the command line.
    if cmd != "expect" {
        let words = std::mem::take(&mut a.pos);
        let b = Args::from_tokens(&words);
        a.pos = b.pos;
        for (k, v) in b.named {
            a.named.entry(k).or_insert(v);
        }
    }
    let r = ctx.exec(&cmd, &a);
    let mut content = vec![];
    let is_error = r.is_err();
    match &r {
        Ok(v) => {
            content.push(json!({"type": "text", "text": crate::render(v)}));
            if cmd == "shot" {
                if let Some(png) = v["png"].as_str() {
                    if let Ok(b) = std::fs::read(png) {
                        content.push(json!({"type": "image", "mimeType": "image/png", "data": crate::png_out::base64(&b)}));
                    }
                }
            }
        }
        Err(e) => content.push(json!({"type": "text", "text": e})),
    }
    json!({"content": content, "isError": is_error})
}

pub fn serve() -> i32 {
    let mut ctx = Ctx::new();
    let stdin = std::io::stdin();
    let mut out = std::io::stdout();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        let msg: Value = match serde_json::from_str(&line) {
            Ok(v) => v,
            Err(e) => {
                let r = json!({"jsonrpc": "2.0", "id": null, "error": {"code": -32700, "message": e.to_string()}});
                let _ = writeln!(out, "{r}");
                let _ = out.flush();
                continue;
            }
        };
        let id = msg.get("id").cloned();
        let method = msg["method"].as_str().unwrap_or("");
        let result: Result<Value, (i64, String)> = match method {
            "initialize" => Ok(json!({
                "protocolVersion": msg["params"]["protocolVersion"].as_str().unwrap_or("2025-06-18"),
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "sgctl", "version": env!("CARGO_PKG_VERSION")},
                "instructions": "Drive a hidden, muted SimGolf port game: sg_launch first (optionally save=NAME), then read/edit records (sg_golfers, sg_rec, sg_edit), named values (sg_state, sg_set), jump time (sg_month, sg_advance), save (sg_save), check (sg_expect) or run whole scenario scripts (sg_run). sg_help lists everything. Games started here are stopped when the server exits."
            })),
            "ping" => Ok(json!({})),
            "tools/list" => Ok(tools()),
            "tools/call" => Ok(call(&mut ctx, &msg["params"])),
            m if m.starts_with("notifications/") => continue,
            m => Err((-32601, format!("method {m} not supported"))),
        };
        let Some(id) = id else { continue };
        let r = match result {
            Ok(v) => json!({"jsonrpc": "2.0", "id": id, "result": v}),
            Err((c, m)) => json!({"jsonrpc": "2.0", "id": id, "error": {"code": c, "message": m}}),
        };
        let _ = writeln!(out, "{r}");
        let _ = out.flush();
    }
    for id in std::mem::take(&mut ctx.launched) {
        inst::stop(&ctx.home, &id);
    }
    0
}
