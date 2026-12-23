// Independent platform ABI isolation, not game or ship source.
#include <SDL.h>
#include <SDL_audio.h>
#include <emscripten.h>
#include <cstdio>
#include <cmath>

static unsigned sample = 0;
static void tone(void *, Uint8 *stream, int length) {
    auto *out = reinterpret_cast<Sint16 *>(stream);
    for (int i=0;i<length/2;i++) out[i]=static_cast<Sint16>(5000.0*std::sin((sample++)*2.0*3.141592653589793*440.0/44100.0));
}
static int fail(const char *where) {
    std::printf("SDL_RESIZE_FAIL: %s %s\n",where,SDL_GetError());
    return 2;
}
int main() {
    if(SDL_Init(SDL_INIT_VIDEO|SDL_INIT_AUDIO)<0)return fail("init");
    const int widths[]={640,640,640}, heights[]={400,480,400};
    const Uint32 flags=SDL_HWSURFACE|SDL_DOUBLEBUF|SDL_HWPALETTE;
    SDL_AudioSpec desired={};desired.freq=44100;desired.format=AUDIO_S16SYS;desired.channels=1;desired.samples=1024;desired.callback=tone;
    EM_ASM({globalThis.__resizeHistory=[];globalThis.__resizePhase=-1;});
    for(int phase=0;phase<3;phase++){
        std::printf("SDL_RESIZE_BEGUN phase=%d requested=%dx%d flags=%u\n",phase,widths[phase],heights[phase],(unsigned)flags);
        SDL_Surface *screen=SDL_SetVideoMode(widths[phase],heights[phase],8,flags);
        if(!screen)return fail("set video mode");
        if(screen->w!=widths[phase]||screen->h!=heights[phase]||screen->format->BitsPerPixel!=8)return fail("surface dimensions/bpp");
        if(phase==0){if(SDL_OpenAudio(&desired,nullptr)<0)return fail("audio open");SDL_PauseAudio(0);}
        SDL_Color colors[256]={{0}};
        colors[1].r=(phase==0?220:20); colors[1].g=(phase==1?220:20); colors[1].b=(phase==2?220:20);
        colors[2].r=210;colors[2].g=210;colors[2].b=210;
        SDL_SetColors(screen,colors,0,256);
        SDL_Rect rect={20,20,100,100};
        int frames=0;
        const Uint32 started=SDL_GetTicks();
        while(SDL_GetTicks()-started<3500){
            SDL_Event e;while(SDL_PollEvent(&e)){}
            if(SDL_FillRect(screen,nullptr,1)<0)return fail("fill");
            if(SDL_FillRect(screen,&rect,2)<0)return fail("mark");
            if(SDL_Flip(screen)<0)return fail("flip");
            if(frames++==0){
                EM_ASM({
                    const c=document.querySelector('canvas');
                    globalThis.__resizeHistory.push({phase:$0,w:$1,h:$2,bpp:$3,canvasW:c.width,canvasH:c.height});
                    globalThis.__resizePhase=$0;
                },phase,screen->w,screen->h,screen->format->BitsPerPixel);
            }
            SDL_Delay(16);
        }
        std::printf("SDL_RESIZE_PHASE_COMPLETE %d frames=%d\n",phase,frames);
        if(frames<2)return fail("loop no progress");
    }
    SDL_CloseAudio();SDL_Quit();
    std::puts("SDL_RESIZE_PASS");
    EM_ASM({globalThis.__resizeDone=true;});
    return 0;
}