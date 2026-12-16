#include <SDL.h>
#include <SDL_audio.h>
#include <SDL_rwops.h>
#include <emscripten.h>
#include <cstdio>
#include <cstring>
#include <cmath>

static unsigned sample = 0;
static void tone(void *, Uint8 *stream, int length) {
    auto *out = reinterpret_cast<Sint16 *>(stream);
    for (int i=0;i<length/2;i++) out[i]=static_cast<Sint16>(5000.0*std::sin((sample++)*2.0*3.141592653589793*440.0/44100.0));
}
int main() {
    const char original[]="OXCE native RWops";char copy[sizeof(original)]={0};
    SDL_RWops *rw=SDL_RWFromConstMem(original,sizeof(original));
    if(!rw){std::puts("SDL_ABI_FAIL: null RWops");return 2;}
    const auto count=SDL_RWread(rw,copy,1,sizeof(copy));
    SDL_RWclose(rw);
    if(count!=sizeof(copy)||std::memcmp(copy,original,sizeof(copy))){std::puts("SDL_ABI_FAIL: RWops read");return 3;}
    if(SDL_Init(SDL_INIT_VIDEO|SDL_INIT_AUDIO)<0){std::printf("SDL_ABI_FAIL: init %s\n",SDL_GetError());return 4;}
    SDL_Surface *screen=SDL_SetVideoMode(320,200,8,SDL_SWSURFACE);
    if(!screen){std::printf("SDL_ABI_FAIL: surface %s\n",SDL_GetError());return 5;}
    SDL_Color colors[256]={{0}};colors[1].r=30;colors[1].g=180;colors[1].b=90;
    SDL_SetColors(screen,colors,0,256);SDL_FillRect(screen,nullptr,1);SDL_Flip(screen);
    SDL_AudioSpec desired={};desired.freq=44100;desired.format=AUDIO_S16SYS;desired.channels=1;desired.samples=1024;desired.callback=tone;
    if(SDL_OpenAudio(&desired,nullptr)<0){std::printf("SDL_ABI_FAIL: audio %s\n",SDL_GetError());return 6;}
    SDL_PauseAudio(0);
    EM_ASM({globalThis.__abiReady={};globalThis.__abiReady.rwops=true;globalThis.__abiReady.indexedSurface=true;globalThis.__abiReady.audioCallback=true;globalThis.__abiReady.time=Date.now();});
    const Uint32 started=SDL_GetTicks();
    while(SDL_GetTicks()-started<5000){SDL_Event event;while(SDL_PollEvent(&event)){}SDL_Flip(screen);SDL_Delay(16);}
    SDL_CloseAudio();SDL_Quit();std::puts("SDL_ABI_PASS");return 0;
}
