const modExistsCache = new Map();

export const buildMoveOverlayProps = (target) => {
  if (!target || target.isDori || target.isSubAgent) return null;
  if (target.paneId) {
    return { target: { pane: target.paneId, id: target.tabId || '' } };
  }
  if (target.tabId) {
    return { tab: 'tab', target: { id: target.tabId } };
  }
  return null;
};

export const detectInstalledMod = async (candidates, deps = {}, cache = modExistsCache) => {
  const { appHome, readTextFile } = deps;
  const list = Array.isArray(candidates) ? candidates : [];
  if (!appHome || !readTextFile || list.length === 0) return null;
  const base = String(appHome()).replace(/[\\/]+$/, '');
  for (const name of list) {
    if (!name) continue;
    const key = `${base}/${name}`;
    let found;
    if (cache.has(key)) {
      found = cache.get(key);
    } else {
      try {
        const raw = await readTextFile(`${base}/mods/${name}/mod.json`);
        found = Boolean(raw && String(raw).trim());
      } catch {
        found = false;
      }
      cache.set(key, found);
    }
    if (found) return name;
  }
  return null;
};

export const openMoveDialog = (target, cx, deps = {}) => {
  if (deps.checking?.()) return;
  const overlayProps = buildMoveOverlayProps(target);
  if (!overlayProps) {
    deps.notify?.({ title: '이동할 탭/패널이 없습니다', level: 'info', timeout: 2200 });
    return;
  }
  const runOpen = async () => {
    const mod = await detectInstalledMod(['move-to', 'omarchy-move'], deps);
    if (!mod) {
      deps.notify?.({
        title: 'Move 플러그인을 찾을 수 없습니다',
        body: 'move-to 또는 omarchy-move 모드가 설치되어 있지 않습니다.',
        level: 'info',
        timeout: 3000,
      });
      return;
    }
    deps.openOverlay?.({ mod, kind: 'dialog', width: 560, height: 420, props: overlayProps });
  };
  if (cx?.spawn) cx.spawn(runOpen);
  else runOpen();
};

export const openContextMenu = (kind, targetObj, cx, deps = {}) => {
  if (deps.checking?.() || !kind) return;
  const runOpen = async () => {
    const mod = await detectInstalledMod(['omarchy-menu', 'menu'], deps);
    if (!mod) return;
    deps.openOverlay?.({ mod, kind: 'popup', width: 210, props: { tab: kind, target: targetObj } });
  };
  if (cx?.spawn) cx.spawn(runOpen);
  else runOpen();
};
