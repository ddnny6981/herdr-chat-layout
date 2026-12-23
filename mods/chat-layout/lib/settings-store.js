import { appHome, checking, notify, readTextFile, setShared, writeTextFile } from 'herdr';
import { APPEARANCE_KEY } from './channels.js';

export const settingsFilePath = () => `${appHome().replace(/\/+$/, '')}/settings.json`;

export const readSettingsState = async () => {
  const raw = await readTextFile(settingsFilePath());
  try {
    const parsed = raw ? JSON.parse(raw) : {};
    const broken = !parsed || typeof parsed !== 'object' || Array.isArray(parsed);
    return { raw, person: broken ? {} : parsed, broken };
  } catch (err) {
    if (err instanceof SyntaxError) return { raw, person: {}, broken: true };
    throw err;
  }
};

export const syncAppearanceShared = (person) => {
  const mode = person?.appearance ?? null;
  setShared(APPEARANCE_KEY, mode === 'light' || mode === 'dark' ? mode : 'system');
};

export const saveAppearanceCAS = async (mode) => {
  if (checking()) return null;
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    let snap;
    let next;
    try {
      snap = await readSettingsState();
      if (snap.broken) {
        notify({ title: 'settings.json 오류', body: '파일을 먼저 수정하세요.', level: 'error' });
        return null;
      }
      next = JSON.parse(JSON.stringify(snap.person));
      if (mode === null) delete next.appearance;
      else next.appearance = mode;
    } catch (err) {
      notify({ title: 'settings.json 읽기 실패', body: String(err?.message || err), level: 'error' });
      return null;
    }
    try {
      await writeTextFile(settingsFilePath(), JSON.stringify(next, null, 2) + '\n', snap.raw);
      syncAppearanceShared(next);
      return next;
    } catch (err) {
      lastErr = err;
    }
  }
  notify({ title: 'Appearance 저장 실패', body: String(lastErr?.message || lastErr || 'write failed'), level: 'error' });
  return null;
};
