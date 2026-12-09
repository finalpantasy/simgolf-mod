#include "port/environment_receiver.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include <limits.h>
int main(void) {
  enum {W=24,H=16,N=W*H};
  uint16_t pixels[N]={0}; uint8_t terrain[N],out[N+1]; int queue[N+1];
  // The legacy ground mask also includes matching black background.
  memset(terrain,255,N);out[N]=73;queue[N]=813;
  for(int y=4;y<12;y++)for(int x=6;x<18;x++)pixels[y*W+x]=(15u<<10)|(25u<<5)|10u; // Green grass.
  pixels[7*W+9]=(6u<<10)|(18u<<5)|23u; // Painted turquoise water.
  pixels[8*W+12]=0; // Enclosed dark hole inside the course.
  terrain[6*W+8]=0; // A standing sprite over the ground.
  assert(environment_receiver_build(out,queue,W,H,pixels,terrain));
  assert(out[0]==255 && out[N-1]==255); // Actual sky despite legacy mask255.
  assert(out[5*W+7]==127);assert(out[6*W+8]==64);assert(out[7*W+9]==160);assert(out[8*W+12]==0);
  assert(out[N]==73 && queue[N]==813);
  for(int p=0;p<N;p++)assert(out[p]==0||out[p]==64||out[p]==127||out[p]==160||out[p]==255);
  memset(pixels,0,sizeof pixels);
  assert(environment_receiver_build(out,queue,W,H,pixels,terrain));
  for(int p=0;p<N;p++)assert(out[p]==255);
  assert(!environment_receiver_build(out,queue,0,H,pixels,terrain));
  assert(!environment_receiver_build(out,queue,999999,H,pixels,terrain));
  assert(!environment_receiver_build(out,queue,INT_MAX,INT_MAX,pixels,terrain));
  assert(!environment_receiver_build(out,queue,1,INT_MAX,pixels,terrain));
  assert(!environment_receiver_build(NULL,queue,W,H,pixels,terrain));
  printf("PASS weather receiver: black sky, enclosed holes, objects, bounds and %d classified pixels\n",N*2);
  return 0;
}
