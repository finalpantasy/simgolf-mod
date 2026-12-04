// Record layouts of golf.exe's tables, read from port/src/port/debug_layouts.inc
// (generated from the RE database for the debug overlay), so this tool and the
// overlay share one source of field names and offsets.
use serde_json::{json, Value};

const INC: &str = include_str!("../../../port/src/port/debug_layouts.inc");

#[derive(Debug, Clone)]
pub struct Field {
    pub off: usize,
    pub size: usize,
    pub signed: bool,
    pub name: String,
    pub ty: String,
    pub note: String,
}

#[derive(Debug, Clone)]
pub struct Table {
    pub name: &'static str,
    pub base: u32,
    pub stride: usize,
    pub count: usize,
    pub fields: Vec<Field>,
}

pub struct Layouts {
    pub tables: Vec<Table>,
}

fn define(name: &str) -> Option<u64> {
    for l in INC.lines() {
        let l = l.trim();
        if let Some(r) = l.strip_prefix("#define ") {
            let mut it = r.split_whitespace();
            if it.next() == Some(name) {
                let v = it.next()?;
                return match v.strip_prefix("0x") {
                    Some(h) => u64::from_str_radix(h, 16).ok(),
                    None => v.parse().ok(),
                };
            }
        }
    }
    None
}

fn parse_fields(array: &str) -> Vec<Field> {
    let mut out = vec![];
    let mut inside = false;
    for l in INC.lines() {
        let t = l.trim();
        if t.starts_with("static const DbgField") {
            inside = t.contains(array);
            continue;
        }
        if !inside {
            continue;
        }
        if t.starts_with("};") {
            break;
        }
        // {off, size, sign, "name", "type", "note"},
        let Some(body) = t.strip_prefix('{') else { continue };
        let nums: Vec<&str> = body.splitn(4, ',').collect();
        if nums.len() < 4 {
            continue;
        }
        let quoted: Vec<String> = body.split('"').skip(1).step_by(2).map(|s| s.to_string()).collect();
        if quoted.len() < 2 {
            continue;
        }
        out.push(Field {
            off: nums[0].trim().parse().unwrap_or(0),
            size: nums[1].trim().parse().unwrap_or(0),
            signed: nums[2].trim() == "1",
            name: quoted[0].clone(),
            ty: quoted[1].clone(),
            note: quoted.get(2).cloned().unwrap_or_default(),
        });
    }
    out
}

impl Layouts {
    pub fn load() -> Layouts {
        let mk = |name: &'static str, key: &str, array: &str, count: Option<usize>| Table {
            name,
            base: define(&format!("DBG_{key}_BASE")).unwrap_or(0) as u32,
            stride: define(&format!("DBG_{key}_STRIDE")).unwrap_or(0) as usize,
            count: count.unwrap_or(define(&format!("DBG_{key}_COUNT")).unwrap_or(0) as usize),
            fields: parse_fields(array),
        };
        Layouts {
            tables: vec![
                // slots 152..155 are scratch (player pro, previews)
                mk("golfer", "GOLFER", "dbg_golfer_fields", Some(152)),
                mk("hole", "HOLE", "dbg_hole_fields", None),
                // the new roster relocates membership to 129 profiles (port/src/port/roster.h)
                mk("member", "MEMBER", "dbg_member_fields", Some(129)),
                mk("staff", "EMPLOYEE", "dbg_employee_fields", None),
            ],
        }
    }

    pub fn table(&self, name: &str) -> Result<&Table, String> {
        let n = match name {
            "golfers" => "golfer",
            "holes" => "hole",
            "members" | "profile" | "profiles" => "member",
            "employee" | "employees" => "staff",
            x => x,
        };
        self.tables
            .iter()
            .find(|t| t.name == n)
            .ok_or_else(|| format!("no table {name} (golfer, hole, member, staff)"))
    }
}

impl Table {
    pub fn field(&self, name: &str) -> Result<&Field, String> {
        self.fields.iter().find(|f| f.name == name).ok_or_else(|| {
            let names: Vec<&str> = self.fields.iter().map(|f| f.name.as_str()).collect();
            format!("{} has no field {name}; fields: {}", self.name, names.join(" "))
        })
    }

    /// Whether a record is in use (the debug overlay's rule per table).
    pub fn active(&self, rec: &[u8]) -> bool {
        match self.name {
            "golfer" => rec[0x21] != 0,
            "hole" => rec[0] != 0,
            "member" => rec[2] != 0 || rec[0x29] != 0 || rec[0x2a] != 0 || rec[0x2b] != 0,
            "staff" => rec[0x12] != 0,
            _ => true,
        }
    }
}

fn elem(ty: &str) -> (usize, bool) {
    let t = ty.trim();
    let inner = if let Some(r) = t.strip_prefix('[') {
        r.split(';').next().unwrap_or("").trim()
    } else if let Some(r) = t.strip_prefix("Vec<") {
        r.trim_end_matches('>')
    } else {
        t
    };
    let inner = inner.trim_start_matches('(').split(',').next().unwrap_or("").trim();
    match inner {
        "u8" | "byte" => (1, false),
        "i8" | "char" => (1, true),
        "u16" => (2, false),
        "i16" => (2, true),
        "u32" => (4, false),
        _ => (4, true),
    }
}

impl Field {
    pub fn is_str(&self) -> bool {
        self.ty == "char[]"
    }
    pub fn is_array(&self) -> bool {
        !self.is_str() && (self.ty.starts_with('[') || self.ty.starts_with('(') || self.ty.starts_with("Vec<"))
    }
    pub fn elem(&self) -> (usize, bool) {
        elem(&self.ty)
    }
}

pub fn read_int(b: &[u8], size: usize, signed: bool) -> i64 {
    let n = size.min(4).min(b.len());
    let mut v: u64 = 0;
    for i in 0..n {
        v |= (b[i] as u64) << (8 * i);
    }
    if signed && n > 0 && n < 8 && (v >> (8 * n - 1)) & 1 == 1 {
        v |= !0u64 << (8 * n);
    }
    v as i64
}

pub fn decode(f: &Field, rec: &[u8]) -> Value {
    let end = (f.off + f.size).min(rec.len());
    let b = &rec[f.off.min(end)..end];
    if f.is_str() {
        let n = b.iter().position(|&c| c == 0).unwrap_or(b.len());
        return json!(String::from_utf8_lossy(&b[..n]));
    }
    if f.is_array() {
        let (es, sg) = f.elem();
        return json!(b.chunks(es).filter(|c| c.len() == es).map(|c| read_int(c, es, sg)).collect::<Vec<_>>());
    }
    json!(read_int(b, f.size, f.signed))
}

/// Bytes to write for `field` or `field[i]` = value: (offset in record, bytes).
pub fn encode(f: &Field, index: Option<usize>, value: &str) -> Result<(usize, Vec<u8>), String> {
    if f.is_str() {
        let mut v = value.as_bytes().to_vec();
        if v.len() + 1 > f.size {
            return Err(format!("{} holds {} characters", f.name, f.size - 1));
        }
        v.push(0);
        return Ok((f.off, v));
    }
    let x = crate::args::parse_num(value).ok_or_else(|| format!("{}: not a number: {value}", f.name))? as i64;
    let (off, size) = if f.is_array() {
        let (es, _) = f.elem();
        let i = index.ok_or_else(|| format!("{} is an array: write {}[i]=value", f.name, f.name))?;
        if (i + 1) * es > f.size {
            return Err(format!("{}[{i}] is past its {} elements", f.name, f.size / es));
        }
        (f.off + i * es, es)
    } else {
        (f.off, f.size.min(4))
    };
    Ok((off, (0..size).map(|k| ((x >> (8 * k)) & 0xff) as u8).collect()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn layouts_parse() {
        let l = Layouts::load();
        let g = l.table("golfer").unwrap();
        assert_eq!(g.base, 0x5794b8);
        assert_eq!(g.stride, 0x100);
        assert_eq!(g.field("hole").unwrap().off, 0x21);
        assert_eq!(g.field("roster").unwrap().off, 0xb6);
        let m = l.table("member").unwrap();
        assert_eq!(m.field("gone").unwrap().off, 0x29);
        assert_eq!(l.table("staff").unwrap().stride, 0x4c);
        let mut rec = vec![0u8; 0x100];
        rec[0xa4] = 0xfe;
        rec[0xa5] = 0xff;
        assert_eq!(decode(g.field("mood").unwrap(), &rec), json!(-2));
        let (o, b) = encode(g.field("card").unwrap(), Some(2), "5").unwrap();
        assert_eq!((o, b), (35 + 2, vec![5u8]));
    }
}
