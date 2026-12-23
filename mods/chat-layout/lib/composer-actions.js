import { checking, hc, notify, pickFiles, run } from 'herdr';
import { baseName, fmtQuotedPath, nowHHMM, parsePutPath } from './format.js';
import { IMG_EXT_RE } from './media.js';

export const MAX_ATTACHMENTS = 10;

export const closeTabItem = (it, tabPaneCount) => {
  if (!it) return;
  if (it.isSubAgent) run('terminal.kill', { terminal: it.address });
  else if (tabPaneCount <= 1 && it.tabId) run('tab.close', { id: it.tabId, confirmed: true });
  else if (it.paneId) run('pane.close', { pane: it.paneId });
  else run('terminal.kill', { terminal: it.address });
};

export const appendAttachments = (view, paths, cx) => {
  if (!Array.isArray(paths) || paths.length === 0) return;
  const existing = new Set(view.attachments.map((a) => a.path));
  let added = false;
  for (const raw of paths) {
    if (view.attachments.length >= MAX_ATTACHMENTS) {
      notify({ title: '첨부 제한', body: `최대 ${MAX_ATTACHMENTS}개까지 첨부할 수 있습니다.`, level: 'warning' });
      break;
    }
    const p = String(raw || '').trim();
    if (!p || existing.has(p)) continue;
    existing.add(p);
    const name = baseName(p);
    const isImage = IMG_EXT_RE.test(p);
    const cacheKey = isImage ? `local||${p}` : null;
    view.attachments.push({ id: view.nextAttId++, path: p, name, isImage, cacheKey });
    if (isImage) {
      view.imgCache.ensure(cx, { key: cacheKey, src: p, label: name, kind: 'local', machine: null, explicit: true });
    }
    added = true;
  }
  if (added) cx.notify();
};

export const pickAndAttachFiles = (view, cx) => {
  if (checking()) return;
  cx.spawn(async (cx) => {
    try {
      const picked = await pickFiles({ prompt: 'Attach', multiple: true });
      if (Array.isArray(picked) && picked.length > 0) appendAttachments(view, picked, cx);
    } catch (err) {
      notify({ title: '파일 선택 실패', body: String(err?.message || err), level: 'error' });
    }
  });
};

export const uploadAndSend = async (target, text, files, entry) => {
  const isRemote = target.address.includes('/');
  const landedPaths = [];
  for (const f of files) {
    if (isRemote) {
      const putRes = await hc(['put', '--json', target.address, f.path]);
      if (putRes.code !== 0) {
        const errMsg = (putRes.stderr || putRes.stdout || `hc put exited with ${putRes.code}`).trim();
        entry.status = 'error';
        entry.error = errMsg;
        notify({ title: '파일 업로드 실패', body: errMsg, level: 'error' });
        return { ok: false, restore: true };
      }
      landedPaths.push(parsePutPath(putRes.stdout) || f.path);
    } else {
      landedPaths.push(f.path);
    }
  }
  const parts = [];
  if (text) parts.push(text);
  if (landedPaths.length > 0) parts.push(landedPaths.map(fmtQuotedPath).join('\n'));
  const payload = parts.join('\n');
  const args = target.status === 'blocked'
    ? ['send', '--force', target.address, payload]
    : ['send', target.address, payload];
  const res = await hc(args);
  if (res.code === 0) {
    entry.status = 'sent';
    return { ok: true, restore: false };
  }
  entry.status = 'error';
  entry.error = (res.stderr || res.stdout || `hc send exited with ${res.code}`).trim();
  notify({ title: '메시지 전송 실패', body: entry.error, level: 'error' });
  return { ok: false, restore: false };
};

export const makeSentEntry = (id, target, text, files) => ({
  id,
  time: nowHHMM(),
  targetAddress: target.address,
  targetName: target.name,
  targetTab: target.tabLabel,
  text,
  attachments: files,
  status: 'sending',
  error: null,
});
