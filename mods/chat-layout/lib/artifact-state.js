import { resolveTargetItem } from './channels.js';

export const resolveFocusedTarget = ({ channel, allItems, savedAddr, focusedTerm, terminalMode }) => {
  if (!channel || !Array.isArray(allItems) || allItems.length === 0) return null;
  if (terminalMode && focusedTerm) {
    const activeTab = (channel.tabs || []).find((tb) => tb.active);
    const focusedItem = allItems.find((it) => it.address === focusedTerm);
    if (focusedItem && (focusedItem.isSubAgent || !activeTab || focusedItem.tabId === activeTab.id)) {
      return focusedItem;
    }
  }
  return resolveTargetItem(channel, allItems, savedAddr, focusedTerm);
};

export const buildArtifactListBundle = ({ target, items = [], loading = false, provider = 'generic' }) => {
  if (!target?.address) {
    return { address: '', label: '', folder: '', machine: null, provider: 'generic', loading: false, items: [] };
  }
  const machine = target.machine || (target.address.includes('/') ? target.address.split('/')[0] : null);
  return {
    address: target.address,
    label: target.name || target.address,
    folder: target.folder || '',
    machine,
    provider,
    loading: Boolean(loading),
    items: Array.isArray(items) ? items : [],
  };
};

export const reconcileSessionArtifact = ({
  sessionAddr, machine = null, items = [], currentArt = null, rememberedPath = null,
}) => {
  if (!sessionAddr) return null;
  if (currentArt?.path && currentArt.session === sessionAddr) {
    if (currentArt.pinned || items.some((it) => it.path === currentArt.path)) return currentArt;
  }
  if (rememberedPath) {
    const match = items.find((it) => it.path === rememberedPath);
    if (match) {
      return { path: match.path, name: match.name, kind: match.kind || '', session: sessionAddr, machine };
    }
  }
  if (items.length > 0) {
    const first = items[0];
    return { path: first.path, name: first.name, kind: first.kind || '', session: sessionAddr, machine };
  }
  return null;
};

export const sameArtifactRef = (a, b) => {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (a.path || '') === (b.path || '')
    && (a.session || '') === (b.session || '')
    && (a.machine || '') === (b.machine || '')
    && (a.rel || '') === (b.rel || '')
    && Boolean(a.pinned) === Boolean(b.pinned);
};

export const buildInspectorBundle = ({ target, nativeState, loading = false, provider = 'generic' } = {}) => {
  if (!target?.address) {
    return {
      address: '', label: '', folder: '', machine: null, provider: 'generic', loading: false,
      todos: [], todoDone: 0, todoTotal: 0, goal: null, plan: null,
      liveSubagents: [], hcLanes: [], recentSubagents: [], swarm: null,
    };
  }
  const st = nativeState || {};
  const machine = target.machine || (target.address.includes('/') ? target.address.split('/')[0] : null);
  const todos = Array.isArray(st.todos) ? st.todos : [];
  return {
    address: target.address,
    label: target.name || target.address,
    folder: target.folder || '',
    machine,
    provider,
    loading: Boolean(loading),
    todos,
    todoDone: st.todoDone ?? todos.filter((x) => x?.status === 'done').length,
    todoTotal: st.todoTotal ?? todos.length,
    goal: st.goal || null,
    plan: st.plan || null,
    liveSubagents: Array.isArray(st.liveSubagents) ? st.liveSubagents : [],
    hcLanes: Array.isArray(st.hcLanes) ? st.hcLanes : [],
    recentSubagents: Array.isArray(st.recentSubagents) ? st.recentSubagents : [],
    swarm: st.swarm || null,
  };
};

export const nextSidebarToggle = ({ hidden, currentTab, clickedTab }) => {
  const tab = clickedTab || 'artifacts';
  if (hidden) return { show: true, tab };
  if ((currentTab || 'artifacts') === tab) return { show: false, tab };
  return { show: true, tab };
};

const ART_IMG_RE = /\.(png|jpe?g|gif|webp|bmp|svg)(?:\?.*)?$/i;

export const filterArtifactItems = (items = [], query = '', kindFilter = 'all') => {
  const list = Array.isArray(items) ? items : [];
  const q = String(query || '').trim().toLowerCase();
  return list.filter((it) => {
    const isImg = it?.kind === 'image' || ART_IMG_RE.test(String(it?.path || it?.name || ''));
    if (kindFilter === 'image' && !isImg) return false;
    if (kindFilter === 'doc' && isImg) return false;
    if (!q) return true;
    const hay = [
      it?.name,
      it?.path,
      it?.kind,
      it?.source,
      isImg ? '이미지 사진 image img' : '문서 아티팩트 doc document artifact',
    ].filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q);
  });
};
