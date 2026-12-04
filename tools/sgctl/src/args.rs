// Command arguments, the same for the CLI, scripts and MCP: positional words
// plus key=value pairs. A token is key=value when the key is a plain name
// (letters, digits, _ . [ ]), so paths and expressions stay positional.
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Default, Debug, Clone)]
pub struct Args {
    pub pos: Vec<String>,
    pub named: BTreeMap<String, String>,
}

fn is_key(k: &str) -> bool {
    !k.is_empty()
        && k.chars().next().map(|c| c.is_ascii_alphabetic() || c == '_').unwrap_or(false)
        && k.chars().all(|c| c.is_ascii_alphanumeric() || "_.[]".contains(c))
}

impl Args {
    pub fn from_tokens(t: &[String]) -> Args {
        let mut a = Args::default();
        for s in t {
            match s.split_once('=') {
                Some((k, v)) if is_key(k) && !v.starts_with('=') => {
                    a.named.insert(k.to_string(), v.to_string());
                }
                _ => a.pos.push(s.clone()),
            }
        }
        a
    }

    pub fn from_json(v: &Value) -> Args {
        let mut a = Args::default();
        if let Some(o) = v.as_object() {
            for (k, x) in o {
                if k == "args" {
                    match x {
                        Value::Array(xs) => a.pos.extend(xs.iter().map(scalar)),
                        Value::String(s) => a.pos.extend(split_line(s)),
                        _ => {}
                    }
                } else if !x.is_null() {
                    a.named.insert(k.clone(), scalar(x));
                }
            }
        }
        a
    }

    pub fn get(&self, k: &str) -> Option<&str> {
        self.named.get(k).map(String::as_str)
    }

    pub fn num(&self, k: &str) -> Option<f64> {
        self.get(k).and_then(parse_num)
    }

    pub fn flag(&self, k: &str) -> bool {
        matches!(self.get(k), Some("1") | Some("true") | Some("yes") | Some("on"))
    }

    pub fn p(&self, i: usize) -> Option<&str> {
        self.pos.get(i).map(String::as_str)
    }
}

fn scalar(x: &Value) -> String {
    match x {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }
}

/// Numbers as the game writes them: decimal, 0x hex, negative, or true/false.
pub fn parse_num(s: &str) -> Option<f64> {
    let s = s.trim();
    let (neg, t) = match s.strip_prefix('-') {
        Some(r) => (true, r),
        None => (false, s),
    };
    let v = if let Some(h) = t.strip_prefix("0x").or_else(|| t.strip_prefix("0X")) {
        u64::from_str_radix(h, 16).ok().map(|x| x as f64)
    } else if t == "true" {
        Some(1.0)
    } else if t == "false" {
        Some(0.0)
    } else {
        t.parse::<f64>().ok()
    }?;
    Some(if neg { -v } else { v })
}

/// Splits a command line: spaces separate words, "double quotes" group them
/// (\" inside quotes is a quote; other backslashes stay, for Windows paths).
pub fn split_line(line: &str) -> Vec<String> {
    let mut out = vec![];
    let mut cur = String::new();
    let mut has = false;
    let mut q = false;
    let mut it = line.chars().peekable();
    while let Some(c) = it.next() {
        if q {
            if c == '\\' && it.peek() == Some(&'"') {
                cur.push('"');
                it.next();
            } else if c == '"' {
                q = false;
            } else {
                cur.push(c);
            }
        } else if c == '"' {
            q = true;
            has = true;
        } else if c.is_whitespace() {
            if has || !cur.is_empty() {
                out.push(std::mem::take(&mut cur));
                has = false;
            }
        } else {
            cur.push(c);
        }
    }
    if has || !cur.is_empty() {
        out.push(cur);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tokens() {
        let a = Args::from_tokens(&split_line(r#"edit golfer 3 mood=5 "path=C:\x y" card[2]=4 a==b"#));
        assert_eq!(a.pos, vec!["edit", "golfer", "3", "a==b"]);
        assert_eq!(a.get("mood"), Some("5"));
        assert_eq!(a.get("path"), Some(r"C:\x y"));
        assert_eq!(a.get("card[2]"), Some("4"));
        assert_eq!(parse_num("0x10"), Some(16.0));
        assert_eq!(parse_num("-3"), Some(-3.0));
        assert_eq!(split_line(r#"call 0x1 "str:Saved Games\a.srf""#), vec!["call", "0x1", r"str:Saved Games\a.srf"]);
    }
}
