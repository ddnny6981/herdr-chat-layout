import { slashed } from './format.js';

export const appendVoiceText = (draft, spoken) => {
  const s = String(spoken || '').trim();
  if (!s) return String(draft || '');
  const d = String(draft || '');
  const sep = d && !/\s$/.test(d) ? ' ' : '';
  return `${d}${sep}${s} `;
};

export const parseVoiceConfig = (raw) => {
  if (!raw || !String(raw).trim()) return {};
  try {
    const obj = JSON.parse(String(raw));
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
  } catch (err) {
    if (err instanceof SyntaxError) return {};
    throw err;
  }
};

export const selectVoiceBackend = (probe = {}) => {
  const cfg = probe.config || {};
  if (typeof cfg.transcribeCmd === 'string' && cfg.transcribeCmd.trim() && probe.recorder) {
    return { kind: 'record-stt', recorder: probe.recorder, stt: 'custom', cmd: cfg.transcribeCmd.trim(), cfg };
  }
  const sysList = [
    probe.omarchyDictation && { kind: 'system', name: 'omarchy-dictation' },
    probe.spokenly && { kind: 'system', name: 'spokenly' },
    probe.voxtype && { kind: 'system', name: 'voxtype' },
  ].filter(Boolean);
  if (cfg.backend) {
    const pick = sysList.find((x) => x.name === cfg.backend);
    if (pick) return { ...pick, cfg };
    if (cfg.backend === 'record-stt' && probe.recorder && probe.stt) {
      return { kind: 'record-stt', recorder: probe.recorder, stt: probe.stt, cfg };
    }
  }
  if (sysList.length > 0) return { ...sysList[0], cfg };
  if (probe.recorder && probe.stt) return { kind: 'record-stt', recorder: probe.recorder, stt: probe.stt, cfg };
  return null;
};

const PROBE_PY = [
  'import importlib.util,json,os,shutil,sys',
  'w=lambda c: bool(shutil.which(c))',
  'rec=next((c for c in ("pw-record","parecord","arecord","ffmpeg","sox") if w(c)),"")',
  'stt=next((c for c in ("whisper-cli","whisper","mlx_whisper") if w(c)),"")',
  'if not stt and importlib.util.find_spec("faster_whisper"): stt="faster_whisper"',
  'if not stt and os.environ.get("OPENAI_API_KEY"): stt="openai"',
  'if not stt and os.environ.get("GROQ_API_KEY"): stt="groq"',
  'sys.stdout.write(json.dumps({"omarchyDictation":w("omarchy-dictation"),"spokenly":w("spokenly"),"voxtype":w("voxtype"),"recorder":rec,"stt":stt}))',
].join('\n');

const SYS_ACTION_PY = [
  'import subprocess,sys',
  'name,act=sys.argv[1],sys.argv[2]',
  'if name=="omarchy-dictation": cmd=["omarchy-dictation",act]',
  'elif name=="voxtype": cmd=["voxtype","record",act]',
  'elif name=="spokenly": cmd=["open" if sys.platform=="darwin" else "spokenly",f"spokenly://{act}"]',
  'else: sys.exit(2)',
  'subprocess.Popen(cmd,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)',
  'sys.stdout.write("OK")',
].join('\n');

const START_REC_PY = [
  'import os,subprocess,sys',
  'rec,wav,pidf=sys.argv[1],sys.argv[2],sys.argv[3]',
  'os.makedirs(os.path.dirname(wav),exist_ok=True)',
  'if rec=="pw-record": cmd=["pw-record","--rate","16000","--channels","1",wav]',
  'elif rec=="parecord": cmd=["parecord","--rate=16000","--channels=1","--file-format=wav",wav]',
  'elif rec=="arecord": cmd=["arecord","-f","S16_LE","-r","16000","-c","1","-q",wav]',
  'elif rec=="sox": cmd=["sox","-q","-d","-r","16000","-c","1",wav]',
  'elif sys.platform=="darwin": cmd=["ffmpeg","-y","-loglevel","error","-f","avfoundation","-i",":0","-ar","16000","-ac","1",wav]',
  'elif sys.platform=="win32": cmd=["ffmpeg","-y","-loglevel","error","-f","dshow","-i","audio=default","-ar","16000","-ac","1",wav]',
  'else: cmd=["ffmpeg","-y","-loglevel","error","-f","pulse","-i","default","-ar","16000","-ac","1",wav]',
  'kw={} if sys.platform=="win32" else {"start_new_session":True}',
  'p=subprocess.Popen(cmd,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,**kw)',
  'open(pidf,"w").write(str(p.pid))',
  'sys.stdout.write(str(p.pid))',
].join('\n');

const STOP_STT_PY = [
  'import json,os,signal,subprocess,sys,time,urllib.request',
  'stt,wav,pidf,lang,custom,api_url,model=sys.argv[1:8]',
  'if os.path.isfile(pidf):',
  ' try: os.kill(int(open(pidf).read().strip()),signal.SIGTERM)',
  ' except Exception: pass',
  ' try: os.unlink(pidf)',
  ' except Exception: pass',
  ' time.sleep(0.25)',
  'if not os.path.isfile(wav) or os.path.getsize(wav)<100: sys.exit(1)',
  'def clean():',
  ' try: os.unlink(wav)',
  ' except Exception: pass',
  'out=""',
  'try:',
  ' if stt=="custom" and custom:',
  '  r=subprocess.run(custom.replace("{file}",wav),shell=True,capture_output=True,text=True,timeout=60)',
  '  out=(r.stdout or "").strip()',
  ' elif stt in ("whisper","mlx_whisper"):',
  '  cmd=[stt,wav,"--output_format","txt","--output_dir",os.path.dirname(wav)]',
  '  if lang: cmd+=["--language",lang]',
  '  subprocess.run(cmd,capture_output=True,timeout=90)',
  '  tf=os.path.splitext(wav)[0]+".txt"',
  '  if os.path.isfile(tf): out=open(tf,encoding="utf-8",errors="replace").read().strip(); os.unlink(tf)',
  ' elif stt=="whisper-cli":',
  '  args=["whisper-cli","-nt","-f",wav]+(["-l",lang] if lang else [])',
  '  r=subprocess.run(args,capture_output=True,text=True,timeout=90); out=(r.stdout or "").strip()',
  ' elif stt=="faster_whisper":',
  '  from faster_whisper import WhisperModel',
  '  segs,_=WhisperModel(model or "base",compute_type="int8").transcribe(wav,language=lang or None)',
  '  out=" ".join(s.text.strip() for s in segs).strip()',
  ' elif stt in ("openai","groq"):',
  '  key=os.environ.get("OPENAI_API_KEY" if stt=="openai" else "GROQ_API_KEY","")',
  '  url=api_url or ("https://api.openai.com/v1/audio/transcriptions" if stt=="openai" else "https://api.groq.com/openai/v1/audio/transcriptions")',
  '  mdl=model or ("whisper-1" if stt=="openai" else "whisper-large-v3-turbo")',
  '  b="----hclvoiceboundary"; cr=b"\\r\\n"',
  '  parts=[f"--{b}\\r\\nContent-Disposition: form-data; name=\\"model\\"\\r\\n\\r\\n{mdl}\\r\\n".encode()]',
  '  if lang: parts.append(f"--{b}\\r\\nContent-Disposition: form-data; name=\\"language\\"\\r\\n\\r\\n{lang}\\r\\n".encode())',
  '  parts.append(f"--{b}\\r\\nContent-Disposition: form-data; name=\\"file\\"; filename=\\"rec.wav\\"\\r\\nContent-Type: audio/wav\\r\\n\\r\\n".encode()+open(wav,"rb").read()+cr)',
  '  parts.append(f"--{b}--\\r\\n".encode())',
  '  req=urllib.request.Request(url,data=b"".join(parts),headers={"Authorization":f"Bearer {key}","Content-Type":f"multipart/form-data; boundary={b}"})',
  '  out=str(json.loads(urllib.request.urlopen(req,timeout=45).read().decode()).get("text") or "").strip()',
  'finally: clean()',
  'sys.stdout.write(out)',
].join('\n');

const runPy = async (exec, script, args = [], timeout = 10000) => {
  for (const py of ['python3', 'python']) {
    const res = await exec(py, ['-B', '-X', 'utf8', '-c', script, ...args], { timeout }).catch(() => null);
    if (res?.code === 0) return res;
  }
  return null;
};

export const detectVoiceBackend = async (deps = {}) => {
  const home = slashed(deps.appHome?.() || '').replace(/\/+$/, '');
  const rawCfg = home && deps.readTextFile ? await deps.readTextFile(`${home}/data/chat-layout/voice.json`).catch(() => '') : '';
  const config = parseVoiceConfig(rawCfg);
  const res = await runPy(deps.exec, PROBE_PY, [], 6000);
  if (!res || res.code !== 0 || !res.stdout) return selectVoiceBackend({ config });
  try {
    return selectVoiceBackend({ ...JSON.parse(res.stdout), config });
  } catch (err) {
    if (err instanceof SyntaxError) return null;
    throw err;
  }
};

export const startVoiceInput = (view, cx, deps = {}) => {
  if (deps.checking?.() || view.voiceState === 'transcribing') return;
  view.ta?.focus?.();
  cx.spawn(async (cx) => {
    const backend = view.voiceBackend || await detectVoiceBackend(deps);
    view.voiceBackend = backend;
    if (!backend) {
      deps.notify?.({ title: '음성 입력 백엔드 없음', body: 'spokenly / voxtype / whisper-cli / OPENAI_API_KEY 중 하나가 필요합니다.', level: 'info' });
      return;
    }
    view.voiceState = 'recording';
    cx.notify();
    if (backend.kind === 'system') {
      const res = await runPy(deps.exec, SYS_ACTION_PY, [backend.name, 'start'], 6000);
      if (!res || res.code !== 0) {
        view.voiceState = 'idle';
        deps.notify?.({ title: '음성 입력 시작 실패', body: `${backend.name} 실행에 실패했습니다.`, level: 'error' });
        cx.notify();
      }
      return;
    }
    const home = slashed(deps.appHome?.() || '').replace(/\/+$/, '');
    const wav = `${home}/data/chat-layout/voice/rec.wav`;
    const pidf = `${home}/data/chat-layout/voice/rec.pid`;
    const res = await runPy(deps.exec, START_REC_PY, [backend.recorder, wav, pidf], 6000);
    if (!res || res.code !== 0) {
      view.voiceState = 'idle';
      deps.notify?.({ title: '녹음 시작 실패', body: `${backend.recorder} 실행 실패`, level: 'error' });
      cx.notify();
    }
  });
};

export const stopVoiceInput = (view, cx, deps = {}) => {
  const backend = view.voiceBackend;
  if (!backend) { view.voiceState = 'idle'; cx.notify(); return; }
  view.voiceState = 'transcribing';
  view.ta?.focus?.();
  cx.notify();
  cx.spawn(async (cx) => {
    if (backend.kind === 'system') {
      await runPy(deps.exec, SYS_ACTION_PY, [backend.name, 'stop'], 6000);
      const reset = () => { if (view.voiceState === 'transcribing') { view.voiceState = 'idle'; cx.notify(); } };
      if (cx.timer?.after) cx.timer.after(1400, reset);
      else reset();
      return;
    }
    const home = slashed(deps.appHome?.() || '').replace(/\/+$/, '');
    const cfg = backend.cfg || {};
    const res = await runPy(deps.exec, STOP_STT_PY, [
      backend.stt, `${home}/data/chat-layout/voice/rec.wav`, `${home}/data/chat-layout/voice/rec.pid`,
      String(cfg.language || ''), String(backend.cmd || ''), String(cfg.apiUrl || ''), String(cfg.model || ''),
    ], 95000);
    const spoken = String(res?.stdout || '').trim();
    if (spoken) {
      const next = appendVoiceText(view.draft, spoken);
      view.draft = next;
      view.ta?.set_value?.(next);
      view.ta?.focus?.();
    } else if (!res || res.code !== 0) {
      deps.notify?.({ title: '음성 인식 실패', body: '녹음 내용이 없거나 STT 변환에 실패했습니다.', level: 'info' });
    }
    view.voiceState = 'idle';
    cx.notify();
  });
};

export const toggleVoiceInput = (view, cx, deps = {}) => {
  if (view.voiceState === 'recording') stopVoiceInput(view, cx, deps);
  else startVoiceInput(view, cx, deps);
};
