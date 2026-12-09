#include <windows.h>
#include <tlhelp32.h>
#include <string.h>
static int snapshot_mode, snapshot_calls;
static HANDLE test_snapshot(DWORD flags, DWORD pid) {
  snapshot_calls++;
  if (snapshot_mode == 2 || (snapshot_mode == 1 && snapshot_calls <= 2)) {
    SetLastError(snapshot_mode == 2 ? ERROR_NOT_ENOUGH_MEMORY : ERROR_BAD_LENGTH);
    return INVALID_HANDLE_VALUE;
  }
  return CreateToolhelp32Snapshot(flags, pid);
}
#define CreateToolhelp32Snapshot test_snapshot
#include "port/crash_record.h"
#include <io.h>
static const char *path;
static LONG WINAPI report(EXCEPTION_POINTERS *ep) {
  int ok = host_write_crash_record(path, ep);
  ExitProcess(ok ? 3 : 4);
  return EXCEPTION_EXECUTE_HANDLER;
}
int main(int argc, char **argv) {
  if (argc < 2 || host_write_crash_record(NULL, NULL)) return 2;
  path = argv[1];
  if (argc > 2) snapshot_mode = !strcmp(argv[2],"transient") ? 1 : 2;
  // Reproduce a GUI launch with no usable standard streams. The sidecar must
  // still capture a real Windows exception, address and original CPU context.
  fclose(stdout); fclose(stderr);
  SetErrorMode(SEM_NOGPFAULTERRORBOX | SEM_FAILCRITICALERRORS);
  SetUnhandledExceptionFilter(report);
  if (argc > 3) {
    ULONG_PTR parameters[3] = {0x19930520, 0x12345678, 0xabcdef01};
    RaiseException(0xe06d7363, EXCEPTION_NONCONTINUABLE, 3, parameters);
  }
  *(volatile unsigned *)(uintptr_t)0x40 = 123;
  return 5;
}
