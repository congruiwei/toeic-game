import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {fresh, decode} from '../js/state.js';
import {UNKNOWN} from '../js/answers.js';
import {validSoundsBank, migrateSounds, pickRound, beginSounds, answerSounds, nextSounds,
  reconcileSounds, optionOrder, gapped, marked, soundsStats, ROUND} from '../js/sounds.js';

const data = JSON.parse(fs.readFileSync(new URL('../data/sounds.json', import.meta.url), 'utf8'));
const byId = new Map(data.items.map(i => [i.id, i]));

test('the authored bank passes its structural and content checks', () => {
  assert(validSoundsBank(data));
  assert(data.items.length >= 100);
  execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/validate-sounds.mjs', import.meta.url))], {stdio: 'pipe'});
  for (const item of data.items) {
    const {before, after} = gapped(item);
    assert.equal(before + item.focus + after, item.text);
    assert.deepEqual([...optionOrder(item)].sort(), [...item.options].sort());
  }
  assert.equal(marked('Di[d] [y]ou'), 'Did you');
});

test('the structure check refuses lines the recording cannot follow', () => {
  const item = data.items[0], bank = items => ({...data, items});
  for (const broken of [
    {...item, text: 'Did you send 3 invoices?'},
    {...item, text: 'Did you ask Mr. Lee? Did you send it?'},
    {...item, written: 'Di[d [y]ou'},
    {...item, written: 'Di[d] [y]ou!'},
    {...item, options: [item.focus, item.focus, 'Do you', 'Would you']},
    {...item, options: ['Didn\'t you', 'Do you', 'Would you', 'Could you']},
    {...item, ipa: 'ˈdɪdʒə!'},
    {...item, ipa: 'ˈdidja'},
  ]) assert.equal(validSoundsBank(bank([broken])), false, JSON.stringify(broken));
});

test('a round records answers, awards light XP and walks to a summary', () => {
  const s = fresh();
  assert(beginSounds(s, data.items));
  const run = s.sounds.run;
  assert.equal(run.ids.length, ROUND);
  const first = byId.get(run.ids[0]);
  assert.equal(answerSounds(s, first, 'not an option'), null);
  assert.deepEqual(answerSounds(s, first, first.focus, 1000), {ok: true, xp: 5});
  assert.equal(answerSounds(s, first, first.focus), null, 'no second answer');
  assert(nextSounds(s));
  assert(!nextSounds(s), 'cannot skip an unanswered item');
  const second = byId.get(run.ids[1]);
  assert.deepEqual(answerSounds(s, second, UNKNOWN, 2000), {ok: false, xp: 2});
  for (let i = 1; i < ROUND; i++) {
    const item = byId.get(run.ids[i]);
    if (i > 1) answerSounds(s, item, item.options.find(o => o !== item.focus), 3000 + i);
    nextSounds(s);
  }
  assert.equal(run.index, ROUND);
  assert.equal(run.right, 1);
  assert.equal(s.xp, 5 + 2 * (ROUND - 1));
  migrateSounds(s);
  assert.deepEqual(soundsStats(s, data.items), {total: data.items.length, practiced: ROUND, heard: 1});
});

test('missed items return first (at most three), then unseen ones', () => {
  const s = fresh();
  s.sounds = {version: 1, items: {}, run: null};
  const missed = data.items.slice(0, 5).map(i => i.id);
  for (const id of missed) s.sounds.items[id] = {tries: 1, right: 0, last: 10, ok: false};
  const round = pickRound(s, data.items);
  assert.equal(round.filter(id => missed.includes(id)).length, 3);
  assert(round.slice(3).every(id => !s.sounds.items[id]));
});

test('saved progress is validated on import; absent means never opened', () => {
  const s = fresh();
  delete s.sounds;
  assert.doesNotThrow(() => decode(JSON.stringify(s)));
  beginSounds(s, data.items);
  answerSounds(s, byId.get(s.sounds.run.ids[0]), UNKNOWN, 5);
  assert.deepEqual(decode(JSON.stringify(s)).sounds, s.sounds);
  const broken = [
    x => { x.sounds.version = 2; },
    x => { x.sounds.items['snd-001'] = {tries: 1, right: 2, last: 0, ok: true}; },
    x => { x.sounds.items['snd-1'] = {tries: 1, right: 0, last: 0, ok: false}; },
    x => { x.sounds.run.ids.push(x.sounds.run.ids[0]); },
    x => { x.sounds.run.index = 99; },
    x => { x.sounds.run.right = 50; },
  ];
  for (const mutate of broken) {
    const copy = structuredClone(s); mutate(copy);
    assert.throws(() => decode(JSON.stringify(copy)), /音变/);
  }
});

test('a retired item leaves a saved round without breaking it', () => {
  const s = fresh();
  beginSounds(s, data.items);
  const run = s.sounds.run, [a, b, c] = run.ids;
  answerSounds(s, byId.get(a), byId.get(a).focus); nextSounds(s);
  answerSounds(s, byId.get(b), UNKNOWN);
  reconcileSounds(s, data.items.filter(i => i.id !== b));
  assert.equal(run.index, 1);
  assert.equal(run.ids[run.index], c);
  assert.equal(run.selected, null);
  reconcileSounds(s, []);
  assert.equal(s.sounds.run, null);
});

test('both takes of every item are in the recording source, required, in one voice', () => {
  const source = JSON.parse(fs.readFileSync(new URL('../data/audio/source.json', import.meta.url), 'utf8'));
  const units = new Map(source.units.map(u => [`${u.language}:${u.bank}:${u.key}`, u]));
  for (const item of data.items) {
    const careful = units.get(`en:sounds:${item.id}/careful`), natural = units.get(`en:sounds:${item.id}/natural`);
    assert.equal(careful?.text, item.text);
    assert.equal(natural?.text, item.text);
    assert(careful.required && natural.required);
    assert.equal(careful.voiceId, natural.voiceId);
  }
  const paraphrase = JSON.parse(fs.readFileSync(new URL('../data/paraphrase.json', import.meta.url), 'utf8'));
  for (const item of paraphrase.items) assert.equal(units.get(`en:paraphrase:${item.id}/original/0`)?.text, item.original);
});
