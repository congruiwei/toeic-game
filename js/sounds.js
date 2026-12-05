// 「音变」: hear a line at natural speed and pick the words that were said. Linking,
// assimilation, weak forms, elision and flaps make familiar words sound new.
// Pure state logic, shared by the page and by the authoring validator.
import {UNKNOWN} from './answers.js';

export const ROUND = 10;
const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const count = (x, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(x) && x >= 0 && x <= max;
const idOK = x => typeof x === 'string' && /^snd-\d{3}$/.test(x);
const textOK = (x, max = 400) => typeof x === 'string' && x.trim().length > 0 && x.length <= max;
const once = (text, part) => text.indexOf(part) >= 0 && text.indexOf(part) === text.lastIndexOf(part);
/** [x] marks the letters that change; the marks must pair up and the rest must spell the phrase. */
export const marked = text => text.replace(/\[([^\[\]]*)\]/g, '$1');
const marksOK = text => /^[^\[\]]*(\[[^\[\]]+\][^\[\]]*)*$/.test(text);
// Dictionary-style IPA as shown to the learner; the recording script converts it.
const ipaOK = x => typeof x === 'string' && /^[ˈˌ ]*(?:(?:eɪ|aɪ|aʊ|ɔɪ|oʊ|dʒ|tʃ|[bdfhijklmnprstuvwzæɑɔəɛɜɪʊʌðŋgθʃʒɾʔ])[ˈˌ ]*)+$/.test(x);

export function validSoundsBank(data) {
  if (!record(data) || data.version !== 1 || !Array.isArray(data.types) || !Array.isArray(data.items) || !data.items.length) return false;
  const types = new Set(data.types.filter(t => record(t) && textOK(t.id, 40) && textOK(t.zh, 40) && textOK(t.hint, 80)).map(t => t.id));
  if (types.size !== data.types.length) return false;
  return data.items.every(i => record(i) && idOK(i.id) && types.has(i.type) && count(i.level, 990)
    && ['text', 'focus', 'written', 'heard', 'why', 'zh', 'ja'].every(k => textOK(i[k]))
    // Digits and abbreviations would be rewritten before synthesis, away from the marked words.
    && !/[\d$%&]|\b(?:Mr|Mrs|Ms|Dr|St)\./.test(i.text) && once(i.text, i.focus)
    && Array.isArray(i.options) && i.options.length === 4 && i.options.every(o => textOK(o, 60))
    && new Set(i.options).size === 4 && i.options.includes(i.focus)
    && marksOK(i.written) && marksOK(i.heard) && /\[/.test(i.written) === true && marked(i.written) === i.focus
    && ipaOK(i.ipa))
    && new Set(data.items.map(i => i.id)).size === data.items.length;
}

/** An absent field means the drill was never opened. Present but broken data fails the import. */
export function migrateSounds(s) {
  const p = s.sounds;
  if (p === undefined) return;
  if (!record(p) || p.version !== 1 || !record(p.items) || Object.keys(p.items).length > 2000
    || !Object.entries(p.items).every(([id, v]) => idOK(id) && record(v) && count(v.tries) && v.tries > 0 && count(v.right, v.tries)
      && count(v.last, 8640000000000000) && typeof v.ok === 'boolean'))
    throw Error('音变练习记录有误');
  const r = p.run;
  if (r !== null && (!record(r) || !Array.isArray(r.ids) || !r.ids.length || r.ids.length > ROUND || !r.ids.every(idOK)
    || new Set(r.ids).size !== r.ids.length || !count(r.index, r.ids.length)
    || !(r.selected === null || textOK(r.selected, 60)) || (r.index === r.ids.length && r.selected !== null)
    || !count(r.right, r.ids.length) || !count(r.gain, 1000)))
    throw Error('音变练习进度有误');
}

const hash = text => [...text].reduce((n, c) => Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
/** Stable per item, so a resumed question keeps its letters. */
export const optionOrder = item => item.options.slice().sort((a, b) => hash(item.id + a) - hash(item.id + b));
/** The line as shown before answering: the heard words become a gap. */
export const gapped = item => {
  const at = item.text.indexOf(item.focus);
  return {before: item.text.slice(0, at), after: item.text.slice(at + item.focus.length)};
};

/** Missed items first (at most three), then unseen ones mixed across kinds, then the longest-unpracticed. */
export function pickRound(s, items, size = ROUND) {
  const done = s.sounds?.items || {}, seed = String(Object.keys(done).length);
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

export function beginSounds(s, items) {
  const ids = pickRound(s, items);
  if (!ids.length) return false;
  s.sounds ??= {version: 1, items: {}, run: null};
  s.sounds.run = {ids, index: 0, selected: null, right: 0, gain: 0};
  return true;
}

/** Drop retired items from a saved round. */
export function reconcileSounds(s, items) {
  const r = s.sounds?.run;
  if (!r) return;
  const known = new Set(items.map(i => i.id));
  if (r.ids.every(id => known.has(id))) return;
  const before = r.ids.slice(0, r.index).filter(id => known.has(id)).length;
  const lostCurrent = r.index < r.ids.length && !known.has(r.ids[r.index]);
  r.ids = r.ids.filter(id => known.has(id));
  r.index = before;
  if (lostCurrent || r.index === r.ids.length) r.selected = null;
  r.right = Math.min(r.right, r.ids.length);
  if (!r.ids.length) s.sounds.run = null;
}

export function answerSounds(s, item, choice, now = Date.now()) {
  const r = s.sounds?.run;
  if (!r || r.selected !== null || r.ids[r.index] !== item.id) return null;
  if (choice !== UNKNOWN && !item.options.includes(choice)) return null;
  const ok = choice === item.focus, xp = ok ? 5 : 2;
  r.selected = choice;
  r.right += Number(ok);
  r.gain += xp;
  const seen = s.sounds.items[item.id] ||= {tries: 0, right: 0, last: 0, ok};
  seen.tries++;
  seen.right += Number(ok);
  seen.last = now;
  seen.ok = ok;
  s.xp += xp;
  return {ok, xp};
}

export function nextSounds(s) {
  const r = s.sounds?.run;
  if (!r || r.selected === null) return false;
  r.index++;
  r.selected = null;
  return true;
}

export function soundsStats(s, items) {
  const done = s.sounds?.items || {}, known = items.filter(i => done[i.id]);
  return {total: items.length, practiced: known.length, heard: known.filter(i => done[i.id].ok).length};
}
