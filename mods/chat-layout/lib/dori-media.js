import { baseName, slashed } from './format.js';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export const sanitizeUploadName = (rawPath = '') => {
  const name = baseName(String(rawPath || 'file')).replace(/^\.+/, '');
  const dotIdx = name.lastIndexOf('.');
  const stemRaw = dotIdx > 0 ? name.slice(0, dotIdx) : name;
  const extRaw = dotIdx > 0 ? name.slice(dotIdx) : '';
  const stem = stemRaw.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+|[._]+$/g, '') || 'file';
  const ext = extRaw.replace(/[^A-Za-z0-9.]+/g, '').slice(0, 12);
  return `${stem.slice(0, Math.max(1, 80 - ext.length))}${ext}`;
};

const LOCAL_UPLOAD_PY = [
  'import os,shlex,subprocess,sys,time',
  'machine,src,name=sys.argv[1],os.path.expanduser(sys.argv[2]),sys.argv[3]',
  'if not os.path.isfile(src): sys.stderr.write("file not found"); sys.exit(2)',
  `if os.path.getsize(src)>${MAX_UPLOAD_BYTES}: sys.stderr.write("file too large"); sys.exit(3)`,
  'fname=f"{int(time.time()*1000)}-{name}"',
  'rc="import os,sys; d=os.path.expanduser(\\"~/.dori/inbox/uploads\\"); os.makedirs(d,exist_ok=True); p=os.path.join(d,sys.argv[1]); open(p,\\"wb\\").write(sys.stdin.buffer.read()); sys.stdout.write(os.path.abspath(p))"',
  'cmd=f"python3 -B -c {shlex.quote(rc)} {shlex.quote(fname)}"',
  'with open(src,"rb") as f: r=subprocess.run(["hc","exec","--on",machine,"-i",cmd],stdin=f,capture_output=True,text=True,timeout=22)',
  'if r.returncode!=0 or not (r.stdout or "").strip(): sys.stderr.write((r.stderr or "upload failed")[:200]); sys.exit(1)',
  'sys.stdout.write(r.stdout.strip())',
].join('\n');

const CACHE_AVATAR_PY = [
  'import os,shutil,subprocess,sys,urllib.request',
  'app_home,machine,url,rpath=sys.argv[1],sys.argv[2],sys.argv[3],sys.argv[4]',
  'def valid(b):',
  ' return len(b)>=12 and (b[:4]==b"\\x89PNG" or b[:3]==b"\\xff\\xd8\\xff" or b[:4]==b"GIF8" or (b[:4]==b"RIFF" and b[8:12]==b"WEBP"))',
  'def ext_of(b):',
  ' if b[:3]==b"\\xff\\xd8\\xff": return ".jpg"',
  ' if b[:4]==b"GIF8": return ".gif"',
  ' if b[:4]==b"RIFF" and b[8:12]==b"WEBP": return ".webp"',
  ' return ".png"',
  'data=b""',
  'if url.startswith("https://"):',
  ' try:',
  '  with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"herdr-chat-layout"}),timeout=6) as resp: raw=resp.read(4194304)',
  '  if valid(raw): data=raw',
  ' except Exception: pass',
  'if not data and rpath:',
  ' if not machine:',
  '  p=os.path.expanduser(rpath)',
  '  if os.path.isfile(p) and os.path.getsize(p)<=4194304:',
  '   raw=open(p,"rb").read()',
  '   if valid(raw): data=raw',
  ' else:',
  '  rc="import os,sys; p=os.path.expanduser(sys.argv[1]); ok=os.path.isfile(p) and os.path.getsize(p)<=4194304; sys.stdout.buffer.write(open(p,\\"rb\\").read() if ok else b\\"\\")"',
  '  try:',
  '   import shlex',
  '   r=subprocess.run(["hc","exec","--on",machine,f"python3 -B -c {shlex.quote(rc)} {shlex.quote(rpath)}"],capture_output=True,timeout=10)',
  '   if r.returncode==0 and valid(r.stdout or b""): data=r.stdout',
  '  except Exception: pass',
  'if not data: sys.exit(1)',
  'rel="data/chat-layout/dori-avatar"+ext_of(data)',
  'dst=os.path.join(app_home,rel)',
  'os.makedirs(os.path.dirname(dst),exist_ok=True)',
  'with open(dst,"wb") as f: f.write(data)',
  'sys.stdout.write(rel)',
].join('\n');

const runLocalPy = async (exec, script, args, timeout = 12000) => {
  for (const py of ['python3', 'python']) {
    const res = await exec(py, ['-B', '-c', script, ...args], { timeout }).catch(() => null);
    if (res?.code === 0) return res;
    if (res && res.code > 0) return res;
  }
  return null;
};

export const uploadFileToDoriHost = async (info, localPath, { exec }) => {
  const src = String(localPath || '').trim();
  if (!src) return { ok: false, error: '빈 파일 경로입니다.' };
  if (!info?.machine) return { ok: true, path: src };
  const res = await runLocalPy(exec, LOCAL_UPLOAD_PY, [info.machine, src, sanitizeUploadName(src)], 25000);
  const landed = String(res?.stdout || '').trim();
  if (res?.code === 0 && landed) return { ok: true, path: landed };
  return { ok: false, error: String(res?.stderr || '원격 파일 업로드 실패').trim() || '원격 파일 업로드 실패' };
};

export const cacheDoriAvatar = async (info, { exec, appHome }) => {
  if (!info?.avatarUrl && !info?.avatarPath) return '';
  const home = slashed(appHome?.() || '').replace(/\/+$/, '');
  if (!home || !exec) return '';
  const res = await runLocalPy(exec, CACHE_AVATAR_PY, [home, info.machine || '', info.avatarUrl || '', info.avatarPath || ''], 14000);
  const rel = String(res?.stdout || '').trim();
  return res?.code === 0 && rel.startsWith('data/chat-layout/') ? rel : '';
};
