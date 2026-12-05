// 「换个说法」 page: read one line from a recording or passage, pick the answer that
// says the same thing in other words, then see the rewording drawn as a small map.
import {icon} from './icons.js';
import {UNKNOWN} from './answers.js';
import {speak} from './audio.js';
import {loadAudioIndex,hasAudioPack} from './recorded-audio.js';
import {validParaphraseBank,optionOrder,paraphraseStats,beginParaphrase,reconcileParaphrase,answerParaphrase,nextParaphrase,setParaphraseListen,ROUND} from './paraphrase.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
const letter = i => String.fromCharCode(65 + i);
const where = {L: 'Part 3·4 常见', R: 'Part 7 常见'};
let bank = null, byId = new Map(), types = new Map(), peeked = null;

export async function loadParaphraseBank() {
  if (bank) return bank;
  const response = await fetch('./data/paraphrase.json');
  if (!response.ok) throw Error('换个说法题库未能下载');
  const data = await response.json();
  if (!validParaphraseBank(data)) throw Error('换个说法题库格式有误');
  bank = data; byId = new Map(data.items.map(i => [i.id, i])); types = new Map(data.types.map(t => [t.id, t]));
  // Recorded originals are used once the manifest lists them; until then, device speech.
  loadAudioIndex().catch(() => {});
  return bank;
}

/** Called when the page opens: drop retired items, and let a finished round give way to a fresh start. */
export function prepareParaphrase(s) {
  reconcileParaphrase(s, bank.items);
  const r = s.paraphrase?.run;
  if (r && r.index >= r.ids.length) s.paraphrase.run = null;
}

export const activeParaphrase = s => {
  const r = s.paraphrase?.run;
  return Boolean(r && r.index < r.ids.length);
};

function highlight(text, phrase) {
  const at = text.toLowerCase().indexOf(phrase.toLowerCase());
  if (at < 0) return esc(text);
  return esc(text.slice(0, at)) + '<mark>' + esc(text.slice(at, at + phrase.length)) + '</mark>' + esc(text.slice(at + phrase.length));
}

function header(r) {
  const done = r.index + Number(r.selected !== null);
  return `<header class="lesson-header">
    <button type="button" class="lesson-back" data-act="para-leave" aria-label="保存进度并离开">${icon('back', 22)}</button>
    <div><h1>换个说法</h1><div class="lesson-track" role="progressbar" aria-label="本轮进度" aria-valuenow="${done}" aria-valuemin="0" aria-valuemax="${r.ids.length}"><span style="width:${100 * done / r.ids.length}%"></span></div></div>
    <span class="lesson-counter">${Math.min(r.index + 1, r.ids.length)} / ${r.ids.length}</span>
    <button type="button" class="lesson-settings" data-act="settings" aria-label="设置">${icon('settings', 20)}</button>
  </header>`;
}

function intro(s) {
  const stats = paraphraseStats(s, bank.items);
  return `<section class="lesson-shell pp-intro">
    <div class="page-title"><h1>换个说法</h1><p class="muted">托业的正确答案很少照抄原文，而是换个说法。原文里的词原样出现在选项里，反而常常是陷阱。</p></div>
    <button type="button" class="lesson-primary" data-act="para-start">开始一轮（${Math.min(ROUND, bank.items.length)} 题，约 2 分钟）</button>
    ${listenSwitch(s)}
    <p class="muted pp-progress">已练 ${stats.practiced} / ${stats.total} 句 · 上次答对 ${stats.mastered} 句</p>
    <h2 class="pp-subhead">一个例子</h2>
    <div class="lesson-panel pp-map pp-demo">
      <div class="pp-side"><span class="pp-tag">原文</span><p lang="en">We've <mark>run out of</mark> printer paper.</p></div>
      <div class="pp-arrow">${icon('arrow', 16)}<b>换个说法</b></div>
      <div class="pp-side is-answer"><span class="pp-tag">答案</span><p lang="en">Some supplies <mark>need to be reordered</mark>.</p></div>
      <div class="pp-side is-trap"><span class="pp-tag">陷阱</span><p lang="en">The <mark>printer</mark> is out of order.</p><small>重复了原文的 printer，意思却不对</small></div>
    </div>
    <h2 class="pp-subhead">五种常见换法</h2>
    <ul class="pp-kinds">${bank.types.map(t => `<li><b>${esc(t.zh)}</b><small>${esc(t.hint)}</small></li>`).join('')}</ul>
  </section>`;
}

function summary(s) {
  const r = s.paraphrase.run, done = s.paraphrase.items;
  return `<section class="lesson-shell pp-summary">
    <h1>本轮完成</h1>
    <div class="lesson-results"><div><strong>${r.right}<small> / ${r.ids.length}</small></strong><span>认出换说法</span></div><div><strong>+${r.gain}</strong><span>获得经验</span></div></div>
    <section class="lesson-panel pp-recap"><h2>这一轮的换法</h2><ul>${r.ids.map(id => {
      const item = byId.get(id), ok = done[id]?.ok;
      return `<li class="${ok ? 'is-right' : 'is-miss'}"><span class="pp-recap-mark">${icon(ok ? 'check' : 'close', 16)}</span><span><span lang="en">${esc(item.from)}</span> → <span lang="en">${esc(item.to)}</span><small>${esc(types.get(item.type).zh)}</small></span></li>`;
    }).join('')}</ul></section>
    <button type="button" class="lesson-primary" data-act="para-start">再来一轮</button>
    ${listenSwitch(s)}
    <button type="button" class="secondary pp-back" data-act="nav" data-page="learn">回到练习</button>
  </section>`;
}

function feedback(s, item, choice) {
  const ok = choice === item.answer, type = types.get(item.type), last = s.paraphrase.run.index === s.paraphrase.run.ids.length - 1;
  const language = s.settings.translationLanguage || 'both';
  return `<section class="lesson-feedback ${ok ? 'is-right' : 'is-miss'}" data-paraphrase-feedback="${esc(item.id)}">
    <h2>${icon(ok ? 'check' : 'close', 20)} ${ok ? '认出来了' : choice === UNKNOWN ? '没关系，看看怎么换的' : '再看一下这处换说法'}</h2>
    <div class="pp-map">
      <div class="pp-side"><span class="pp-tag">原文</span><p lang="en">${highlight(item.original, item.from)}</p></div>
      <div class="pp-arrow">${icon('arrow', 16)}<b>${esc(type.zh)}</b><small>${esc(type.hint)}</small></div>
      <div class="pp-side is-answer"><span class="pp-tag">答案</span><p lang="en">${highlight(item.answer, item.to)}</p></div>
    </div>
    <p class="pp-why">${esc(item.why)}</p>
    <div class="pp-translation">${language !== 'ja' ? `<p lang="zh-CN">${esc(item.zh)}</p>` : ''}${language !== 'zh' ? `<p lang="ja">${esc(item.ja)}</p>` : ''}</div>
    <div class="lesson-dock"><button type="button" class="lesson-primary" data-act="para-next">${last ? '看本轮结果' : '下一题'} ${icon('arrow', 18)}</button></div>
  </section>`;
}

const listening = s => s.paraphrase?.listen === true;
const listenSwitch = s => `<button type="button" class="pp-mode" data-act="para-listen" role="switch" aria-checked="${listening(s)}">
      <span class="pp-mode-text"><b>先听原文</b><small>原文先藏起来，只放录音；答完再显示文字</small></span><span class="pp-switch" aria-hidden="true"></span>
    </button>`;

function original(s, item, answered) {
  const speakButton = `<button type="button" class="pp-speak" data-act="para-speak" aria-label="朗读原文">${icon('sound', 18)}</button>`;
  if (answered || !listening(s) || peeked === item.id)
    return `<div class="lesson-panel pp-original">
      <div class="pp-original-head"><span class="pp-tag">原文</span>${speakButton}</div>
      <p lang="en">${answered ? highlight(item.original, item.from) : esc(item.original)}</p>
    </div>`;
  return `<div class="lesson-panel pp-original is-hidden">
      <div class="pp-original-head"><span class="pp-tag">原文</span><span class="muted">先听，答完再看文字</span></div>
      <button type="button" class="pp-listen-play" data-act="para-speak">${icon('play', 18)} 播放原文</button>
      <button type="button" class="pp-peek" data-act="para-peek">听不清？看文字</button>
    </div>`;
}

function question(s) {
  const r = s.paraphrase.run, item = byId.get(r.ids[r.index]), choice = r.selected, answered = choice !== null;
  const options = optionOrder(item);
  return `<section class="lesson-shell pp-session">${header(r)}
    <div class="lesson-meta lesson-section-meta"><span>${icon('swap', 17)} 找出意思相同的选项</span><span>${where[item.where]} · ${item.level} 级</span></div>
    ${original(s, item, answered)}
    <div class="lesson-panel lesson-question"><h2 lang="en">${esc(item.prompt)}</h2></div>
    <div class="lesson-choices" role="group" aria-label="答案选项">${options.map((option, i) => {
      const correct = answered && option === item.answer, wrong = answered && option === choice && !correct, trap = answered && option === item.trap;
      const status = correct ? '正确答案' : wrong ? '你的选择' : '';
      return `<button type="button" class="lesson-option ${correct ? 'is-correct' : wrong ? 'is-wrong' : ''}" data-act="para-answer" data-i="${i}" ${answered ? 'disabled' : ''} aria-label="${esc([letter(i), option, status, trap ? '原词陷阱' : ''].filter(Boolean).join(' '))}">
        <span class="lesson-letter">${letter(i)}</span><span lang="en">${esc(option)}${trap ? '<small class="pp-trap">原词陷阱</small>' : ''}</span>
        ${status ? '<span class="lesson-option-mark">' + icon(correct ? 'check' : 'close', 18) + '</span>' : ''}</button>`;
    }).join('')}</div>
    ${answered ? feedback(s, item, choice) : '<button type="button" class="secondary lesson-unknown" data-act="para-unknown">不知道</button>'}
  </section>`;
}

export function paraphraseView(s) {
  if (!bank) return '';
  const r = s.paraphrase?.run;
  if (!r) return intro(s);
  if (r.index >= r.ids.length) return summary(s);
  return question(s);
}

/** Returns true when it handled the action. */
export function paraphraseAction(a, el, {state, save, render, go, toast}) {
  const s = state();
  if (a === 'para-start') {
    if (!beginParaphrase(s, bank.items)) { toast('暂时没有可练的句子。'); return true; }
    if (save()) { render(); window.scrollTo(0, 0); }
    return true;
  }
  if (a === 'para-leave') { go('learn'); return true; }
  if (a === 'para-listen') {
    setParaphraseListen(s, !listening(s));
    if (save()) render();
    return true;
  }
  const r = s.paraphrase?.run, item = r && byId.get(r.ids[r.index]);
  if (!item) return false;
  if (a === 'para-speak') {
    const recorded = hasAudioPack('paraphrase');
    speak([{speaker: 'A', text: item.original, ...(recorded ? {key: item.id + '/original/0'} : {})}], s.settings, toast, {seed: item.id, ...(recorded ? {bank: 'paraphrase'} : {})});
    return true;
  }
  if (a === 'para-peek') { peeked = item.id; render(); return true; }
  if (a === 'para-answer' || a === 'para-unknown') {
    const choice = a === 'para-unknown' ? UNKNOWN : optionOrder(item)[Number(el.dataset.i)];
    if (!choice || !answerParaphrase(s, item, choice)) return true;
    if (save()) {
      render();
      document.querySelector('[data-paraphrase-feedback]')?.scrollIntoView({block: 'start', behavior: s.settings.motion === false ? 'auto' : 'smooth'});
    }
    return true;
  }
  if (a === 'para-next') {
    if (nextParaphrase(s) && save()) { render(); window.scrollTo(0, 0); }
    return true;
  }
  return false;
}

