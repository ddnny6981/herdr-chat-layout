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
