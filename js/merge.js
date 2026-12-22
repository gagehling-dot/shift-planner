// Combines the changes two devices made since they last agreed (base).
// Works item by item, so an event moved on the phone and another one added on the Mac both stay.
// If both changed the same thing, the newer device's version is used.
// Deleted on one side and changed on the other: the changed one is kept.

const json = (x) => JSON.stringify(x);
const isMap = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
// Fields that only make sense together.
const GROUPS = [['date', 'start', 'end'], ['due', 'time'], ['gid', 'gUpdated', 'gHash']];
const groupOf = (k) => GROUPS.find((g) => g.includes(k)) || [k];

// Three-way choice for one value.
const pick = (base, mine, theirs, mineNewer) => {
  if (json(mine) === json(theirs) || json(theirs) === json(base)) return mine;
  if (json(mine) === json(base)) return theirs;
  return mineNewer ? mine : theirs;
};

// Objects: field by field (settings, one event, one task …).
function mergeFields(base, mine, theirs, mineNewer) {
  const out = {};
  const done = new Set();
  for (const k of [...Object.keys(mine), ...Object.keys(theirs)]) {
    if (done.has(k)) continue;
    const keys = groupOf(k);
    const part = (o) => Object.fromEntries(keys.filter((x) => o?.[x] !== undefined).map((x) => [x, o[x]]));
    Object.assign(out, pick(part(base), part(mine), part(theirs), mineNewer));
    keys.forEach((x) => done.add(x));
  }
  return out;
}

// Lists of items with an id.
function mergeItems(base, mine, theirs, mineNewer) {
  const byId = (list) => new Map(list.map((x) => [x.id, x]));
  const [b, m, t] = [byId(base), byId(mine), byId(theirs)];
  const order = mineNewer ? [...m.keys(), ...t.keys()] : [...t.keys(), ...m.keys()];
  const out = [];
  for (const id of new Set(order)) {
    const [x, y, was] = [m.get(id), t.get(id), b.get(id)];
    if (x && y) out.push(mergeFields(was, x, y, mineNewer));
    else if (!was || json(x || y) !== json(was)) out.push(x || y); // new on one side, or changed here and deleted there
  }
  return out;
}

// Lists of plain values (dates): added or removed on either side.
function mergeSet(base, mine, theirs) {
  const [b, m, t] = [new Set(base), new Set(mine), new Set(theirs)];
  return [...new Set([...m, ...t])].filter((v) => (m.has(v) && t.has(v)) || !b.has(v));
}

export function mergeStates(base, mine, theirs, mineNewer) {
  const out = {};
  for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    const [b, m, t] = [base[k], mine[k], theirs[k]];
    const lists = Array.isArray(m) && Array.isArray(t);
    const all = lists ? [...m, ...t] : [];
    if (lists && all.length && all.every((x) => x?.id)) out[k] = mergeItems(Array.isArray(b) ? b : [], m, t, mineNewer);
    else if (lists && all.every((x) => typeof x === 'string')) out[k] = mergeSet(Array.isArray(b) ? b : [], m, t);
    else if (isMap(m) && isMap(t)) out[k] = mergeFields(isMap(b) ? b : {}, m, t, mineNewer);
    else {
      const v = pick(b, m, t, mineNewer);
      if (v !== undefined) out[k] = v;
    }
  }
  // A day is either Off or Urlaub, not both.
  if (out.daysOff && out.vacation) out.daysOff = out.daysOff.filter((d) => !out.vacation.includes(d));
  out.version = Math.min(mine.version || 1, theirs.version || 1); // so older data still gets brought up to date
  return out;
}

// How many things differ between two versions: each shift, event, task or marked day counts once,
// and all settings together count once. The sync's own bookkeeping isn't counted.
const BOOKKEEPING = ['updatedAt', 'version', 'gcalSynced', 'tasksGone'];
const plain = (x) => { const { gid, gUpdated, gHash, ...rest } = x; return json(rest); };
export function countChanges(base, mine) {
  let n = 0;
  for (const k of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    if (BOOKKEEPING.includes(k)) continue;
    const [b, m] = [base[k], mine[k]];
    if (json(b) === json(m)) continue;
    const [was, now] = [b || [], m || []];
    if (Array.isArray(was) && Array.isArray(now)) {
      const items = (list) => new Map(list.map((x) => [x?.id || json(x), x?.id ? plain(x) : json(x)]));
      const [x, y] = [items(was), items(now)];
      n += [...new Set([...x.keys(), ...y.keys()])].filter((id) => x.get(id) !== y.get(id)).length;
    } else n += 1;
  }
  return n;
}
