// Frosted Mint "Share courses" page, draw side, see ui_share.h.
#include "port/ui/ui_share.h"

#include <ctype.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define S(v) ui_s(c, (v))

void ui_share_init(ShareUi *s) {
  memset(s, 0, sizeof *s);
  s->focus = 1;
  s->selected = -1;
}

static int printable(SDL_Keycode k, int mods) {
  int shift = (mods & KMOD_SHIFT) != 0;
  if (k >= 'a' && k <= 'z') return shift ? toupper((int)k) : (int)k;
  if (k >= '0' && k <= '9') return shift ? (k == '9' ? '(' : k == '0' ? ')' : 0) : (int)k;
  if (k >= SDLK_KP_1 && k <= SDLK_KP_9) return '1' + (int)(k - SDLK_KP_1);
  if (k == SDLK_KP_0) return '0';
  if (k == SDLK_SPACE) return ' ';
  if (k == SDLK_MINUS) return shift ? '_' : '-';
  if (k == SDLK_PERIOD && !shift) return '.';
  if (k == SDLK_QUOTE && !shift) return '\'';
  return 0;
}

int ui_share_key(ShareUi *s, SDL_Keycode k, int mods) {
  if (k == SDLK_ESCAPE) {
    s->req_close = 1;
    return 1;
  }
  if (k == SDLK_TAB) {
    if (s->tab == 0) s->focus = s->focus == 1 ? 2 : 1;
    return 1;
  }
  if (s->tab == 1) {
    if (k == SDLK_DOWN && s->selected + 1 < s->nitems) s->selected++;
    else if (k == SDLK_UP && s->selected > 0) s->selected--;
    else if ((k == SDLK_RETURN || k == SDLK_KP_ENTER) && s->selected >= 0 && !s->busy) s->req_import = 1;
    else if (k == SDLK_F5) s->req_refresh = 1;
    return 1;
  }
  char *f = s->focus == 2 ? s->designer : s->name;
  size_t cap = s->focus == 2 ? sizeof s->designer - 1 : sizeof s->name - 1;
  size_t n = strlen(f);
  if (k == SDLK_RETURN || k == SDLK_KP_ENTER) {
    if (s->focus == 1) s->focus = 2;
    else if (s->live_ok && !s->busy) s->req_export = 1;
    return 1;
  }
  if (k == SDLK_BACKSPACE) {
    if (n) f[n - 1] = 0;
    return 1;
  }
  int ch = printable(k, mods);
  if (ch && n < cap) f[n] = (char)ch, f[n + 1] = 0;
  return 1;
}

// ------------------------------------------------------------------ helpers

static void field_box(UiCtx *c, UiRect r, const char *text, const char *placeholder, int focus, double now, int disabled) {
  const UiTokens *t = ui_tokens(c);
  uid_rrect(ui_drawer(c), r, S(t->radius_control), t->surface_inset);
  uid_rrect_stroke(ui_drawer(c), r, S(t->radius_control), focus ? fmaxf(2, S(2)) : fmaxf(1, S(1)), focus ? t->accent : t->surface_inset_border);
  UiRect in = ui_inset(r, S(16), 0, S(16), 0);
  if (text[0]) ui_text_fit(c, in, UI_TYPE_BODY, disabled ? t->text_tertiary : t->text_primary, text, 0);
  else ui_text_in(c, in, UI_TYPE_BODY, t->text_tertiary, placeholder, 0);
  if (focus && !disabled && fmodf((float)(now / 530.0), 2.0f) < 1.0f) {
    float tw = text[0] ? fminf(ui_text_width(c, UI_TYPE_BODY, text), in.w) : 0;
    uid_rrect(ui_drawer(c), ui_rect(in.x + tw + S(2), r.y + S(11), fmaxf(1, S(2)), r.h - S(22)), 1, t->accent);
  }
}

static int wrap(UiCtx *c, int style, const char *text, float w, char lines[][200], int max) {
  int n = 0;
  const char *p = text;
  while (*p && n < max) {
    char cur[200] = "";
    int clen = 0;
    while (*p) {
      const char *e = p;
      while (*e && *e != ' ') e++;
      char word[120];
      int wl = (int)(e - p) < 119 ? (int)(e - p) : 119;
      memcpy(word, p, (size_t)wl);
      word[wl] = 0;
      char test[330];
      snprintf(test, sizeof test, "%s%s%s", cur, clen ? " " : "", word);
      if (clen && ui_text_width(c, style, test) > w) break;
      snprintf(cur, sizeof cur, "%.199s", test);
      clen = (int)strlen(cur);
      p = e;
      while (*p == ' ') p++;
    }
    snprintf(lines[n++], 200, "%s", cur);
  }
  return n;
}

static float para(UiCtx *c, float x, float y, float w, int style, UiColor col, const char *text, int maxlines) {
  char lines[8][200];
  if (maxlines > 8) maxlines = 8;
  int n = wrap(c, style, text, w, lines, maxlines);
  UiFont f = ui_font(c, style);
  for (int i = 0; i < n; i++) ui_text_in(c, ui_rect(x, y + (float)i * f.line, w, f.line), style, col, lines[i], 0);
  return (float)n * f.line;
}

static void kv(UiCtx *c, float x, float *y, float w, const char *k, const char *v) {
  const UiTokens *t = ui_tokens(c);
  ui_text_in(c, ui_rect(x, *y, S(130), S(24)), UI_TYPE_CAPTION, t->text_secondary, k, 0);
  ui_text_fit(c, ui_rect(x + S(130), *y, w - S(130), S(24)), UI_TYPE_LABEL, t->text_primary, v, 0);
  *y += S(26);
}

static void picture(UiCtx *c, UiRect r, SDL_Texture *tex, const char *empty) {
  const UiTokens *t = ui_tokens(c);
  uid_rrect(ui_drawer(c), r, S(t->radius_control), t->surface_inset);
  if (tex) {
    int tw = 0, th = 0;
    SDL_QueryTexture(tex, NULL, NULL, &tw, &th);
    float k = fminf((r.w - S(8)) / (float)tw, (r.h - S(8)) / (float)th);
    UiRect d = ui_center(r, (float)tw * k, (float)th * k);
    uid_image(ui_drawer(c), tex, NULL, d, S(8), (UiColor){255, 255, 255, 255});
  } else ui_text_in(c, r, UI_TYPE_CAPTION, t->text_tertiary, empty, 0.5f);
  uid_rrect_stroke(ui_drawer(c), r, S(t->radius_control), fmaxf(1, S(1)), t->surface_inset_border);
}

// ------------------------------------------------------------------ the two tabs

static void draw_share(UiCtx *c, ShareUi *s, UiRect in, double now) {
  const UiTokens *t = ui_tokens(c);
  float gap = S(32), lw = floorf((in.w - gap) * 0.46f), rx = in.x + lw + gap, rw = in.w - lw - gap;
  float y = in.y;
  ui_text_in(c, ui_rect(in.x, y, lw, S(22)), UI_TYPE_CAPTION, t->text_secondary, "Course name", 0);
  y += S(28);
  UiRect nb = ui_rect(in.x, y, lw, S(48));
  s->log_name = nb;
  ui_hit(c, nb, S(t->radius_control), ui_id("share.name"), UI_HIT_BLOCK | UI_HIT_INTERACT);
  if (ui_clicked(c, ui_id("share.name"))) s->focus = 1;
  field_box(c, nb, s->name, "My course", s->focus == 1, now, !s->live_ok);
  y += S(64);
  ui_text_in(c, ui_rect(in.x, y, lw, S(22)), UI_TYPE_CAPTION, t->text_secondary, "Designer (shown to the players who get it)", 0);
  y += S(28);
  UiRect db = ui_rect(in.x, y, lw, S(48));
  s->log_designer = db;
  ui_hit(c, db, S(t->radius_control), ui_id("share.designer"), UI_HIT_BLOCK | UI_HIT_INTERACT);
  if (ui_clicked(c, ui_id("share.designer"))) s->focus = 2;
  field_box(c, db, s->designer, "Your name or handle", s->focus == 2, now, !s->live_ok);
  y += S(70);
  y += para(c, in.x, y, lw, UI_TYPE_CAPTION, t->text_secondary,
            "The file holds the course layout and what it needs to open (not your cash or your save list). The game checks it again on the other end. "
            "Anyone who loads it plays it as a sandbox course.", 5) + S(18);
  UiRect eb = ui_rect(in.x, y, S(240), S(50));
  s->log_export = eb;
  if (ui_button(c, ui_id("share.export"), eb, s->busy ? "Working..." : "Share course", UI_ICON_UP, UI_BTN_PRIMARY, (!s->live_ok || s->busy) ? UI_DISABLED : 0)) s->req_export = 1;
  UiRect fb = ui_rect(eb.x + eb.w + S(12), y, S(250), S(50));
  s->log_folder = fb;
  if (ui_button(c, ui_id("share.folder"), fb, "Open folder", UI_ICON_FOLDER, UI_BTN_PILL, 0)) s->req_folder = 1;
  y += S(66);
  if (s->status[0]) para(c, in.x, y, lw, UI_TYPE_BODY, s->status_err ? t->danger : t->accent_soft_text, s->status, 4);
  // the right half: what will be shared
  UiRect pic = ui_rect(rx, in.y, rw, floorf(rw / 2));
  picture(c, pic, s->preview, s->live_ok ? "Drawing the overview..." : "No course is open");
  float sy = pic.y + pic.h + S(20);
  if (!s->live_ok) {
    para(c, rx, sy, rw, UI_TYPE_BODY, t->text_secondary, "Start or load a course first. Sharing saves the course you are playing.", 3);
    return;
  }
  char v[96];
  snprintf(v, sizeof v, "%s%s%s", s->l_site[0] ? s->l_site : "-", s->l_region[0] ? ", " : "", s->l_region);
  kv(c, rx, &sy, rw, "Property", v);
  snprintf(v, sizeof v, "%d  (par %d)", s->l_holes, s->l_par);
  kv(c, rx, &sy, rw, "Holes", v);
  snprintf(v, sizeof v, "%d x %d tiles", s->l_w, s->l_h);
  kv(c, rx, &sy, rw, "Map size", v);
}

static void draw_import(UiCtx *c, ShareUi *s, UiRect in) {
  const UiTokens *t = ui_tokens(c);
  float gap = S(28), lw = floorf((in.w - gap) * 0.44f), rx = in.x + lw + gap, rw = in.w - lw - gap;
  float bh = S(46), listh = in.h - bh - S(14);
  UiRect list = ui_rect(in.x, in.y, lw, listh);
  uid_rrect(ui_drawer(c), list, S(t->radius_control), t->surface_inset);
  float rowh = S(92);
  s->log_nrows = 0;
  if (s->nitems == 0) {
    UiRect e = ui_inset_all(list, S(20));
    ui_text_in(c, ui_rect(e.x, e.y, e.w, S(26)), UI_TYPE_LABEL, t->text_primary, "No shared courses yet", 0);
    para(c, e.x, e.y + S(34), e.w, UI_TYPE_CAPTION, t->text_secondary,
         "Put .sgcourse files into the Shared Courses folder (Open folder), then press Refresh.", 4);
  } else {
    float off = ui_vscroll_begin(c, ui_id("share.scroll"), list, (float)s->nitems * rowh, S(60));
    for (int i = 0; i < s->nitems; i++) {
      ShareItem *it = &s->items[i];
      UiRect r = ui_rect(list.x + S(6), list.y + S(6) + (float)i * rowh + off, list.w - S(12), rowh - S(8));
      if (r.y + r.h < list.y || r.y > list.y + list.h) continue;
      uint32_t id = ui_idi(ui_id("share.row"), i);
      ui_hit(c, r, S(t->radius_control), id, UI_HIT_BLOCK | UI_HIT_INTERACT);
      if (ui_clicked(c, id)) s->selected = i;
      ui_card(c, r, s->selected == i);
      if (i < 12) s->log_row[i] = r, s->log_nrows = i + 1;
      UiRect th = ui_rect(r.x + S(8), r.y + S(8), (r.h - S(16)) * 2, r.h - S(16));
      picture(c, th, it->thumb, "");
      float tx = th.x + th.w + S(14), tw = r.x + r.w - tx - S(10);
      ui_text_fit(c, ui_rect(tx, r.y + S(8), tw, S(26)), UI_TYPE_LABEL, t->text_primary, it->ok ? it->title : "Cannot be imported", 0);
      char line[160];
      if (it->ok) snprintf(line, sizeof line, "by %s", it->designer[0] ? it->designer : "unknown");
      else snprintf(line, sizeof line, "%s", strrchr(it->file, '\\') ? strrchr(it->file, '\\') + 1 : it->file);
      ui_text_fit(c, ui_rect(tx, r.y + S(34), tw, S(22)), UI_TYPE_CAPTION, t->text_secondary, line, 0);
      if (it->ok) snprintf(line, sizeof line, "%d holes, par %d%s", it->holes, it->par, it->imported_as[0] ? "   (imported)" : "");
      else snprintf(line, sizeof line, "%s", it->err);
      ui_text_fit(c, ui_rect(tx, r.y + S(56), tw, S(22)), UI_TYPE_CAPTION, it->ok ? t->text_secondary : t->danger, line, 0);
    }
    ui_vscroll_end(c);
  }
  UiRect ob = ui_rect(in.x, in.y + in.h - bh, S(170), bh), rb = ui_rect(ob.x + ob.w + S(10), ob.y, S(150), bh);
  s->log_folder = ob;
  s->log_refresh = rb;
  if (ui_button(c, ui_id("share.folder"), ob, "Open folder", UI_ICON_FOLDER, UI_BTN_PILL, UI_COMPACT)) s->req_folder = 1;
  if (ui_button(c, ui_id("share.refresh"), rb, "Refresh", UI_ICON_REDO, UI_BTN_PILL, UI_COMPACT)) s->req_refresh = 1;
  // detail
  const ShareItem *it = s->selected >= 0 && s->selected < s->nitems ? &s->items[s->selected] : NULL;
  if (!it) {
    para(c, rx, in.y, rw, UI_TYPE_BODY, t->text_secondary, "Pick a course on the left to see it.", 2);
    return;
  }
  UiRect pic = ui_rect(rx, in.y, rw, floorf(rw / 2));
  picture(c, pic, it->thumb, "No picture");
  float y = pic.y + pic.h + S(14);
  ui_text_fit(c, ui_rect(rx, y, rw, S(34)), UI_TYPE_HEADING, t->text_primary, it->ok ? it->title : "Cannot be imported", 0);
  y += S(40);
  if (!it->ok) {
    para(c, rx, y, rw, UI_TYPE_BODY, t->danger, it->err, 4);
    return;
  }
  char v[120];
  kv(c, rx, &y, rw, "Designer", it->designer[0] ? it->designer : "unknown");
  snprintf(v, sizeof v, "%s%s%s", it->site[0] ? it->site : "-", it->region[0] ? ", " : "", it->region);
  kv(c, rx, &y, rw, "Property", v);
  snprintf(v, sizeof v, "%d holes, par %d", it->holes, it->par);
  kv(c, rx, &y, rw, "Course", v);
  snprintf(v, sizeof v, "%d x %d tiles", it->width, it->height);
  kv(c, rx, &y, rw, "Map size", v);
  snprintf(v, sizeof v, "%s  (game %s)", it->created, it->version);
  kv(c, rx, &y, rw, "Made", v);
  snprintf(v, sizeof v, "%u KB, %d files, #%s", it->size_kb, it->nfiles, it->hash);
  kv(c, rx, &y, rw, "Package", v);
  y += S(4);
  if (it->warn) y += para(c, rx, y, rw, UI_TYPE_CAPTION, t->danger, "Made with another game version. It should open, but check it before you rely on it.", 2) + S(4);
  if (it->imported_as[0]) {
    snprintf(v, sizeof v, "Already imported as \"%s\". Importing again makes a second copy.", it->imported_as);
    y += para(c, rx, y, rw, UI_TYPE_CAPTION, t->text_secondary, v, 2) + S(4);
  }
  UiRect ib = ui_rect(rx, in.y + in.h - bh - S(34) - (s->status[0] ? S(0) : 0), S(220), bh);
  float stat_y = y;
  if (s->status[0]) para(c, rx, stat_y, rw, UI_TYPE_CAPTION, s->status_err ? t->danger : t->accent_soft_text, s->status, 3);
  ib = ui_rect(rx, in.y + in.h - bh, S(220), bh);
  s->log_import = ib;
  if (ui_button(c, ui_id("share.import"), ib, s->busy ? "Working..." : "Import", UI_ICON_DOWN, UI_BTN_PRIMARY, s->busy ? UI_DISABLED : 0)) s->req_import = 1;
  ui_text_in(c, ui_rect(ib.x + ib.w + S(14), ib.y, rw - ib.w - S(14), ib.h), UI_TYPE_CAPTION, t->text_secondary, "Adds a save. It never replaces one.", 0);
}

void ui_share_draw(UiCtx *c, ShareUi *s, double now) {
  const UiTokens *t = ui_tokens(c);
  UiRect scr = ui_screen(c);
  uid_rrect(ui_drawer(c), scr, 0, t->scrim);
  ui_hit(c, scr, 0, 0, UI_HIT_BLOCK | UI_HIT_MODAL);
  float pw = fminf(S(1240), scr.w - 2 * S(20)), ph = fminf(S(820), scr.h - 2 * S(20));
  UiRect p = ui_rect_round(ui_center(scr, pw, ph));
  ui_panel(c, p, S(t->radius_panel), UI_PANEL_STRONG);
  UiRect in = ui_inset_all(p, S(30));
  float hh = S(46);
  ui_text_in(c, ui_rect(in.x, in.y, S(400), hh), UI_TYPE_TITLE, t->text_primary, "Share courses", 0);
  UiRect closer = ui_rect(in.x + in.w - hh, in.y, hh, hh);
  s->log_close = closer;
  if (ui_icon_button(c, ui_id("share.close"), closer, UI_ICON_X, UI_ROUND, "Close (Esc)")) s->req_close = 1;
  static const char *const tabs[2] = {"Share this course", "Load shared course"};
  static const UiIcon icons[2] = {UI_ICON_UP, UI_ICON_DOWN};
  float tw = ui_segmented_width(c, tabs, icons, 2) + S(40) * 2;
  UiRect tr = ui_rect(in.x, in.y + hh + S(16), tw, S(46));
  int sel = s->tab;
  if (ui_segmented(c, ui_id("share.tabs"), tr, tabs, icons, 2, &sel) && sel != s->tab) {
    s->tab = sel;
    s->status[0] = 0;
    s->status_err = 0;
    if (sel == 1) s->req_refresh = 1;
  }
  s->log_tab[0] = ui_rect(tr.x, tr.y, tr.w / 2, tr.h);
  s->log_tab[1] = ui_rect(tr.x + tr.w / 2, tr.y, tr.w / 2, tr.h);
  UiRect body = ui_rect(in.x, tr.y + tr.h + S(26), in.w, in.y + in.h - (tr.y + tr.h + S(26)));
  if (s->tab == 0) draw_share(c, s, body, now);
  else draw_import(c, s, body);
}
