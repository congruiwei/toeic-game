// 「换个说法」: TOEIC answers rarely repeat the recording or passage word for word.
// Pure state logic, shared by the page and by the authoring validator.
import {UNKNOWN} from './answers.js';

export const ROUND = 10;
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const count = (x, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(x) && x >= 0 && x <= max;
const idOK = x => typeof x === 'string' && /^pp-\d{3}$/.test(x);
const textOK = (x, max = 400) => typeof x === 'string' && x.trim().length > 0 && x.length <= max;

export function validParaphraseBank(data) {
  if (!record(data) || data.version !== 1 || !Array.isArray(data.types) || !Array.isArray(data.items) || !data.items.length) return false;
  const types = new Set(data.types.filter(t => record(t) && textOK(t.id, 40) && textOK(t.zh, 40) && textOK(t.hint, 80)).map(t => t.id));
  if (types.size !== data.types.length) return false;
  return data.items.every(i => record(i) && idOK(i.id) && types.has(i.type) && ['L', 'R'].includes(i.where) && count(i.level, 990)
    && ['original', 'from', 'prompt', 'answer', 'to', 'trap', 'zh', 'ja', 'why'].every(k => textOK(i[k]))
    && Array.isArray(i.options) && i.options.length === 4 && i.options.every(o => textOK(o, 200))
    && i.options.includes(i.answer) && i.options.includes(i.trap) && i.trap !== i.answer
    && (i.trapKind === undefined || i.trapKind === 'confusion'))
    && new Set(data.items.map(i => i.id)).size === data.items.length;
}

/** An absent field means the drill was never opened. Present but broken data fails the import. */
export function migrateParaphrase(s) {
  const p = s.paraphrase;
  if (p === undefined) return;
  if (!record(p) || p.version !== 1 || !record(p.items) || Object.keys(p.items).length > 2000 || !(p.listen === undefined || typeof p.listen === 'boolean')
    || !Object.entries(p.items).every(([id, v]) => idOK(id) && record(v) && count(v.tries) && v.tries > 0 && count(v.right, v.tries)
      && count(v.last, 8640000000000000) && typeof v.ok === 'boolean'))
    throw Error('换个说法记录有误');
  const r = p.run;
  if (r !== null && (!record(r) || !Array.isArray(r.ids) || !r.ids.length || r.ids.length > ROUND || !r.ids.every(idOK)
    || new Set(r.ids).size !== r.ids.length || !count(r.index, r.ids.length)
    || !(r.selected === null || textOK(r.selected, 200)) || (r.index === r.ids.length && r.selected !== null)
    || !count(r.right, r.ids.length) || !count(r.gain, 1000)))
    throw Error('换个说法练习进度有误');
}

const hash = text => [...text].reduce((n, c) => Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
/** Stable per item, so a resumed question keeps its letters. */
export const optionOrder = item => item.options.slice().sort((a, b) => hash(item.id + a) - hash(item.id + b));

/** Missed items first (at most three), then unseen ones, then the longest-unpracticed. */
export function pickRound(s, items, size = ROUND) {
  const done = s.paraphrase?.items || {}, seed = String(Object.keys(done).length);
  const order = list => list.slice().sort((a, b) => hash(seed + a.id) - hash(seed + b.id));
  const missed = order(items.filter(i => done[i.id]?.ok === false));
  const unseen = order(items.filter(i => !done[i.id]));
  const rest = items.filter(i => done[i.id]).sort((a, b) => done[a.id].last - done[b.id].last);
  const picked = [];
  for (const item of [...missed.slice(0, 3), ...unseen, ...rest]) {
    if (picked.length === size) break;
    if (!picked.includes(item)) picked.push(item);
  }
  return picked.map(i => i.id);
}

/** 先听原文: the original line stays hidden behind its recording until the answer. */
export function setParaphraseListen(s, on) {
  s.paraphrase ??= {version: 1, items: {}, run: null};
  s.paraphrase.listen = Boolean(on);
}

export function beginParaphrase(s, items) {
  const ids = pickRound(s, items);
  if (!ids.length) return false;
  s.paraphrase ??= {version: 1, items: {}, run: null};
  s.paraphrase.run = {ids, index: 0, selected: null, right: 0, gain: 0};
  return true;
}

/** Drop retired items from a saved round. */
export function reconcileParaphrase(s, items) {
  const r = s.paraphrase?.run;
  if (!r) return;
  const known = new Set(items.map(i => i.id));
  if (r.ids.every(id => known.has(id))) return;
  const before = r.ids.slice(0, r.index).filter(id => known.has(id)).length;
  const lostCurrent = r.index < r.ids.length && !known.has(r.ids[r.index]);
  r.ids = r.ids.filter(id => known.has(id));
  r.index = before;
  if (lostCurrent || r.index === r.ids.length) r.selected = null;
  r.right = Math.min(r.right, r.ids.length);
  if (!r.ids.length) s.paraphrase.run = null;
}

export function answerParaphrase(s, item, choice, now = Date.now()) {
  const r = s.paraphrase?.run;
  if (!r || r.selected !== null || r.ids[r.index] !== item.id) return null;
  if (choice !== UNKNOWN && !item.options.includes(choice)) return null;
  const ok = choice === item.answer, xp = ok ? 6 : 2;
  r.selected = choice;
  r.right += Number(ok);
  r.gain += xp;
  const seen = s.paraphrase.items[item.id] ||= {tries: 0, right: 0, last: 0, ok};
  seen.tries++;
  seen.right += Number(ok);
  seen.last = now;
  seen.ok = ok;
  s.xp += xp;
  return {ok, xp};
}

export function nextParaphrase(s) {
  const r = s.paraphrase?.run;
  if (!r || r.selected === null) return false;
  r.index++;
  r.selected = null;
  return true;
}

export function paraphraseStats(s, items) {
  const done = s.paraphrase?.items || {}, known = items.filter(i => done[i.id]);
  return {total: items.length, practiced: known.length,
    mastered: known.filter(i => done[i.id].ok).length};
}
