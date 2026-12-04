// Client for the in-game bridge (port/src/port/bridge.c): one TCP connection to
// 127.0.0.1, one JSON object per line each way, replies matched by id.
use serde_json::{json, Map, Value};
use std::io::{BufRead, BufReader, Write};
use std::net::TcpStream;
use std::time::Duration;

pub struct Bridge {
    reader: BufReader<TcpStream>,
    writer: TcpStream,
    next: u64,
    #[allow(dead_code)]
    pub port: u16,
}

impl Bridge {
    pub fn connect(port: u16) -> Result<Bridge, String> {
        let s = TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_secs(5))
            .map_err(|e| format!("bridge: no connection on port {port}: {e}"))?;
        s.set_nodelay(true).ok();
        let r = s.try_clone().map_err(|e| e.to_string())?;
        Ok(Bridge { reader: BufReader::new(r), writer: s, next: 1, port })
    }

    /// Sends {id, cmd, ...args} and waits for the reply with the same id.
    pub fn request_t(&mut self, cmd: &str, args: Value, timeout: Duration) -> Result<Value, String> {
        let id = self.next;
        self.next += 1;
        let mut m = match args {
            Value::Object(m) => m,
            Value::Null => Map::new(),
            _ => return Err("bridge args must be an object".into()),
        };
        m.insert("id".into(), json!(id));
        m.insert("cmd".into(), json!(cmd));
        let line = Value::Object(m).to_string() + "\n";
        self.writer.write_all(line.as_bytes()).map_err(|e| format!("bridge write: {e}"))?;
        self.reader.get_ref().set_read_timeout(Some(timeout)).ok();
        let mut buf = String::new();
        loop {
            buf.clear();
            match self.reader.read_line(&mut buf) {
                Ok(0) => return Err("bridge connection closed (the game exited?)".into()),
                Ok(_) => {}
                Err(e) => {
                    return Err(format!(
                        "bridge: \"{cmd}\" got no answer in {} ms (game busy, loading or stuck): {e}",
                        timeout.as_millis()
                    ))
                }
            }
            let v: Value = match serde_json::from_str(buf.trim()) {
                Ok(v) => v,
                Err(_) => continue,
            };
            let rid = v.get("id").and_then(|x| x.as_u64().or_else(|| x.as_str().and_then(|s| s.parse().ok())));
            if rid != Some(id) {
                continue;
            }
            if v.get("ok").and_then(Value::as_bool) == Some(true) {
                return Ok(v);
            }
            return Err(v.get("error").and_then(Value::as_str).unwrap_or("bridge error").to_string());
        }
    }

    pub fn request(&mut self, cmd: &str, args: Value) -> Result<Value, String> {
        self.request_t(cmd, args, Duration::from_secs(30))
    }

    pub fn peek_i(&mut self, addr: u32, ty: &str) -> Result<i64, String> {
        let v = self.request("peek", json!({"addr": addr, "type": ty}))?;
        v["value"].as_f64().map(|f| f as i64).ok_or_else(|| "peek: no value".into())
    }

    pub fn peek_bytes(&mut self, addr: u32, len: usize) -> Result<Vec<u8>, String> {
        let mut out = Vec::with_capacity(len);
        let mut off = 0usize;
        while off < len {
            let n = (len - off).min(65536);
            let v = self.request("peek", json!({"addr": addr as usize + off, "type": "bytes", "len": n}))?;
            let hex = v["value"].as_str().ok_or("peek: no bytes")?;
            if hex.len() < n * 2 {
                return Err(format!("peek: {:08x} readable for {} bytes only", addr as usize + off, hex.len() / 2));
            }
            for i in 0..n {
                out.push(u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).map_err(|e| e.to_string())?);
            }
            off += n;
        }
        Ok(out)
    }

    pub fn peek_str(&mut self, addr: u32, len: usize) -> Result<String, String> {
        let v = self.request("peek", json!({"addr": addr, "type": "str", "len": len}))?;
        Ok(v["value"].as_str().unwrap_or("").to_string())
    }

    pub fn poke(&mut self, addr: u32, ty: &str, value: f64) -> Result<Value, String> {
        self.request("poke", json!({"addr": addr, "type": ty, "value": value}))
    }

    pub fn poke_bytes(&mut self, addr: u32, bytes: &[u8]) -> Result<(), String> {
        // The bridge parses a value into a 4 KB buffer: 1500 bytes of hex per poke.
        for (i, chunk) in bytes.chunks(1500).enumerate() {
            let hex: String = chunk.iter().map(|b| format!("{b:02x}")).collect();
            self.request("poke", json!({"addr": addr as usize + i * 1500, "type": "bytes", "value": hex}))?;
        }
        Ok(())
    }

    pub fn call(&mut self, addr: u32, args: &[i64]) -> Result<u32, String> {
        let v = self.request_t("call", json!({"addr": addr, "args": args}), Duration::from_secs(60))?;
        Ok(v["result"].as_f64().unwrap_or(0.0) as u32)
    }

    /// A NUL-terminated string in game memory from the game's own malloc
    /// (golf.exe 0x4a504f); free with free_game.
    pub fn alloc_str(&mut self, s: &str) -> Result<u32, String> {
        let n = s.len() + 1;
        let p = self.call(0x4a504f, &[n.max(16) as i64])?;
        if p == 0 {
            return Err("game malloc returned 0".into());
        }
        let mut b = s.as_bytes().to_vec();
        b.push(0);
        self.poke_bytes(p, &b)?;
        Ok(p)
    }

    pub fn free_game(&mut self, p: u32) {
        let _ = self.call(0x4a4ffc, &[p as i64]);
    }
}
