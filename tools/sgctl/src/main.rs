// sgctl: drive a live SimGolf port game through its bridge, from the command
// line, from scenario scripts, or as an MCP server (`sgctl mcp`).
mod args;
mod bridge;
mod cmds;
mod inst;
mod layout;
mod mcp;
mod png_out;
mod script;
mod soak;

use serde_json::Value;

/// Tables (columns + rows) as aligned text; anything else as JSON.
pub fn render(v: &Value) -> String {
    if let (Some(cols), Some(rows)) = (v["columns"].as_array(), v["rows"].as_array()) {
        let cell = |x: &Value| match x {
            Value::String(s) => s.clone(),
            Value::Null => String::new(),
            o => o.to_string(),
        };
        let mut grid: Vec<Vec<String>> = vec![cols.iter().map(cell).collect()];
        for r in rows {
            grid.push(r.as_array().map(|a| a.iter().map(cell).collect()).unwrap_or_default());
        }
        let n = grid[0].len();
        let w: Vec<usize> = (0..n).map(|i| grid.iter().map(|r| r.get(i).map(|s| s.chars().count()).unwrap_or(0)).max().unwrap_or(0)).collect();
        let mut s = String::new();
        if let Some(t) = v["table"].as_str() {
            s += &format!("{t}: {} rows\n", rows.len());
        }
        for r in &grid {
            let line: Vec<String> = (0..n).map(|i| format!("{:<w$}", r.get(i).cloned().unwrap_or_default(), w = w[i])).collect();
            s += line.join("  ").trim_end();
            s.push('\n');
        }
        return s;
    }
    if let Some(steps) = v["steps"].as_array() {
        let mut s: String = steps.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join("\n");
        s += &format!("\npassed: {}\n", v["passed"]);
        return s;
    }
    pretty(v, 0)
}

fn help() -> String {
    let mut s = String::from(
        "sgctl: drive a live SimGolf port game through its bridge.\n\
         usage: sgctl [-i ID] [--json] <command> [words] [key=value ...]\n\
         \x20      sgctl mcp        MCP server on stdio (tools sg_<command>)\n\n",
    );
    for c in cmds::SPECS {
        s += &format!("  {}\n      {}\n", c.usage, c.about);
    }
    s += "\nInstances live in build/sgctl/<id> (SGCTL_HOME). The repo is found from the exe or SGCTL_REPO.\n";
    s
}

fn main() {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    let mut i = 0;
    let mut sel = None;
    let mut as_json = false;
    while i < argv.len() {
        match argv[i].as_str() {
            "-i" | "--instance" if i + 1 < argv.len() => {
                sel = Some(argv[i + 1].clone());
                i += 2;
            }
            "--json" => {
                as_json = true;
                i += 1;
            }
            _ => break,
        }
    }
    let rest = &argv[i..];
    let Some(cmd) = rest.first() else {
        print!("{}", help());
        return;
    };
    match cmd.as_str() {
        "help" | "-h" | "--help" => {
            print!("{}", help());
            return;
        }
        "mcp" => std::process::exit(mcp::serve()),
        "fixpng" => {
            let (mut done, mut ok, mut bad) = (Vec::new(), 0usize, Vec::new());
            for p in &rest[1..] { png_out::fix_dir(std::path::Path::new(p), &mut done, &mut ok, &mut bad); }
            for d in &done { println!("converted {d}"); }
            for b in &bad { eprintln!("failed {b}"); }
            println!("fixpng: {} converted, {} already PNG, {} failed", done.len(), ok, bad.len());
            std::process::exit(if bad.is_empty() { 0 } else { 1 });
        }
        "hold" => {
            let repo = inst::repo_root();
            let home = inst::home(&repo);
            std::process::exit(inst::hold(&home, rest.get(1).map(String::as_str).unwrap_or("")));
        }
        _ => {}
    }
    let (cmd, a) = script::parse(rest);
    let mut ctx = cmds::Ctx::new();
    ctx.sel = sel;
    match ctx.exec(&cmd, &a) {
        Ok(v) => {
            let soak_failed = cmd == "soak" && v["pass"] == false;
            if as_json {
                println!("{v}");
            } else {
                print!("{}", render(&v));
                if !render(&v).ends_with('\n') {
                    println!();
                }
            }
            if soak_failed {
                std::process::exit(1);
            }
        }
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    }
    // A plain `sgctl run` stops what its script launched (in run()); a CLI
    // `launch` leaves the game running for later commands.
}

/// Indented JSON with arrays of plain values kept on one line.
pub fn pretty(v: &Value, ind: usize) -> String {
    let pad = "  ".repeat(ind + 1);
    let end = "  ".repeat(ind);
    match v {
        Value::Object(o) if !o.is_empty() => {
            let items: Vec<String> = o.iter().map(|(k, x)| format!("{pad}{}: {}", Value::String(k.clone()), pretty(x, ind + 1))).collect();
            format!("{{\n{}\n{end}}}", items.join(",\n"))
        }
        Value::Array(a) if a.iter().any(|x| x.is_object() || x.is_array()) => {
            let items: Vec<String> = a.iter().map(|x| format!("{pad}{}", pretty(x, ind + 1))).collect();
            format!("[\n{}\n{end}]", items.join(",\n"))
        }
        other => other.to_string(),
    }
}
