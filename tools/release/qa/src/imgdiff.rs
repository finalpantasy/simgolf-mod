//! PNG load/save, box downscale and a perceptual (CIE Lab) screenshot diff.
//!
//! A screenshot is first shrunk by an integer factor to at most `MAX_W` pixels
//! wide (baselines are stored at that size, so they stay small), blurred a
//! little so anti-aliasing and dithering do not count, and compared per pixel
//! as a CIE76 delta E. A pixel "changed" when its delta E passes `PIXEL_DE`.

use std::fs::File;
use std::io::{BufReader, BufWriter};
use std::path::Path;

pub const MAX_W: usize = 400;
pub const PIXEL_DE: f32 = 8.0;

#[derive(Clone)]
pub struct Img {
    pub w: usize,
    pub h: usize,
    pub rgb: Vec<u8>, // w*h*3
}

#[derive(Clone, Debug, Default)]
pub struct Diff {
    pub size_mismatch: bool,
    pub changed_frac: f64, // fraction of pixels with delta E over PIXEL_DE
    pub mean_de: f64,
    pub max_block_de: f64, // worst 16x16 block mean delta E
}

pub fn load(path: &Path) -> Result<Img, String> {
    let f = File::open(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let mut dec = png::Decoder::new(BufReader::new(f));
    dec.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut rd = dec.read_info().map_err(|e| format!("{}: {e}", path.display()))?;
    let mut buf = vec![0u8; rd.output_buffer_size()];
    let info = rd.next_frame(&mut buf).map_err(|e| format!("{}: {e}", path.display()))?;
    let (w, h) = (info.width as usize, info.height as usize);
    let n = info.color_type.samples();
    let mut rgb = Vec::with_capacity(w * h * 3);
    for p in buf[..info.buffer_size()].chunks(n) {
        match n {
            1 | 2 => rgb.extend_from_slice(&[p[0], p[0], p[0]]),
            _ => rgb.extend_from_slice(&p[..3]),
        }
    }
    Ok(Img { w, h, rgb })
}

pub fn save(path: &Path, img: &Img) -> Result<(), String> {
    if let Some(d) = path.parent() {
        std::fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    let f = File::create(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let mut enc = png::Encoder::new(BufWriter::new(f), img.w as u32, img.h as u32);
    enc.set_color(png::ColorType::Rgb);
    enc.set_depth(png::BitDepth::Eight);
    enc.set_compression(png::Compression::Best);
    let mut w = enc.write_header().map_err(|e| e.to_string())?;
    w.write_image_data(&img.rgb).map_err(|e| e.to_string())
}

/// `cur` with the masked areas (fractions of the frame) taken from `base`, so they never count as changed.
pub fn masked(base: &Img, cur: &Img, areas: &[(f64, f64, f64, f64)]) -> Img {
    let mut out = cur.clone();
    if base.w != cur.w || base.h != cur.h {
        return out;
    }
    for (x0, y0, x1, y1) in areas {
        let (xa, xb) = ((x0 * cur.w as f64) as usize, ((x1 * cur.w as f64) as usize).min(cur.w));
        let (ya, yb) = ((y0 * cur.h as f64) as usize, ((y1 * cur.h as f64) as usize).min(cur.h));
        for y in ya..yb {
            let i = (y * cur.w + xa) * 3;
            let j = (y * cur.w + xb) * 3;
            out.rgb[i..j].copy_from_slice(&base.rgb[i..j]);
        }
    }
    out
}

/// Self-test helper (`--break-shot`): a white box over the middle of the frame, about 11% of its area.
pub fn paint_box(img: &mut Img) {
    let (bw, bh) = (img.w / 3, img.h / 3);
    let (x0, y0) = (img.w / 2 - bw / 2, img.h / 2 - bh / 2);
    for y in y0..y0 + bh {
        for x in x0..x0 + bw {
            let i = (y * img.w + x) * 3;
            img.rgb[i..i + 3].copy_from_slice(&[250, 250, 250]);
        }
    }
}

/// Box downscale by the smallest integer factor that brings the width to MAX_W or less.
pub fn shrink(img: &Img) -> Img {
    let k = img.w.div_ceil(MAX_W).max(1);
    if k == 1 {
        return img.clone();
    }
    let (w, h) = (img.w / k, img.h / k);
    let mut rgb = vec![0u8; w * h * 3];
    for y in 0..h {
        for x in 0..w {
            let mut s = [0u32; 3];
            for dy in 0..k {
                for dx in 0..k {
                    let i = ((y * k + dy) * img.w + x * k + dx) * 3;
                    for c in 0..3 {
                        s[c] += img.rgb[i + c] as u32;
                    }
                }
            }
            for c in 0..3 {
                rgb[(y * w + x) * 3 + c] = (s[c] / (k * k) as u32) as u8;
            }
        }
    }
    Img { w, h, rgb }
}

fn lin(c: u8) -> f32 {
    let v = c as f32 / 255.0;
    if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
}

fn lab_of(rgb: &[u8], lut: &[f32; 256]) -> [f32; 3] {
    let (r, g, b) = (lut[rgb[0] as usize], lut[rgb[1] as usize], lut[rgb[2] as usize]);
    let x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
    let y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
    let f = |t: f32| if t > 0.008856 { t.cbrt() } else { 7.787 * t + 16.0 / 116.0 };
    let (fx, fy, fz) = (f(x), f(y), f(z));
    [116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz)]
}

fn lab_image(img: &Img) -> Vec<[f32; 3]> {
    let mut lut = [0f32; 256];
    for (i, v) in lut.iter_mut().enumerate() {
        *v = lin(i as u8);
    }
    // 3x3 box blur in Lab space (edges clamp) so one-pixel jitter is not a change.
    let raw: Vec<[f32; 3]> = img.rgb.chunks(3).map(|p| lab_of(p, &lut)).collect();
    let (w, h) = (img.w as i64, img.h as i64);
    let mut out = vec![[0f32; 3]; raw.len()];
    for y in 0..h {
        for x in 0..w {
            let mut s = [0f32; 3];
            for dy in -1..=1 {
                for dx in -1..=1 {
                    let p = raw[((y + dy).clamp(0, h - 1) * w + (x + dx).clamp(0, w - 1)) as usize];
                    for c in 0..3 {
                        s[c] += p[c];
                    }
                }
            }
            out[(y * w + x) as usize] = [s[0] / 9.0, s[1] / 9.0, s[2] / 9.0];
        }
    }
    out
}

/// Compare `cur` with `base` (both already shrunk). Returns the numbers and a diff picture:
/// the current frame dimmed, changed pixels in red (brighter = bigger delta E).
pub fn compare(base: &Img, cur: &Img) -> (Diff, Img) {
    if base.w != cur.w || base.h != cur.h {
        let mut d = cur.clone();
        for p in d.rgb.chunks_mut(3) {
            p[0] = 255;
        }
        return (Diff { size_mismatch: true, changed_frac: 1.0, mean_de: 99.0, max_block_de: 99.0 }, d);
    }
    let (a, b) = (lab_image(base), lab_image(cur));
    let (w, h) = (cur.w, cur.h);
    let mut out = vec![0u8; w * h * 3];
    let (mut changed, mut sum) = (0usize, 0f64);
    let mut de_map = vec![0f32; w * h];
    for i in 0..w * h {
        let d = ((a[i][0] - b[i][0]).powi(2) + (a[i][1] - b[i][1]).powi(2) + (a[i][2] - b[i][2]).powi(2)).sqrt();
        de_map[i] = d;
        sum += d as f64;
        let g = (cur.rgb[i * 3] as u32 * 3 + cur.rgb[i * 3 + 1] as u32 * 6 + cur.rgb[i * 3 + 2] as u32) / 10;
        let dim = (g * 35 / 100) as u8;
        if d > PIXEL_DE {
            changed += 1;
            let k = ((d - PIXEL_DE) * 8.0).min(155.0) as u8;
            out[i * 3] = 100 + k;
            out[i * 3 + 1] = dim / 2;
            out[i * 3 + 2] = dim / 2;
        } else {
            out[i * 3] = dim;
            out[i * 3 + 1] = dim;
            out[i * 3 + 2] = dim;
        }
    }
    let mut max_block = 0f64;
    for by in (0..h).step_by(16) {
        for bx in (0..w).step_by(16) {
            let (mut s, mut n) = (0f64, 0f64);
            for y in by..(by + 16).min(h) {
                for x in bx..(bx + 16).min(w) {
                    s += de_map[y * w + x] as f64;
                    n += 1.0;
                }
            }
            max_block = max_block.max(s / n);
        }
    }
    let n = (w * h) as f64;
    (Diff { size_mismatch: false, changed_frac: changed as f64 / n, mean_de: sum / n, max_block_de: max_block }, Img { w, h, rgb: out })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn flat(w: usize, h: usize, c: [u8; 3]) -> Img {
        Img { w, h, rgb: (0..w * h).flat_map(|_| c).collect() }
    }

    #[test]
    fn identical_frames_do_not_differ() {
        let a = flat(64, 48, [30, 120, 60]);
        let (d, _) = compare(&a, &a);
        assert_eq!(d.changed_frac, 0.0);
        assert!(d.mean_de < 1e-6);
    }

    #[test]
    fn small_brightness_drift_is_tolerated() {
        let (d, _) = compare(&flat(64, 48, [100, 100, 100]), &flat(64, 48, [102, 101, 100]));
        assert_eq!(d.changed_frac, 0.0);
    }

    #[test]
    fn a_missing_panel_is_a_change() {
        let a = flat(64, 48, [30, 120, 60]);
        let mut b = a.clone();
        for y in 10..30 {
            for x in 10..40 {
                let i = (y * 64 + x) * 3;
                b.rgb[i..i + 3].copy_from_slice(&[240, 240, 240]);
            }
        }
        let (d, pic) = compare(&a, &b);
        assert!(d.changed_frac > 0.15, "{}", d.changed_frac);
        assert!(pic.rgb[(20 * 64 + 20) * 3] > 100);
    }

    #[test]
    fn masked_areas_never_count() {
        let a = flat(40, 40, [10, 10, 10]);
        let b = flat(40, 40, [250, 250, 250]);
        let (d, _) = compare(&a, &masked(&a, &b, &[(0.0, 0.0, 1.0, 1.0)]));
        assert_eq!(d.changed_frac, 0.0);
        let (d, _) = compare(&a, &masked(&a, &b, &[(0.0, 0.0, 0.5, 1.0)]));
        assert!(d.changed_frac > 0.4 && d.changed_frac < 0.6, "{}", d.changed_frac);
    }

    #[test]
    fn size_change_is_flagged_and_shrink_caps_width() {
        let (d, _) = compare(&flat(10, 10, [0; 3]), &flat(12, 10, [0; 3]));
        assert!(d.size_mismatch);
        let s = shrink(&flat(800, 600, [9, 9, 9]));
        assert_eq!((s.w, s.h), (400, 300));
        let s = shrink(&flat(1920, 1080, [9, 9, 9]));
        assert!(s.w <= MAX_W);
    }
}
