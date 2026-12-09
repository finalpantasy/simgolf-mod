"""Production sound loader allocation failure, bounded cache and live voice safety."""
from pathlib import Path
import subprocess
import shutil
import struct
import sys
root = Path(__file__).resolve().parents[2]
negative = "--negative" in sys.argv
out = root / ("build/sound-memory-negative" if negative else "build/sound-memory")
out.mkdir(parents=True, exist_ok=True)
pcm = bytes([128, 255, 0, 128]) * 32
wav = b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, 44100, 44100, 1, 8) + b"data" + struct.pack("<I", len(pcm)) + pcm
(out / "test.wav").write_bytes(wav)
code = r'''
#include <cstdlib>
#include <new>
static size_t fail_min;
void *operator new(size_t n) {
 if(fail_min && n>=fail_min)throw std::bad_alloc();
 if(void *p=malloc(n?n:1))return p;
 throw std::bad_alloc();
}
void operator delete(void *p) noexcept {free(p);}
void operator delete(void *p,size_t) noexcept {free(p);}
#define SDL_MAIN_HANDLED
#include "SOURCE"
extern "C" int host_muted(void){return 1;}
extern "C" int weather_audio_load_rain(const char*){return 0;}
extern "C" int weather_audio_recorded_thunder_count(void){return 0;}
extern "C" void weather_audio_mix(float*,int,float,float){}
extern "C" void weather_audio_shutdown(void){}
static int checks;
#define CHECK(v)do{checks++;if(!(v)){fprintf(stderr,"FAIL %d: %s\n",__LINE__,#v);return 1;}}while(0)
int main(){
 snd_js_init();CHECK(g_dev!=0);SDL_PauseAudioDevice(g_dev,1);
 snd_js_register(0,"test.wav",0);
 fail_min=500; snd_js_play(0,100,0,0,0);fail_min=0;
 CHECK(g_sounds[0].failed&&!g_sounds[0].loaded&&g_voices.empty());
 snd_js_register(0,"test.wav",0);snd_js_play(0,100,0,0,0);
 CHECK(g_sounds[0].loaded&&g_sounds[0].frames==128&&g_voices.size()==1);
 CHECK(g_sounds[0].data[1]>.99f&&g_sounds[0].data[2]==-1.0f);
 // Live index replacement retires voices before replacing their source buffer.
 snd_js_register(0,"test.wav",0);CHECK(g_voices.empty()&&!g_sounds[0].loaded);
 snd_js_play(0,100,0,0,0);CHECK(g_voices.size()==1);
 // A failed voice allocation returns with the device unlocked.
 std::vector<Voice>().swap(g_voices);fail_min=1;
 snd_js_play(0,100,0,0,0);fail_min=0;CHECK(g_voices.empty());
 SDL_LockAudioDevice(g_dev);SDL_UnlockAudioDevice(g_dev);
 snd_js_play(0,100,0,0,0);CHECK(g_voices.size()==1);
 CHECK(!cache_room(kCacheBytes));CHECK(g_sounds[0].loaded);
 snd_js_stop(0);CHECK(cache_room(kCacheBytes));CHECK(!g_sounds[0].loaded&&g_sounds[0].data.capacity()==0);
 float samples[256];mix(nullptr,(Uint8*)samples,sizeof samples);CHECK(g_voices.empty());
 snd_js_play(0,100,0,0,0);CHECK(g_sounds[0].loaded&&g_voices.size()==1);
 char long_path[256];memset(long_path,'x',255);long_path[255]=0;fail_min=1;
 snd_js_register(0,long_path,0);fail_min=0;CHECK(g_sounds[0].failed&&g_voices.empty());
 snd_js_shutdown();
 printf("PASS sound memory: %d allocation-failure, PCM, cache and voice checks (dummy audio only)\n",checks);
}
'''.replace("SOURCE", (root / "port/src/platform/sound_native.cpp").as_posix())
if negative:
    source = (root / "port/src/platform/sound_native.cpp").read_text(encoding="utf-8")
    assert source.count("if (!decoded) {") == 1
    mutated = out / "sound_native.cpp"
    mutated.write_text(source.replace("if (!decoded) {", "if (false) {"), encoding="utf-8")
    code = code.replace((root / "port/src/platform/sound_native.cpp").as_posix(), mutated.as_posix())
(out / "test.cpp").write_text(code, encoding="utf-8")
sdl = Path("F:/dev/tools_ext/SDL2-2.32.10")
shutil.copy2(sdl / "lib/x86/SDL2.dll", out / "SDL2.dll")
subprocess.run(["F:/dev/tools_ext/llvm/bin/clang-cl.exe", "--target=i686-pc-windows-msvc",
                "/nologo", "/EHsc", "/std:c++17", "/D_CRT_SECURE_NO_WARNINGS",
                "/I"+str(sdl/"include"), "/I"+str(root/"port/src"), str(out/"test.cpp"),
                str(sdl/"lib/x86/SDL2.lib"), "/Fe:"+str(out/"test.exe")], cwd=out, check=True)
result = subprocess.run([str(out / "test.exe")], cwd=out, timeout=30)
if negative:
    assert result.returncode == 1, result.returncode
    print("PASS sound memory negative control: unchanged test rejects admission of failed decoded buffer")
else:
    result.check_returncode()
