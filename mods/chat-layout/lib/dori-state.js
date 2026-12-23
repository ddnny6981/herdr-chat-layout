export const DORI_PREFIX = 'dori://';
export const DORI_INFO_KEY = 'chat-layout.dori';

export const isDoriAddress = (addr) => typeof addr === 'string' && addr.startsWith(DORI_PREFIX);

export const makeDoriTarget = (info) => {
  const machine = info?.machine ? String(info.machine).trim() : null;
  const label = info?.label || 'Dori';
  return {
    address: machine ? `${DORI_PREFIX}${machine}` : `${DORI_PREFIX}local`,
    machine,
    name: label,
    avatarRel: info?.avatarRel || '',
    tabLabel: machine ? `direct · ${machine}` : 'direct · local',
    spaceName: `${label} Direct`,
    folder: '~/.dori',
    branch: null,
    title: null,
    isAgent: true,
    isDori: true,
    isSubAgent: false,
    status: info?.waiting ? 'working' : 'idle',
    seq: info?.updatedSeq || 0,
    program: { name: label, agent: true },
  };
};

export const parseHcMachineList = (stdout) => {
  const seen = new Set();
  const out = [];
  for (const raw of String(stdout || '').split(/\r?\n/)) {
    const m = /^\s*([^\s]+)\s+connected\b/i.exec(raw);
    if (!m) continue;
    const name = m[1].trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
};

const parseJsonLines = (raw) => {
  const arr = Array.isArray(raw) ? raw : String(raw || '').split(/\r?\n/);
  const out = [];
  for (const line of arr) {
    if (line && typeof line === 'object') {
      out.push(line);
      continue;
    }
    const s = String(line || '').trim();
    if (!s.startsWith('{')) continue;
    try {
      const obj = JSON.parse(s);
      if (obj && typeof obj === 'object') out.push(obj);
    } catch {
      continue;
    }
  }
  return out;
};

export const mergeDoriMessages = (inboundLines, outboxLines, botLabel = 'Dori') => {
  const inbound = parseJsonLines(inboundLines).filter((x) => x.id && x.text);
  const outbox = parseJsonLines(outboxLines).filter((x) => x.text);
  const repliesById = new Map();
  const usedOut = new Set();

  for (let i = 0; i < outbox.length; i += 1) {
    const rep = outbox[i];
    if (!rep.replyTo) continue;
    const key = String(rep.replyTo);
    if (!repliesById.has(key)) repliesById.set(key, []);
    repliesById.get(key).push(rep);
    usedOut.add(i);
  }

  const turns = [];
  let pendingCount = 0;
  for (const msg of inbound) {
    turns.push({
      role: 'user',
      text: String(msg.text || ''),
      model: 'owner',
      at: String(msg.at || ''),
      work: [],
      media: [],
    });
    const matched = repliesById.get(String(msg.id)) || [];
    if (matched.length === 0) {
      pendingCount += 1;
    } else {
      for (const rep of matched) {
        turns.push({
          role: 'agent',
          text: String(rep.text || ''),
          model: botLabel,
          at: String(rep.at || ''),
          work: [],
          media: [],
        });
      }
    }
  }

  for (let i = 0; i < outbox.length; i += 1) {
    if (usedOut.has(i)) continue;
    const rep = outbox[i];
    turns.push({
      role: 'agent',
      text: String(rep.text || ''),
      model: botLabel,
      at: String(rep.at || ''),
      work: [],
      media: [],
    });
  }

  const lastIn = inbound.length > 0 ? inbound[inbound.length - 1] : null;
  const waiting = Boolean(lastIn && !(repliesById.get(String(lastIn.id))?.length));
  return { turns: turns.slice(-24), waiting, pendingCount };
};

export const pickNextAgentTarget = (agentItems = [], doriTarget = null, currentAddr = '', delta = 1) => {
  const list = doriTarget ? [doriTarget, ...(agentItems || [])] : [...(agentItems || [])];
  if (!list.length) return null;
  const idx = currentAddr ? list.findIndex((it) => it?.address === currentAddr) : -1;
  const nextIdx = idx === -1 ? (delta < 0 ? list.length - 1 : 0) : (idx + delta + list.length) % list.length;
  return list[nextIdx];
};
