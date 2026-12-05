import {screenedQueue} from './screening.js';
import { icon } from './icons.js';
import { tileArt } from './tiles.js';
import { bank } from './bank.js';
import { difficulty } from './state.js';
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const routes = [
  ['confusable','vocab','易混词对决','形近、音近与义近 · 答错词自动进入我的单词本'],
  ['vocab', 'vocab', '单词采集', '商务词卡 · 间隔复习'],
  ['part1','reading','看图听句','Part 1 · 看原创插画，听四句描述'],
  ['part2', 'part2', '听音寻迹', 'Part 2 · 首词与情景回应'],
  ['grammar', 'grammar', '语法工坊', 'Part 5 · 图解与句子填空'],
  ['dialogue', 'part2', '情景听力', 'Part 3 / 4 · 对话与独白'],
  ['reading', 'reading', '阅读探访', 'Part 6 / 7 · 单篇与多篇'],
  ['dictation', 'part2', '听写手记', '听原句 · 补全单词'],
];
const row = (attrs, hue, ico, name, note, badge = '') =>
  `<button type="button" class="route-row" ${attrs}><span class="route-ico ${hue}">${icon(ico, 20)}</span><span class="route-text"><b>${name}</b><small>${note}</small></span>${badge}${icon('chev', 17)}</button>`;
const mode = (m, hue, ico, name, note) => row(`data-act="configure" data-mode="${m}"`, hue, ico, name, note);
const soundsNote = state => {
  const r = state.sounds?.run;
  return r && r.index < r.ids.length ? `继续上一轮 · ${r.index + 1} / ${r.ids.length}` : '连读、吞音、弱读 · 听出自然语速里的词';
};
const paraphraseNote = state => {
  const r = state.paraphrase?.run;
  return r && r.index < r.ids.length ? `继续上一轮 · ${r.index + 1} / ${r.ids.length}` : '认出答案里换掉的说法 · 听力和阅读都考';
};
export function learnView(state) {
  const queued = screenedQueue(state).length, saved = state.personalVocab?.items?.length || 0;
  const screening = state.screening?.run?.index < state.screening?.run?.ids?.length;
  const resume = state.session && state.session.index < state.session.items.length;
  return `<div class="page-title"><h1>练习</h1><p class="muted">每一轮 3–5 分钟，随时可以离开，进度会保存。</p></div>
  ${resume ? '<button class="primary resume-training" data-act="resume">' + icon('play', 15) + ' 继续上次练习</button>' : ''}
  <div class="learn-map">
  <section class="route-group"><h2>单词</h2><div class="route-list">
    ${mode('vocab', 'vocab', 'cards', '单词练习', '商务词卡 · 到期词优先复习')}
    ${row('data-act="screen-open"', 'vocab', 'spark', '单词快筛', screening ? '继续上次快筛' : '先筛掉已经认识的词，20 个一批')}
    ${queued ? row('data-act="screen-learn"', 'vocab', 'flag', '待学词', queued + ' 张等你学习或确认') : ''}
    ${mode('confusable', 'vocab', 'compass', '易混词对决', '形近、音近、义近 · 答错自动收藏')}
    ${row('data-act="personal-open"', 'vocab', 'bag', '我的单词本', saved ? saved + ' 个收藏词 · 中日释义与复习' : '答题时收藏的词会出现在这里')}
    ${row('data-act="expression-open"', 'vocab', 'book', '表达本', '职场句子 · 中日英切换复习')}
  </div></section>
  <section class="route-group"><h2>听力</h2><div class="route-list">
    ${mode('part1', 'listening', 'sun', 'Part 1 看图', '看插画，选最贴切的描述')}
    ${mode('part2', 'listening', 'headphones', 'Part 2 问答', '听清首词，选合适的回应')}
    ${mode('dialogue', 'listening', 'headphones', 'Part 3·4 对话与独白', '抓细节、意图和图表')}
    ${mode('dictation', 'listening', 'note', '听写', '听原句，补全单词')}
    ${row('data-act="snd-open"', 'listening', 'wave', '音变', soundsNote(state))}
  </div></section>
  <section class="route-group"><h2>阅读</h2><div class="route-list">
    ${mode('grammar', 'grammar', 'grammar', 'Part 5 语法', '先看图解，再做句子填空')}
    ${mode('reading', 'reading', 'reading', 'Part 6·7 阅读', '短文填空、单篇与多篇阅读')}
    ${row('data-act="para-open"', 'reading', 'swap', '换个说法', paraphraseNote(state))}
  </div></section>
  <section class="route-group"><h2>考试与方法</h2><div class="route-list">
    ${row('data-act="exam-lobby"', 'exam', 'clock', '模拟考试', '完整 200 题，或半套 100 题')}
    ${row('data-act="diag-open"', 'exam', 'chart', '水平诊断', '30 道自适应题，设定练习起点')}
    ${row('data-act="method-list"', 'exam', 'route', '解题方法', '按题型看解题图卡')}
  </div></section>
  </div>`;
}
function field(id, label, values, terms=false) {
  return `<label class="setting">${label}<select id="${id}">${values.map(([k, title]) => `<option value="${esc(k)}" ${terms?`data-ja-term="${esc(k)}"`:""}>${esc(title)}</option>`).join('')}</select></label>`;
}
export function configureView(mode, state) {
  const route = routes.find((x) => x[0] === mode);
  if (!route) return '';
  const all = ['', '自动选择'],
    skill = { vocab: 'vocab', confusable:'vocab', grammar: 'grammar', reading: 'reading' }[mode] || 'listening';
  let fields = '';
  if(mode==='confusable')fields=field('mode-filter','练习词组',[['','混合对决'],...bank.confusables.groups.map(g=>[g.id,g.members.map(id=>bank.confusables.words[id].word).join(' / ')])]);
  if (mode === 'vocab')
    fields =
      field('mode-filter', '词汇主题', [
        ['', '全部主题'],
        ...[...new Set(bank.vocab.map((w) => w.theme))].map((t) => [t, t]),
      ]) +
      field('vocab-format', '题型', [
        ['', '混合练习'],
        ['meaning', '英文选中文'],
        ['english', '中文选英文'],
        ['meaning-ja','英文选日语'],
        ['english-ja','日语选英文'],
        ['sound', '听音辨词'],
        ['cloze', '例句填空'],
        ['match', '同义替换'],
      ]);
  if (mode === 'grammar')
    fields = field(
      'mode-filter',
      '语法关卡',
      bank.grammar.map((t) => [t.id, t.title]),
      true,
    );
  if (mode === 'part2')
    fields = field('mode-filter', '练习重点', [
      ['first', '听清第一个词'],
      ['response', '选择合适的回应'],
      ['', '混合练习'],
    ]);
  if (mode === 'dialogue')
    fields = field('mode-filter', '听力材料', [
      all,
      ['3', 'Part 3 · 对话'],
      ['4', 'Part 4 · 独白'],
    ]);
  if (mode === 'reading')
    fields =
      field('mode-filter', '阅读材料', [
        all,
        ['6', 'Part 6 · 短文填空'],
        ['7', 'Part 7 · 阅读理解'],
      ]) +
      `<label class="setting">本轮计时<input type="checkbox" id="run-timed" ${state.settings.timed ? 'checked' : ''}></label>`;
  return `<h2>${route[2]}</h2><p class="muted">${route[3]} · 当前适应难度 ${difficulty(state, skill)} 级</p>${fields}<button class="primary modal-start" data-act="configured" data-mode="${mode}">开始练习 ${icon('arrow', 16)}</button>`;
}
