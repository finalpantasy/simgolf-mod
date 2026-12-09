// Opt-in sampling profiler for the game thread: SIMGOLF_PROF=<file> samples the
// calling thread's instruction pointer about every millisecond and appends
// "ms rva" lines to <file> once a second (rva = eip - golf.exe base, resolve with
// llvm-symbolizer against golf.pdb). Off unless the variable is set.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <windows.h>
#include <tlhelp32.h>
#include "port/host.h"
#include "port/prof_sampler.h"

#define PS_MAX 4000000
static HANDLE g_target;
static const char *g_path;
static unsigned g_ms[PS_MAX / 32];
static DWORD g_eip[PS_MAX / 32];
static DWORD g_stk[PS_MAX / 32][32];   // first 32 exe-range words found on the stack (callers, innermost first)
static DWORD g_lo, g_hi;

static DWORD WINAPI sampler_main(LPVOID unused) {
  (void)unused;
  size_t n = 0, flushed = 0;
  int mods_done = 0;
  DWORD last_flush = GetTickCount();
  DWORD base = (DWORD)(uintptr_t)GetModuleHandleA(NULL);
  {
    const IMAGE_DOS_HEADER *dh = (const IMAGE_DOS_HEADER *)(uintptr_t)base;
    const IMAGE_NT_HEADERS32 *nh = (const IMAGE_NT_HEADERS32 *)((const char *)dh + dh->e_lfanew);
    g_lo = base;
    g_hi = base + nh->OptionalHeader.SizeOfImage;
  }
  FILE *f = fopen(g_path, "w");
  if (!f) return 0;
  fprintf(f, "# base %08lx\n", (unsigned long)base);
  timeBeginPeriod(1);
  for (;;) {
    Sleep(1);
    if (SuspendThread(g_target) != (DWORD)-1) {
      CONTEXT c;
      c.ContextFlags = CONTEXT_CONTROL;
      if (GetThreadContext(g_target, &c) && n < PS_MAX / 32) {
        g_ms[n] = (unsigned)host_now_ms();
        g_eip[n] = c.Eip;
        int k = 0;
        const DWORD *sp = (const DWORD *)(uintptr_t)c.Esp;
        memset(g_stk[n], 0, sizeof g_stk[n]);
        {
          DWORD buf[4096];
          SIZE_T got = 0;
          // Read page by page: ReadProcessMemory fails cleanly past the stack top (no exception).
          DWORD addr = (DWORD)(uintptr_t)sp, end = addr + sizeof buf;
          while (addr < end) {
            DWORD chunk = 4096 - (addr & 4095);
            if (addr + chunk > end) chunk = end - addr;
            SIZE_T r = 0;
            if (!ReadProcessMemory(GetCurrentProcess(), (LPCVOID)(uintptr_t)addr, (char *)buf + (addr - (DWORD)(uintptr_t)sp), chunk, &r)) break;
            got += r;
            addr += chunk;
          }
          for (SIZE_T i = 0; i < got / 4 && k < 32; i++) {
            DWORD v = buf[i];
            if (v >= g_lo && v < g_hi) g_stk[n][k++] = v;
          }
        }
        n++;
      }
      ResumeThread(g_target);
    }
    if (!mods_done && n > 2000) {
      HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, GetCurrentProcessId());
      MODULEENTRY32 me;
      me.dwSize = sizeof me;
      if (snap != INVALID_HANDLE_VALUE && Module32First(snap, &me)) {
        do fprintf(f, "# mod %08lx %08lx %s\n", (unsigned long)(uintptr_t)me.modBaseAddr, (unsigned long)me.modBaseSize, me.szModule);
        while (Module32Next(snap, &me));
      }
      if (snap != INVALID_HANDLE_VALUE) CloseHandle(snap);
      mods_done = 1;
    }
    if (GetTickCount() - last_flush > 1000) {
      for (; flushed < n; flushed++) {
        fprintf(f, "%u %08lx", g_ms[flushed], (unsigned long)g_eip[flushed]);
        for (int j = 0; j < 32; j++) fprintf(f, " %08lx", (unsigned long)g_stk[flushed][j]);
        fputc(10, f);
      }
      fflush(f);
      last_flush = GetTickCount();
    }
  }
}

void port_prof_start(void) {
  g_path = getenv("SIMGOLF_PROF");
  if (!g_path || !*g_path) return;
  if (!DuplicateHandle(GetCurrentProcess(), GetCurrentThread(), GetCurrentProcess(), &g_target, 0, FALSE, DUPLICATE_SAME_ACCESS)) return;
  HANDLE h = CreateThread(NULL, 0, sampler_main, NULL, 0, NULL);
  if (h) CloseHandle(h);
}

// SIMGOLF_COURSE_TRACE: wall and game-thread CPU milliseconds from "course-build" to the first game tick.
static double g_i_wall0, g_i_cpu0;
static int g_i_on;
static double thread_cpu_ms(void) {
  FILETIME c, e, k, u;
  GetThreadTimes(GetCurrentThread(), &c, &e, &k, &u);
  return (double)((((ULONGLONG)k.dwHighDateTime << 32) | k.dwLowDateTime) + (((ULONGLONG)u.dwHighDateTime << 32) | u.dwLowDateTime)) / 10000.0;
}
void port_instr_start(void) {
  if (!getenv("SIMGOLF_COURSE_TRACE")) return;
  g_i_wall0 = host_now_ms();
  g_i_cpu0 = thread_cpu_ms();
  g_i_on = 1;
}
void port_instr_poll(void) {
  if (g_i_on && *(volatile unsigned *)(uintptr_t)0x834170 > 0) {
    g_i_on = 0;
    fprintf(stderr, "course-ready wall %.1f cpu %.1f\n", host_now_ms() - g_i_wall0, thread_cpu_ms() - g_i_cpu0);
  }
}
