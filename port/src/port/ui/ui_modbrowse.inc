// The mod browser page of the Mods screen (included by ui_mods.c, which owns the drawing helpers it
// uses). One page over ModBrowse (ui_mods.h): search, filter chips, the index list, a detail panel with
// the install / update / enable / uninstall buttons. It never touches the network or the disk beyond
// the model: Install and Uninstall are requests (br.req_*) the presenter carries out.

static int br_updatable(const ModBrowse *b, int i) {
  return b->inst[i] == 1 && modrepo_version_cmp(b->idx.mods[i].version, b->inst_ver[i]) > 0;
}

static int br_game_ok(const ModBrowse *b, int i) { return modrepo_game_ok(b->game_version, b->idx.mods[i].min_game); }

static int ci_has(const char *hay, const char *needle) {
  size_t nl = strlen(needle);
  for (; *hay; hay++)
    if (!_strnicmp(hay, needle, nl)) return 1;
  return 0;
}

// Indexes of the entries that pass the search and the filter, in index order.
static int br_view(const ModBrowse *b, int *out, int max) {
  int n = 0;
  for (int i = 0; i < b->idx.n && n < max; i++) {
    const RepoMod *m = &b->idx.mods[i];
    if (b->filter == MBF_INSTALLED && !b->inst[i]) continue;
    if (b->filter == MBF_UPDATES && !br_updatable(b, i)) continue;
    int ok = 1;
    char words[64];
    snprintf(words, sizeof words, "%s", b->search);
    for (char *w = strtok(words, " "); w && ok; w = strtok(NULL, " "))
      ok = ci_has(m->name, w) || ci_has(m->id, w) || ci_has(m->author, w) || ci_has(m->description, w);
    if (ok) out[n++] = i;
  }
  return n;
}

void ui_mods_browse_refresh(ModsUi *s) {
  ModBrowse *b = &s->br;
  for (int i = 0; i < b->idx.n; i++) {
    const RepoMod *m = &b->idx.mods[i];
    b->inst[i] = 0;
    b->inst_ver[i][0] = 0;
    int mi = s->m ? modmgr_find(s->m, m->id) : -1;
    if (mi < 0) continue;
    const ModManifest *mf = modmgr_manifest(s->m, mi);
    b->inst[i] = modrepo_installed(b->mods_dir, m->id, NULL, 0) ? 1 : 2;
    snprintf(b->inst_ver[i], sizeof b->inst_ver[i], "%s", mf->version ? mf->version : "");
  }
  if (b->selected >= b->idx.n) b->selected = b->idx.n ? 0 : -1;
}

void ui_mods_browse_open(ModsUi *s) {
  s->browsing = 1;
  s->br.focus = 1;
  s->br.confirm_remove[0] = 0;
  if (s->br.state == MB_IDLE || s->br.state == MB_FAILED) s->br.req_refresh = 1;
  ui_mods_browse_refresh(s);
  log_act("browser opened");
}

static void br_say(ModsUi *s, int bad, const char *fmt, ...) {
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(s->br.msg, sizeof s->br.msg, fmt, ap);
  va_end(ap);
  s->br.msg_bad = bad;
  s->br.msg_until = s->clock + 9000;
}

static void br_enable(ModsUi *s, int i) {
  ModBrowse *b = &s->br;
  int mi = modmgr_find(s->m, b->idx.mods[i].id);
  if (mi < 0) return;
  const ModInfo *f = modmgr_info(s->m, mi);
  int want = !f->on;
  if (!strcmp(modmgr_profile(s->m), "vanilla")) {
    br_say(s, 1, "Vanilla is the original game, so it has no mods. Pick another profile on the Mods screen first.");
    return;
  }
  if (!modmgr_set_enabled(s->m, mi, want)) {
    br_say(s, 1, "That change was not possible.");
    return;
  }
  char err[200] = "";
  if (!modmgr_apply(s->m, err, sizeof err)) {
    br_say(s, 1, "%s", err);
    return;
  }
  log_act("browser %s %s", want ? "enabled" : "disabled", b->idx.mods[i].id);
  const ModInfo *g = modmgr_info(s->m, mi);
  if (want && (g->missing_dep || g->conflict || g->incompatible))
    br_say(s, 1, "%s is on, but the Mods screen shows a problem with it. Restart after checking it.", b->idx.mods[i].name);
  else if (modmgr_restart_needed(s->m)) br_say(s, 0, "%s %s. Restart the game for it to take effect.", b->idx.mods[i].name, want ? "is on" : "is off");
  else br_say(s, 0, "%s %s.", b->idx.mods[i].name, want ? "is on" : "is off");
}

static void br_install(ModsUi *s, int i) {
  ModBrowse *b = &s->br;
  if (b->busy) return;
  snprintf(b->req_install, sizeof b->req_install, "%s", b->idx.mods[i].id);
  b->busy = 1;
  snprintf(b->busy_id, sizeof b->busy_id, "%s", b->idx.mods[i].id);
  snprintf(b->busy_text, sizeof b->busy_text, "Starting");
  b->msg[0] = 0;
  log_act("browser install requested: %s", b->idx.mods[i].id);
}

static void br_remove(ModsUi *s, int i) {
  ModBrowse *b = &s->br;
  const char *id = b->idx.mods[i].id;
  if (strcmp(b->confirm_remove, id)) {
    snprintf(b->confirm_remove, sizeof b->confirm_remove, "%s", id);
    return;
  }
  b->confirm_remove[0] = 0;
  int mi = modmgr_find(s->m, id);
  if (mi >= 0 && modmgr_info(s->m, mi)->on) {   // off first, so no profile keeps a mod that is gone
    modmgr_set_enabled(s->m, mi, 0);
    char err[200] = "";
    if (!modmgr_apply(s->m, err, sizeof err)) {
      br_say(s, 1, "%s", err);
      return;
    }
  }
  snprintf(b->req_uninstall, sizeof b->req_uninstall, "%s", id);
  log_act("browser uninstall requested: %s", id);
}

static int browse_key(ModsUi *s, SDL_Keycode k, int mods) {
  ModBrowse *b = &s->br;
  if (k == SDLK_ESCAPE) {
    if (b->confirm_remove[0]) b->confirm_remove[0] = 0;
    else if (b->search[0]) b->search[0] = 0;
    else {
      s->browsing = 0;
      log_act("browser closed");
    }
    return 1;
  }
  if (k == SDLK_DOWN || k == SDLK_UP) {
    int ids[MODREPO_MAX_MODS];
    int n = br_view(b, ids, MODREPO_MAX_MODS), at = -1;
    for (int j = 0; j < n; j++)
      if (ids[j] == b->selected) at = j;
    if (n) b->selected = ids[at < 0 ? 0 : (at + (k == SDLK_DOWN ? 1 : n - 1)) % n];
    return 1;
  }
  size_t n = strlen(b->search);
  int ch = printable(k, mods);
  if (k == SDLK_BACKSPACE) {
    if (n) b->search[n - 1] = 0;
  } else if (ch && n + 1 < sizeof b->search) {
    b->search[n] = (char)ch, b->search[n + 1] = 0;
  }
  return 1;
}

static void size_text(long long n, char *o, size_t on) {
  if (n >= 1024 * 1024) snprintf(o, on, "%.1f MB", (double)n / (1024.0 * 1024.0));
  else if (n >= 1024) snprintf(o, on, "%.1f KB", (double)n / 1024.0);
  else snprintf(o, on, "%lld bytes", n);
}

// the picture of an entry: its screenshot, else a soft tile with the first letter
static void br_picture(UiCtx *c, ModsUi *s, int i, UiRect r, float radius) {
  const UiTokens *t = ui_tokens(c);
  ModBrowse *b = &s->br;
  SDL_Texture *tex = b->shot[i];
  uid_rrect(ui_drawer(c), r, radius, t->surface_inset);
  if (tex) {
    int tw = 0, th = 0;
    SDL_QueryTexture(tex, NULL, NULL, &tw, &th);
    UiRect box = r;
    if (tw > 0 && th > 0) {   // fit inside, keep the shape
      float ar = (float)tw / (float)th, rr = r.w / r.h;
      if (ar > rr) box = ui_rect(r.x, r.y + (r.h - r.w / ar) / 2, r.w, r.w / ar);
      else box = ui_rect(r.x + (r.w - r.h * ar) / 2, r.y, r.h * ar, r.h);
    }
    uid_image(ui_drawer(c), tex, NULL, box, radius, (UiColor){255, 255, 255, 255});
    return;
  }
  const RepoMod *m = &b->idx.mods[i];
  char l[2] = {m->name[0] ? (char)toupper((unsigned char)m->name[0]) : '?', 0};
  ui_text_in(c, r, r.h > S(100) ? UI_TYPE_TITLE : UI_TYPE_HEADING, t->text_secondary, l, 0.5f);
}

static void br_row(UiCtx *c, ModsUi *s, int i, UiRect rr, int slot) {
  const UiTokens *t = ui_tokens(c);
  ModBrowse *b = &s->br;
  const RepoMod *m = &b->idx.mods[i];
  uint32_t rid = ui_idi(ui_id("mb.row"), i);
  ui_card(c, rr, b->selected == i);
  ui_hit(c, rr, S(t->radius_tile), rid, UI_HIT_BLOCK | UI_HIT_INTERACT);
  if (ui_clicked(c, rid)) {
    b->selected = i;
    b->confirm_remove[0] = 0;
  }
  UiRect ic = ui_rect(rr.x + S(14), rr.y + (rr.h - S(60)) / 2, S(60), S(60));
  br_picture(c, s, i, ic, S(14));
  // status pill at the right
  const char *st = NULL;
  UiColor bg = t->accent_soft, fg = t->accent_soft_text;
  if (br_updatable(b, i)) st = "Update available", bg = uid_alpha(warn_col(t), 0.22f), fg = uid_mix(warn_col(t), t->text_primary, 0.45f);
  else if (b->inst[i] == 1) st = "Installed";
  else if (b->inst[i] == 2) st = "Already here";
  else if (!br_game_ok(b, i)) st = "Needs newer game", bg = uid_alpha(t->danger, 0.16f), fg = t->danger;
  float right = rr.x + rr.w - S(14);
  if (st) right -= badge_w(c, st) + S(2);
  if (st) badge(c, right + S(2), rr.y + (rr.h - S(20)) / 2, st, bg, fg);
  float tx = ic.x + ic.w + S(16), tr = right - S(10);
  UiFont nf = ui_font(c, UI_TYPE_BODY), cf = ui_font(c, UI_TYPE_CAPTION);
  float ty = rr.y + (rr.h - nf.line - cf.line) / 2;
  float nw = ui_text_width(c, UI_TYPE_BODY, m->name);
  float maxn = tr - tx;
  ui_text_fit(c, ui_rect(tx, ty, fminf(nw + 2, maxn), nf.line), UI_TYPE_BODY, t->text_primary, m->name, 0);
  float vx = tx + fminf(nw + 2, maxn) + S(10);
  if (vx < tr - S(40)) {
    char meta[160];
    snprintf(meta, sizeof meta, "v%s%s%s", m->version, m->author[0] ? "  by " : "", m->author);
    ui_text_fit(c, ui_rect(vx, ty, tr - vx, nf.line), UI_TYPE_CAPTION, t->text_tertiary, meta, 0);
  }
  ui_text_fit(c, ui_rect(tx, ty + nf.line, tr - tx, cf.line), UI_TYPE_CAPTION, t->text_secondary, m->description[0] ? m->description : "No description.", 0);
  if (slot < 24) {
    b->log_row[slot] = rr;
    snprintf(b->log_row_id[slot], sizeof b->log_row_id[slot], "%s", m->id);
  }
}

static void br_detail(UiCtx *c, ModsUi *s, UiRect dr, double now) {
  (void)now;
  const UiTokens *t = ui_tokens(c);
  ModBrowse *b = &s->br;
  ui_card(c, dr, 0);
  UiRect in = ui_inset_all(dr, S(18));
  b->log_primary = b->log_enable = b->log_remove = (UiRect){0};
  int i = b->selected;
  if (i < 0 || i >= b->idx.n) {
    ui_text_in(c, ui_rect(in.x, in.y + S(50), in.w, S(28)), UI_TYPE_HEADING, t->text_secondary, "Pick a mod", 0.5f);
    ui_text_in(c, ui_rect(in.x, in.y + S(84), in.w, S(22)), UI_TYPE_CAPTION, t->text_tertiary, "Its details and the Install button show here.", 0.5f);
    return;
  }
  const RepoMod *m = &b->idx.mods[i];
  static int last = -2;
  uint32_t sid = ui_id("mb.detail.scroll");
  if (last != i) {
    last = i;
    *ui_state(c, sid) = 0;
  }
  float *hstate = ui_state(c, ui_id("mb.detail.h"));
  float off = ui_vscroll_begin(c, sid, in, *hstate, S(60));
  float x = in.x, w = in.w - S(10), y = in.y + off, y0 = y;

  float ph = fminf(S(200), w * 0.5625f);   // a 16:9 picture
  br_picture(c, s, i, ui_rect(x, y, w, ph), S(14));
  y += ph + S(14);
  ui_text_fit(c, ui_rect(x, y, w, S(34)), UI_TYPE_HEADING, t->text_primary, m->name, 0);
  y += S(36);
  char meta[200];
  snprintf(meta, sizeof meta, "v%s%s%s", m->version, m->author[0] ? "  by " : "", m->author);
  ui_text_fit(c, ui_rect(x, y, w, S(22)), UI_TYPE_CAPTION, t->text_tertiary, meta, 0);
  y += S(28);
  // badges: where it stands
  {
    float bx = x;
    if (br_updatable(b, i)) {
      char u[64];
      snprintf(u, sizeof u, "Update: %s to %s", b->inst_ver[i], m->version);
      bx += badge(c, bx, y, u, uid_alpha(warn_col(t), 0.22f), uid_mix(warn_col(t), t->text_primary, 0.45f));
    } else if (b->inst[i] == 1) bx += badge(c, bx, y, "Installed", t->accent_soft, t->accent_soft_text);
    else if (b->inst[i] == 2) bx += badge(c, bx, y, "Already in your mods", uid_alpha(t->text_secondary, 0.16f), t->text_secondary);
    if (b->inst[i]) {
      int mi = modmgr_find(s->m, m->id);
      if (mi >= 0) {
        const ModInfo *f = modmgr_info(s->m, mi);
        bx += badge(c, bx, y, f->on ? "On" : "Off", f->on ? t->accent : uid_alpha(t->text_secondary, 0.16f), f->on ? t->text_on_accent : t->text_secondary);
        if (f->needs_restart) bx += badge(c, bx, y, "Needs restart", t->accent_soft, t->accent_soft_text);
      }
    }
    if (bx > x) y += S(30);
  }
  y += para(c, x, y, w, UI_TYPE_BODY, t->text_primary, m->description[0] ? m->description : "No description.", 8) + S(12);

  section(c, x, &y, w, "About this download");
  {
    char sz[40], line[300];
    size_text(m->size, sz, sizeof sz);
    snprintf(line, sizeof line, "Download size: %s", sz);
    ui_text_fit(c, ui_rect(x, y, w, S(22)), UI_TYPE_CAPTION, t->text_secondary, line, 0);
    y += S(24);
    if (m->min_game[0]) {
      snprintf(line, sizeof line, "Needs SimGolf Remastered %s or newer%s", m->min_game, br_game_ok(b, i) ? "" : " (you have an older one)");
      ui_text_fit(c, ui_rect(x, y, w, S(22)), UI_TYPE_CAPTION, br_game_ok(b, i) ? t->text_secondary : t->danger, line, 0);
      y += S(24);
    }
    const char *h = strstr(m->url, "://");
    char host[96] = "";
    if (h) {
      h += 3;
      size_t hl = strcspn(h, "/");
      snprintf(host, sizeof host, "%.*s", (int)(hl < 90 ? hl : 90), h);
    }
    snprintf(line, sizeof line, "From: %s", host[0] ? host : "a local file");
    ui_text_fit(c, ui_rect(x, y, w, S(22)), UI_TYPE_CAPTION, t->text_secondary, line, 0);
    y += S(24);
    snprintf(line, sizeof line, "Checked before install: sha256 %.12s...", m->sha256);
    ui_text_fit(c, ui_rect(x, y, w, S(22)), UI_TYPE_CAPTION, t->text_tertiary, line, 0);
    y += S(30);
  }

  // actions
  int busy = b->busy;
  int mine = !strcmp(b->busy_id, m->id);
  if (busy && mine) {
    char bt[200];
    snprintf(bt, sizeof bt, "%s...", b->busy_text);
    UiRect pr = ui_rect(x, y, w, S(46));
    uid_rrect(ui_drawer(c), pr, pr.h / 2, t->accent_soft);
    ui_text_fit(c, ui_rect(pr.x + S(18), pr.y, pr.w - S(36), pr.h), UI_TYPE_LABEL, t->accent_soft_text, bt, 0);
    y += S(56);
  } else if (!b->inst[i] || br_updatable(b, i)) {
    UiRect pr = ui_rect(x, y, fminf(w, S(300)), S(50));
    b->log_primary = pr;
    char label[64];
    if (br_updatable(b, i)) snprintf(label, sizeof label, "Update to %s", m->version);
    else snprintf(label, sizeof label, "Install");
    int dis = busy || !br_game_ok(b, i);
    if (ui_button(c, ui_id("mb.install"), pr, label, br_updatable(b, i) ? UI_ICON_REDO : UI_ICON_PLUS, UI_BTN_PRIMARY, dis ? UI_DISABLED : 0)) br_install(s, i);
    y += S(60);
  }
  if (b->inst[i] && !(busy && mine)) {
    int mi = modmgr_find(s->m, m->id);
    float bw = fminf((w - S(12)) / 2, S(200));
    if (mi >= 0) {
      const ModInfo *f = modmgr_info(s->m, mi);
      UiRect er = ui_rect(x, y, bw, S(46));
      b->log_enable = er;
      if (ui_button(c, ui_id("mb.enable"), er, f->on ? "Turn off" : "Turn on", f->on ? UI_ICON_X : UI_ICON_CHECK, UI_BTN_PILL, busy ? UI_DISABLED : 0)) br_enable(s, i);
    }
    if (b->inst[i] == 1) {
      int sure = !strcmp(b->confirm_remove, m->id);
      UiRect rr = ui_rect(x + bw + S(12), y, bw, S(46));
      b->log_remove = rr;
      if (ui_button(c, ui_id("mb.remove"), rr, sure ? "Click to confirm" : "Uninstall", UI_ICON_TRASH, UI_BTN_PILL, busy ? UI_DISABLED : (sure ? UI_SELECTED : 0))) br_remove(s, i);
    }
    y += S(58);
    if (b->inst[i] == 2) {
      ui_text_fit(c, ui_rect(x, y, w, S(22)), UI_TYPE_CAPTION, t->text_tertiary, "This mod came with the game or was added by hand, so the browser will not delete it.", 0);
      y += S(26);
    }
  }
  *hstate = y - y0 + S(10);
  ui_vscroll_end(c);
}

static void br_draw(UiCtx *c, ModsUi *s, double now) {
  const UiTokens *t = ui_tokens(c);
  ModBrowse *b = &s->br;
  s->clock = now;
  UiRect scr = ui_screen(c);
  uid_rrect(ui_drawer(c), scr, 0, t->scrim);
  ui_hit(c, scr, 0, 0, UI_HIT_BLOCK | UI_HIT_MODAL);
  float pw = fminf(S(1400), scr.w - 2 * S(20)), ph = fminf(S(900), scr.h - 2 * S(20));
  UiRect p = ui_rect_round(ui_center(scr, pw, ph));
  ui_panel(c, p, S(t->radius_panel), UI_PANEL_STRONG);
  UiRect in = ui_inset_all(p, S(28));

  float hh = S(46);
  ui_text_in(c, ui_rect(in.x, in.y, S(420), hh), UI_TYPE_TITLE, t->text_primary, "Mod browser", 0);
  {
    char sub[200];
    if (b->state == MB_READY) snprintf(sub, sizeof sub, "%d mods in the index", b->idx.n);
    else if (b->state == MB_LOADING) snprintf(sub, sizeof sub, "Loading the index");
    else if (b->state == MB_FAILED) snprintf(sub, sizeof sub, "The index could not be loaded");
    else sub[0] = 0;
    float tw = ui_text_width(c, UI_TYPE_TITLE, "Mod browser");
    ui_text_fit(c, ui_rect(in.x + tw + S(18), in.y + S(4), in.w - tw - S(260), hh), UI_TYPE_CAPTION, t->text_secondary, sub, 0);
  }
  UiRect closer = ui_rect(in.x + in.w - hh, in.y, hh, hh);
  b->log_back = closer;
  if (ui_icon_button(c, ui_id("mb.close"), closer, UI_ICON_X, UI_ROUND, "Back to Mods (Esc)")) {
    s->browsing = 0;
    log_act("browser closed");
  }
  UiRect rf = ui_rect(closer.x - S(10) - S(150), in.y, S(150), hh);
  b->log_refresh = rf;
  if (ui_button(c, ui_id("mb.refresh"), rf, "Refresh", UI_ICON_REDO, UI_BTN_PILL, (b->state == MB_LOADING || b->busy) ? UI_DISABLED : 0)) {
    b->req_refresh = 1;
    log_act("browser refresh requested");
  }

  // search and filters
  float y = in.y + hh + S(14), bh = S(44);
  UiRect sb = ui_rect(in.x, y, S(340), bh);
  uint32_t sid = ui_id("mb.search");
  ui_hit(c, sb, S(t->radius_control), sid, UI_HIT_BLOCK | UI_HIT_INTERACT);
  if (ui_clicked(c, sid)) b->focus = 1;
  b->log_search = sb;
  field_box(c, sb, b->search, "Search name, author or words", b->focus == 1, now);
  if (b->search[0] && ui_icon_button(c, ui_id("mb.search.clear"), ui_rect(sb.x + sb.w - S(40), sb.y + S(4), S(36), S(36)), UI_ICON_X, UI_ROUND | UI_COMPACT, "Clear"))
    b->search[0] = 0;
  {
    float cx = sb.x + sb.w + S(24);
    int nup = 0, nin = 0;
    for (int i = 0; i < b->idx.n; i++) nup += br_updatable(b, i), nin += b->inst[i] != 0;
    char l1[40], l2[40];
    snprintf(l1, sizeof l1, "Installed (%d)", nin);
    snprintf(l2, sizeof l2, "Updates (%d)", nup);
    float cy = y + (bh - S(34)) / 2;
    if (chip(c, ui_id("mb.chip.all"), &cx, cy, "All", b->filter == MBF_ALL)) b->filter = MBF_ALL;
    if (chip(c, ui_id("mb.chip.inst"), &cx, cy, l1, b->filter == MBF_INSTALLED)) b->filter = b->filter == MBF_INSTALLED ? MBF_ALL : MBF_INSTALLED;
    if (chip(c, ui_id("mb.chip.upd"), &cx, cy, l2, b->filter == MBF_UPDATES)) b->filter = b->filter == MBF_UPDATES ? MBF_ALL : MBF_UPDATES;
  }
  y += bh + S(14);

  // footer
  float fh = S(48);
  UiRect foot = ui_rect(in.x, in.y + in.h - fh, in.w, fh);
  {
    UiRect bk = ui_rect(foot.x + foot.w - S(220), foot.y, S(220), fh);
    if (ui_button(c, ui_id("mb.back"), bk, "Back to Mods", UI_ICON_BACK, UI_BTN_PILL, 0)) {
      s->browsing = 0;
      log_act("browser closed");
    }
    float nw = bk.x - foot.x - S(16);
    const char *line;
    UiColor col = t->text_secondary;
    char buf[300];
    if (b->busy) snprintf(buf, sizeof buf, "%s...", b->busy_text), line = buf;
    else if (b->msg[0] && now < b->msg_until) line = b->msg, col = b->msg_bad ? t->danger : t->text_primary;
    else {
      snprintf(buf, sizeof buf, "Mods from %s. Every download is checked against its checksum before it is installed. Changes take effect after a restart.",
               b->index_host[0] ? b->index_host : "the index");
      line = buf;
    }
    ui_text_fit(c, ui_rect(foot.x + S(4), foot.y, nw, fh), UI_TYPE_CAPTION, col, line, 0);
  }

  UiRect body = ui_rect(in.x, y, in.w, foot.y - S(14) - y);
  float lw = floorf(body.w * 0.55f) - S(8);
  UiRect lr = ui_rect(body.x, body.y, lw, body.h), dr = ui_rect(body.x + lw + S(16), body.y, body.w - lw - S(16), body.h);
  if (b->state != MB_READY) {
    ui_card(c, body, 0);
    const char *l1 = b->state == MB_FAILED ? "Could not load the mod index" : "Loading the mod index";
    const char *l2 = b->state == MB_FAILED ? (b->err[0] ? b->err : "Check your connection and press Refresh.") : "One moment.";
    ui_text_in(c, ui_rect(body.x, body.y + S(70), body.w, S(30)), UI_TYPE_HEADING, t->text_secondary, l1, 0.5f);
    ui_text_in(c, ui_rect(body.x + S(30), body.y + S(108), body.w - S(60), S(24)), UI_TYPE_CAPTION, t->text_tertiary, l2, 0.5f);
    return;
  }
  int vis[MODREPO_MAX_MODS];
  int n = br_view(b, vis, MODREPO_MAX_MODS);
  if (b->selected >= 0) {   // keep the selection inside the filter
    int in_view = 0;
    for (int j = 0; j < n; j++) in_view |= vis[j] == b->selected;
    if (!in_view) b->selected = n ? vis[0] : -1;
  } else if (n) b->selected = vis[0];
  b->log_nrows = 0;
  if (!n) {
    ui_text_in(c, ui_rect(lr.x, lr.y + S(60), lr.w, S(30)), UI_TYPE_HEADING, t->text_secondary, b->idx.n ? "No mods match" : "The index is empty", 0.5f);
    ui_text_in(c, ui_rect(lr.x, lr.y + S(94), lr.w, S(24)), UI_TYPE_CAPTION, t->text_tertiary, b->idx.n ? "Change the search or the filter." : "Nothing has been published yet.", 0.5f);
  } else {
    float rowh = S(92), gap = S(10);
    uint32_t lid = ui_id("mb.list.scroll");
    float off = ui_vscroll_begin(c, lid, lr, n * (rowh + gap), rowh + gap);
    int slot = 0;
    for (int j = 0; j < n; j++) {
      UiRect rr = ui_rect(lr.x, lr.y + off + j * (rowh + gap), lr.w - S(8), rowh);
      if (rr.y + rr.h < lr.y - S(2) || rr.y > lr.y + lr.h + S(2)) continue;
      br_row(c, s, vis[j], rr, slot++);
    }
    b->log_nrows = slot < 24 ? slot : 24;
    ui_vscroll_end(c);
  }
  br_detail(c, s, dr, now);
}
