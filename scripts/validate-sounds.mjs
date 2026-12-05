// Checks the 「音变」 drill: one gap per line, four short options that all fit it,
// a marked written form, a sound spelling and IPA for the heard form.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {validSoundsBank, marked, optionOrder} from '../js/sounds.js';

const file = fileURLToPath(new URL('../data/sounds.json', import.meta.url));
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const problems = [];
const fail = (id, message) => problems.push(`${id}: ${message}`);
const words = text => text.match(/[A-Za-z][A-Za-z']*/g) || [];

if (!validSoundsBank(data)) fail('bank', 'structure is invalid (see validSoundsBank)');
const types = new Set((data.types || []).map(t => t.id)), slots = [0, 0, 0, 0];
for (const item of data.items || []) {
  const id = item.id;
  if (![400, 450, 500, 550, 600, 650, 700].includes(item.level)) fail(id, 'level');
  const count = words(item.text).length;
  if (count < 3 || count > 14) fail(id, `line has ${count} words (3–14)`);
  if (!/[.?!]$/.test(item.text)) fail(id, 'line must end with . ? or !');
  for (const option of item.options) if (words(option).length > 5) fail(id, 'option too long: ' + option);
  if (new Set(item.options.map(o => o.toLowerCase())).size !== 4) fail(id, 'options differ only in case');
  // Sentence-initial gaps keep their capital in every option, and only there.
  const initial = item.text.startsWith(item.focus);
  for (const option of item.options) if (/^[A-Z]/.test(option) !== (initial || /^I\b/.test(option))) fail(id, 'option capitalisation: ' + option);
  if (marked(item.written) !== item.focus) fail(id, 'written marks do not spell the gap');
  if (!/\[/.test(item.heard) && item.type !== 'elision') fail(id, 'heard form marks no change');
  if (!/[一-鿿]/.test(item.zh) || !/[぀-ヿ]/.test(item.ja)) fail(id, 'zh / ja translation');
  if (!/[一-鿿]/.test(item.why) || item.why.length < 20) fail(id, 'why is too short');
  slots[optionOrder(item).indexOf(item.focus)]++;
}
for (const type of types) if (data.items.filter(i => i.type === type).length < 15) fail(type, 'fewer than 15 items');
if (Math.min(...slots) < 15) fail('bank', 'answers bunch on one letter: ' + slots);
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`sounds ok: ${data.items.length} items`, Object.fromEntries([...types].map(t => [t, data.items.filter(i => i.type === t).length])), 'answer slots', slots);
