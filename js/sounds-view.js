// 「音变」 page: hear a line at natural speed, pick the words in the gap, then compare
// the careful and natural recordings with the change drawn as a two-row sound map.
import {icon} from './icons.js';
import {UNKNOWN} from './answers.js';
import {speak} from './audio.js';
import {loadAudioIndex, hasAudioPack} from './recorded-audio.js';
import {validSoundsBank, optionOrder, gapped, soundsStats, beginSounds, reconcileSounds, answerSounds, nextSounds, ROUND} from './sounds.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
const letter = i => String.fromCharCode(65 + i);
// [x] in written/heard marks the letters that change.
const marks = text => esc(text).replace(/\[([^\[\]]*)\]/g, '<mark>$1</mark>');
const DEMO = 'snd-001';
let bank = null, byId = new Map(), types = new Map();

export async function loadSoundsBank() {
  if (bank) return bank;
  const response = await fetch('./data/sounds.json');
  if (!response.ok) throw Error('音变题库未能下载');
  const data = await response.json();
  if (!validSoundsBank(data)) throw Error('音变题库格式有误');
  // The drill is only useful with its own recordings; find out whether they are published.
  await loadAudioIndex().catch(() => {});
  bank = data; byId = new Map(data.items.map(i => [i.id, i])); types = new Map(data.types.map(t => [t.id, t]));
  return bank;
}

/** Called when the page opens: drop retired items, and let a finished round give way to a fresh start. */
export function prepareSounds(s) {
  reconcileSounds(s, bank.items);
  const r = s.sounds?.run;
  if (r && r.index >= r.ids.length) s.sounds.run = null;
}

export const activeSounds = s => {
  const r = s.sounds?.run;
  return Boolean(r && r.index < r.ids.length);
};

const recorded = () => hasAudioPack('sounds');

function play(s, item, take, toast) {
  // Device speech cannot make these changes, so this drill always asks for the recordings.
  speak([{speaker: 'A', text: item.text, key: `${item.id}/${take}`}], {...s.settings, audioMode: 'recorded'}, toast, {seed: item.id, bank: 'sounds'});
}

function soundMap(item, {demo = false} = {}) {
  const type = types.get(item.type);
  return `<div class="snd-map${demo ? ' snd-demo' : ''}">
    <div class="snd-row"><span class="pp-tag">写出来</span><p lang="en">${marks(item.written)}</p></div>
    <div class="snd-change">${icon('arrow', 16)}<b>${esc(type.zh)}</b><small>${esc(type.hint)}</small></div>
    <div class="snd-row is-heard"><span class="pp-tag">听起来</span><p lang="en">${marks(item.heard)}</p><small class="snd-ipa">/${esc(item.ipa)}/</small></div>
  </div>`;
}

function takes(item, act = 'snd-take') {
  return `<div class="snd-takes" role="group" aria-label="对照录音">
    <button type="button" class="snd-take" data-act="${act}" data-take="careful">${icon('sound', 18)}<span><b>慢速原形</b><small>一个词一个词</small></span></button>
    <button type="button" class="snd-take is-natural" data-act="${act}" data-take="natural">${icon('sound', 18)}<span><b>自然语速</b><small>连起来说</small></span></button>
  </div>`;
}

function header(r) {
  const done = r.index + Number(r.selected !== null);
  return `<header class="lesson-header">
    <button type="button" class="lesson-back" data-act="snd-leave" aria-label="保存进度并离开">${icon('back', 22)}</button>
    <div><h1>音变</h1><div class="lesson-track" role="progressbar" aria-label="本轮进度" aria-valuenow="${done}" aria-valuemin="0" aria-valuemax="${r.ids.length}"><span style="width:${100 * done / r.ids.length}%"></span></div></div>
    <span class="lesson-counter">${Math.min(r.index + 1, r.ids.length)} / ${r.ids.length}</span>
    <button type="button" class="lesson-settings" data-act="settings" aria-label="设置">${icon('settings', 20)}</button>
  </header>`;
}

function intro(s) {
  const stats = soundsStats(s, bank.items), ready = recorded(), demo = byId.get(DEMO);
  return `<section class="lesson-shell snd-intro">
    <div class="page-title"><h1>音变</h1><p class="muted">单词都认识，连起来却听不出来？自然语速里，词和词会连读、吞音、变音。先听自然语速，选出空白处说的词，再对照慢速原形。</p></div>
    ${ready ? '' : '<p class="lesson-panel snd-pending" role="status">音变练习要用专门录制的自然语速录音，录音还在准备中。录好后这里就能开始。</p>'}
    <button type="button" class="lesson-primary" data-act="snd-start" ${ready ? '' : 'disabled'}>开始一轮（${Math.min(ROUND, bank.items.length)} 题，约 3 分钟）</button>
    ${s.settings.audioMode === 'system' ? '<p class="muted snd-note">设备语音读不出这些变化，这个练习总是播放 Kokoro 录音。</p>' : ''}
    <p class="muted pp-progress">已练 ${stats.practiced} / ${stats.total} 句 · 上次听出 ${stats.heard} 句</p>
    ${demo ? `<h2 class="pp-subhead">一个例子</h2>
    <div class="lesson-panel snd-example"><p lang="en" class="snd-line">${esc(demo.text)}</p>${soundMap(demo, {demo: true})}${ready ? takes(demo, 'snd-demo') : ''}</div>` : ''}
    <h2 class="pp-subhead">五种常见音变</h2>
    <ul class="pp-kinds">${bank.types.map(t => `<li><b>${esc(t.zh)}</b><small>${esc(t.hint)}</small></li>`).join('')}</ul>
  </section>`;
}

function summary(s) {
  const r = s.sounds.run, done = s.sounds.items;
  return `<section class="lesson-shell snd-summary">
    <h1>本轮完成</h1>
    <div class="lesson-results"><div><strong>${r.right}<small> / ${r.ids.length}</small></strong><span>听出音变</span></div><div><strong>+${r.gain}</strong><span>获得经验</span></div></div>
    <section class="lesson-panel pp-recap"><h2>这一轮的音变</h2><ul>${r.ids.map(id => {
      const item = byId.get(id), ok = done[id]?.ok;
      return `<li class="${ok ? 'is-right' : 'is-miss'}"><span class="pp-recap-mark">${icon(ok ? 'check' : 'close', 16)}</span><span><span lang="en">${esc(item.focus)}</span> → <span lang="en">${marks(item.heard)}</span><small>${esc(types.get(item.type).zh)}</small></span></li>`;
    }).join('')}</ul></section>
    <button type="button" class="lesson-primary" data-act="snd-start">再来一轮</button>
    <button type="button" class="secondary pp-back" data-act="nav" data-page="learn">回到练习</button>
  </section>`;
}

function feedback(s, item, choice) {
  const ok = choice === item.focus, last = s.sounds.run.index === s.sounds.run.ids.length - 1;
  const language = s.settings.translationLanguage || 'both';
  return `<section class="lesson-feedback ${ok ? 'is-right' : 'is-miss'}" data-sounds-feedback="${esc(item.id)}">
    <h2>${icon(ok ? 'check' : 'close', 20)} ${ok ? '听出来了' : choice === UNKNOWN ? '没关系，对照着听一遍' : '再对照听一遍'}</h2>
    ${soundMap(item)}
    ${takes(item)}
    <p class="pp-why">${esc(item.why)}</p>
    <div class="pp-translation">${language !== 'ja' ? `<p lang="zh-CN">${esc(item.zh)}</p>` : ''}${language !== 'zh' ? `<p lang="ja">${esc(item.ja)}</p>` : ''}</div>
    <div class="lesson-dock"><button type="button" class="lesson-primary" data-act="snd-next">${last ? '看本轮结果' : '下一题'} ${icon('arrow', 18)}</button></div>
  </section>`;
}

function question(s) {
  const r = s.sounds.run, item = byId.get(r.ids[r.index]), choice = r.selected, answered = choice !== null;
  const options = optionOrder(item), gap = gapped(item);
  return `<section class="lesson-shell snd-session">${header(r)}
    <div class="lesson-meta lesson-section-meta"><span>${icon('headphones', 17)} 听自然语速，选出空白处的词</span><span>${item.level} 级</span></div>
    <div class="lesson-panel snd-listen">
      <button type="button" class="snd-play" data-act="snd-play">${icon('play', 18)} 播放</button>
      <p lang="en" class="snd-line">${esc(gap.before)}${answered ? `<mark>${esc(item.focus)}</mark>` : '<span class="snd-gap" role="img" aria-label="空白"></span>'}${esc(gap.after)}</p>
    </div>
    <div class="lesson-choices" role="group" aria-label="答案选项">${options.map((option, i) => {
      const correct = answered && option === item.focus, wrong = answered && option === choice && !correct;
      const status = correct ? '正确答案' : wrong ? '你的选择' : '';
      return `<button type="button" class="lesson-option ${correct ? 'is-correct' : wrong ? 'is-wrong' : ''}" data-act="snd-answer" data-i="${i}" ${answered ? 'disabled' : ''} aria-label="${esc([letter(i), option, status].filter(Boolean).join(' '))}">
        <span class="lesson-letter">${letter(i)}</span><span lang="en">${esc(option)}</span>
        ${status ? '<span class="lesson-option-mark">' + icon(correct ? 'check' : 'close', 18) + '</span>' : ''}</button>`;
    }).join('')}</div>
    ${answered ? feedback(s, item, choice) : '<button type="button" class="secondary lesson-unknown" data-act="snd-unknown">不知道</button>'}
  </section>`;
}

export function soundsView(s) {
  if (!bank) return '';
  const r = s.sounds?.run;
  if (!r) return intro(s);
  if (r.index >= r.ids.length) return summary(s);
  return question(s);
}

/** Returns true when it handled the action. */
export function soundsAction(a, el, {state, save, render, go, toast}) {
  const s = state();
  if (a === 'snd-start') {
    if (!recorded()) { toast('音变录音还在准备中。'); return true; }
    if (!beginSounds(s, bank.items)) { toast('暂时没有可练的句子。'); return true; }
    if (save()) { render(); window.scrollTo(0, 0); }
    return true;
  }
  if (a === 'snd-leave') { go('learn'); return true; }
  if (a === 'snd-demo') { const demo = byId.get(DEMO); if (demo) play(s, demo, el.dataset.take === 'careful' ? 'careful' : 'natural', toast); return true; }
  const r = s.sounds?.run, item = r && byId.get(r.ids[r.index]);
  if (!item) return false;
  if (a === 'snd-play') { play(s, item, 'natural', toast); return true; }
  if (a === 'snd-take') { play(s, item, el.dataset.take === 'careful' ? 'careful' : 'natural', toast); return true; }
  if (a === 'snd-answer' || a === 'snd-unknown') {
    const choice = a === 'snd-unknown' ? UNKNOWN : optionOrder(item)[Number(el.dataset.i)];
    if (!choice || !answerSounds(s, item, choice)) return true;
    if (save()) {
      render();
      document.querySelector('[data-sounds-feedback]')?.scrollIntoView({block: 'start', behavior: s.settings.motion === false ? 'auto' : 'smooth'});
    }
    return true;
  }
  if (a === 'snd-next') {
    if (nextSounds(s) && save()) { render(); window.scrollTo(0, 0); }
    return true;
  }
  return false;
}
