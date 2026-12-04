"""Independent stdlib digital-audio measurements; not a listening model."""
import collections, hashlib, io, json, math, pathlib, struct, sys, wave

def dump(path, obj):
    path.write_text(json.dumps(obj,indent=2,sort_keys=True)+'\n')

def sha(b): return hashlib.sha256(b).hexdigest()

def inspect_wav(raw):
    with wave.open(io.BytesIO(raw),'rb') as w:
        channels,rate,width,frames=w.getnchannels(),w.getframerate(),w.getsampwidth(),w.getnframes()
        data=w.readframes(frames)
    assert width in (1,2) and len(data)==frames*channels*width and frames>0
    scale=128 if width==1 else 32768
    vals=[v-128 for v in data] if width==1 else [v[0] for v in struct.iter_unpack('<h',data)]
    peak=max(abs(v) for v in vals)/scale
    rms=math.sqrt(sum(v*v for v in vals)/len(vals))/scale
    dc=sum(vals)/len(vals)/scale
    rails=sum(v in (-scale,scale-1) for v in vals)
    win=rate*channels//10
    active=sum(any(abs(v)>32 for v in vals[i:i+win]) for i in range(0,len(vals),win)) if width==2 and win else None
    return {'rate':rate,'channels':channels,'bits':width*8,'frames':frames,'seconds':frames/rate,
      'peak':peak,'rms':rms,'peak_dbfs':20*math.log10(peak) if peak else None,
      'rms_dbfs':20*math.log10(rms) if rms else None,'dc':dc,'rail_samples':rails,
      'zero_samples':sum(v==0 for v in vals),'sample_count':len(vals),
      'first_peak':max(abs(v) for v in vals[:channels])/scale,
      'last_peak':max(abs(v) for v in vals[-channels:])/scale,
      'active_100ms_windows':active,'wav_sha256':sha(raw),
      'pcm_identity':sha(struct.pack('<III',channels,rate,width)+data)}

def raw_to_wav(root,name):
    raw=(root/(name+'.raw')).read_bytes()
    assert len(raw)%4==0 and 44100*4//4<=len(raw)<=44100*4*100, (name,len(raw))
    out=root/(name+'-capture.wav')
    with wave.open(str(out),'wb') as w:
        w.setnchannels(2);w.setsampwidth(2);w.setframerate(44100);w.writeframes(raw)
    d=inspect_wav(out.read_bytes());d['raw_sha256']=sha(raw)
    return d

def tone(path):
    with wave.open(str(path),'wb') as w:
        w.setnchannels(2);w.setsampwidth(2);w.setframerate(44100)
        w.writeframes(b''.join(struct.pack('<hh',round(8192*math.sin(2*math.pi*440*i/44100)),
            round(4096*math.sin(2*math.pi*660*i/44100))) for i in range(44100)))

def silence(path):
    with wave.open(str(path),'wb') as w:
        w.setnchannels(2);w.setsampwidth(2);w.setframerate(44100)
        w.writeframes(bytes(44100*4))

def calibrate(root):
    zero=raw_to_wav(root,'silence');known=raw_to_wav(root,'tone')
    d={'silence':zero,'known_tone':known,'scope':'DIGITAL_LOOPBACK_CALIBRATION'}
    dump(root/'calibration.json',d);print('CALIBRATION',json.dumps(d),flush=True)
    assert zero['peak']<=0.001, 'isolated silent sink is not silent'
    assert 0.15<known['peak']<0.35 and known['rms']>0.04, 'known positive tone not captured'

def corpus(root,out):
    records=[];unsupported=[]
    def add(identity,raw):
        try: d=inspect_wav(raw)
        except (wave.Error,EOFError,AssertionError,ValueError) as e:
            unsupported.append({'path':identity,'reason':str(e) or type(e).__name__});return
        records.append({'path':identity,**d})
    for p in sorted(root.rglob('*')):
        if not p.is_file():continue
        rel=str(p.relative_to(root))
        if p.suffix.lower()=='.wav':add(rel,p.read_bytes())
        elif p.name.upper() in ('SAMPLE.CAT','SAMPLE2.CAT'):
            b=p.read_bytes()
            try:
                first=struct.unpack_from('<I',b)[0]
                assert 8<=first<len(b) and first%8==0 and first//8<=4096
                for i in range(first//8):
                    off,n=struct.unpack_from('<II',b,8*i)
                    end=struct.unpack_from('<I',b,8*(i+1))[0] if i+1<first//8 else len(b)
                    assert first<=off<end<=len(b)
                    start=off+1+b[off];assert start+n==end
                    add(rel+'#'+str(i),b[start:end])
            except (AssertionError,struct.error,IndexError) as e:
                unsupported.append({'path':rel,'reason':'unsupported named-WAV CAT layout'})
    groups=collections.defaultdict(list)
    for r in records:groups[r['pcm_identity']].append(r['path'])
    duplicate=[v for v in groups.values() if len(v)>1]
    summary={'decoded':len(records),'unsupported':unsupported,
        'distinct_pcm':len(groups),'duplicate_groups':duplicate,
        'silence':[r['path'] for r in records if r['peak']==0],
        'rails':[r['path'] for r in records if r['rail_samples']],
        'boundary_review':[r['path'] for r in records if max(r['first_peak'],r['last_peak'])>=0.05],
        'dc_review':[r['path'] for r in records if abs(r['dc'])>=0.02],
        'durations_seconds':[min(r['seconds'] for r in records),max(r['seconds'] for r in records)] if records else []}
    dump(out/'source-audio.json',{'scope':'SOURCE_PCM_ONLY','summary':summary,'records':records,
        'listening_critique':'NOT_RUN'})
    print('SOURCE_AUDIO',json.dumps(summary),flush=True)
    assert records,'no admitted source audio'

def runtime(root,condition):
    d=raw_to_wav(root,'stock')
    receipt={'condition':condition,'scope':'ACTUAL_STOCK_DIGITAL_LOOPBACK','audio':d,
      'public_commit':(root/'public-commit.txt').read_text().strip(),
      'driver_exit':int((root/'driver-exit.txt').read_text().strip()),
      'physical_playback':'NOT_RUN','perceptual_critique':'NOT_RUN','tactical_mission':'NOT_RUN'}
    dump(root/'audio-runtime.json',receipt);print('STOCK_AUDIO',json.dumps(receipt),flush=True)
    if condition=='zero':assert d['peak']<=0.001,'zero-volume negative is not silent'
    else:assert d['peak']>0.001 and d['active_100ms_windows']>0,'expected game sound missing from calibrated sink'

if __name__=='__main__':
    args=sys.argv
    if args[1]=='tone':tone(pathlib.Path(args[2]))
    elif args[1]=='silence':silence(pathlib.Path(args[2]))
    elif args[1]=='calibrate':calibrate(pathlib.Path(args[2]))
    elif args[1]=='corpus':corpus(pathlib.Path(args[2]),pathlib.Path(args[3]))
    elif args[1]=='runtime':runtime(pathlib.Path(args[2]),args[3])
    else:raise SystemExit(2)
