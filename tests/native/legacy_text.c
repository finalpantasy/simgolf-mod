// Actual GDI rasterizers and frame capture, with no game, window or audio.
#define SDL_MAIN_HANDLED
#include "port/gdi.c"
#include <assert.h>
#include "port/legacy_text_native.h"
int port_quiet=1,win_screen_w=320,win_screen_h=200;
static int modern;
static Dc dc;
static Dib dib;
static Font font;
void *obj_get(nu h,int kind) {(void)h;if(kind==OBJ_DC)return &dc;if(kind==OBJ_BITMAP)return &dib;if(kind==OBJ_FONT)return &font;return NULL;}
void hd_native_prepare(int *w,int *h,unsigned *f) {(void)w;(void)h;(void)f;abort();}
SDL_Window *hd_native_start(int w,int h,unsigned f) {(void)w;(void)h;(void)f;abort();}
nu obj_new(int k,void *p) {(void)k;(void)p;abort();}
void obj_free(nu h) {(void)h;abort();}
int obj_kind(nu h) {(void)h;abort();}
void terrain_set_hdc_resolver(const TerrainSurface *(*f)(void*)) {(void)f;abort();}
void api_trace(const char *s) {(void)s;}
void port_trace_dump(int n) {(void)n;abort();}
void port_abort(const char *s) {(void)s;abort();}
void bridge_on_present(void) {}
int hd_present(const uint16_t *p) {(void)p;return 1;}
double port_now_ms(void) {return 100;}
void win_yield(int ms) {(void)ms;}
int uif_enabled(void) {return modern;}
int uif_style(const char *s,int w,int *out) {(void)s;(void)w;*out=400;return 1;}
float uif_fit(void) {return 1;}
int uif_tabular(void) {return 1;}
uint8_t uif_blend_chan(int d,int s,int c) {return (uint8_t)((d*(255-c)+s*c)/255);}
const char *host_data_path(const char *s) {return s;}
int fs_resolve(const char *s,char *o,int n,int create) {(void)create;snprintf(o,(size_t)n,"%s",s);return 1;}
static uint16_t pixels[320*200],clean[320*200],expected[320*200];
static LegacyText captured;
static int checks;
#define CHECK(x) do {if(!(x)){fprintf(stderr,"FAIL %s at line %d\n",#x,__LINE__);exit(1);}checks++;} while(0)
static void clear(void) {
  while(g_ntext)text_free(g_ntext-1);
  for(int i=0;i<320*200;i++)pixels[i]=expected[i]=(uint16_t)(0x0421+(i%11));
  gdi_set_view(NULL,0,0);dc.has_clip=0;dc.text_align=0;dc.text_color=0xffffff;
}
static void draw(const char *s,int x,int y) {CHECK(TextOutA(1,x,y,U(s),(nu)strlen(s))==1);}
static void capture(void) {gdi_legacy_capture(pixels,clean,320,200,&captured);}
int main(int argc,char **argv) {
  CHECK(argc==2);
  int f=load_font_file(argv[1]);CHECK(f==0);
  font.file=font.pj_file=f;font.pj_state=1;
  font.scale=font.pj_scale=stbtt_ScaleForMappingEmToPixels(&g_fonts[f].info,18);
  font.ascent=17;font.descent=4;
  dc.bitmap=dc.font=1;dib=(Dib){.w=320,.h=200,.bpp=16,.stride=640,.bits=(uint8_t*)pixels};
  for(modern=0;modern<2;modern++) {
    clear();draw("Course 123",20,20);capture();
    CHECK(captured.count==1 && captured.glyphs==10);
    CHECK(!memcmp(clean,expected,sizeof clean)); // no low-resolution double text
    CHECK(captured.run[0].font==g_fonts[0].data && captured.run[0].rgb==0xffffff);
    LegacyGlyph first=captured.glyph[0];CHECK(first.x==20 && first.y==37);
    CHECK(first.index==stbtt_FindGlyphIndex(&g_fonts[0].info,'C'));
    // A later sprite or cursor invalidates the whole run.
    TextRec *r=g_text[0];pixels[r->y0*320+r->x0]^=1;capture();CHECK(captured.count==0);
    CHECK(!memcmp(clean,pixels,sizeof clean));
    clear();dc.has_clip=1;dc.clip[0]=30;dc.clip[1]=10;dc.clip[2]=65;dc.clip[3]=40;
    draw("A long clipped label",20,20);capture();CHECK(captured.count==1);
    CHECK(captured.run[0].clip[0]==30 && captured.run[0].clip[2]==65);
    CHECK(!memcmp(clean,expected,sizeof clean));
    // Two clipped portions of one label are distinct runs, not duplicate copies.
    clear();dc.has_clip=1;dc.clip[0]=0;dc.clip[1]=0;dc.clip[2]=65;dc.clip[3]=200;
    draw("Clipped portions",20,20);dc.clip[0]=65;dc.clip[2]=320;
    draw("Clipped portions",20,20);capture();CHECK(captured.count==2);
    CHECK(!memcmp(clean,expected,sizeof clean));
    clear();gdi_set_view(pixels,12,60);draw("Moved tray",20,20);capture();
    CHECK(captured.count==1 && captured.glyph[0].x==32 && captured.glyph[0].y==97);
    CHECK(!memcmp(clean,expected,sizeof clean));
    // JGLD copies are not GDI calls: match a real copied frame independently.
    uint16_t copied[320*200];memcpy(copied,pixels,sizeof copied);
    gdi_legacy_capture(copied,clean,320,200,&captured);CHECK(captured.count==1);
    CHECK(!memcmp(clean,expected,sizeof clean));
    clear();dc.text_color=0;draw("Shadow",21,21);dc.text_color=0xffffff;draw("Shadow",20,20);capture();
    CHECK(captured.count==2);CHECK(!memcmp(clean,expected,sizeof clean));
    // Record transfer applies glyph/clip offsets, including partial destination views.
    clear();draw("Copy",20,20);
    uint16_t target[320*200];memcpy(target,expected,sizeof target);
    Dib dst=dib;dst.bits=(uint8_t*)target;
    blit_pixels(&dst,80,60,100,40,&dib,10,10,100,40,NULL);
    gdi_legacy_capture(target,clean,320,200,&captured);
    CHECK(captured.count==1 && captured.glyph[0].x==90 && captured.glyph[0].y==87);
    text_forget(&dst);
    // Empty or completely clipped text never creates a replay command.
    clear();draw("",20,20);capture();CHECK(captured.count==0);
    clear();draw("Outside",400,250);capture();CHECK(captured.count==0);
    // A saturated command buffer keeps the original pixels instead of hiding text.
    clear();draw("Capacity",20,20);int original_count=g_text[0]->nglyph;
    g_text[0]->nglyph=LEGACY_GLYPHS+1;capture();CHECK(captured.count==0);
    CHECK(!memcmp(clean,pixels,sizeof clean));g_text[0]->nglyph=original_count;
  }
  // SDL software target: the production renderer at 3x, without a window.
  modern=0;clear();draw("Sharp 4K",20,20);capture();
  CHECK(SDL_Init(0)==0);
  SDL_Surface *surface=SDL_CreateRGBSurfaceWithFormat(0,960,600,32,SDL_PIXELFORMAT_ARGB8888);
  CHECK(surface!=NULL);
  SDL_Renderer *renderer=SDL_CreateSoftwareRenderer(surface);CHECK(renderer!=NULL);
  LegacyRenderer *text=legacy_text_create(renderer);CHECK(text!=NULL);
  SDL_SetRenderDrawColor(renderer,0,0,0,255);SDL_RenderClear(renderer);
  legacy_text_draw(text,&captured,0,0,3,(SDL_Rect){0,0,960,600});
  SDL_RenderPresent(renderer);
  int edges=0,ink=0,outside=0;
  for(int y=0;y<600;y++)for(int x=0;x<960;x++) {
    unsigned c=((uint32_t*)((char*)surface->pixels+y*surface->pitch))[x]&255;
    ink+=c>0;edges+=c>0 && c<255;
    outside+=c>0 && (x<60 || y<60 || x>500 || y>125);
  }
  CHECK(ink>100);CHECK(edges>100);CHECK(outside==0);
  SDL_SetRenderDrawColor(renderer,0,0,0,255);SDL_RenderClear(renderer);
  SDL_Rect narrow={90,0,45,600};
  legacy_text_draw(text,&captured,0,0,3,narrow);SDL_RenderPresent(renderer);
  ink=outside=0;
  for(int y=0;y<600;y++)for(int x=0;x<960;x++) {
    unsigned c=((uint32_t*)((char*)surface->pixels+y*surface->pitch))[x]&255;
    ink+=c>0;outside+=c>0 && (x<90 || x>=135);
  }
  CHECK(ink>0);CHECK(outside==0);
  printf("PASS %d actual GDI capture and native raster checks (original and modern fonts)\n",checks);
  return 0;
}
