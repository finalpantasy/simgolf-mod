#include "port/golf/place_drag_shape.h"
#include <stdio.h>
#include <string.h>

int main(void) {
  unsigned checks=0;
  for (int line=0;line<2;line++) for (int ax=0;ax<9;ax++) for (int ay=0;ay<9;ay++)
  for (int bx=0;bx<9;bx++) for (int by=0;by<9;by++) {
    PlaceDragShape s={ax,ay,bx,by,line};
    unsigned char seen[81]={0};
    int n=place_drag_count(s),x=-1,y=-1;
    int expected=line?abs(bx-ax)+abs(by-ay)+1:(abs(bx-ax)+1)*(abs(by-ay)+1);
    if(n!=expected) return 1;
    for(int i=0;i<n;i++) {
      if(!place_drag_tile(s,i,&x,&y)||x<0||x>8||y<0||y>8||seen[x*9+y]++) return 2;
      if(i==0&&(x!=ax||y!=ay)) return 3;
      if(i==n-1&&(x!=bx||y!=by)) return 4;
      checks++;
    }
    if(place_drag_tile(s,n,&x,&y)||place_drag_tile(s,-1,&x,&y)) return 5;
    // Every rectangle cell must be visited, regardless of drag direction.
    if(!line) for(int x0=ax<bx?ax:bx;x0<=(ax>bx?ax:bx);x0++)
      for(int y0=ay<by?ay:by;y0<=(ay>by?ay:by);y0++) if(!seen[x0*9+y0]) return 6;
  }
  puts("PASS drag geometry: 13,122 directed shapes, no repeated or missing tiles");
  printf("PASS drag tile visits: %u\n",checks);
  return 0;
}
