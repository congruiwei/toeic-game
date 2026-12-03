// Checks the "换个说法" drill: one answer, a real reworded answer, and a word-repeat trap.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {validParaphraseBank} from '../js/paraphrase.js';

const file = fileURLToPath(new URL('../data/paraphrase.json', import.meta.url));
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
const problems = [];
const fail = (id, message) => problems.push(`${id}: ${message}`);
const stop = new Set(('the a an and or but of to in on at for with from by is are was were be been being will would can could should ' +
  'it its this that these those there here our your their his her my me we you they he she i do does did not no ' +
  "as if so than then about into over after before up out all any some each every one which what when where who why how i'm i've i'd i'll we've we're we'll you'll it's").split(' '));
const words = text => text.toLowerCase().replace(/[’']/g, "'").match(/[a-z0-9$][a-z0-9$']*/g) || [];
const content = text => [...new Set(words(text).filter(w => /\d/.test(w) || (w.length > 2 && !stop.has(w))))];
// Same word family: month / monthly, design / designed / designer, fill / filled.
const prefix = (a, b) => { let n = 0; while (n < a.length && a[n] === b[n]) n++; return n; };
const related = (a, b) => a === b || a + 's' === b || b + 's' === a || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a))) || prefix(a, b) >= 5;
const shared = (x, y) => content(x).filter(a => content(y).some(b => related(a, b)));
// Generic time words may stay in a reworded answer ("every day except Sunday" → "six days").
const generic = new Set(['day', 'days', 'week', 'weeks', 'month', 'months', 'year', 'years', 'time']);

if (!validParaphraseBank(data)) fail('bank', 'structure is invalid (see validParaphraseBank)');
const seen = new Set(), types = new Set((data.types || []).map(t => t.id));
for (const item of data.items || []) {
  const id = item.id;
  if (seen.has(id)) fail(id, 'duplicate id'); seen.add(id);
  if (!types.has(item.type)) fail(id, 'unknown type ' + item.type);
  if (!['L', 'R'].includes(item.where)) fail(id, 'where must be L or R');
  if (![400, 500, 600, 700, 800].includes(item.level)) fail(id, 'level');
  const count = words(item.original).length;
  if (count < 5 || count > 30) fail(id, `original has ${count} words (5–30)`);
  if (!item.original.toLowerCase().includes(item.from.toLowerCase())) fail(id, 'from is not in the original');
  if (!item.answer.toLowerCase().includes(item.to.toLowerCase())) fail(id, 'to is not in the answer');
  if (item.from.toLowerCase() === item.to.toLowerCase()) fail(id, 'from and to are identical');
  if (!/\?$/.test(item.prompt)) fail(id, 'prompt must be a question');
  if (item.options.length !== 4 || new Set(item.options.map(o => o.toLowerCase())).size !== 4) fail(id, 'needs four distinct options');
  if (!item.options.includes(item.answer)) fail(id, 'answer missing from options');
  if (!item.options.includes(item.trap) || item.trap === item.answer) fail(id, 'trap must be a wrong option');
  for (const option of item.options) if (words(option).length > 12) fail(id, 'option too long: ' + option);
  // The point of the drill: the right answer rewords, the trap repeats.
  if (item.trapKind !== 'confusion' && !shared(item.trap, item.original).length) fail(id, 'trap repeats no word from the original');
  // Changing the word form is the lesson in "form" items; elsewhere the answer must not copy a word.
  const lifted = item.type === 'form' ? [] : content(item.to).filter(w => content(item.from).includes(w) && !generic.has(w));
  if (lifted.length) fail(id, 'answer phrase reuses ' + lifted.join(', '));
  if (!/[一-鿿]/.test(item.zh) || !/[぀-ヿ]/.test(item.ja)) fail(id, 'zh / ja translation');
  if (!/[一-鿿]/.test(item.why) || item.why.length < 15) fail(id, 'why is too short');
}
const byType = Object.fromEntries([...types].map(t => [t, data.items.filter(i => i.type === t).length]));
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`paraphrase ok: ${data.items.length} items`, byType);
