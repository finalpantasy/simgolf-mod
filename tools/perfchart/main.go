// perfchart: draws the before/after bar charts used in performance notes.
//
//	perfchart vbars <in.csv> <out.png> <title> <subtitle>   grouped vertical bars, one group per row
//	perfchart hbars <in.csv> <out.png> <title> <subtitle>   horizontal bars, one pair per row
//
// in.csv rows are "label,before,after" (numbers in the unit named by the
// subtitle; lines starting with # are skipped). The PNG is plain RGBA made with
// the standard image packages and a small bitmap font; no other tools needed.
package main

import (
	"encoding/csv"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"os"
	"strconv"
	"strings"

	"golang.org/x/image/font"
	"golang.org/x/image/font/basicfont"
	"golang.org/x/image/math/fixed"
)

type row struct {
	label         string
	before, after float64
}

var (
	bg      = color.RGBA{250, 250, 247, 255}
	ink     = color.RGBA{34, 38, 44, 255}
	grid    = color.RGBA{222, 224, 226, 255}
	cBefore = color.RGBA{150, 156, 166, 255}
	cAfter  = color.RGBA{18, 140, 126, 255}
)

func text(img *image.RGBA, x, y int, s string, scale int, c color.Color) {
	w := font.MeasureString(basicfont.Face7x13, s).Ceil() + 2
	tmp := image.NewRGBA(image.Rect(0, 0, w, 16))
	d := font.Drawer{Dst: tmp, Src: image.NewUniform(c), Face: basicfont.Face7x13, Dot: fixed.P(0, 12)}
	d.DrawString(s)
	for yy := 0; yy < 16; yy++ {
		for xx := 0; xx < w; xx++ {
			p := tmp.RGBAAt(xx, yy)
			if p.A == 0 {
				continue
			}
			draw.Draw(img, image.Rect(x+xx*scale, y+yy*scale, x+(xx+1)*scale, y+(yy+1)*scale), image.NewUniform(c), image.Point{}, draw.Over)
		}
	}
}

func textW(s string, scale int) int { return (font.MeasureString(basicfont.Face7x13, s).Ceil() + 2) * scale }

func rect(img *image.RGBA, x0, y0, x1, y1 int, c color.Color) {
	draw.Draw(img, image.Rect(x0, y0, x1, y1), image.NewUniform(c), image.Point{}, draw.Src)
}

func read(path string) []row {
	f, err := os.Open(path)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	defer f.Close()
	r := csv.NewReader(f)
	r.Comment = '#'
	r.FieldsPerRecord = -1
	recs, err := r.ReadAll()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	var rows []row
	for _, rec := range recs {
		if len(rec) < 3 {
			continue
		}
		b, e1 := strconv.ParseFloat(strings.TrimSpace(rec[1]), 64)
		a, e2 := strconv.ParseFloat(strings.TrimSpace(rec[2]), 64)
		if e1 != nil || e2 != nil {
			continue
		}
		rows = append(rows, row{strings.TrimSpace(rec[0]), b, a})
	}
	return rows
}

func niceMax(v float64) float64 {
	step := 1.0
	for step*10 < v {
		step *= 10
	}
	for _, m := range []float64{1, 2, 2.5, 5, 10} {
		if step*m >= v {
			return step * m
		}
	}
	return step * 10
}

func header(img *image.RGBA, title, sub string) {
	text(img, 40, 24, title, 3, ink)
	text(img, 40, 78, sub, 2, color.RGBA{90, 96, 104, 255})
}

func legend(img *image.RGBA, x, y int) {
	rect(img, x, y, x+22, y+22, cBefore)
	text(img, x+32, y, "before (v0.1.43)", 2, ink)
	rect(img, x+300, y, x+322, y+22, cAfter)
	text(img, x+332, y, "after", 2, ink)
}

func vbars(rows []row, out, title, sub string) {
	W, H := 1500, 880
	img := image.NewRGBA(image.Rect(0, 0, W, H))
	draw.Draw(img, img.Bounds(), image.NewUniform(bg), image.Point{}, draw.Src)
	header(img, title, sub)
	legend(img, 40, 120)
	left, right, top, bottom := 120, W-40, 200, H-150
	maxv := 0.0
	for _, r := range rows {
		maxv = max(maxv, r.before, r.after)
	}
	top2 := niceMax(maxv * 1.08)
	for i := 0; i <= 5; i++ {
		v := top2 * float64(i) / 5
		y := bottom - int(float64(bottom-top)*v/top2)
		rect(img, left, y, right, y+1, grid)
		s := fmt.Sprintf("%.0f", v)
		text(img, left-12-textW(s, 2), y-12, s, 2, ink)
	}
	rect(img, left, bottom, right, bottom+2, ink)
	gw := (right - left) / len(rows)
	bw := gw / 3
	for i, r := range rows {
		gx := left + i*gw + gw/2 - bw
		for j, v := range []float64{r.before, r.after} {
			c := []color.RGBA{cBefore, cAfter}[j]
			h := int(float64(bottom-top) * v / top2)
			x0 := gx + j*bw
			rect(img, x0+2, bottom-h, x0+bw-2, bottom, c)
			s := fmt.Sprintf("%.0f", v)
			text(img, x0+bw/2-textW(s, 2)/2, bottom-h-30, s, 2, ink)
		}
		if r.before > 0 {
			s := fmt.Sprintf("%+.0f%%", (r.after/r.before-1)*100)
			text(img, left+i*gw+gw/2-textW(s, 2)/2, bottom+60, s, 2, cAfter)
		}
		lines := strings.Split(r.label, "|")
		for k, ln := range lines {
			text(img, left+i*gw+gw/2-textW(ln, 2)/2, bottom+14+k*0, ln, 2, ink)
			break
		}
		if len(lines) > 1 {
			text(img, left+i*gw+gw/2-textW(lines[1], 2)/2, bottom+36, lines[1], 2, color.RGBA{90, 96, 104, 255})
		}
	}
	save(img, out)
}

func hbars(rows []row, out, title, sub string) {
	W := 1500
	rowH := 62
	H := 240 + len(rows)*rowH + 60
	img := image.NewRGBA(image.Rect(0, 0, W, H))
	draw.Draw(img, img.Bounds(), image.NewUniform(bg), image.Point{}, draw.Src)
	header(img, title, sub)
	legend(img, 40, 120)
	left, right, top := 520, W-120, 190
	maxv := 0.0
	for _, r := range rows {
		maxv = max(maxv, r.before, r.after)
	}
	top2 := niceMax(maxv * 1.05)
	for i := 0; i <= 5; i++ {
		v := top2 * float64(i) / 5
		x := left + int(float64(right-left)*v/top2)
		rect(img, x, top, x+1, top+len(rows)*rowH, grid)
		s := fmt.Sprintf("%.0f", v)
		text(img, x-textW(s, 2)/2, top+len(rows)*rowH+8, s, 2, ink)
	}
	for i, r := range rows {
		y := top + i*rowH
		text(img, 40, y+16, r.label, 2, ink)
		for j, v := range []float64{r.before, r.after} {
			c := []color.RGBA{cBefore, cAfter}[j]
			w := int(float64(right-left) * v / top2)
			rect(img, left, y+j*24+4, left+w, y+j*24+24, c)
			text(img, left+w+8, y+j*24+2, fmt.Sprintf("%.1f", v), 2, ink)
		}
	}
	save(img, out)
}

func save(img image.Image, path string) {
	f, err := os.Create(path)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	defer f.Close()
	if err := png.Encode(f, img); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func main() {
	if len(os.Args) != 6 {
		fmt.Fprintln(os.Stderr, "usage: perfchart vbars|hbars <in.csv> <out.png> <title> <subtitle>")
		os.Exit(2)
	}
	rows := read(os.Args[2])
	if len(rows) == 0 {
		fmt.Fprintln(os.Stderr, "no rows")
		os.Exit(1)
	}
	switch os.Args[1] {
	case "vbars":
		vbars(rows, os.Args[3], os.Args[4], os.Args[5])
	case "hbars":
		hbars(rows, os.Args[3], os.Args[4], os.Args[5])
	default:
		fmt.Fprintln(os.Stderr, "mode must be vbars or hbars")
		os.Exit(2)
	}
}
