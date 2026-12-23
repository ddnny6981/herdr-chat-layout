import {
  agents, checking, focused, hc, home, layout, panes, readTextFile, run, setShared, shared, spaces, terminals,
} from 'herdr';
import { ARTIFACT_KEY, ARTIFACT_LIST_KEY, TARGET_KEY, VIEW_OVERRIDE_KEY, buildChannelItems, collectLiveChildren, describeAgent,
  describeSubTerminal, findNode, isRealAgent, resolveTargetItem, wantsTerminalView,
} from './channels.js';
import { baseName, nowHHMM } from './format.js';
import { IMG_EXT_RE, extractImages, mergeTurnMedia, normalizeFilePath } from './media.js';
import { parseScreenTranscript } from './transcript.js';
import { detectProvider, mergeProviderState, probeProvider } from '../providers/index.js';

export const isHidden = (id) => Boolean(findNode(layout(), id)?.hidden);
export const activeSpace = () => spaces().find((s) => s.active);

export const getOverrides = () => {
  const v = shared(VIEW_OVERRIDE_KEY);
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
};

export const setOverride = (address, mode) => {
  if (!address) return;
  const next = { ...getOverrides() };
  if (!mode) delete next[address];
  else next[address] = mode;
  setShared(VIEW_OVERRIDE_KEY, next);
};

export const getCurrentTarget = () => {
  const channel = activeSpace();
  const { allItems } = buildChannelItems(channel, panes(), agents(), terminals().filter((tm) => tm.state === 'live'));
  return resolveTargetItem(channel, allItems, shared(TARGET_KEY), focused()?.terminal);
};

export const applyTargetView = (view, item, cx) => {
  if (!item) return;
  view.lastAutoSyncAddr = item.address;
  if (wantsTerminalView(item, getOverrides())) {
    if (!isHidden('feed')) run('layout.hide', { id: 'feed' });
    if (isHidden('thread')) run('layout.show', { id: 'thread' });
    run('pane.focus', { terminal: item.address });
    return;
  }
  if (!isHidden('thread')) run('layout.hide', { id: 'thread' });
  if (isHidden('feed')) run('layout.show', { id: 'feed' });
  if (view.ta) {
    view.focusComposer(cx);
    view.refreshTranscript(cx, item.address, true);
    view.refreshNative(cx, item, true, true);
    view.refreshSlash(cx, item, false);
    view.scrollToBottom(cx, true);
  } else {
    run('chat-layout.focus-input');
    run('chat-layout.refresh');
  }
};

export const setExplicitView = (view, mode, cx) => {
  const target = getCurrentTarget();
  if (mode === 'terminal') {
    if (isHidden('feed') && !isHidden('thread')) return;
    if (target && !target.isSubAgent) setOverride(target.address, target.isAgent ? 'terminal' : null);
    if (!isHidden('feed')) run('layout.hide', { id: 'feed' });
    if (isHidden('thread')) run('layout.show', { id: 'thread' });
    if (target?.address) run('pane.focus', { terminal: target.address });
    cx?.notify?.();
    return;
  }
  if (mode === 'chat') {
    if (!isHidden('feed') && isHidden('thread')) return;
    if (target && !target.isSubAgent) setOverride(target.address, target.isAgent ? null : 'chat');
    if (!isHidden('thread')) run('layout.hide', { id: 'thread' });
    if (isHidden('feed')) run('layout.show', { id: 'feed' });
    if (view.ta) {
      view.focusComposer(cx);
      if (target) {
        view.refreshTranscript(cx, target.address, true);
        view.refreshNative(cx, target, true, true);
        view.refreshSlash(cx, target, false);
      }
    } else {
      run('chat-layout.focus-input');
      run('chat-layout.refresh');
    }
    cx?.notify?.();
  }
};

export const toggleExclusiveView = (view, cx) => {
  setExplicitView(view, !isHidden('feed') ? 'terminal' : 'chat', cx);
};

export const stepAgentTarget = (view, cx, delta) => {
  const all = agents().filter(isRealAgent);
  if (!all.length) return;
  const cur = getCurrentTarget();
  const idx = cur ? all.findIndex((a) => a.address === cur.address) : -1;
  const next = all[idx === -1 ? 0 : (idx + delta + all.length) % all.length];
  const item = describeAgent(next, new Map(panes().map((p) => [p.pane, p])));
  setShared(TARGET_KEY, item.address);
  run('space.select', { id: next.space });
  run('tab.select', { id: next.tab });
  applyTargetView(view, item, cx);
  cx.notify();
};

export const stepSpaceTarget = (view, cx, delta) => {
  const sp = spaces();
  if (!sp.length) return;
  const idx = sp.findIndex((s) => s.active);
  const nextSpace = sp[idx === -1 ? 0 : (idx + delta + sp.length) % sp.length];
  run('space.select', { id: nextSpace.id });
  const { allItems } = buildChannelItems(nextSpace, panes(), agents(), terminals().filter((tm) => tm.state === 'live'));
  const tab = (nextSpace.tabs || []).find((tb) => tb.active);
  const item = (tab && allItems.find((it) => !it.isSubAgent && it.tabId === tab.id)) || allItems.find((it) => it.isAgent) || allItems[0];
  if (item) {
    setShared(TARGET_KEY, item.address);
    applyTargetView(view, item, cx);
  }
  cx.notify();
};

export const stepTabTarget = (view, cx, delta) => {
  const ch = activeSpace();
  const { allItems } = buildChannelItems(ch, panes(), agents(), terminals().filter((tm) => tm.state === 'live'));
  if (!allItems.length) return;
  const cur = resolveTargetItem(ch, allItems, shared(TARGET_KEY), focused()?.terminal);
  const idx = cur ? allItems.findIndex((it) => it.address === cur.address) : -1;
  const next = allItems[idx === -1 ? 0 : (idx + delta + allItems.length) % allItems.length];
  setShared(TARGET_KEY, next.address);
  if (next.tabId) run('tab.select', { id: next.tabId });
  applyTargetView(view, next, cx);
  cx.notify();
};

export const ensureTurnImages = (view, cx, turns, address) => {
  if (checking() || !turns?.length || !address) return;
  const cwd = panes().find((p) => p.terminal === address)?.cwd || terminals().find((tm) => tm.address === address)?.cwd || null;
  const machine = address.includes('/') ? address.split('/')[0] : null;
  const homeDir = home();
  for (const turn of turns) {
    turn.images = mergeTurnMedia(extractImages(turn.text, cwd, machine, homeDir), turn.media, machine);
    for (const ref of turn.images) view.imgCache.ensure(cx, ref);
  }
};

export const runNativeRefresh = (view, cx, target, forceScroll = false, force = false) => {
  const provider = detectProvider(target);
  if (checking() || !target?.address || provider === 'generic' || view.probingAddr === target.address) return;
  if (!force && (Date.now() - (view.lastProbeAt.get(target.address) || 0)) < 3500) return;
  view.probingAddr = target.address;
  view.lastProbeAt.set(target.address, Date.now());
  cx.spawn(async (cx) => {
    try {
      const kids = collectLiveChildren(target.address, terminals().filter((tm) => tm.state === 'live')).map((tm) => describeSubTerminal(tm, target));
      const prev = view.nativeData.get(target.address);
      const prevKey = `${prev?.turns?.length || 0}:${prev?.turns?.[prev.turns.length - 1]?.text?.length || 0}`;
      const next = await probeProvider(target, view.transcripts.get(target.address)?.raw || '', kids);
      if (next) {
        view.nativeData.set(target.address, next);
        if (next.turns?.length) ensureTurnImages(view, cx, next.turns, target.address);
        const machine = target.machine || (target.address.includes('/') ? target.address.split('/')[0] : null);
        for (const art of (next.artifacts || []).filter((a) => a.kind === 'image').slice(0, 12)) {
          const kind = machine ? 'remote' : 'local';
          view.imgCache.ensure(cx, { key: `${kind}|${kind === 'remote' ? machine : ''}|${art.path}`, src: art.path, label: art.name, kind, machine, explicit: true });
        }
        const nextKey = `${next.turns?.length || 0}:${next.turns?.[next.turns.length - 1]?.text?.length || 0}`;
        setShared(ARTIFACT_LIST_KEY, { machine, items: next.artifacts || [] });
        if (forceScroll || nextKey !== prevKey) view.scrollToBottom(cx, forceScroll);
      }
    } finally {
      view.probingAddr = null;
      cx.notify();
    }
  });
};

export const runTranscriptRefresh = (view, cx, address, forceScroll = false) => {
  if (checking() || !address || view.readingAddr === address) return;
  view.readingAddr = address;
  const prev = view.transcripts.get(address);
  if (!prev) {
    view.transcripts.set(address, { raw: '', turns: [], updatedAt: '', error: null, loading: true });
    cx.notify();
  }
  cx.spawn(async (cx) => {
    let changed = forceScroll;
    try {
      const res = await hc(['read', '--lines', '140', address]);
      const raw = res.stdout || '';
      const turns = res.code === 0 ? parseScreenTranscript(raw) : (prev?.turns || []);
      if (res.code === 0) ensureTurnImages(view, cx, turns, address);
      view.transcripts.set(address, {
        raw, turns, updatedAt: nowHHMM(),
        error: res.code === 0 ? null : (res.stderr || `hc read exited with ${res.code}`).trim(),
        loading: false,
      });
      const cur = getCurrentTarget();
      if (res.code === 0 && cur?.address === address && view.nativeData.has(address)) {
        const kids = collectLiveChildren(address, terminals().filter((tm) => tm.state === 'live')).map((tm) => describeSubTerminal(tm, cur));
        view.nativeData.set(address, mergeProviderState(detectProvider(cur), view.nativeData.get(address), raw, kids));
      }
      if (raw !== prev?.raw) changed = true;
    } catch (err) {
      view.transcripts.set(address, { raw: prev?.raw || '', turns: prev?.turns || [], updatedAt: nowHHMM(), error: String(err?.message || err), loading: false });
    } finally {
      view.readingAddr = null;
      cx.notify();
      if (changed) view.scrollToBottom(cx, forceScroll);
    }
  });
};

export const runLoadArtifact = (view, cx, artOverride, propsObj, force = false) => {
  const p = artOverride || propsObj || {};
  const fp = normalizeFilePath(p.path || '');
  const machine = p.machine || null;
  const key = `${fp}|${machine || ''}`;
  if (!fp) {
    view.artifactError = '파일 경로가 없습니다.';
    return;
  }
  if (!force && key === view.artifactLoadedKey && !view.artifactLoading) return;
  view.artifactLoadedKey = key;
  view.artifactLoading = true;
  view.artifactError = null;
  cx.spawn(async (cx) => {
    try {
      let text = await readTextFile(fp, machine ? { on: machine } : undefined).catch(() => null);
      if (text == null && machine) {
        const res = await hc(['file', 'read', '--on', machine, fp]).catch(() => null);
        if (res?.code === 0) text = res.stdout ?? '';
      }
      view.artifactContent = text ?? '';
      view.artifactError = text == null ? '파일을 찾을 수 없습니다.' : null;
    } catch (err) {
      view.artifactError = String(err?.message || err || '아티팩트 읽기 실패');
    } finally {
      view.artifactLoading = false;
      cx.notify();
    }
  });
};

export const runStartArtifactSync = (view, cx) => {
  cx.timer.every(300, (cx) => {
    const art = shared(ARTIFACT_KEY);
    if (!art?.path) return;
    const isImg = art.kind === 'image' || IMG_EXT_RE.test(String(art.path));
    if (isImg) {
      const k = art.machine ? 'remote' : 'local';
      const key = `${k}|${k === 'remote' ? art.machine : ''}|${art.path}`;
      if (!view.imgCache.get(key)) {
        view.imgCache.ensure(cx, { key, src: art.path, label: art.name || baseName(art.path), kind: k, machine: art.machine || null, explicit: true });
      }
    } else if (`${art.path}|${art.machine || ''}` !== view.artifactLoadedKey) {
      view.loadArtifact(cx, art, false);
    }
  });
};
