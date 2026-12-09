#define WIN32_LEAN_AND_MEAN
#define COBJMACROS
#define CINTERFACE
#include <windows.h>
#include <d3d11.h>
#include <d3dcompiler.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "port/water_native.h"
enum{kFloats=16};
#define REL(p) do{if(p){(p)->lpVtbl->Release(p);p=NULL;}}while(0)
static struct{
 ID3D11Device *dev;ID3D11Buffer *depth_vb;ID3D11Texture2D *depth;
 ID3D11DepthStencilView *depth_view;int depth_w,depth_h,depth_count;long depth_serial;
}W;
static int fail_alloc;
static void *test_calloc(size_t n,size_t size){return fail_alloc?NULL:calloc(n,size);}
#define calloc test_calloc
/* PRODUCTION_DEPTH */
#undef calloc
static int checks,failures;
#define CHECK(x) do{checks++;if(!(x)){printf("FAIL %d: %s\n",__LINE__,#x);failures++;}}while(0)
static void quad(float *v,float *world,int first,float x0,float y0,float x1,float y1,float depth){
 const float p[12]={x0,y0,x1,y0,x1,y1,x0,y0,x1,y1,x0,y1};
 for(int i=0;i<6;i++){v[(first+i)*8]=p[i*2];v[(first+i)*8+1]=p[i*2+1];world[(first+i)*3+1]=depth;}
}
int main(int argc,char **argv){
 if(argc!=2)return 3;
 ID3D11DeviceContext *ctx=NULL;D3D_FEATURE_LEVEL level;
 CHECK(SUCCEEDED(D3D11CreateDevice(NULL,D3D_DRIVER_TYPE_WARP,NULL,0,NULL,0,D3D11_SDK_VERSION,&W.dev,&level,&ctx)));
 if(!W.dev)return 3;
 float v[18*8]={0},world[18*3]={0};
 quad(v,world,0,0,0,64,64,0);quad(v,world,6,16,16,48,48,75);quad(v,world,12,0,0,8,8,100);
 int32_t batches[15]={0,6,0,1,8,6,6,0,2,0,12,6,0,3,1};
 HdtScene sc={0};sc.verts=v;sc.world=world;sc.batches=batches;sc.nbatches=3;sc.tw=sc.th=64;sc.serial=1;
 CHECK(prepare_depth(&sc,64,64));CHECK(W.depth_count==12);
 ID3D11Buffer *retained=W.depth_vb;
 CHECK(prepare_depth(&sc,64,64)&&W.depth_vb==retained);
 sc.serial++;fail_alloc=1;CHECK(!prepare_depth(&sc,64,64)&&W.depth_vb==retained&&W.depth_serial==1);fail_alloc=0;
 batches[1]=-1;CHECK(!prepare_depth(&sc,64,64)&&W.depth_vb==retained);batches[1]=6;sc.serial=1;
 ID3DBlob *vs_code=NULL,*ps_code=NULL,*err=NULL;
 // Compile the production shader from UTF-8 file bytes, including Windows paths.
 FILE *f=fopen(argv[1],"rb");if(!f)return 3;fseek(f,0,SEEK_END);long len=ftell(f);rewind(f);
 char *src=malloc(len+1);if(!src)return 3;fread(src,1,len,f);fclose(f);src[len]=0;
 HRESULT hr=D3DCompile(src,len,"water.hlsl",NULL,NULL,"vs_water","vs_4_0",0,0,&vs_code,&err);free(src);
 if(err){fprintf(stderr,"%s",(char*)ID3D10Blob_GetBufferPointer(err));REL(err);}CHECK(SUCCEEDED(hr));if(!vs_code)return 3;
 const char *ps="float4 main():SV_Target{return float4(0,0,1,1);}";
 CHECK(SUCCEEDED(D3DCompile(ps,strlen(ps),NULL,NULL,NULL,"main","ps_4_0",0,0,&ps_code,NULL)));
 ID3D11VertexShader *vs=NULL;ID3D11PixelShader *pixel=NULL;ID3D11InputLayout *il=NULL;
 CHECK(SUCCEEDED(ID3D11Device_CreateVertexShader(W.dev,ID3D10Blob_GetBufferPointer(vs_code),ID3D10Blob_GetBufferSize(vs_code),NULL,&vs)));
 CHECK(SUCCEEDED(ID3D11Device_CreatePixelShader(W.dev,ID3D10Blob_GetBufferPointer(ps_code),ID3D10Blob_GetBufferSize(ps_code),NULL,&pixel)));
 D3D11_INPUT_ELEMENT_DESC el[]={
  {"POSITION",0,DXGI_FORMAT_R32G32_FLOAT,0,0,0,0},{"TEXCOORD",0,DXGI_FORMAT_R32G32_FLOAT,0,8,0,0},
  {"COLOR",0,DXGI_FORMAT_R32G32B32A32_FLOAT,0,16,0,0},{"TEXCOORD",1,DXGI_FORMAT_R32G32B32_FLOAT,0,32,0,0},
  {"TEXCOORD",2,DXGI_FORMAT_R32G32_FLOAT,0,44,0,0},{"TEXCOORD",3,DXGI_FORMAT_R32G32B32_FLOAT,0,52,0,0}};
 CHECK(SUCCEEDED(ID3D11Device_CreateInputLayout(W.dev,el,6,ID3D10Blob_GetBufferPointer(vs_code),ID3D10Blob_GetBufferSize(vs_code),&il)));
 ID3D11Texture2D *color=NULL,*readback=NULL;ID3D11RenderTargetView *target=NULL;
 D3D11_TEXTURE2D_DESC td={0};td.Width=td.Height=64;td.MipLevels=td.ArraySize=1;td.Format=DXGI_FORMAT_R8G8B8A8_UNORM;
 td.SampleDesc.Count=1;td.BindFlags=D3D11_BIND_RENDER_TARGET;
 CHECK(SUCCEEDED(ID3D11Device_CreateTexture2D(W.dev,&td,NULL,&color)));
 CHECK(SUCCEEDED(ID3D11Device_CreateRenderTargetView(W.dev,(ID3D11Resource*)color,NULL,&target)));
 td.BindFlags=0;td.Usage=D3D11_USAGE_STAGING;td.CPUAccessFlags=D3D11_CPU_ACCESS_READ;
 CHECK(SUCCEEDED(ID3D11Device_CreateTexture2D(W.dev,&td,NULL,&readback)));
 // The first five float4 constants are the unchanged water shader's ABI.
 float cb[1024]={0};cb[0]=cb[1]=2.f/64;cb[2]=cb[3]=64;
 cb[6]=cb[7]=64;cb[8]=cb[9]=1.f/64;cb[10]=64;cb[17]=1;
 D3D11_BUFFER_DESC bd={0};bd.ByteWidth=sizeof cb;bd.Usage=D3D11_USAGE_IMMUTABLE;bd.BindFlags=D3D11_BIND_CONSTANT_BUFFER;
 D3D11_SUBRESOURCE_DATA init={0};init.pSysMem=cb;ID3D11Buffer *constants=NULL;
 CHECK(SUCCEEDED(ID3D11Device_CreateBuffer(W.dev,&bd,&init,&constants)));
 ID3D11DepthStencilState *write=NULL,*read=NULL;D3D11_DEPTH_STENCIL_DESC dd={0};
 dd.DepthEnable=TRUE;dd.DepthWriteMask=D3D11_DEPTH_WRITE_MASK_ALL;dd.DepthFunc=D3D11_COMPARISON_LESS_EQUAL;
 CHECK(SUCCEEDED(ID3D11Device_CreateDepthStencilState(W.dev,&dd,&write)));
 dd.DepthWriteMask=D3D11_DEPTH_WRITE_MASK_ZERO;CHECK(SUCCEEDED(ID3D11Device_CreateDepthStencilState(W.dev,&dd,&read)));
 D3D11_RASTERIZER_DESC rd={0};rd.FillMode=D3D11_FILL_SOLID;rd.CullMode=D3D11_CULL_NONE;rd.DepthClipEnable=TRUE;
 ID3D11RasterizerState *rs=NULL;CHECK(SUCCEEDED(ID3D11Device_CreateRasterizerState(W.dev,&rd,&rs)));
 ID3D11DeviceContext_RSSetState(ctx,rs);D3D11_VIEWPORT vp={0,0,64,64,0,1};ID3D11DeviceContext_RSSetViewports(ctx,1,&vp);
 UINT stride=kFloats*sizeof(float),offset=0;ID3D11DeviceContext_IASetVertexBuffers(ctx,0,1,&W.depth_vb,&stride,&offset);
 ID3D11DeviceContext_IASetInputLayout(ctx,il);ID3D11DeviceContext_IASetPrimitiveTopology(ctx,D3D11_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
 ID3D11DeviceContext_VSSetShader(ctx,vs,NULL,0);ID3D11DeviceContext_VSSetConstantBuffers(ctx,0,1,&constants);
 float red[4]={1,0,0,1};ID3D11DeviceContext_ClearRenderTargetView(ctx,target,red);
 ID3D11DeviceContext_ClearDepthStencilView(ctx,W.depth_view,D3D11_CLEAR_DEPTH,1,0);
 ID3D11DeviceContext_OMSetRenderTargets(ctx,0,NULL,W.depth_view);ID3D11DeviceContext_OMSetDepthStencilState(ctx,write,0);
 ID3D11DeviceContext_PSSetShader(ctx,NULL,NULL,0);ID3D11DeviceContext_Draw(ctx,W.depth_count,0);
 ID3D11DeviceContext_OMSetRenderTargets(ctx,1,&target,W.depth_view);ID3D11DeviceContext_OMSetDepthStencilState(ctx,read,0);
 ID3D11DeviceContext_PSSetShader(ctx,pixel,NULL,0);ID3D11DeviceContext_Draw(ctx,6,0);
 ID3D11DeviceContext_OMSetRenderTargets(ctx,0,NULL,NULL);
 ID3D11DeviceContext_CopyResource(ctx,(ID3D11Resource*)readback,(ID3D11Resource*)color);
 D3D11_MAPPED_SUBRESOURCE mapped;CHECK(SUCCEEDED(ID3D11DeviceContext_Map(ctx,(ID3D11Resource*)readback,0,D3D11_MAP_READ,0,&mapped)));
 int land=0,water=0;for(int y=0;y<64;y++)for(int x=0;x<64;x++){
  const unsigned char *p=(unsigned char*)mapped.pData+y*mapped.RowPitch+x*4;
  if(x>=16&&x<48&&y>=16&&y<48){if(p[0]==255&&p[2]==0)land++;}
  else if(p[0]==0&&p[2]==255)water++;
 }
 ID3D11DeviceContext_Unmap(ctx,(ID3D11Resource*)readback,0);
 CHECK(land==1024);CHECK(water==3072);
 printf("Water occlusion: %d checks, %d failures; ground %d/1024, visible water %d/3072 pixels\n",checks,failures,land,water);
 REL(rs);REL(write);REL(read);REL(constants);REL(target);REL(readback);REL(color);REL(il);REL(vs);REL(pixel);
 REL(vs_code);REL(ps_code);REL(W.depth_vb);REL(W.depth_view);REL(W.depth);REL(ctx);REL(W.dev);
 return failures?1:0;
}
