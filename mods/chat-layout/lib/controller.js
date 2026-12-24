import {
  agents, appHome, checking, exec, focused, hc, home, layout, panes, readTextFile, run, setShared, shared, spaces, terminals,
} from 'herdr';
import {
  getFocusedSessionTarget, publishSessionArtifacts, runLoadArtifact, runStartArtifactSync,
} from './artifact-sync.js';
import { ARTIFACT_LIST_KEY, TARGET_KEY, VIEW_OVERRIDE_KEY, buildChannelItems, collectLiveChildren, describeAgent,
  describeSubTerminal, findNode, isRealAgent, resolveActiveTarget, resolveTargetItem, wantsTerminalView,
} from './channels.js';
import { refreshDoriTranscript } from './dori-client.js';
import { DORI_INFO_KEY, isDoriAddress, makeDoriTarget, pickNextAgentTarget } from './dori-state.js';
import { emitFeedPulse } from './feed-sync.js';
import { nowHHMM } from './format.js';
import { extractImages, mergeTurnMedia } from './media.js';
import { parseScreenTranscript } from './transcript.js';
import { detectProvider, mergeProviderState, probeProvider } from '../providers/index.js';

export { getFocusedSessionTarget, publishSessionArtifacts, runLoadArtifact, runStartArtifactSync };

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
  const saved = shared(TARGET_KEY);
  const dori = shared(DORI_INFO_KEY);
  const channel = activeSpace();
  const allP = panes(), allA = agents(), live = terminals().filter((tm) => tm.state === 'live');
  const { allItems } = buildChannelItems(channel, allP, allA, live);
  return resolveActiveTarget(channel, allItems, allA, new Map(allP.map((p) => [p.pane, p])), saved, dori, focused()?.terminal, makeDoriTarget);
};

export const applyTargetView = (view, item, cx) => {
  if (!item) return;
  view.lastAutoSyncAddr = item.address;
  if (item.isDori) {
    publishSessionArtifacts(item, null, { loading: false, guardCurrent: false });
    if (!isHidden('thread')) run('layout.hide', { id: 'thread' });
    if (isHidden('feed')) run('layout.show', { id: 'feed' });
    if (view.ta) {
      view.focusComposer(cx);
      view.refreshTranscript(cx, item.address, true);
      view.scrollToBottom(cx, true);
    } else {
      emitFeedPulse(item.address, { focus: true });
    }
    return;
  }
  if (view.nativeData?.has?.(item.address)) {
    publishSessionArtifacts(item, view.nativeData.get(item.address), { loading: false, guardCurrent: false });
  } else if (shared(ARTIFACT_LIST_KEY)?.address !== item.address) {
    publishSessionArtifacts(item, null, { loading: detectProvider(item) !== 'generic', guardCurrent: false });
  }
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
    emitFeedPulse(item.address, { focus: true });
  }
};

export const setExplicitView = (view, mode, cx) => {
  const target = getCurrentTarget();
  if (target?.isDori && mode === 'terminal') return;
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
      emitFeedPulse(target?.address || '', { focus: true });
    }
    cx?.notify?.();
  }
};

export const toggleExclusiveView = (view, cx) => {
  setExplicitView(view, !isHidden('feed') ? 'terminal' : 'chat', cx);
};

export const stepAgentTarget = (view, cx, delta) => {
  const paneMap = new Map(panes().map((p) => [p.pane, p]));
  const agentItems = agents().filter(isRealAgent).map((a) => describeAgent(a, paneMap));
  const doriInfo = shared(DORI_INFO_KEY);
  const doriTarget = doriInfo?.detected ? makeDoriTarget(doriInfo) : null;
  const item = pickNextAgentTarget(agentItems, doriTarget, getCurrentTarget()?.address, delta);
  if (!item) return;
  setShared(TARGET_KEY, item.address);
  if (!item.isDori) {
    if (item.spaceId) run('space.select', { id: item.spaceId });
    if (item.tabId) run('tab.select', { id: item.tabId });
  }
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
      const prevLast = prev?.turns?.[prev.turns.length - 1];
      const prevKey = `${prev?.turns?.length || 0}:${prevLast?.text?.length || 0}:${prevLast?.work?.length || 0}:${prev?.pendingPrompt?.kind || ''}`;
      const next = await probeProvider(target, view.transcripts.get(target.address)?.raw || '', kids);
      if (next) {
        view.nativeData.set(target.address, next);
        if (next.turns?.length) ensureTurnImages(view, cx, next.turns, target.address);
        const machine = target.machine || (target.address.includes('/') ? target.address.split('/')[0] : null);
        for (const art of (next.artifacts || []).filter((a) => a.kind === 'image').slice(0, 12)) {
          const kind = machine ? 'remote' : 'local';
          view.imgCache.ensure(cx, { key: `${kind}|${kind === 'remote' ? machine : ''}|${art.path}`, src: art.path, label: art.name, kind, machine, explicit: true });
        }
        const nextLast = next.turns?.[next.turns.length - 1];
        const nextKey = `${next.turns?.length || 0}:${nextLast?.text?.length || 0}:${nextLast?.work?.length || 0}:${next.pendingPrompt?.kind || ''}`;
        publishSessionArtifacts(target, next, { loading: false, guardCurrent: true });
        if (getCurrentTarget()?.address === target.address && (forceScroll || nextKey !== prevKey)) view.scrollToBottom(cx, forceScroll);
      } else {
        const curBundle = shared(ARTIFACT_LIST_KEY);
        if (curBundle?.address === target.address && curBundle?.loading) {
          publishSessionArtifacts(target, null, { loading: false, guardCurrent: true });
        }
      }
    } finally {
      if (view.probingAddr === target.address) view.probingAddr = null;
      cx.notify();
    }
  });
};

export const runTranscriptRefresh = (view, cx, address, forceScroll = false) => {
  if (checking() || !address || view.readingAddr === address) return;
  if (isDoriAddress(address)) {
    refreshDoriTranscript(view, cx, address, forceScroll, { exec, appHome, readTextFile, shared, setShared });
    return;
  }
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
      if (view.readingAddr === address) view.readingAddr = null;
      cx.notify();
      if (changed && getCurrentTarget()?.address === address) view.scrollToBottom(cx, forceScroll);
    }
  });
};
