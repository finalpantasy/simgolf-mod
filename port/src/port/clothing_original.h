// Golfer clothing colors on the Original-style profile page (clothing_original.c).
#pragma once

void pco_early(void);               // render side: register the layer (when the presenter starts)
void pco_page(int open);            // game thread: the Original profile page opened (1) or closed (0)
void pco_nested(int sub, int edit); // game thread: a nested screen (face picker, bio editor) is open; -1 keeps a value
void pco_frame(int profile);        // game thread, once per turn of the page's loop: publish colors, take picker results
