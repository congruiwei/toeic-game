import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {fresh, decode} from '../js/state.js';
import {UNKNOWN} from '../js/answers.js';
import {validParaphraseBank, migrateParaphrase, pickRound, beginParaphrase, answerParaphrase, nextParaphrase,
  reconcileParaphrase, optionOrder, paraphraseStats, setParaphraseListen, ROUND} from '../js/paraphrase.js';

const data = JSON.parse(fs.readFileSync(new URL('../data/paraphrase.json', import.meta.url), 'utf8'));
const byId = new Map(data.items.map(i => [i.id, i]));

test('the authored bank passes its structural and content checks', () => {
  assert(validParaphraseBank(data));
  assert(data.items.length >= 100);
  execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/validate-paraphrase.mjs', import.meta.url))], {stdio: 'pipe'});
  for (const type of data.types) assert(data.items.filter(i => i.type === type.id).length >= 10, type.id + ' has enough items');
  // Shuffling keeps letters stable and does not park the answer in one place.
  const slots = [0, 0, 0, 0];
  for (const item of data.items) {
    assert.deepEqual(optionOrder(item), optionOrder(item));
    assert.deepEqual([...optionOrder(item)].sort(), [...item.options].sort());
    slots[optionOrder(item).indexOf(item.answer)]++;
  }
  assert(Math.min(...slots) >= 12, 'answers spread across A–D: ' + slots);
});

test('a round records answers, awards light XP and walks to a summary', () => {
  const s = fresh();
  assert(beginParaphrase(s, data.items));
  const run = s.paraphrase.run;
  assert.equal(run.ids.length, ROUND);
  assert.equal(new Set(run.ids).size, ROUND);
  const first = byId.get(run.ids[0]);
  assert.equal(answerParaphrase(s, first, 'not an option'), null, 'unknown text is refused');
  assert.deepEqual(answerParaphrase(s, first, first.answer, 1000), {ok: true, xp: 6});
  assert.equal(answerParaphrase(s, first, first.answer), null, 'no second answer');
  assert.deepEqual(s.paraphrase.items[first.id], {tries: 1, right: 1, last: 1000, ok: true});
  assert(nextParaphrase(s));
  assert(!nextParaphrase(s), 'cannot skip an unanswered item');
  const second = byId.get(run.ids[1]);
  assert.deepEqual(answerParaphrase(s, second, UNKNOWN, 2000), {ok: false, xp: 2});
  assert.equal(s.xp, 8);
  for (let i = 1; i < ROUND; i++) {
    if (i > 1) answerParaphrase(s, byId.get(run.ids[i]), byId.get(run.ids[i]).trap, 3000 + i);
    nextParaphrase(s);
  }
  assert.equal(run.index, ROUND);
  assert.equal(run.right, 1);
  migrateParaphrase(s);
  const stats = paraphraseStats(s, data.items);
  assert.equal(stats.practiced, ROUND);
  assert.equal(stats.mastered, 1);
});

test('missed items return first (at most three), then unseen ones', () => {
  const s = fresh();
  s.paraphrase = {version: 1, items: {}, run: null};
  const missed = data.items.slice(0, 5).map(i => i.id);
  for (const id of missed) s.paraphrase.items[id] = {tries: 1, right: 0, last: 10, ok: false};
  for (const i of data.items.slice(5, 20)) s.paraphrase.items[i.id] = {tries: 1, right: 1, last: 10, ok: true};
  const round = pickRound(s, data.items);
  assert.equal(round.filter(id => missed.includes(id)).length, 3);
  assert(round.slice(3).every(id => !s.paraphrase.items[id]), 'then unseen items');
  // Once everything has been seen, the oldest practice comes back.
  for (const i of data.items) s.paraphrase.items[i.id] ??= {tries: 1, right: 1, last: 100 + data.items.indexOf(i), ok: true};
  const later = pickRound(s, data.items);
  assert.equal(later.length, ROUND);
});

test('saved progress is validated on import; absent means never opened', () => {
  const s = fresh();
  delete s.paraphrase;
  assert.doesNotThrow(() => decode(JSON.stringify(s)));
  beginParaphrase(s, data.items);
  answerParaphrase(s, byId.get(s.paraphrase.run.ids[0]), UNKNOWN, 5);
  assert.deepEqual(decode(JSON.stringify(s)).paraphrase, s.paraphrase);
  const broken = [
    x => { x.paraphrase.version = 2; },
    x => { x.paraphrase.items['pp-001'] = {tries: 1, right: 2, last: 0, ok: true}; },
    x => { x.paraphrase.items['pp-1'] = {tries: 1, right: 0, last: 0, ok: false}; },
    x => { x.paraphrase.items['pp-002'] = {tries: 0, right: 0, last: 0, ok: false}; },
    x => { x.paraphrase.run.ids.push(x.paraphrase.run.ids[0]); },
    x => { x.paraphrase.run.index = 99; },
    x => { x.paraphrase.run.index = x.paraphrase.run.ids.length; },
    x => { x.paraphrase.run.right = 50; },
    x => { x.paraphrase.listen = 'yes'; },
  ];
  for (const mutate of broken) {
    const copy = structuredClone(s); mutate(copy);
    assert.throws(() => decode(JSON.stringify(copy)), /换个说法/);
  }
  const poisoned = JSON.stringify(s).replace('"items":{', '"items":{"__proto__":{"tries":1,"right":0,"last":0,"ok":false},');
  assert.throws(() => decode(poisoned), /换个说法/);
});

test('a retired item leaves a saved round without breaking it', () => {
  const s = fresh();
  beginParaphrase(s, data.items);
  const run = s.paraphrase.run, [a, b, c] = run.ids;
  answerParaphrase(s, byId.get(a), byId.get(a).answer); nextParaphrase(s);
  answerParaphrase(s, byId.get(b), UNKNOWN);
  reconcileParaphrase(s, data.items.filter(i => i.id !== b));
  assert.equal(run.ids.includes(b), false);
  assert.equal(run.index, 1);
  assert.equal(run.ids[run.index], c);
  assert.equal(run.selected, null, 'the replacement question starts unanswered');
  migrateParaphrase(s);
  reconcileParaphrase(s, []);
  assert.equal(s.paraphrase.run, null);
});

test('先听原文 is remembered with the drill progress', () => {
  const s = fresh();
  delete s.paraphrase;
  setParaphraseListen(s, true);
  assert.deepEqual(s.paraphrase, {version: 1, items: {}, run: null, listen: true});
  assert.equal(decode(JSON.stringify(s)).paraphrase.listen, true);
  beginParaphrase(s, data.items);
  setParaphraseListen(s, false);
  assert.equal(s.paraphrase.listen, false);
  assert.equal(s.paraphrase.run.ids.length, ROUND, 'turning it off keeps the round');
});
