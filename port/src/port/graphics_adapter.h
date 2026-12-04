// The graphics adapter behind SDL's Direct3D 11 renderer (issue 112), for
// golf.log: name, vendor, driver version and memory, so a crash in a driver
// DLL can be matched to the hardware. An integrated adapter (unified memory)
// keeps textures in system memory that the driver maps into this 32-bit
// process, so the HD art cache gets a smaller budget.
#pragma once
#include <SDL.h>
#include <SDL_system.h>
#include <d3d11.h>
#include <dxgi.h>
#include <stdio.h>
#include <string.h>

typedef struct {
  char name[128];
  unsigned vendor, device;
  char driver[32];          // "31.0.101.5186", or "unknown"
  unsigned dedicated_mb, shared_mb;
  int shares_memory;        // integrated GPU: textures in system memory
} GraphicsAdapter;

enum { GRAPHICS_ADAPTER_INTEGRATED_MB = 512 };

// IDXGIAdapter::CheckInterfaceSupport(IDXGIDevice) packs the user-mode driver
// version as four 16-bit parts, most significant first.
static inline void graphics_driver_version(LARGE_INTEGER v, char *out, size_t n) {
  snprintf(out, n, "%u.%u.%u.%u", (unsigned)HIWORD(v.HighPart), (unsigned)LOWORD(v.HighPart),
           (unsigned)HIWORD(v.LowPart), (unsigned)LOWORD(v.LowPart));
}

// Direct3D's UnifiedMemoryArchitecture flag (D3D11_FEATURE_D3D11_OPTIONS2,
// Windows 10 and later) decides. Without it, little dedicated memory does;
// a 32-bit process sees DedicatedVideoMemory clipped (24 GB reads as 3 GB),
// so only the low end of that number is trusted.
static inline int graphics_adapter_shares_memory(int uma_known, int uma, unsigned dedicated_mb) {
  return uma_known ? uma != 0 : dedicated_mb < GRAPHICS_ADAPTER_INTEGRATED_MB;
}

static const GUID graphics_iid_dxgi_device = {0x54ec77fa,0x1377,0x44e6,{0x8c,0x32,0x88,0xfd,0x5f,0x44,0xc8,0x4c}};

// 1 when the renderer is Direct3D 11 and the adapter could be read.
static inline int graphics_adapter_describe(SDL_Renderer *r, GraphicsAdapter *out) {
  memset(out, 0, sizeof *out);
  snprintf(out->driver, sizeof out->driver, "unknown");
  ID3D11Device *d = SDL_RenderGetD3D11Device(r);
  if (!d) return 0;
  IDXGIDevice *dx = NULL;
  IDXGIAdapter *a = NULL;
  int ok = 0;
  if (SUCCEEDED(ID3D11Device_QueryInterface(d, &graphics_iid_dxgi_device, (void **)&dx)) &&
      SUCCEEDED(IDXGIDevice_GetAdapter(dx, &a))) {
    DXGI_ADAPTER_DESC desc;
    if (SUCCEEDED(IDXGIAdapter_GetDesc(a, &desc))) {
      if (!WideCharToMultiByte(CP_UTF8, 0, desc.Description, -1, out->name, (int)sizeof out->name, NULL, NULL))
        snprintf(out->name, sizeof out->name, "unnamed");
      out->vendor = desc.VendorId;
      out->device = desc.DeviceId;
      out->dedicated_mb = (unsigned)(desc.DedicatedVideoMemory >> 20);
      out->shared_mb = (unsigned)(desc.SharedSystemMemory >> 20);
      D3D11_FEATURE_DATA_D3D11_OPTIONS2 o2;
      memset(&o2, 0, sizeof o2);
      int uma_known = SUCCEEDED(ID3D11Device_CheckFeatureSupport(d, D3D11_FEATURE_D3D11_OPTIONS2, &o2, sizeof o2));
      out->shares_memory = graphics_adapter_shares_memory(uma_known, o2.UnifiedMemoryArchitecture, out->dedicated_mb);
      LARGE_INTEGER v;
      if (SUCCEEDED(IDXGIAdapter_CheckInterfaceSupport(a, &graphics_iid_dxgi_device, &v)))
        graphics_driver_version(v, out->driver, sizeof out->driver);
      ok = 1;
    }
  }
  if (a) IDXGIAdapter_Release(a);
  if (dx) IDXGIDevice_Release(dx);
  ID3D11Device_Release(d);
  return ok;
}
