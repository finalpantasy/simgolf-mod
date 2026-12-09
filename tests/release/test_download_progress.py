"""Run the production WinHTTP downloader against throttled and broken transfers."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import hashlib
import json
import subprocess
import sys
import threading
import time

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'build/download-progress'
OUT.mkdir(parents=True, exist_ok=True)
source = (ROOT / 'port/src/port/update_check.c').read_text()
body = source[source.index('static void wide('):source.index('static void app_dir(')]
fixture = r'''
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <winhttp.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "port/ui/ui_updates.h"
#define DOWNLOAD_TOTAL_MS 10000
''' + body + r'''
int main(int argc,char **argv) {
  if(argc!=3)return 2;
  UpdState u={0};u.download_per_mille=-1;
  int ok=fetch_progress(argv[1],NULL,NULL,0,argv[2],3000,&u);
  printf("result=%d progress=%d received_kb=%d total_kb=%d\n",ok,u.download_per_mille,u.download_kb,u.download_total_kb);
  return ok?0:1;
}
'''
(OUT / 'fixture.c').write_text(fixture)
compiler = sys.argv[1] if len(sys.argv)>1 else 'F:/dev/tools_ext/llvm/bin/clang-cl.exe'
exe = OUT / 'fixture.exe'
subprocess.run([compiler,'/nologo','/W3','/O2','/I'+str(ROOT/'port/src'),str(OUT/'fixture.c'),'/Fe:'+str(exe),'/link','winhttp.lib'],cwd=OUT,check=True,capture_output=True)
payload = bytes(range(256))*8192
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_GET(self):
        if self.path == '/missing':
            self.send_error(404);return
        self.send_response(200)
        if self.path != '/unknown': self.send_header('Content-Length',str(len(payload)))
        self.send_header('Connection','close');self.end_headers()
        data = payload[:65536] if self.path == '/truncated' else payload
        for start in range(0,len(data),16384):
            self.wfile.write(data[start:start+16384]);self.wfile.flush();time.sleep(.002)
        self.close_connection=True
server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
checks=[]
def run(url,name,success,known=True):
    dest=OUT/(name+'.bin')
    r=subprocess.run([str(exe),url,str(dest)],capture_output=True,text=True,timeout=20,creationflags=0x08000000)
    (OUT/(name+'.log')).write_text(r.stdout+r.stderr)
    assert r.returncode==(0 if success else 1),(name,r.stdout,r.stderr)
    if success:
        assert dest.read_bytes()==payload,name
        if known:
            assert 'progress=1000' in r.stdout,(name,r.stdout)
            assert 'download 100%' in r.stderr,name
            assert any('download '+str(p)+'%' in r.stderr for p in range(10,90)),name
        else: assert 'progress=-1' in r.stdout,name
    else: assert not dest.exists(),name
    checks.append(name)
try:
    base='http://127.0.0.1:'+str(server.server_port)
    run(base+'/slow','throttled-http',True)
    run(base+'/unknown','unknown-length',True,False)
    run(base+'/truncated','incomplete-transfer',False)
    run(base+'/missing','http-error',False)
    local=OUT/'local-source.bin';local.write_bytes(payload)
    run(str(local),'local-copy',True)
    run(str(OUT/'absent-source.bin'),'local-missing',False)
finally: server.shutdown();server.server_close()
(OUT/'receipt.json').write_text(json.dumps({'source_sha256':hashlib.sha256(source.encode()).hexdigest(),'checks':checks},indent=2))
print('PASS production download: '+str(len(checks))+' transfer/progress/failure scenarios')
