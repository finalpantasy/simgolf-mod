"""Actual WAV decoder, path router and PE mapper with synthetic inputs.

Native x86 processes, no game launch or audio device. --baseline requires
each old boundary to fail its corresponding regression checks.
"""
import argparse
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
COMMON = '''#include <stdint.h>\n#include <stdio.h>\n#include <stdlib.h>\n#include <string.h>\nstatic int checks,failures;\n#define CHECK(x) do{checks++;if(!(x)){failures++;printf("FAIL %d %s\\n",__LINE__,#x);}}while(0)\n'''
SOUND = r'''
#include <string>
#include <vector>
#include <memory>
constexpr int kRate=44100;
constexpr unsigned kStreamBytes=128*1024;
struct Sound {
 std::string path;
 bool registered=false,single=false,loaded=false,failed=false;
 int rate=kRate,channels=1;
 std::vector<float> data;
 size_t frames=0;
 bool loop=false;
 size_t loopStart=0,loopEnd=0;
};
'''
SOUND_TEST = r'''
static void u16(std::vector<uint8_t>&b,uint16_t v){b.push_back((uint8_t)v);b.push_back((uint8_t)(v>>8));}
static void u32(std::vector<uint8_t>&b,uint32_t v){for(int i=0;i<4;i++)b.push_back((uint8_t)(v>>(i*8)));}
static void tag(std::vector<uint8_t>&b,const char*t){for(int i=0;i<4;i++)b.push_back(t[i]);}
static bool wave(uint32_t hz,uint32_t fmt=16,int channels=1,int bits=16,int declared_data=4){
 std::vector<uint8_t>b;tag(b,"RIFF");u32(b,40);tag(b,"WAVE");tag(b,"fmt ");u32(b,fmt);
 u16(b,1);u16(b,(uint16_t)channels);u32(b,hz);u32(b,hz*2);u16(b,2);u16(b,(uint16_t)bits);
 tag(b,"data");u32(b,declared_data);u16(b,0x4000);u16(b,0xC000);
 FILE*f=fopen("synthetic.wav","wb");fwrite(b.data(),1,b.size(),f);fclose(f);
 Sound s;s.path="synthetic.wav";bool ok=load(s);remove("synthetic.wav");
 if(ok&&hz==44100&&bits==16&&channels==1){CHECK(s.frames==2);CHECK(s.data[0]==0.5f&&s.data[1]==-0.5f);}
 return ok;
}
int main(void){
 CHECK(wave(44100));CHECK(wave(384000));CHECK(wave(44100,16,1,8));
 CHECK(!wave(0));CHECK(!wave(0xFFFFFFFF));CHECK(!wave(384001));
 CHECK(!wave(44100,15));CHECK(!wave(44100,1000));CHECK(!wave(44100,16,0));CHECK(!wave(44100,16,1,32));
 CHECK(wave(44100,16,1,16,100));
 printf("WAV guards: %d checks, %d failures\n",checks,failures);return failures?1:0;
}
'''
ROUTING = r'''
static const char*host_user_dir(void){return "user";}
static const char*host_game_dir(void){return "game";}
'''
ROUTING_TEST = r'''
int main(void){
 CHECK(!strcmp(base_for("Saved Games"),"user"));CHECK(!strcmp(base_for("sAvEd GaMeS/map.sve"),"user"));
 CHECK(!strcmp(base_for("Snapshots/shot.bmp"),"user"));CHECK(!strcmp(base_for("Snapshots"),"user"));
 CHECK(!strcmp(base_for("Saved Games Backup/map.sve"),"game"));CHECK(!strcmp(base_for("Snapshots-old/file.bmp"),"game"));
 CHECK(!strcmp(base_for("Save"),"game"));CHECK(!strcmp(base_for("Data/game.dat"),"game"));
 printf("path guards: %d checks, %d failures\n",checks,failures);return failures?1:0;
}
'''
PE_TEST = r'''
static void put16(uint8_t*b,size_t o,uint16_t v){b[o]=(uint8_t)v;b[o+1]=(uint8_t)(v>>8);}
static void put32(uint8_t*b,size_t o,uint32_t v){for(int i=0;i<4;i++)b[o+i]=(uint8_t)(v>>(i*8));}
static void seed(uint8_t*b){memset(b,0,512);memcpy(b,"MZ",2);put32(b,60,64);memcpy(b+64,"PE\0\0",4);put16(b,84,224);put16(b,88,0x10b);put32(b,144,4096);put32(b,148,512);}
static int accepted(uint8_t*b,size_t n){size_t got=0;uint8_t*p=map_pe(b,n,&got);if(p){CHECK(got==4096);free(p);return 1;}return 0;}
int main(void){uint8_t b[512];
 seed(b);CHECK(accepted(b,512));
 seed(b);put16(b,88,0x20b);CHECK(!accepted(b,512));
 seed(b);put16(b,84,1);CHECK(!accepted(b,512));
 seed(b);put32(b,148,0);CHECK(!accepted(b,512));
 seed(b);put32(b,148,513);CHECK(!accepted(b,512));
 seed(b);put16(b,70,6);CHECK(!accepted(b,512));
 seed(b);put32(b,60,0xFFFFFFF0u);CHECK(!accepted(b,512));
 seed(b);put32(b,144,0xFFFFFFFFu);CHECK(!accepted(b,512));
 seed(b);CHECK(!accepted(b,63));
 printf("PE guards: %d checks, %d failures\n",checks,failures);return failures?1:0;}
'''

def function(text, name):
    # Several byte helpers are intentionally one-line functions.
    one = re.search(r'^(?:static )?[^\n;]*\b' + name + r'\([^\n]*\) \{[^\n]*\}\s*$', text, re.M)
    if one:
        return one[0] + '\n'
    match = re.search(r'^(?:static )?[^\n;]*\b' + name + r'\([^\n]*\) \{.*?^\}', text, re.M | re.S)
    if not match:
        raise ValueError(name + ' missing')
    return match[0] + '\n'

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('compiler')
    ap.add_argument('--baseline')
    args = ap.parse_args()
    out = ROOT / 'build/pr-input-guards' / ('baseline' if args.baseline else 'candidate')
    out.mkdir(parents=True, exist_ok=True)
    def source(path):
        return subprocess.check_output(['git', 'show', args.baseline + ':' + path], cwd=ROOT, text=True) if args.baseline else (ROOT / path).read_text()
    sound = source('port/src/platform/sound_native.cpp')
    cache_limit = re.search(r'^constexpr size_t kCacheBytes = .*?;', sound, re.M)
    sound_dependencies = cache_limit[0] + '\n' if cache_limit else ''
    fs = source('port/src/port/fs_native.c')
    setup = source('port/src/install/sgsetup.c')
    cases = [('sound', SOUND + sound_dependencies + ''.join(function(sound,n) for n in ('rd32','rd16','load')) + SOUND_TEST, '/TP'),
             ('routing', ROUTING + function(fs,'base_for') + ROUTING_TEST, '/TC'),
             ('pe', function(setup,'le32') + function(setup,'map_pe') + PE_TEST, '/TC')]
    for label, body, language in cases:
        fixture = out / (label + '.c')
        fixture.write_text(COMMON + body)
        exe = out / (label + '.exe')
        subprocess.run([args.compiler, '--target=i686-pc-windows-msvc', '/nologo', '/D_CRT_SECURE_NO_WARNINGS', language, str(fixture), '/Fe:' + str(exe), '/Fo:' + str(out / (label + '.obj'))], check=True, cwd=out)
        result = subprocess.run([str(exe)], capture_output=True, text=True, cwd=out)
        print(result.stdout.strip())
        if args.baseline:
            if result.returncode == 0 or 'FAIL ' not in result.stdout:
                raise RuntimeError('Baseline failed to detect ' + label + ' defect')
        elif result.returncode:
            raise RuntimeError('Candidate failed ' + label + ' guards')

if __name__ == '__main__':
    main()
