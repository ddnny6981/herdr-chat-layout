import {
  agents, appHome, checking, exec, focused, hc, home, layout, panes, readTextFile, run, setShared, shared, spaces, terminals, window as appWindow,
} from 'herdr';
import {
  getFocusedSessionTarget, publishSessionArtifacts, runLoadArtifact, runStartArtifactSync,
} from './artifact-sync.js';
import { ARTIFACT_LIST_KEY, DORI_FEED_KEY, TARGET_KEY, buildChannelItems, collectLiveChildren,
  describeSubTerminal, findNode, resolveActiveTarget, resolveTargetMachine, wantsTerminalView,
} from './channels.js';
import { refreshDoriTranscript } from './dori-client.js';
import { enrichDoriHcTarget } from './dori-hc-sessions.js';
import { DORI_INFO_KEY, isDoriAddress, makeDoriTarget } from './dori-state.js';
import { emitFeedPulse } from './feed-sync.js';
import { nowHHMM } from './format.js';
import { extractImages, mergeTurnMedia } from './media.js';
import {
  activeSpace, selectTabByIndex as runSelectTabByIndex, stepAgentTarget as runStepAgent,
  stepSpaceTarget as runStepSpace, stepTabTarget as runStepTab, syncExternalSpaceTab as runSyncSpaceTab,
} from './nav-controller.js';
import { collectProjectSessions, isRoomAddress, makeRoomTarget, roomSpaceIdFromAddress } from './project-room.js';
import { refreshRoomSessions, warmWorkspaceSessionDuties } from './room-actions.js';
import { publishSessionDuty } from './session-duty.js';
import { getGlobalViewMode, setGlobalViewMode } from './settings-store.js';
import { parseScreenTranscript } from './transcript.js';
import { detectProvider, mergeProviderState, probeProvider } from '../providers/index.js';

export {
  activeSpace, getFocusedSessionTarget, getGlobalViewMode, publishSessionArtifacts,
  runLoadArtifact, runStartArtifactSync, setGlobalViewMode,
};

export const isHidden = (id) => Boolean(findNode(layout(), id)?.hidden);

export const resolveRoomForAddr = (addr, allP, allA, live) => {
  if (!isRoomAddress(addr)) return null;
  const sp = spaces().find((s) => s.id === roomSpaceIdFromAddress(addr)) || activeSpace();
  if (!sp) return null;
  return makeRoomTarget(sp, collectProjectSessions({ space: sp, allPanes: allP, allAgents: allA, liveTerminals: live, doriHcData: shared(DORI_FEED_KEY)?.hc || null }));
};

export const runRoomRefresh = (view, cx, sessions, force = false) => {
  const deps = {
    hc, checking, visible: appWindow()?.visible, detectProvider, probeProvider, mergeProviderState,
    parseScreenTranscript, ensureTurnImages, terminals, collectLiveChildren, describeSubTerminal, nowHHMM, shared, setShared,
  };
  if (force) return refreshRoomSessions(view, cx, sessions, deps, true);
  return warmWorkspaceSessionDuties(view, cx, sessions, deps);
};
export const getCurrentTarget = () => {
  const saved = shared(TARGET_KEY), dori = shared(DORI_INFO_KEY), channel = activeSpace();
  const allP = panes(), allA = agents(), live = terminals().filter((tm) => tm.state === 'live');
  const { allItems } = buildChannelItems(channel, allP, allA, live);
  const resolved = resolveActiveTarget(channel, allItems, allA, new Map(allP.map((p) => [p.pane, p])), saved, dori, focused()?.terminal, makeDoriTarget, live, (a) => resolveRoomForAddr(a, allP, allA, live));
  return enrichDoriHcTarget(resolved, shared(DORI_FEED_KEY)?.hc, live, dori?.machine || null);
};

export const applyTargetView = (view, item, cx) => {
  if (!item) return;
  view.lastAutoSyncAddr = item.address;
  if (item.isDori || item.isRoom) {
    publishSessionArtifacts(item, null, { loading: false, guardCurrent: false });
    if (!isHidden('thread')) run('layout.hide', { id: 'thread' });
    if (isHidden('feed')) run('layout.show', { id: 'feed' });
    if (view.ta) {
      view.focusComposer(cx);
      if (item.isDori) view.refreshTranscript(cx, item.address, true);
      else {
        const sp = spaces().find((s) => s.id === item.spaceId) || activeSpace();
        runRoomRefresh(view, cx, collectProjectSessions({ space: sp, allPanes: panes(), allAgents: agents(), liveTerminals: terminals().filter((tm) => tm.state === 'live'), doriHcData: shared(DORI_FEED_KEY)?.hc || null }), true);
      }
      view.scrollToBottom(cx, true);
    } else emitFeedPulse(item.address, { focus: true });
    return;
  }
  if (view.nativeData?.has?.(item.address)) {
    publishSessionArtifacts(item, view.nativeData.get(item.address), { loading: false, guardCurrent: false });
  } else if (shared(ARTIFACT_LIST_KEY)?.address !== item.address) {
    publishSessionArtifacts(item, null, { loading: detectProvider(item) !== 'generic', guardCurrent: false });
  }
  if (wantsTerminalView(item, getGlobalViewMode())) {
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
  if ((target?.isDori || target?.isRoom) && mode === 'terminal') return;
  if (mode === 'terminal') {
    if (target && (target.isSubAgent || !target.paneId)) {
      if (target.address) run('terminal.peek', { terminal: target.address });
      cx?.notify?.();
      return;
    }
    setGlobalViewMode('terminal', cx);
    if (!isHidden('feed')) run('layout.hide', { id: 'feed' });
    if (isHidden('thread')) run('layout.show', { id: 'thread' });
    if (target?.address) run('pane.focus', { terminal: target.address });
    cx?.notify?.();
    return;
  }
  if (mode === 'chat') {
    const wasTerm = isHidden('feed') || !isHidden('thread');
    setGlobalViewMode('chat', cx);
    if (!isHidden('thread')) run('layout.hide', { id: 'thread' });
    if (isHidden('feed')) run('layout.show', { id: 'feed' });
    if (wasTerm) {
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
    }
    cx?.notify?.();
  }
};

export const toggleExclusiveView = (view, cx) => {
  setExplicitView(view, !isHidden('feed') ? 'terminal' : 'chat', cx);
};

export const stepAgentTarget = (view, cx, delta) => runStepAgent(view, cx, delta, applyTargetView, getCurrentTarget);
export const stepSpaceTarget = (view, cx, delta) => runStepSpace(view, cx, delta, applyTargetView);
export const stepTabTarget = (view, cx, delta) => runStepTab(view, cx, delta, applyTargetView);
export const selectTabByIndex = (view, cx, index1Based) => runSelectTabByIndex(view, cx, index1Based, applyTargetView);
export const syncExternalSpaceTab = (view, cx) => runSyncSpaceTab(view, cx, applyTargetView);

export const tickTopSync = (view, cx, { visible }) => {
  if (checking() || visible === false) return;
  if (!shared(DORI_INFO_KEY)?.detected && (Date.now() - (view.lastDoriDiscoverAt || 0)) >= 4000) view.initDori(cx);
  syncExternalSpaceTab(view, cx);
  const target = getCurrentTarget();
  if (!target?.address) return;
  const bothVisible = !isHidden('feed') && !isHidden('thread');
  const switched = target.address !== view.lastAutoSyncAddr;
  const modeMismatch = wantsTerminalView(target, getGlobalViewMode()) !== isHidden('feed');
  if (bothVisible || switched || modeMismatch) {
    view.lastAutoSyncAddr = target.address;
    if (bothVisible || modeMismatch) applyTargetView(view, target, cx);
  }
  if (isHidden('feed') && !target.isDori && !target.isRoom && detectProvider(target) !== 'generic') {
    const gap = target.status === 'working' ? 3500 : 8000;
    if (switched || (Date.now() - (view.lastProbeAt.get(target.address) || 0)) >= gap) {
      view.refreshNative(cx, target, false, switched);
    }
  }
};

export const ensureTurnImages = (view, cx, turns, address, cwdHint = null) => {
  if (checking() || !turns?.length || !address) return;
  const cwd = cwdHint || panes().find((p) => p.terminal === address)?.cwd || terminals().find((tm) => tm.address === address)?.cwd || null;
  const machine = address.includes('/') ? address.split('/')[0] : null;
  const homeDir = home();
  for (const turn of turns) {
    const sig = `${turn.text?.length || 0}:${turn.media?.length || 0}:${turn.text ? turn.text.slice(-32) : ''}`;
    if (!Array.isArray(turn.images) || turn._imgSig !== sig) {
      turn.images = mergeTurnMedia(extractImages(turn.text, cwd, machine, homeDir), turn.media, machine);
      turn._imgSig = sig;
    }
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
      if (kids.length > 0) runRoomRefresh(view, cx, kids.slice(0, 4), false);
      const prev = view.nativeData.get(target.address);
      const prevLast = prev?.turns?.[prev.turns.length - 1];
      const prevKey = `${prev?.turns?.length || 0}:${prevLast?.text?.length || 0}:${prevLast?.work?.length || 0}:${prev?.pendingPrompt?.kind || ''}`;
      const next = await probeProvider(target, view.transcripts.get(target.address)?.raw || '', kids);
      if (next) {
        view.nativeData.set(target.address, next);
        publishSessionDuty(target, next, view.transcripts.get(target.address) || null, { shared, setShared });
        if (next.turns?.length) ensureTurnImages(view, cx, next.turns, target.address, next.resolvedCwd || target.cwd || null);
        const machine = resolveTargetMachine(target);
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
  if (checking() || !address || isRoomAddress(address) || view.readingAddr === address) return;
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
