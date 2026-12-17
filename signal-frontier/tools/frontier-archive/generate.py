#!/usr/bin/env python3
"""Lower existing staged Signal Frontier art into native Archive SCR surfaces.
No external image/model, retail game media, new runtime or mission rules.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import struct

W, H = 320, 200


def pck_frame(root, name, frame, width=32, height=40):
    p = root / (name + '.PCK')
    t = root / (name + '.TAB')
    raw, tab = p.read_bytes(), t.read_bytes()
    if len(tab) % 4 or frame < 0 or frame >= len(tab)//4:
        raise ValueError('invalid PCK frame')
    offsets = struct.unpack('<' + 'I'*(len(tab)//4), tab)
    if offsets[0] != 0 or any(a >= b for a,b in zip(offsets, offsets[1:])):
        raise ValueError('invalid PCK offsets')
    start = offsets[frame]
    end = offsets[frame+1] if frame+1 < len(offsets) else len(raw)
    if not 0 <= start < end <= len(raw):
        raise ValueError('invalid PCK bounds')
    data = raw[start:end]
    pixels = bytearray(data[0]*width)
    i = 1
    while i < len(data):
        v = data[i]; i += 1
        if v == 255:
            if i != len(data) or len(pixels) > width*height:
                raise ValueError('invalid PCK terminator')
            return bytes(pixels).ljust(width*height,b'\0')
        if v == 254:
            if i >= len(data): raise ValueError('truncated PCK skip')
            pixels.extend(bytes(data[i])); i += 1
        else:
            pixels.append(v)
        if len(pixels)>width*height: raise ValueError('PCK overflow')
    raise ValueError('missing PCK terminator')


def rect(buf, x,y,w,h, color):
    if min(x,y,w,h)<0 or x+w>W or y+h>H: raise ValueError('rectangle bounds')
    for j in range(y,y+h): buf[j*W+x:j*W+x+w]=bytes([color])*w


def background():
    b=bytearray([219])*(W*H)
    rect(b,0,0,W,21,181)
    rect(b,0,20,W,1,65)
    rect(b,3,22,157,175,218)
    rect(b,163,22,154,175,181)
    rect(b,165,24,150,171,219)
    rect(b,164,23,152,1,65)
    rect(b,164,195,152,1,65)
    for y in range(28,192,16):
        for x in range(170,312,16): b[y*W+x]=184
    return b


def sprite(buf, frame, fw,fh, x,y, scale):
    for j in range(fh):
        for i in range(fw):
            c=frame[j*fw+i]
            if c: rect(buf,x+i*scale,y+j*scale,scale,scale,c)


def inventory_figure(buf, units, slot, cx, cy, scale):
    """Center the 16x16 playable slot, not the 32x40 PCK container."""
    frame = pck_frame(units, 'BIGOBS', slot)
    if not any(frame) or any(c and (i % 32 >= 16 or i // 32 >= 16)
                             for i, c in enumerate(frame)):
        raise ValueError(f'BIGOBS {slot} does not fit its inventory slot')
    x, y = cx - 8*scale, cy - 8*scale
    if scale < 1 or x < 165 or y < 24 or x+16*scale > 315 or y+16*scale > 195:
        raise ValueError('inventory figure outside archive illustration')
    sprite(buf, frame, 32, 40, x, y, scale)


def polygon_map(buf, rules, textures):
    if len(textures)!=18*1024: raise ValueError('expected 18 native texture frames')
    block=re.search(r'(?m)^globe:\n[\s\S]*?^  polygons:\n([\s\S]*?)(?=^  textures:)',rules)
    if not block: raise ValueError('missing generated globe')
    polygons=[]
    for line in block.group(1).splitlines():
        m=re.fullmatch(r'\s*-\s*(\[[^]]+\])\s*',line)
        if not m: raise ValueError('unexpected polygon row')
        v=json.loads(m[1]);
        if len(v) not in (7,9) or type(v[0]) is not int or not 0<=v[0]<6: raise ValueError('invalid globe polygon')
        polygons.append((v[0],list(zip(v[1::2],v[2::2]))))
    if len(polygons)<1000: raise ValueError('placeholder planet')
    # Flat overview of the actual globe geometry. South-positive latitudes.
    x0,y0,mw,mh=168,63,144,72
    rect(buf,x0,y0,mw,mh,228)
    for tid,points in polygons:
        p=[(x0+x*mw/360,y0+(90+y)*mh/180) for x,y in points]
        for y in range(max(y0,math.floor(min(v[1] for v in p))),min(y0+mh,math.ceil(max(v[1] for v in p)))):
            for x in range(max(x0,math.floor(min(v[0] for v in p))),min(x0+mw,math.ceil(max(v[0] for v in p)))):
                px,py=x+.5,y+.5; inside=False
                for i,(a,b) in enumerate(p):
                    c,d=p[(i+1)%len(p)]
                    if (b>py)!=(d>py) and px<(c-a)*(py-b)/(d-b)+a: inside=not inside
                if inside: buf[y*W+x]=textures[(12+tid)*1024+(y%32)*32+x%32]
    # Six native biome swatches, using the same actual texture data.
    for i in range(6):
        x=173+(i%3)*47;y=148+(i//3)*21
        for j in range(12):
            for k in range(36): buf[(y+j)*W+x+k]=textures[(12+i)*1024+j*32+k%32]
    return len(polygons)


# These are in-world diagrams. Keep evidence in the 150x171 illustration
# well, clear of the stock title, body text and navigation controls.
PAPER, CYAN, AMBER, MINT = 16, 32, 48, 160
INK = 222


def trace(b, points, color, size=1):
    """Integer rasterization with shared endpoints and no antialias colors."""
    for (x, y), (u, v) in zip(points, points[1:]):
        n = max(abs(u - x), abs(v - y), 1)
        for i in range(n + 1):
            rect(b, x + ((u-x)*i+n//2)//n, y + ((v-y)*i+n//2)//n, size, size, color)


def bezel(b, x, y, w, h, face, light=65, dark=217):
    rect(b, x, y, w, h, dark)
    rect(b, x, y, w-1, h-1, light)
    rect(b, x+1, y+1, w-2, h-2, face)


def scope(b, y, h):
    bezel(b, 184, y, 112, h, 220, INK, 68)
    for x in range(191, 296, 12):
        rect(b, x, y+2, 1, h-4, 217)
    for j in range(y+6, y+h-1, 10):
        rect(b, 186, j, 108, 1, 217)


def clinic_watch():
    b = background()
    # The upper contact is a graft lead. The second runs to the clock.
    for y, color in [(77, MINT), (138, AMBER)]:
        trace(b, [(192, y), (176, y), (169, y+7), (169, y+20)], 214, 3)
        bezel(b, 173, y-3, 10, 9, 211)
        rect(b, 175, y-2, 3, 7, color)
    bezel(b, 181, 39, 118, 139, 218, 68, INK)
    bezel(b, 178, 42, 124, 133, 213, 64, 218)
    # Lead and clock symbols keep the channels distinct in monochrome.
    trace(b, [(192, 59), (185, 52), (185, 49), (188, 46), (192, 49),
              (196, 46), (199, 49), (199, 52), (192, 59)], PAPER, 2)
    trace(b, [(189, 111), (186, 114), (186, 120), (189, 123), (195, 123),
              (198, 120), (198, 114), (195, 111), (189, 111)], PAPER, 2)
    trace(b, [(192, 113), (192, 117), (195, 119)], PAPER, 2)
    for y in (53, 117):
        rect(b, 206, y, 88, 1, 215)
        rect(b, 206, y+1, 88, 1, 211)
    scope(b, 64, 42)
    scope(b, 128, 41)
    # Four organic beats. Timebase ticks 1, 2 and 4 are present. The third
    # position is bracketed but flat on the timebase channel.
    for x in (203, 227, 251, 275):
        trace(b, [(x-12, 88), (x-8, 88), (x-6, 86), (x-4, 88),
                  (x-2, 92), (x, 71), (x+2, 97), (x+4, 88),
                  (x+7, 84), (x+10, 88), (x+12, 88)], MINT, 2)
        tick = [] if x == 251 else [(x-2, 154), (x-2, 137), (x+2, 137), (x+2, 154)]
        trace(b, [(x-12, 154)] + tick + [(x+12, 154)], AMBER, 2)
    for x, step in [(244, 4), (259, -4)]:
        trace(b, [(x+step, 134), (x, 134), (x, 161), (x+step, 161)], PAPER)
    return b


def ridge_watch():
    b = background()
    # Ridge silhouette, feed strut, tilting reflector and coaxial cable.
    for x in range(170, 310):
        y = min(91+abs(x-196)//2, 76+abs(x-274)*2//3, 90+abs(x-302)//2)
        rect(b, x, y, 1, 128-y, 215)
        rect(b, x, y, 1, 2, 211)
        near = min(105+abs(x-177)//3, 99+abs(x-293)//2)
        rect(b, x, near, 1, 128-near, 218)
    trace(b, [(231, 95), (214, 110), (189, 110), (179, 120), (179, 143)], INK, 4)
    for x in (207, 259):
        trace(b, [(233, 92), (x, 123)], 208, 4)
    # Section through an inclined parabola. The open face points up-right.
    lip = [(195, 44), (268, 96)]
    shell = [(195, 44), (194, 62), (197, 76), (204, 88), (215, 97),
             (228, 102), (244, 104), (258, 101), (268, 96)]
    for (x, y), (u, v) in zip(shell[1:], shell[2:]):
        for i in range(x, u):
            top = 44+(i-195)*52//73
            rect(b, i, top, 1, y+(i-x)*(v-y)//(u-x)-top+1, 69 if i<220 else 71)
    trace(b, shell, 65, 2)
    trace(b, [(196, 49), (208, 77), (232, 94), (265, 97)], 67, 2)
    trace(b, lip, PAPER, 3)
    trace(b, [(216, 92), (255, 39)], 209, 3)
    trace(b, [(217, 92), (256, 39)], PAPER)
    trace(b, [(250, 36), (261, 44)], AMBER, 5)
    bezel(b, 226, 96, 16, 11, 213)
    rect(b, 231, 100, 6, 3, 64)
    bezel(b, 177, 123, 126, 54, 213, 65, INK)
    scope(b, 128, 36)
    for x in (203, 227, 251, 275):
        trace(b, [(x-12, 151), (x-5, 151), (x-3, 144), (x-1, 151),
                  (x+1, 134), (x+3, 151), (x+12, 151)], CYAN, 2)
        rect(b, x, 167, 4, 4, AMBER)
    return b


def paired_calls():
    b = background()
    # Two acoustic envelopes, each above the same two pairs of motion marks.
    tracks = ((1, 3, 9, 14, 8, 3, 2, 1, 3, 5, 3, 1, 1, 2, 4, 8, 13, 10, 5, 2, 1),
              (2, 4, 2, 1, 2, 3, 5, 9, 12, 15, 11, 6, 4, 1, 3, 8, 3, 1, 2, 1, 1))
    for y, levels in zip((39, 114), tracks):
        bezel(b, 178, y, 124, 64, 213, 65, INK)
        scope(b, y+5, 54)
        for i, amplitude in enumerate(levels):
            x = 189+5*i
            rect(b, x, y+25-amplitude, 3, 1+2*amplitude, CYAN)
        rect(b, 187, y+25, 106, 1, CYAN)
        for x in (203, 227, 251, 275):
            trace(b, [(x-4, y+46), (x, y+50), (x-4, y+54)], AMBER, 2)
            trace(b, [(x+3, y+46), (x+7, y+50), (x+3, y+54)], AMBER, 2)
    return b


def gate_impressions():
    b = background()
    # Two physical impressions. Compare strokes without assigning sound or
    # meaning to them. Only the order of the middle pair changes.
    signs = (
        [(1, 3), (6, 0), (11, 3), (11, 14), (4, 10), (4, 6)],
        [(0, 0), (10, 5), (10, 10), (0, 15), (0, 9), (4, 7)],
        [(11, 0), (1, 5), (1, 10), (11, 15), (11, 9), (7, 7)],
        [(1, 1), (6, 6), (11, 1), (11, 14), (1, 14), (1, 10)],
    )
    for y, order in [(44, (0, 1, 2, 3)), (122, (0, 2, 1, 3))]:
        for x in (181, 281):
            bezel(b, x, y+4, 18, 54, 212, 65, 218)
            rect(b, x+4, y+40, 10, 4, 217)
        bezel(b, 179, y+4, 122, 34, 212, 65, 218)
        bezel(b, 186, y, 108, 36, 209, 192, 215)
        bezel(b, 190, y+4, 100, 28, 219, 217, 65)
        for i, sign in enumerate(order):
            x = 197+24*i
            trace(b, [(x+u, y+10+v) for u, v in signs[sign]], PAPER, 2)
            if i in (1, 2):
                rect(b, x-2, y+33, 17, 3, AMBER)
    return b


def ferry_record(kind):
    """Native 320×200 report. The diagram and text describe the same test."""
    b = background()
    bezel(b, 174, 33, 132, 149, 215, 65, INK)
    bezel(b, 177, 36, 126, 143, 219, 68, 222)

    def arrow(x, y, d, ink=AMBER):
        trace(b, [(x-9*d,y),(x+8*d,y)], ink, 2)
        trace(b, [(x+3*d,y-5),(x+8*d,y),(x+3*d,y+5)], ink, 2)

    def water(y):
        for i in range(7):
            for x in range(182+((i*7)%12), 292, 19):
                rect(b, x, y+i*4, 6+i%4, 1, 68 if i%2 else 213)

    def launch(x, y):
        # Shallow twin-deck ferry, wheelhouse, windows and a stripe at the waterline.
        rect(b, x-14, y-13, 30, 8, PAPER)
        rect(b, x-9, y-19, 13, 6, 65)
        rect(b, x-11, y-20, 17, 2, PAPER)
        for dx in (-7, -2):
            rect(b, x+dx, y-17, 4, 3, 218)
        for dx in range(-12, 14, 5):
            rect(b, x+dx, y-11, 3, 4, 218)
        for j in range(6):
            rect(b, x-17+j, y-5+j, 38-2*j, 1, CYAN if j==0 else 210)
        rect(b, x-11, y, 26, 2, AMBER)

    def indicators(y, ticks, flash):
        for n in range(4):
            x = 203+n*24
            if flash:
                bezel(b, x-5, y-5, 11, 11, 218, 68, INK)
                if n in ticks:
                    rect(b, x-3, y-3, 7, 7, AMBER)
                else:
                    trace(b, [(x-3,y+3),(x+3,y-3)], PAPER)
            elif n in ticks:
                trace(b, [(x-4,y),(x-1,y),(x,y-9),(x+1,y+4),(x+3,y),(x+6,y)], MINT, 2)

    if kind == 'ledger':
        # The punched gate code repeats while the departure arrows reverse.
        for y, d in ((45,1),(112,-1)):
            bezel(b, 184, y, 112, 58, 217)
            waterline = y+36
            launch(215, waterline)
            if d < 0:
                for j in range(waterline-20, waterline+2):
                    a = j*W+196
                    b[a:a+41] = b[a:a+41][::-1]
            arrow(270, y+24, d)
            rect(b, 194, y+45, 90, 8, PAPER)
            for x in (198,206,230,238,254,278):
                rect(b, x, y+47, 4, 4, 218)
    elif kind in ('light', 'dark', 'night'):
        # The lit bank and the ferry location both change. The two positions
        # and the shape of the lantern glass remain legible without hue.
        lit = kind == 'light'
        for x, y in ((193,50),(235,62),(265,46),(282,67),(215,76),(261,71)):
            rect(b, x, y, 1, 1, PAPER)
        for x in (189,289):
            rect(b, x-2, 91, 5, 41, 211)
            rect(b, x-6, 85, 13, 10, 65)
            rect(b, x-4, 87, 9, 6, AMBER if lit else INK)
            rect(b, x-8, 83, 17, 2, PAPER)
            if lit:
                for dx,dy in ((-1,-1),(0,-1),(1,-1)):
                    trace(b, [(x+dx*8,80),(x+dx*11,76)], AMBER, 2)
            else:
                trace(b, [(x-3,92),(x+3,87)], PAPER)
            rect(b, x-9, 127, 20, 5, 67)
            rect(b, x-6, 132, 4, 9, 68)
        water(142)
        if lit:
            for x in (189,289):
                for i,w in enumerate((12,8,6,9,4)):
                    rect(b, x-w//2, 145+i*4, w, 1, AMBER)
        launch(260 if lit else 216, 138)
        if kind == 'night':
            for x in (216,261):
                arrow(x, 90, 1, MINT)
            for w in (5,10,16):
                trace(b, [(246-w,157),(246-w//2,160),(246+w//2,160),(246+w,157)], CYAN)
    else:
        scope(b, 49, 50)
        scope(b, 116, 50)
        if kind == 'bench_order':
            # Swapped middle signs, then a blank. Ticks stay even below.
            src = gate_impressions()
            for row, y in enumerate((53,131)):
                for v in range(18):
                    for x in range(38):
                        b[(65+v)*W+192+38*row+x] = src[(y+v)*W+220+x]
            rect(b, 270, 64, 18, 20, 68)
            rect(b, 272, 66, 14, 16, 220)
        elif kind == 'bench_sync':
            indicators(65, range(4), True)
            indicators(84, (0,1,3), True)
        else:
            indicators(73, (0,1,3), True)
        if kind == 'lamps':
            for x in (215,239,263):
                for y in (133,149):
                    trace(b, [(x-4,y-4),(x,y),(x-4,y+4)], CYAN, 2)
        else:
            rect(b, 191, 142, 96, 1, MINT)
            indicators(142, range(4), False)
    return b


# HUD labels use the same five-by-seven grid as the native inventory controls.
# No control, decision or unique clue depends on reading the English artwork.
_LETTERS = {
    'A': (14,17,17,31,17,17,17), 'B': (30,17,17,30,17,17,30),
    'C': (15,16,16,16,16,16,15), 'D': (30,17,17,17,17,17,30),
    'E': (31,16,16,30,16,16,31), 'F': (31,16,16,30,16,16,16),
    'G': (15,16,16,23,17,17,15), 'H': (17,17,17,31,17,17,17),
    'I': (14,4,4,4,4,4,14), 'J': (7,2,2,2,2,18,12),
    'K': (17,18,20,24,20,18,17), 'L': (16,16,16,16,16,16,31),
    'M': (17,27,21,21,17,17,17), 'N': (17,25,25,21,19,19,17),
    'O': (14,17,17,17,17,17,14), 'P': (30,17,17,30,16,16,16),
    'R': (30,17,17,30,20,18,17), 'S': (15,16,16,14,1,1,30),
    'T': (31,4,4,4,4,4,4), 'U': (17,17,17,17,17,17,14),
    'V': (17,17,17,17,17,10,4), 'W': (17,17,17,21,21,21,10),
    'Y': (17,17,10,4,4,4,4), ' ': (0,)*7,
}


def research_log(state):
    """Stock opens the projects panel even with zero new rows.

    The native heading starts at y20 and this game offers at most two new
    topics in one completion (y50..81). Allow another row through y97.
    The buttons start at y149. Keep the report strip outside all of them.
    """
    b = bytearray([233]) * (W*H)
    title, ink = {
        'base': ('SURVEY LOG', CYAN), 'clinic': ('CLINIC WATCH', MINT),
        'ridge': ('RIDGE WATCH', CYAN), 'order': ('GATE ORDER RECORDED', AMBER),
        'sync': ('SILENT TURNS RECORDED', CYAN),
        'light': ('FERRY SIGNAL SENT', AMBER), 'dark': ('LAMPS DARK', CYAN),
        'night': ('NIGHT FILM FILED', MINT),
    }[state]
    bezel(b, 45, 103, 230, 37, 220, 69, 222)
    rect(b, 46, 104, 3, 34, ink)
    rect(b, 94, 109, 1, 25, 68)
    if state == 'order':
        # The two middle marks exchange positions at the other gate.
        source = gate_impressions()
        for row, y in enumerate((53, 131)):
            for x in range(32):
                for v in range(9):
                    b[(110+12*row+v)*W+56+x] = source[(y+2*v)*W+197+24*(x//8)+2*(x%8)]
            rect(b, 64, 119+12*row, 15, 1, ink)
    elif state in ('light', 'dark', 'night'):
        for x in (60, 82):
            rect(b, x-1, 120, 3, 11, 67)
            rect(b, x-5, 112, 11, 2, PAPER)
            rect(b, x-4, 115, 9, 5, ink if state == 'light' else 68)
            if state != 'light':
                trace(b, [(x-3,119),(x+3,115)], PAPER)
        if state == 'night':
            trace(b, [(68,117),(74,122),(68,127)], MINT, 2)
    elif state == 'base':
        # Open field notebook.
        for x in (58, 72):
            rect(b, x, 111, 13, 19, 67)
            rect(b, x+1, 110, 11, 18, PAPER)
            for y in (114, 118, 122):
                rect(b, x+3, y, 7, 1, 68)
        rect(b, 71, 126, 2, 6, AMBER)
    else:
        for i, y in enumerate((116, 128)):
            rect(b, 55, y, 33, 1, 68)
            for t in (58, 66, 74, 82):
                if state == 'clinic' and i and t == 74:
                    continue
                if state == 'sync':
                    trace(b, [(t-1,y-4), (t+3,y), (t-1,y+4)], ink)
                else:
                    trace(b, [(t-1,y), (t,y-5), (t+1,y+2), (t+2,y)], ink if not i else AMBER)
    for label, top, color in [(title, 112, ink), ('REPORTS FILED IN ARCHIVE', 125, PAPER)]:
        for n, char in enumerate(label):
            for y, bits in enumerate(_LETTERS[char]):
                for x in range(5):
                    if bits & (16 >> x):
                        b[(top+y)*W+106+6*n+x] = color
    return b


def generate(root):
    root=Path(root); mod=root/'user/mods/signal-frontier'; data=root/'data/SF_ORIGINAL'
    geo=data/'GEOGRAPH'; units=data/'UNITS'
    outputs={}
    b=background(); count=polygon_map(b,(mod/'Ruleset/11-display.rul').read_text(),(geo/'TEXTURE.DAT').read_bytes()); outputs['SFARC01.SCR']=b
    # Composite the actual five starting facility tiles from BASEBITS; positions
    # and frame IDs are those of 10-core.rul, not a fictional colony painting.
    b=background()
    for x,y,shape,facility in [(0,0,2,17),(1,0,1,18),(2,0,1,19),(0,1,1,20),(1,1,1,21)]:
        sprite(b,pck_frame(geo,'BASEBITS',shape),32,40,170+x*46,41+y*52,1)
        sprite(b,pck_frame(geo,'BASEBITS',facility),32,40,170+x*46,41+y*52,1)
    outputs['SFARC02.SCR']=b
    # Exact current BIGOBS instrument / cell / recovery-shell frames.
    b=background()
    inventory_figure(b, units, 120, 240, 80, 6)
    inventory_figure(b, units, 128, 205, 159, 3)
    inventory_figure(b, units, 136, 275, 159, 3)
    outputs['SFARC03.SCR']=b
    b=background(); sprite(b,pck_frame(units,'SFPROBE',32),32,40,190,36,3)
    # This is the original probe torso sprite, NOT a reconstruction of a full unit.
    inventory_figure(b, units, 136, 240, 159, 3)
    outputs['SFARC04.SCR']=b
    outputs['SFARC05.SCR']=clinic_watch()
    outputs['SFARC06.SCR']=ridge_watch()
    outputs['SFARC07.SCR']=paired_calls()
    outputs['SFARC08.SCR']=gate_impressions()
    plates = ('ledger', 'lamps', 'light', 'dark', 'night', 'bench_order', 'bench_sync')
    for index, kind in enumerate(plates, 9):
        outputs[f'SFARC{index:02d}.SCR'] = ferry_record(kind)
    for state in ('base', 'clinic', 'ridge', 'order', 'sync', 'light', 'dark', 'night'):
        outputs['SFLOG'+state.upper()+'.SCR'] = research_log(state)
    for n in outputs:
        if (geo/n).exists(): raise FileExistsError(str(geo/n))
    for n,b in outputs.items():
        with (geo/n).open('xb') as f: f.write(b)
    return {'format':'signal-frontier/archive-art/v1','polygons':count,'media':{n:hashlib.sha256(b).hexdigest() for n,b in sorted(outputs.items())},'grade':'SOURCE_DERIVED_ART_NOT_NATIVE_CAPTURE'}


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('stage',type=Path);args=p.parse_args();print(json.dumps(generate(args.stage),sort_keys=True))
