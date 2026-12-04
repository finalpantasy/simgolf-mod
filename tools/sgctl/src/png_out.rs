// BMP (what the bridge writes) to PNG (what chats and image viewers want).
use std::fs;
use std::path::Path;

fn u16le(b: &[u8], o: usize) -> u32 {
    b[o] as u32 | (b[o + 1] as u32) << 8
}
fn u32le(b: &[u8], o: usize) -> u32 {
    u16le(b, o) | u16le(b, o + 2) << 16
}

/// Uncompressed 8 (palette), 24 or 32 bit BMP to RGB pixels: (width, height, rgb).
pub fn read_bmp(b: &[u8]) -> Result<(u32, u32, Vec<u8>), String> {
    if b.len() < 54 || &b[0..2] != b"BM" {
        return Err("not a BMP".into());
    }
    let data = u32le(b, 10) as usize;
    let hdr = u32le(b, 14) as usize;
    let w = u32le(b, 18) as i32;
    let h = u32le(b, 22) as i32;
    let bpp = u16le(b, 28);
    let comp = u32le(b, 30);
    if comp != 0 && comp != 3 {
        return Err(format!("compressed BMP ({comp}) not supported"));
    }
    let (w, top_down, h) = (w.unsigned_abs(), h < 0, h.unsigned_abs());
    let row = ((w as usize * bpp as usize + 31) / 32) * 4;
    let pal = 14 + hdr;
    let mut out = Vec::with_capacity((w * h * 3) as usize);
    for y in 0..h as usize {
        let sy = if top_down { y } else { h as usize - 1 - y };
        let r0 = data + sy * row;
        if r0 + row > b.len() {
            return Err("BMP is cut short".into());
        }
        let r = &b[r0..r0 + row];
        for x in 0..w as usize {
            let (bl, g, rd) = match bpp {
                24 => (r[x * 3], r[x * 3 + 1], r[x * 3 + 2]),
                32 => (r[x * 4], r[x * 4 + 1], r[x * 4 + 2]),
                8 => {
                    let p = pal + r[x] as usize * 4;
                    (b[p], b[p + 1], b[p + 2])
                }
                _ => return Err(format!("{bpp}-bit BMP not supported")),
            };
            out.extend_from_slice(&[rd, g, bl]);
        }
    }
    Ok((w, h, out))
}

pub fn bmp_to_png(bmp: &Path, png: &Path) -> Result<(u32, u32), String> {
    let b = fs::read(bmp).map_err(|e| format!("{}: {e}", bmp.display()))?;
    let (w, h, rgb) = read_bmp(&b)?;
    if let Some(d) = png.parent() {
        fs::create_dir_all(d).ok();
    }
    let f = fs::File::create(png).map_err(|e| format!("{}: {e}", png.display()))?;
    let mut enc = png::Encoder::new(std::io::BufWriter::new(f), w, h);
    enc.set_color(png::ColorType::Rgb);
    enc.set_depth(png::BitDepth::Eight);
    enc.set_compression(png::Compression::Fast);
    let mut wr = enc.write_header().map_err(|e| e.to_string())?;
    wr.write_image_data(&rgb).map_err(|e| e.to_string())?;
    Ok((w, h))
}

pub fn base64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut s = String::with_capacity((data.len() + 2) / 3 * 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        s.push(T[(n >> 18) as usize & 63] as char);
        s.push(T[(n >> 12) as usize & 63] as char);
        s.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        s.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn b64_and_bmp() {
        assert_eq!(base64(b"Man"), "TWFu");
        assert_eq!(base64(b"Ma"), "TWE=");
        assert_eq!(base64(b"M"), "TQ==");
        // 2x1 24-bit bottom-up: blue, red
        let mut b = vec![0u8; 54];
        b[0] = b'B';
        b[1] = b'M';
        b[10] = 54;
        b[14] = 40;
        b[18] = 2;
        b[22] = 1;
        b[28] = 24;
        b.extend_from_slice(&[255, 0, 0, 0, 0, 255, 0, 0]);
        let (w, h, rgb) = read_bmp(&b).unwrap();
        assert_eq!((w, h), (2, 1));
        assert_eq!(rgb, vec![0, 0, 255, 255, 0, 0]);
    }
}
