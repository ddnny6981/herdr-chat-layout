const PREFIX_RE = /^\[외부메신저 (?:참고|회신요청) \| ([^·\]]+?)\s*·\s*([^·\]]+?)(?:\s*·\s*([^\]]+?))?\]\n/;

export const doriThreadKey = (ref) => {
  const src = String(ref?.source || '').trim();
  const ch = String(ref?.channel || '').trim();
  if (!src || src === 'direct' || !ch) return '';
  const th = String(ref?.thread || 'root').trim() || 'root';
  return `${src}|${ch}|${th}`;
};

export const parseBoundThreadFromPrefix = (text) => {
  const m = PREFIX_RE.exec(String(text || ''));
  if (!m) return null;
  const source = m[1].trim();
  const channel = m[2].trim();
  const thread = (m[3] || 'root').trim() || 'root';
  const threadKey = doriThreadKey({ source, channel, thread });
  return threadKey ? { source, channel, thread, threadKey } : null;
};

export const doriTurnThreadKey = (turn) =>
  String(turn?.boundThreadKey || (turn?.external ? doriThreadKey(turn) : '') || '');

export const cleanThreadTopic = (rawText, maxLen = 34) => {
  const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
  let pick = '';
  for (const raw of lines) {
    const s = raw
      .replace(/<#[A-Z0-9]+\|([^>]+)>/gi, '#$1')
      .replace(/<@[A-Z0-9]+>/gi, '')
      .replace(/^[\s>*\-•#]+/, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (s) { pick = s; break; }
  }
  if (!pick) return '대화 스레드';
  return pick.length > maxLen ? `${pick.slice(0, maxLen - 1).trimEnd()}…` : pick;
};

export const collectDoriThreads = (turns = [], labelFn = null) => {
  const map = new Map();
  const list = Array.isArray(turns) ? turns : [];
  for (let i = 0; i < list.length; i += 1) {
    const tn = list[i];
    const key = doriTurnThreadKey(tn);
    if (!key) continue;
    const isExt = Boolean(tn?.external);
    let rec = map.get(key);
    if (!rec) {
      const parts = key.split('|');
      const source = String(tn?.source && tn.source !== 'direct' ? tn.source : parts[0]);
      const channel = String(tn?.channel || parts[1] || '');
      const thread = String(tn?.thread || parts[2] || 'root');
      const sourceKind = String(tn?.sourceKind || '');
      rec = {
        key,
        source,
        sourceKind,
        channel,
        thread,
        sourceLabel: labelFn ? labelFn(source, sourceKind) : source,
        topic: '',
        count: 0,
        externalCount: 0,
        followupCount: 0,
        lastAt: '',
        lastOrd: i,
        sender: String(tn?.sender || ''),
      };
      map.set(key, rec);
    }
    rec.count += 1;
    if (isExt) {
      rec.externalCount += 1;
      if (!rec.sourceKind && tn?.sourceKind) {
        rec.sourceKind = String(tn.sourceKind);
        rec.sourceLabel = labelFn ? labelFn(rec.source, rec.sourceKind) : rec.source;
      }
      if (!rec.topic && tn?.role === 'user') rec.topic = cleanThreadTopic(tn.text);
    } else {
      rec.followupCount += 1;
    }
    if (tn?.at && (!rec.lastAt || Date.parse(tn.at) >= Date.parse(rec.lastAt))) rec.lastAt = String(tn.at);
    rec.lastOrd = i;
  }
  const out = [...map.values()].map((rec) => ({
    ...rec,
    topic: rec.topic || `${rec.channel} · ${rec.thread.slice(-6)}`,
    replyRef: {
      source: rec.source,
      sourceKind: rec.sourceKind,
      channel: rec.channel,
      thread: rec.thread === 'root' ? '' : rec.thread,
      sender: rec.sender,
      preview: rec.topic || `${rec.channel}`,
    },
  }));
  out.sort((a, b) => {
    const ma = a.lastAt ? Date.parse(a.lastAt) : Number.NaN;
    const mb = b.lastAt ? Date.parse(b.lastAt) : Number.NaN;
    if (Number.isFinite(ma) && Number.isFinite(mb) && ma !== mb) return mb - ma;
    return b.lastOrd - a.lastOrd;
  });
  return out;
};

export const filterDoriChannelView = (turns = [], view = {}) => {
  const list = Array.isArray(turns) ? turns : [];
  const filter = view?.doriSourceFilter || 'direct';
  const threadKey = String(view?.doriThreadKey || '').trim();
  if (threadKey) return list.filter((tn) => doriTurnThreadKey(tn) === threadKey);
  if (filter === 'all') return list;
  if (filter === 'direct') return list.filter((tn) => (!tn?.source || tn.source === 'direct') && !tn?.boundThreadKey);
  return list.filter((tn) => tn?.source === filter || String(tn?.boundThreadKey || '').startsWith(`${filter}|`));
};

export const resolveEffectiveDoriReplyTarget = (view, turns = [], labelFn = null) => {
  if (view?.doriReplyTarget?.source) return view.doriReplyTarget;
  const threadKey = String(view?.doriThreadKey || '').trim();
  if (!threadKey) return null;
  const th = collectDoriThreads(turns, labelFn).find((x) => x.key === threadKey);
  if (!th) return null;
  return { ...th.replyRef, mode: view?.doriThreadReplyMode || 'discuss', lockedToThread: true };
};
