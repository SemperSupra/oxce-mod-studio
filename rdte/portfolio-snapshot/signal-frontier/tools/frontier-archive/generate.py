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
    sprite(b,pck_frame(units,'BIGOBS',120),32,40,198,30,3)
    sprite(b,pck_frame(units,'BIGOBS',128),32,40,177,150,1)
    sprite(b,pck_frame(units,'BIGOBS',136),32,40,258,150,1)
    outputs['SFARC03.SCR']=b
    b=background(); sprite(b,pck_frame(units,'SFPROBE',32),32,40,183,36,3)
    # This is the original probe torso sprite, NOT a reconstruction of a full unit.
    sprite(b,pck_frame(units,'BIGOBS',136),32,40,230,151,1)
    outputs['SFARC04.SCR']=b
    for n in outputs:
        if (geo/n).exists(): raise FileExistsError(str(geo/n))
    for n,b in outputs.items():
        with (geo/n).open('xb') as f: f.write(b)
    return {'format':'signal-frontier/archive-art/v1','polygons':count,'media':{n:hashlib.sha256(b).hexdigest() for n,b in sorted(outputs.items())},'grade':'SOURCE_DERIVED_ART_NOT_NATIVE_CAPTURE'}


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('stage',type=Path);args=p.parse_args();print(json.dumps(generate(args.stage),sort_keys=True))
