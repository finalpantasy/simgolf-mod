//! genpatch: apply translator patch files to generated C that already exists.
//!
//! The Ghidra exports that tools/translate_gen.sh reads are gone, so build/gen
//! can no longer be regenerated. Fixes to translated functions still go in a
//! port/tools/translate/golf.<topic>.json file (so a future regeneration keeps
//! them), and port/tools/translate/gen_patches.txt lists the files this tool
//! also applies to build/gen in place. Each [old, new] pair is applied inside
//! the named function only: `new` already present = skip (idempotent), `old`
//! present exactly once = replace, anything else = error. Files are rewritten
//! only when they change.
//!
//!   genpatch <gen dir> <list file>     (the list's paths are relative to it)

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::ExitCode;

struct Span { start: usize, end: usize }

/// Byte range of `name`'s definition: from its signature line (column 0, has
/// `name(`, no trailing `;`) to the first `}` line after the opening `{` line.
fn find_function(src: &str, name: &str) -> Option<Span> {
    let needle = format!("{name}(");
    let mut offset = 0;
    let mut start = None;
    let mut opened = false;
    for line in src.split_inclusive('\n') {
        let t = line.trim_end();
        match start {
            None => {
                let c0 = t.chars().next().map_or(false, |c| !c.is_whitespace() && c != '#' && c != '/');
                if c0 && t.contains(&needle) && !t.ends_with(';') { start = Some(offset); }
            }
            Some(s) => {
                if !opened {
                    if t == "{" { opened = true; }
                    else if t.ends_with(';') && !t.starts_with(' ') { start = None; } // a prototype after all
                } else if t == "}" {
                    return Some(Span { start: s, end: offset + line.len() });
                }
            }
        }
        offset += line.len();
    }
    None
}

fn run(gen: &Path, list: &Path) -> Result<(), String> {
    let base = list.parent().unwrap_or(Path::new("."));
    let text = fs::read_to_string(list).map_err(|e| format!("{}: {e}", list.display()))?;
    // function -> [(old, new, patch file)]
    let mut wanted: BTreeMap<String, Vec<(String, String, String)>> = BTreeMap::new();
    for entry in text.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#')) {
        let p = base.join(entry);
        let raw = fs::read_to_string(&p).map_err(|e| format!("{}: {e}", p.display()))?;
        let v: serde_json::Value = serde_json::from_str(&raw).map_err(|e| format!("{}: {e}", p.display()))?;
        let patches = v.get("gen_patches").or_else(|| v.get("patches")).and_then(|x| x.as_object())
            .ok_or(format!("{entry}: no \"patches\""))?;
        for (func, pairs) in patches {
            for pair in pairs.as_array().ok_or(format!("{entry}: {func} is not a list"))? {
                let a = pair.as_array().filter(|a| a.len() == 2).ok_or(format!("{entry}: {func}: bad pair"))?;
                let (o, n) = (a[0].as_str().unwrap_or_default(), a[1].as_str().unwrap_or_default());
                if o.is_empty() { return Err(format!("{entry}: {func}: empty old text")); }
                wanted.entry(func.clone()).or_default().push((o.to_string(), n.to_string(), entry.to_string()));
            }
        }
    }
    let mut files: Vec<PathBuf> = Vec::new();
    for module in ["golf", "jgld"] {
        if let Ok(rd) = fs::read_dir(gen.join(module)) {
            let mut v: Vec<PathBuf> = rd.filter_map(|e| e.ok().map(|e| e.path()))
                .filter(|p| p.extension().map_or(false, |x| x == "c")).collect();
            v.sort();
            files.extend(v);
        }
    }
    let (mut applied, mut present) = (0, 0);
    let mut sources: Vec<(PathBuf, String, bool)> = files.into_iter()
        .map(|p| { let s = fs::read_to_string(&p).unwrap_or_default(); (p, s, false) }).collect();
    for (func, pairs) in &wanted {
        let hit = sources.iter().position(|(_, s, _)| find_function(s, func).is_some())
            .ok_or(format!("{func}: definition not found in {}", gen.display()))?;
        let (path, src, dirty) = &mut sources[hit];
        // Generated files written on Windows have CRLF line ends; patch texts use \n.
        let crlf = src.contains("\r\n");
        let fix = |t: &str| -> String {
            if crlf && !t.contains("\r\n") { t.replace('\n', "\r\n") } else { t.to_string() }
        };
        for (old, new, entry) in pairs {
            let (old, new) = (&fix(old), &fix(new));
            let span = find_function(src, func).unwrap();
            let body = &src[span.start..span.end];
            if !new.is_empty() && body.contains(new.as_str()) { present += 1; continue; }
            let n = body.matches(old.as_str()).count();
            if n != 1 {
                return Err(format!("{entry}: {func} in {}: old text found {n} times (want 1): {old:?}", path.display()));
            }
            let patched = body.replacen(old.as_str(), new, 1);
            src.replace_range(span.start..span.end, &patched);
            *dirty = true;
            applied += 1;
        }
    }
    for (path, src, dirty) in &sources {
        if *dirty { fs::write(path, src).map_err(|e| format!("{}: {e}", path.display()))?; }
    }
    println!("genpatch: {applied} applied, {present} already present, {} functions", wanted.len());
    Ok(())
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 3 {
        eprintln!("usage: genpatch <gen dir> <list file>");
        return ExitCode::from(2);
    }
    match run(Path::new(&args[1]), Path::new(&args[2])) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => { eprintln!("genpatch: {e}"); ExitCode::FAILURE }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const SRC: &str = "int FUN_1(int a);\n\nint FUN_1(int a)\n\n{\n  f(a);\n  return 0;\n}\n\nvoid FUN_2(void)\n\n{\n  f(1);\n}\n";
    #[test]
    fn finds_definition_not_prototype() {
        let s = find_function(SRC, "FUN_1").unwrap();
        assert!(SRC[s.start..s.end].starts_with("int FUN_1(int a)\n"));
        assert!(SRC[s.start..s.end].ends_with("}\n"));
        assert!(!SRC[s.start..s.end].contains("FUN_2"));
    }
    #[test]
    fn missing_function() { assert!(find_function(SRC, "FUN_3").is_none()); }
}
