import {collectExpression,removeExpression,beginExpressions,rateExpression} from './expressions.js';
import {playReadAloud,stopReadAloud} from './read-aloud.js';
import {syncPersonalVocab,collectPersonalWord,beginPersonalVocab,flipPersonalWord,ratePersonalWord,removePersonalWord,personalVocabView,appendPersonalVocab} from './personal-vocab.js';
import {speakJapanese,japaneseVoices} from './japanese-audio.js';
import {watchShellUpdates} from './shell-update.js';
import {loadMethods,newMethod,methodIndex,methodById,methodCard,methodExample,methodBank} from './methods.js';
import {predictionView,predictAnswer,predictionSummary,snapshotOnVisit} from './prediction.js';
import {startDiagnosis,skipDiagnosis,answerDiagnosis} from './diagnosis.js';
import {diagnosisHome,diagnosisView,diagnosisHistory,unknownDiagnosisView} from './diagnosis-ui.js';
import {replayView,playLine,stopReplay,stopClosedReplay} from './replay.js';
import {reviewTools,reviewAnswer,answerText,claudeText,wordIssueText,issueForm,issueSettings,issuesText,reasons,copyText} from './question-tools.js';
import {screenController,screenView} from './screen-view.js';
import {UNKNOWN} from './answers.js';
import {recordStudy,reportView} from './report.js';
import {examController} from './exam-controller.js';
import {examView,examLobby,examPreparationView} from './exam-ui.js';
import { practiceView } from './practice.js';
import { libraryView,wordDetailView } from './library.js';
import {confusableData,comparisonsForAnswer,mayHaveWordComparison,mayHaveAnswerComparison} from './confusables.js';
import { learnView, configureView } from './training.js';
import { icon } from './icons.js';
import { creature, landscape } from './art.js';
import { tileArt } from './tiles.js';
import {
  KEY,
  fresh,
  decode,
  levelOf,
  titleOf,
  skills,
  labels,
  forms,
  thresholds,
  reward,
} from './state.js';
import { bank, catalog, loadBank, select, question, formats, vocabularyFormats, ensureVocabLanguage, ensureVocabMeanings, japaneseMeaning } from './bank.js';
import { hush, speak, tone, voices, quality, voiceKey } from './audio.js';
import {unlockRecordedAudio} from './recorded-audio.js';
const openedUnder=navigator.serviceWorker?.controller;
let predictionRange='30',predictionSeries='total';
let personalPractice=false,personalFilter='',personalLimit=50,personalComposing=false;
const $ = (s) => document.querySelector(s),
  root = $('#app'),
  dialog = $('#modal');
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const icons = { vocab: 'cards', grammar: 'grammar', listening: 'headphones', reading: 'reading' };
const navs = [
  ['home', 'island', '小岛'],
  ['learn', 'compass', '练习'],
  ['library', 'cards', '图鉴'],
  ['report','chart','报告'],
];
const names = {
  confusable:'易混词对决',
  vocab: '单词采集',
  part2: '听音寻迹',
  part1: '看图听句',
  grammar: '语法工坊',
  dialogue: '情景听力',
  dictation: '听写手记',
  reading: '阅读探访',
  errors: '错题复习',
};
const taskInfo = {
  vocab: ['单词', '收集商务词卡', 'vocab'],
  part2: ['听力', '捕捉问句线索', 'part2'],
  grammar: ['语法', '破解句子结构', 'grammar'],
  reading: ['阅读', '探索文中的线索', 'reading'],
};
let lastRaw = null, restorationPending=false, offlineRegistration;
let answerClock = null;
let s = fresh(),
  page = 'home',
  tab = 'words',
  themeFilter = '',
  tasks = [],
  clockStart = 0,
  tick = 0,
  toastTimer = 0,
  returnBonus = false,
  storageBroken = false,
  offlineReady = false;
const exam = examController({
  state:()=>s, page:()=>page, show:go, redraw:render, save, notify:toast,
  onGrade:(ref,data,ok,at)=>{
    recordStudy(s,ref,data,ok,at);
    predictAnswer(s,ref,data,ok,Date.now(),{sourceType:'exam',previouslySeen:Math.max(0,(s.seen[ref.id]||0)-1)});
  },
  confirm:(title,detail,action,label)=>modal(`<h2>${esc(title)}</h2><p>${esc(detail)}</p>${act(action,esc(label),'primary')}`)
});
const screening=screenController({state:()=>s,go,render,save,toast,study:()=>start('vocab','screen-queue')});
root.addEventListener('pointerdown',screening.pointerDown);
root.addEventListener('pointerup',screening.pointerUp);
root.addEventListener('pointercancel',screening.cancel);
function toast(t) {
  const el = dialog.open ? dialog.querySelector('.dialog-notice') || $('#toast') : $('#toast');
  el.textContent = t;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
}
function save() {
  if (storageBroken) return false;
  try {
    syncPersonalVocab(s);
    const current = localStorage.getItem(KEY);
    if(current!==lastRaw && visitOnlyUpdate(lastRaw,current)){
      s.lastVisit=Math.max(s.lastVisit,JSON.parse(current).lastVisit);
      lastRaw=current;
    }
    if (current !== lastRaw && current) {
      const newer = decode(current, allBanks.every(k=>bank[k])&&(!backupHasConfusable(current)||bank.confusables)?catalog:undefined);
      exam.stop();
      s = newer;
      lastRaw = current;
      clockStart = 0;answerClock=null;
      if (dialog.open) close();
      page = 'home';
      render();
      toast('已同步另一个窗口的进度，请从小岛继续。');
      return false;
    }
    const next = JSON.stringify(s);
    localStorage.setItem(KEY, next);
    lastRaw = next;
    return true;
  } catch {
    toast('当前浏览器未能保存进度，请在设置中导出备份。');
    return false;
  }
}
function applyPrefs() {
  document.documentElement.dataset.theme = s.settings.theme;
  document.documentElement.dataset.motion = s.settings.motion ? 'on' : 'off';
  const focused = (page === 'practice' && Boolean(s.session)) || page === 'screen' || (page === 'paraphrase' && Boolean(paraphraseUI?.activeParaphrase(s))) || (page === 'sounds' && Boolean(soundsUI?.activeSounds(s))) || (page === 'exam' && Boolean(s.exam)) || (page === 'diagnosis' && Boolean(s.diagnosis?.active));
  document.documentElement.toggleAttribute('data-focus', focused);
}
function act(id, txt, cls = '', attrs = '') {
  return `<button type="button" class="${cls}" data-act="${id}" ${attrs}>${txt}</button>`;
}
function sectionTitle(ico, name, extra = '') {
  return `<div class="section-head"><h2>${icon(ico, 22)}${name}</h2>${extra}</div>`;
}
function frame() {
  $('#top').innerHTML =
    `<div class="top-inner"><button data-act="nav" data-page="home" class="brand"><img src="./assets/mark.svg" alt="" width="42" height="42"><span>芽语岛<small>TOEIC ISLAND</small></span></button><nav class="desk-nav" aria-label="主导航">${navItems()}</nav><button class="gear" data-act="settings" aria-label="设置">${icon('settings', 21)}</button></div>`;
  $('#mobile-nav').innerHTML = navItems();
}
function navItems() {
  return navs
    .map(([p, i, n]) =>
      act(
        'nav',
        icon(i) + '<span>' + n + '</span>',
        (['practice','expressions','personal'].includes(page) ? 'learn' : page) === p ? 'active' : '',
        `data-page="${p}"`,
      ),
    )
    .join('');
}
function go(p) {
  pauseClock();
  hush();
  if(page==='exam'&&p!=='exam')exam.suspend();
  if(page==='examPrepare'&&p!=='examPrepare')exam.cancelPreparation();
  if(dialog.open)close();
  page = p;
  if(p==='learn' && !bank.vocab)loadBank(['vocab']).catch(()=>{});
  render();
  window.scrollTo(0, 0);
}
function meter(val, max, cl = '') {
  return `<span class="meter ${cl}"><i style="width:${Math.max(0, Math.min(100, (100 * val) / max))}%"></i></span>`;
}
const quickRoutes = [
  ['vocab', 'vocab', 'cards', '单词', '到期词优先'],
  ['part2', 'listening', 'headphones', 'Part 2 问答', '听清首词与回应'],
  ['grammar', 'grammar', 'grammar', 'Part 5 语法', '图解 + 句子填空'],
  ['reading', 'reading', 'reading', 'Part 6·7 阅读', '短文与长文'],
];
function todayKey(date = new Date()) {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}
function dueWordCount(now = Date.now()) {
  return Object.values(s.words || {}).filter((w) => w.tries > 0 && w.due <= now).length;
}
function heroAction() {
  const run = s.session;
  if (run && run.index < run.items.length)
    return `<button type="button" class="hero-go" data-act="resume"><span><b>继续上次练习</b><small>${esc(run.title)} · 第 ${Math.min(run.index + 1, run.items.length)} / ${run.items.length} 题</small></span><i class="go-ring">${icon('play', 18)}</i></button>`;
  const due = dueWordCount();
  return `<button type="button" class="hero-go" data-act="start" data-mode="vocab"><span><b>${due ? '复习到期单词' : '开始练单词'}</b><small>${due ? due + ' 个词到了复习时间 · 约 3 分钟' : '一轮 10 题 · 约 3 分钟'}</small></span><i class="go-ring">${icon('play', 18)}</i></button>`;
}
function home() {
  const prediction = predictionSummary(s),
    lv = levelOf(s.xp),
    answered = s.report?.days?.[todayKey()] || 0,
    due = dueWordCount();
  return `<div class="home">
 <section class="habitat">${landscape(s.stage, s.branch)}<div class="hab-text"><h2>${forms[s.stage]}</h2><p>第 ${s.stage + 1} 形态<b>·</b>${s.stage ? labels[s.branch] + '特化' : '初生之芽'}</p></div><div class="hab-bottom"><div class="level"><b>Lv.${lv}</b><span>${titleOf(s.xp)}</span></div>${meter(s.xp % 100, 100)}<div class="xp"><span>成长经验</span><b>${s.xp % 100} / 100</b></div></div>${act('evolution', icon('route', 14) + '<span>进化路线</span>', 'route')}${heroAction()}</section>
 <section class="today" aria-label="今天">
  <button type="button" data-act="start" data-mode="vocab"><strong>${due}</strong><span>待复习单词</span></button>
  <div><strong>${answered}</strong><span>今天答题</span></div>
  <button type="button" data-act="nav" data-page="report">${prediction.L.evidence + prediction.R.evidence >= 3 ? `<strong>${prediction.low}<small>–${prediction.high}</small></strong><span>预估分数</span>` : '<strong>—</strong><span>答几题后估分</span>'}</button>
 </section>
 ${diagnosisHome(s)}
 <section class="home-wide"><div class="section-head"><h2>快速开始</h2>${act('nav', '全部练习', 'plain', 'data-page="learn"')}</div>
 <div class="quick">${quickRoutes.map(([mode, hue, ico, name, note]) => `<button type="button" class="quick-tile ${hue}" data-act="start" data-mode="${mode}"><span class="q-ico">${icon(ico, 20)}</span><b>${name}</b><small>${note}</small></button>`).join('')}</div></section>
 <section class="stats panel"><div class="stats-head"><h2>能力</h2>${act('evolution', icon('chev', 16), 'soft-round', 'aria-label="查看能力与进化条件"')}</div><div class="skills">${skills.map((k) => `<div class="skill ${k}"><i>${icon(icons[k], 16)}</i><label>${labels[k]}</label><b>${s.stats[k]}</b>${meter(s.stats[k], thresholds[Math.min(5, s.stage + 1)])}</div>`).join('')}</div></section>
</div>`;
}
let translationModule, translationRuntime, translationRetry=0;
let optionModule;
const optionPanels=new WeakMap();
// Word records that a collect tap created on this visit. Tapping again right away
// is an undo, so such an untouched record goes too; otherwise progress stays.
const freshlyCollected=new Set();
function uncollectPersonalWord(key){
  const wordId=s.personalVocab?.items.find(item=>item.key===key)?.wordId;
  if(!removePersonalWord(s,key))return false;
  const word=wordId&&s.words?.[wordId];
  if(word&&freshlyCollected.has(wordId)&&!word.tries&&!word.right&&!(word.fsrs?.reps>0))delete s.words[wordId];
  if(wordId)freshlyCollected.delete(wordId);
  return true;
}
function optionUI(){
  if(!document.querySelector('link[data-option-style]')){const link=document.createElement('link');link.rel='stylesheet';link.href='./option-details.css';link.dataset.optionStyle='';link.onerror=()=>link.remove();document.head.append(link);}
  return optionModule??=import('./option-details.js').catch(error=>{optionModule=null;throw error;});
}
let artModule;
function hydrateVocabArt(scope) {
  if(!scope.querySelector('[data-vocab-art]'))return;
  if(s.settings.vocabPictures===false){scope.querySelectorAll('[data-vocab-art]').forEach(slot=>slot.replaceChildren());return;}
  (artModule??=import('./vocab-art.js').catch(error=>{artModule=null;throw error;}))
    .then(ui=>{if(scope.isConnected)ui.mountArt(scope,s.settings);}).catch(()=>{});
}
function hydrateOptions(scope){
  hydrateVocabArt(scope);
  for(const panel of scope.querySelectorAll('[data-options-id]')){
    if((panel.closest('details:not([open])')&&!panel.hasAttribute('data-options-eager'))||optionPanels.has(panel))continue;
    const context=reviewedAnswer(panel.dataset.optionsId,(ref,q,selected)=>({ref,q,selected}));
    if(!context?.q.options?.length){panel.hidden=true;continue;}
    optionPanels.set(panel,{pending:true});
    optionUI().then(async ui=>{
      const details=await ui.loadOptionDetails(context.ref,context.q,{vocab:bank.vocab});
      if(!panel.isConnected||!reviewedAnswer(panel.dataset.optionsId,()=>true))return;
      optionPanels.set(panel,{ui,details});panel.innerHTML=ui.renderOptionDetails(details,s,{selected:context.selected,open:s.settings.answerDetail==='full'});hydrateVocabArt(panel);
      const host=document.createElement('div');host.dataset.answerComparison=context.ref.id;(panel.closest('.lesson-feedback')?.querySelector('[data-compare-host]')||panel).append(host);
      comparisonPanels.set(host,{context,details});hydrateAnswerComparison(host);
    }).catch(error=>{
      if(!panel.isConnected)return;optionPanels.delete(panel);
      panel.innerHTML=`<p class="fine muted">${esc(error.message||'选项释义暂时无法载入。')}</p>${act('option-retry','重试选项释义','secondary')}`;
    });
  }
}
let morphologyModule, morphologyFilter='all', wordIssue=null;
function morphologyUI(){
  if(!document.querySelector('link[data-morpheme-style]')){const link=document.createElement('link');link.rel='stylesheet';link.href='./morphemes.css';link.dataset.morphemeStyle='';link.onerror=()=>link.remove();document.head.append(link);}
  return morphologyModule??=import('./morphemes.js').catch(error=>{morphologyModule=null;throw error;});
}
function allowedWordStudy(node){return Boolean((page==='library'&&node.closest('.lib-card'))||(dialog.open&&node.closest('[data-option-word-study]')));}
function morphologyAllowed(el){
  if(page==='exam'&&s.exam?.phase!=='done')return false;
  const answer=el.closest('[data-answer-details-id]');if(answer)return Boolean(reviewedAnswer(answer.dataset.answerDetailsId));
  const word=el.closest('[data-word-details-id]');if(word)return allowedWordStudy(word);
  return Boolean(page==='library'&&el.closest('[data-morpheme-index]')||dialog.open&&el.closest('[data-morpheme-family]'));
}
function hydrateWordEnrichment(scope){
  if(!scope.querySelector('[data-word-details-id],[data-answer-details-id],[data-morpheme-index]'))return;
  morphologyUI().then(ui=>ui.mountWordEnrichment(scope,{vocab:bank.vocab||[],state:s,filter:morphologyFilter,jaMeaning:japaneseMeaning,allowedStudy:allowedWordStudy,resolveAnswer:id=>reviewedAnswer(id,(ref,q,selected,correct)=>({ref,q,selected,correct}))})).catch(error=>{
    if(!scope.isConnected)return;
    for(const node of scope.querySelectorAll('[data-word-details-id],[data-answer-details-id],[data-morpheme-index]'))if(!node.closest('details:not([open])'))node.innerHTML='<p class="fine muted">'+esc(error.message)+'</p><button type="button" class="secondary" data-act="morpheme-retry">重试词根内容</button>';
  });
}
let comparisonModule;
const comparisonPanels=new WeakMap();
function confusableUI(){
  if(!document.querySelector('link[data-confusable-style]')){const link=document.createElement('link');link.rel='stylesheet';link.href='./confusables.css';link.dataset.confusableStyle='';link.onerror=()=>link.remove();document.head.append(link);}
  return comparisonModule??=import('./confusable-ui.js').catch(error=>{comparisonModule=null;throw error;});
}
async function hydrateAnswerComparison(host){
  const state=comparisonPanels.get(host);if(!state||state.pending)return;
  const {context,details}=state,allowed=()=>host.isConnected&&reviewedAnswer(context.ref.id,()=>true);
  if(!allowed())return;state.pending=true;
  try{
    await loadBank(['confusable-candidates']);if(!allowed())return;
    if(!mayHaveAnswerComparison(context.ref,context.q,context.selected,details)){host.remove();return;}
    await loadBank(['confusables']);if(!allowed())return;
    const items=comparisonsForAnswer(context.ref,context.q,context.selected,details);
    const trap=confusableData().part2Traps.find(t=>t.id===context.ref.id);
    if(!items.length&&!trap){host.remove();return;}
    const ui=await confusableUI();if(!allowed())return;
    // Revealing the comparison row moves everything below it; wait for a held finger to lift.
    await waitForHumorPointer(host);if(!allowed())return;
    if(trap){
      const index=details.options.findIndex(option=>!option.correct && option.text===trap.option);
      const label=(host.closest('.lesson-feedback')||host.parentElement).querySelector(`.option-detail[data-option-index="${index}"] .option-result`);
      if(label)label.textContent='音近陷阱';
    }
    host.innerHTML=items.map(item=>ui.comparisonCard(item,{id:context.ref.id})).join('')+ui.standaloneTrap(context.ref.id,context.selected);
    const fold=host.closest('[data-fold="compare"]');
    if(fold){
      const words=items.map(item=>item.group.members.map(id=>confusableData().words[id]?.word).filter(Boolean).join(' / '));
      const duel=context.ref.mode==='confusable'||String(context.ref.id).startsWith('cf-');
      const mixed=duel||items.some(item=>item.target&&item.chosen&&item.target.id!==item.chosen.id)||Boolean(trap&&context.selected===trap.option);
      const note=fold.querySelector('summary small')||fold.querySelector('summary').appendChild(document.createElement('small'));
      note.textContent=words.length?words.join('；'):'音近陷阱';if(words.length)note.lang='en';else note.removeAttribute('lang');
      fold.hidden=false;if(mixed)fold.open=true;
    }
  }catch{
    // Optional comparisons cannot replace usable option definitions or collection controls.
    if(allowed())await waitForHumorPointer(host);
    if(allowed()){host.innerHTML='<p class="fine muted">易混词对比暂时无法载入，选项释义仍可使用。</p><button class="secondary" data-act="confusable-answer-retry">重试易混词对比</button>';const fold=host.closest('[data-fold="compare"]');if(fold){fold.hidden=false;fold.open=true;}}
  }finally{state.pending=false;}
}
function hydrateComparisons(scope){
  for(const host of scope.querySelectorAll('[data-confusable-word-host]')){
    if(host.closest('details:not([open])')||host.dataset.loaded)continue;
    host.dataset.loaded='pending';
    (async()=>{
      await loadBank(['confusable-candidates']);if(!host.isConnected)return;
      if(!mayHaveWordComparison(host.dataset.confusableWordHost)){host.dataset.loaded='yes';return;}
      await loadBank(['confusables']);if(!host.isConnected)return;
      const ui=await confusableUI();if(!host.isConnected)return;
      host.innerHTML=ui.wordComparisons(host.dataset.confusableWordHost);host.dataset.loaded='yes';
    })().catch(()=>{delete host.dataset.loaded;if(host.isConnected)host.innerHTML='<button class="secondary" data-act="confusable-retry">重新加载易混词对比</button>';});
  }
}
let audioSettingsModule;
function hydrateAudioSettings(){
  const host=document.querySelector('#audio-settings-host');if(!host)return;
  (audioSettingsModule??=import('./audio-settings.js').catch(error=>{audioSettingsModule=null;throw error;})).then(ui=>{
    if(!host.isConnected)return;host.innerHTML=ui.audioSettingsView();ui.mountAudioSettings();
  }).catch(()=>{if(host.isConnected)host.textContent='音频下载界面尚未缓存，请联网后重新打开设置。';});
}
function prepareVisibleAudio(){
  if(s.settings.audioMode==='system')return;
  const ref=page==='practice'?s.session?.items[s.session.index]:page==='diagnosis'?s.diagnosis?.active?.current:null;
  const name=ref?({dialogue:'listening',dictation:'listening',confusable:'vocab'})[ref.mode]||ref.mode:page==='library'?'vocab':page==='methods'?'methods':null;
  if(name)import('./recorded-audio.js').then(ui=>ui.prepareRecordedAudio({banks:[name]})).catch(()=>{});
}
function translationUI() {
  if (!document.querySelector('link[data-translation-style]')) {
    const link=document.createElement('link');link.rel='stylesheet';link.href='./translation.css';link.dataset.translationStyle='';link.onerror=()=>link.remove();document.head.append(link);
  }
  return translationModule ??= import('./translation-ui.js'+(translationRetry?'?retry='+translationRetry:'')).then(ui=>translationRuntime=ui).catch(error=>{translationModule=null;translationRetry++;throw error;});
}
let termsModule, termsRetry=0;
function hydrateTerms(scope) {
  if(!scope.querySelector('[data-ja-term]'))return;
  termsModule ??= import('./japanese-terms.js'+(termsRetry?'?retry='+termsRetry:'')).catch(error=>{termsModule=null;termsRetry++;throw error;});
  termsModule.then(module=>module.mountTerms(scope)).catch(()=>toast('日语术语尚未下载，联网后重新打开即可。'));
}
function hydrateTranslations(scope) {
  for(const panel of scope.querySelectorAll('[data-translation-id]')){
    const entry=catalog.get(panel.dataset.translationId),run=s.session;
    const pendingPassage=page==='practice'&&run?.selected!=null&&entry?.ref.mode==='reading'&&entry.data.set.part===6&&run.items.slice(run.index+1).some(ref=>catalog.get(ref.id)?.data.set?.id===entry.data.set.id);
    panel.toggleAttribute('data-defer-passage',Boolean(pendingPassage));
  }
  if(scope.querySelector('.translations,[data-replay-id]')) translationUI().then(ui=>{
    if(scope.isConnected)ui.mountTranslations(scope,s.settings,toast,s.expressions?.items);
  }).catch(()=>toast('翻译界面暂时未能打开，请重试。'));
}
let pendingWord=null;
function wordLanguagePending() {
  const ref=s.session?.items[s.session.index];
  if(page!=='practice'||ref?.mode!=='vocab'||!['meaning-ja','english-ja'].includes(ref.format))return false;
  try{japaneseMeaning(ref.id);return false;}catch(error){if(error.code!=='VOCAB_JA_NOT_READY')throw error;}
  root.innerHTML='<section class="lesson-shell"><p role="status">正在载入日语词义…</p><button class="secondary" data-act="home">保存离开</button></section>';
  root.setAttribute('aria-busy','true');
  const key=ref.id+':'+ref.format;
  if(pendingWord!==key){
    pendingWord=key;
    ensureVocabLanguage(ref).then(()=>{
      if(pendingWord!==key)return;
      pendingWord=null;
      if(page==='practice')render();
    }).catch(error=>{
      if(pendingWord!==key)return;
      pendingWord=null;
      if(page==='practice'){
        root.setAttribute('aria-busy','false');
        root.innerHTML='<section class="lesson-shell"><p>'+esc(error.message)+'</p><p>练习进度已保留。</p><button class="primary" data-act="resume">重新载入</button> <button class="secondary" data-act="home">回到小岛</button></section>';
      }
    });
  }
  return true;
}
let humorModule;
// Track presses before the lazy humor module arrives; only its own card waits.
// The whole answer area counts: late humor shifts every fold and example below the word card.
const humorCardSelector='.lesson-feedback,.lib-card-body,[data-screen-feedback]';
const humorPresses=new Map(),humorWaiters=new Set();
function settleHumorPresses(){
  for(const [id,press] of humorPresses)if(!press.control.isConnected||!press.card.contains(press.control))humorPresses.delete(id);
  for(const waiter of humorWaiters)if(![...humorPresses.values()].some(press=>press.card===waiter.card)){
    humorWaiters.delete(waiter);waiter.resolve();
  }
  if(!humorPresses.size)humorPressObserver.disconnect();
}
const humorPressObserver=new MutationObserver(settleHumorPresses);
document.addEventListener('pointerdown',event=>{
  const control=event.target.closest?.('button,summary,a,input,select,textarea,[role="button"]');
  const card=control?.closest(humorCardSelector);
  if(!card?.querySelector('[data-humor-id],[data-compare-host]')||control.disabled)return;
  humorPresses.set(event.pointerId,{card,control});
  humorPressObserver.observe(document.body,{childList:true,subtree:true});
},true);
function releaseHumorPress(event){
  const press=humorPresses.get(event.pointerId);if(!press)return;
  // Keep the target still through the native click dispatched after pointerup.
  setTimeout(()=>{if(humorPresses.get(event.pointerId)===press)humorPresses.delete(event.pointerId);settleHumorPresses();},0);
}
for(const type of ['pointerup','pointercancel'])document.addEventListener(type,releaseHumorPress,true);
for(const type of ['blur','pagehide'])window.addEventListener(type,()=>{humorPresses.clear();settleHumorPresses();});
function waitForHumorPointer(host){
  const card=host.closest(humorCardSelector);
  if(![...humorPresses.values()].some(press=>press.card===card))return Promise.resolve();
  return new Promise(resolve=>humorWaiters.add({card,resolve}));
}
function humorUI() {
  return humorModule ??= import('./vocab-humor.js').catch(error=>{humorModule=null;throw error;});
}
function humorAllowed(host) {
  return host?.isConnected && !host.closest('details:not([open]),[hidden]') &&
    ((page==='library'&&host.closest('.lib-card'))||(dialog.open&&host.closest('[data-option-word-study]'))||
    reviewedAnswer(host.dataset.humorId,()=>true));
}
function hydrateHumor(scope) {
  const hosts=[...scope.querySelectorAll('[data-humor-id]')].filter(host=>!host.dataset.loaded&&humorAllowed(host));
  if(!hosts.length)return;
  humorUI().then(ui=>Promise.all(hosts.filter(humorAllowed).map(host=>ui.mountHumor(host,s,()=>waitForHumorPointer(host))))).catch(async()=>{
    for(const host of hosts.filter(humorAllowed)){
      await waitForHumorPointer(host);
      if(humorAllowed(host))host.innerHTML='<button class="secondary" data-act="humor-retry">重新载入职场趣句</button>';
    }
  });
}
function hydrateWordMeanings(scope) {
  hydrateHumor(scope);
  const nodes=[...scope.querySelectorAll('[data-vocab-ja]')];if(!nodes.length)return;
  const fill=()=>{for(const node of nodes)if(node.isConnected)node.textContent=japaneseMeaning(node.dataset.vocabJa);};
  try{fill();}catch{
    ensureVocabMeanings().then(fill).catch(()=>{
      for(const node of nodes)if(node.isConnected)node.innerHTML='<button class="secondary" data-act="load-word-meanings">日语释义未下载 · 点击重试</button>';
    });
  }
}
let paraphraseUI;
async function openParaphrase() {
  try{
    paraphraseUI ??= await import('./paraphrase-view.js');
    await paraphraseUI.loadParaphraseBank();
  }catch{paraphraseUI=undefined;toast('换个说法暂时未能打开，联网后请重试。');return;}
  paraphraseUI.prepareParaphrase(s);save();go('paraphrase');
}
let soundsUI;
async function openSounds() {
  try{
    soundsUI ??= await import('./sounds-view.js');
    await soundsUI.loadSoundsBank();
  }catch{soundsUI=undefined;toast('音变练习暂时未能打开，联网后请重试。');return;}
  soundsUI.prepareSounds(s);save();go('sounds');
}
let expressionUI, expressionPractice=false;
async function openExpressions(practice=false) {
  try{
    expressionUI ??= await import('./expression-ui.js');
    await translationUI();
    expressionPractice=practice;go('expressions');
  }catch{toast('表达本暂时未能打开，联网后请重试。');}
}
function translationAllowed(panel) {
  if(!panel?.isConnected || (page==='exam' && s.exam?.phase!=='done'))return false;
  const id=panel.dataset.translationId;
  const study=(panel.hasAttribute('data-study-translation')&&(page==='library'||dialog.open&&panel.closest('[data-option-word-study]'))) || (panel.hasAttribute('data-translation-method')&&panel.closest('[data-method-card]')&&methodById(id));
  const diagnosed=page==='report'&&s.diagnosis?.results.some(result=>result.items.some(item=>item.id===id));
  return Boolean(study||diagnosed||reviewedAnswer(id));
}
function render() {
  stopReadAloud();
  stopReplay();
  applyPrefs();
  frame();
  if(wordLanguagePending())return;
  root.innerHTML =
    page==='paraphrase'&&paraphraseUI?paraphraseUI.paraphraseView(s):page==='sounds'&&soundsUI?soundsUI.soundsView(s):page==='personal'?personalVocabView(s,{practice:personalPractice,filter:personalFilter,limit:personalLimit}):page==='examPrepare'?examPreparationView(exam.preparation):page==='expressions'?expressionUI.expressionView(s,expressionPractice):page==='methods'?methodIndex():page==='diagnosis'?diagnosisView(s):page==='screen'?screenView(s):page==='report'?reportView(s,bank)+predictionView(s,predictionRange,Date.now(),predictionSeries)+diagnosisHistory(s):page==='examLobby'?examLobby(s.exam):page==='exam'&&s.exam?examView(s.exam):page === 'home'
      ? home()
      : page === 'learn'
        ? learnView(s)
        : page === 'library'
          ? libraryView(s, tab, themeFilter)
          : practiceView(s);
  hydrateTranslations(root);
  hydrateWordMeanings(root);
  hydrateTerms(root);
  hydrateOptions(root);
  hydrateWordEnrichment(root);
  hydrateComparisons(root);
  prepareVisibleAudio();
  root.setAttribute('aria-busy', 'false');
  if(page==='practice')showFirstMethod();
  if (page === 'practice' || page === 'diagnosis') startClock();
}
// The navigation handler loads the cards before the first matching question is displayed.
function showFirstMethod() {
  const run=s.session, ref=run?.items[run.index];
  if (page!=='practice' || !ref || run.selected!==null || dialog.open || s.settings.methodHints===false) return;
  if (!['part1','part2','dialogue','grammar','reading'].includes(ref.mode)) return;
  const card=newMethod(s,ref,catalog.get(ref.id)?.data);
  if (!card || run.methodTrialId===ref.id) return;
  s.methodsSeen ||= [];
  s.methodsSeen.push(card.id);
  if(save()) modal(methodCard(card,true));
}
function pauseClock(persist=true) {
  const current=page==='diagnosis'?s.diagnosis?.active:s.session;
  if(answerClock!==null && current){
    current.answerMs=(current.answerMs||0)+Math.max(0,Math.round(performance.now()-answerClock));
    answerClock=null;
    if(persist)save();
  }
  if (clockStart && s.session) {
    s.session.elapsed += Math.max(0, Date.now() - clockStart);
    clockStart = 0;
    if(persist)save();
  }
  clearInterval(tick);
}
function startClock() {
  if(page==='diagnosis'){
    if(s.diagnosis?.active && !document.hidden && !dialog.open && answerClock===null)answerClock=performance.now();
    return;
  }
  const a = s.session;
  if(a && !a.intro && a.index<a.items.length && a.selected===null && !document.hidden && !dialog.open && answerClock===null)
    answerClock=performance.now();
  if (
    !a?.timed ||
    a.index >= a.items.length ||
    a.selected !== null ||
    document.hidden ||
    dialog.open
  )
    return;
  if (!clockStart) clockStart = Date.now();
  const update = () => {
    const el = $('#timer');
    if (el) {
      const seconds = Math.floor((a.elapsed + Date.now() - clockStart) / 1000);
      el.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    }
  };
  clearInterval(tick);
  update();
  tick = setInterval(update, 500);
}
function modal(content, cls = '') {
  wordIssue=null;
  stopReadAloud();
  stopReplay();
  pauseClock();
  dialog.className = cls;
  dialog.innerHTML = `<div class="modal-body">${act('close', icon('close', 19), 'modal-close', 'aria-label="关闭"')}${content}<div class="dialog-notice" role="status"></div></div>`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  hydrateTranslations(dialog);
  hydrateWordMeanings(dialog);
  hydrateTerms(dialog);
  hydrateOptions(dialog);hydrateWordEnrichment(dialog);
  hydrateComparisons(dialog);
}
function close() {
  wordIssue=null;dialog.close();
}
dialog.addEventListener('close', () => {
  wordIssue=null;
  if (page === 'practice' || page==='diagnosis') startClock();
});
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) close();
});
function evolution(evolved = false) {
  modal(
    `<div class="${evolved ? 'ceremony' : 'mini-pet'}"><svg viewBox="-110 -120 220 200" aria-label="${forms[s.stage]}">${creature(s.stage, s.branch)}</svg></div><h2>${evolved ? '进化成功 · ' + forms[s.stage] : '伙伴进化路线'}</h2><p class="muted">同时达到预估分数与四项能力经验，即可进化。最强的能力决定新形态的特征。</p><div class="stage-list">${forms.map((f, i) => `<div class="${i === s.stage ? 'current' : ''}"><span>${icon(i < s.stage ? 'check' : i === s.stage ? 'sprout' : 'lock', 17)} ${f}</span><small>${400 + i * 100} 分 · 各 ${thresholds[i]} XP</small></div>`).join('')}</div>`,
    evolved ? 'evolved' : '',
  );
}
function accentOptions() {
  const p = s.settings,
    langs = voices();
  return [
    ['auto', '题库轮换'],
    ['en-US', '美式'],
    ['en-GB', '英式'],
    ['en-AU', '澳式'],
    ['en-CA','加拿大式'],
  ]
    .filter(
      ([k]) =>
        k === 'auto' ||
        k === p.accent ||
        langs.some((v) => v.lang.toLowerCase().replace('_', '-') === k.toLowerCase()),
    )
    .map(
      ([k, label]) => `<option value="${k}" ${k === p.accent ? 'selected' : ''}>${label}</option>`,
    )
    .join('');
}
function voiceControls(){
  const list=voices(), slots=s.settings.voiceSlots||{};
  const title=v=>esc(v.name)+' · '+esc(v.lang)+' · '+['普通','增强','高级'][quality(v)];
  return `<h3>声音</h3><label class="setting">播放方式<select data-pref="audioMode"><option value="recorded" ${s.settings.audioMode!=='system'?'selected':''}>Kokoro 录音（推荐）</option><option value="system" ${s.settings.audioMode==='system'?'selected':''}>系统语音</option></select></label><p class="fine muted">Kokoro：Heart / Puck / Bella（美式英语），Alpha（日语）。无对应音频时使用系统语音。以下口音和声音选择用于系统播放。</p><label class="setting">系统英语口音<select data-pref="accent">${accentOptions()}</select></label>
    ${['A','B','C'].map((slot,i)=>`<label class="setting">说话人 ${i+1}<select data-voice-slot="${slot}"><option value="">自动分配</option>${list.map(v=>`<option value="${esc(voiceKey(v))}" ${voiceKey(v)===slots[slot]?'selected':''}>${title(v)}</option>`).join('')}</select></label>`).join('')}
    <details><summary>英语声音与试听（${list.length}）</summary>${list.map(v=>`<div class="setting"><span>${title(v)}</span>${act('preview-voice','试听','secondary','data-voice="'+esc(voiceKey(v))+'"')}</div>`).join('') || '<p class="muted">设备尚未列出英语声音。可先点击测试声音。</p>'}</details>
    ${act('test',icon('sound',16)+' 测试声音','secondary')}
    <p class="fine muted">网页只能使用此处列出的设备语音；iPhone 中另外下载的 Siri、增强或高级声音不一定对网页开放。Kokoro 音频无需安装系统声音。</p>${japaneseVoiceControls()}`;
}
function japaneseVoiceControls() {
  const list=japaneseVoices(),selected=s.settings.japaneseVoice||'';
  const title=v=>esc(v.name)+' · '+['普通','增强','高级'][quality(v)];
  return `<h4>日语声音</h4>${act('test-japanese','测试日语声音','secondary')}<label class="setting">日语<select data-pref="japaneseVoice"><option value="">自动选择高音质</option>${list.map(v=>`<option value="${esc(voiceKey(v))}" ${voiceKey(v)===selected?'selected':''}>${title(v)}</option>`).join('')}</select></label><details><summary>日语声音与试听（${list.length}）</summary>${list.map(v=>`<div class="setting"><span>${title(v)}</span>${act('preview-japanese','试听','secondary','data-voice="'+esc(voiceKey(v))+'"')}</div>`).join('')||'<p class="muted">设备尚未列出日语声音，请在系统中下载后返回。</p>'}</details><p class="fine muted">这里列出网页实际可用的日语声音；系统中下载的高级声音不一定对网页开放。默认使用预生成的 Alpha，系统声音用于后备或手动选择系统播放。</p>`;
}
function settings() {
  if(page==='exam'&&exam.live){toast('考试中如需调整设置，请先保存离开。');return;}
  const p = s.settings;
  const option = (v, n, c) => `<option value="${v}" ${v === c ? 'selected' : ''}>${n}</option>`;
  const toggle = ([v, n]) => `<label class="setting">${n}<input type="checkbox" data-pref="${v}" ${p[v] ? 'checked' : ''}></label>`;
  modal(`<h2>设置</h2>
 <h3>答题</h3>
 <label class="setting">答后详解<select data-pref="answerDetail">${[['compact','精简（推荐）'],['full','全部展开']].map(([v,n])=>option(v,n,p.answerDetail||'compact')).join('')}</select></label><p class="fine muted">精简：先看答案和例句，选项释义、易混词等点开再看。</p>
 ${[['vocabPictures','显示单词配图'],['methodHints','第一次遇到题型时显示方法卡'],['timed','阅读计时']].map(toggle).join('')}
 <label class="setting">单词题释义语言<select data-pref="vocabLanguage">${[['zh','中文'],['ja','日语'],['both','中日混合']].map(([v,n])=>option(v,n,p.vocabLanguage||'both')).join('')}</select></label>
 <label class="setting">目标记忆率<select data-pref="retention">${[.85,.90,.95].map(r=>option(r,Math.round(100*r)+'%',p.retention??.90)).join('')}</select></label><p class="fine muted">越高复习越频繁。</p>
 <h3>翻译</h3>
 <label class="setting">翻译语言<select data-pref="translationLanguage">${[['zh','中文'],['ja','日语'],['both','中日都显示']].map(([v,n])=>option(v,n,p.translationLanguage||'both')).join('')}</select></label>
 ${toggle(['translationExpanded','翻译默认展开'])}
 <h3>外观</h3>
 <label class="setting">颜色<select data-pref="theme">${[['auto', '跟随系统'],['light', '浅色'],['dark', '深色']].map(([v, n]) => option(v, n, p.theme)).join('')}</select></label>
 ${[['sound', '答题与进化音效'],['motion', '角色与进化动画']].map(toggle).join('')}
 <label class="setting">朗读速度 <span><output id="rate-val">${p.rate}×</output> <input aria-label="朗读速度" type="range" min="0.75" max="1.2" step="0.05" value="${p.rate}" data-pref="rate"></span></label>
 <section id="voice-controls">${voiceControls()}</section><div id="audio-settings-host"><p>正在打开离线音频设置…</p></div><p id="offline-status" class="fine muted">${offlineReady ? '离线题库已就绪' : '离线题库尚未就绪，请保持联网'}</p>${issueSettings(s.issues)}<div class="backup"><h3>进度备份</h3><p class="fine muted">进度只存在这台手机上。建议每月导出一次，存到 iCloud Drive。</p><div>${act('export', '导出进度', 'secondary')} ${act('import', '导入进度', 'secondary')}</div><input type="file" accept=".json,application/json" id="import-file" hidden></div>`);
  hydrateAudioSettings();
}
let pending = null;
function markVisit() {
  const now = Date.now();
  snapshotOnVisit(s,now);
  returnBonus = s.lastVisit > 0 && now - s.lastVisit >= 6 * 3600000;
  if (returnBonus) s.xp += 8;
  s.lastVisit = now;
  if (save() && returnBonus) toast('欢迎回来！获得 8 XP');
}
function start(mode, filter = '', only = '', force = false, format = '', methodRef = null) {
  if (s.session && s.session.index < s.session.items.length && !force) {
    pending = { mode, filter, only, format, methodRef };
    modal(
      `<h2>切换这次练习？</h2><p>「${esc(s.session.title)}」还有未答题目。已经获得的经验和词卡都会保留。</p>${act('resume', '继续上次练习', 'secondary')} ${act('replace', '开始所选练习', 'primary')}`,
    );
    return;
  }
  let items = methodRef ? [methodRef] : only
    ? [s.errors[only]?.ref].filter(Boolean)
    : select(s, mode, 5, vocabularyFormats.includes(filter) ? '' : filter);
  if (mode === 'vocab' && vocabularyFormats.includes(format || filter))
    items = items.map((r) => ({ ...r, format: format || filter }));
  if (!items.length) {
    toast('这里暂时没有待复习的题目');
    return;
  }
  pauseClock();
  if (dialog.open) close();
  s.session = {
    mode,
    title: names[mode],
    items,
    index: 0,
    right: 0,
    gain: 0,
    selected: null,
    elapsed: 0,
    timed: mode === 'reading' && s.settings.timed,
    intro: items[0].mode === 'grammar',
    ...(methodRef ? {methodTrialId:methodRef.id} : {}),
  };
  save();
  go('practice');
}
function answer(value) {
  const a = s.session;
  if (!a || a.selected !== null || a.index >= a.items.length) return;
  const r = a.items[a.index],
    q = question(r);
  if (!value?.trim()) {
    toast('先填入一个单词');
    return;
  }
  hush();
  pauseClock(false);
  const ok = value.trim().toLowerCase() === q.answer.trim().toLowerCase(),
    result = reward(s,q,r,ok,Date.now(),{activeMs:a.answerMs||0});
  recordStudy(s,r,q,ok,Date.now(),value === UNKNOWN ? 'unknown' : undefined);
  a.selected = ok ? q.answer : value;
  a.right += Number(ok);
  a.gain += result.xp;
  if (!save() && page !== 'practice') return;
  render();
  const feedback = root.querySelector('.lesson-feedback');
  if (feedback) {
    if (ok) feedback.classList.add('answer-celebrate');
    feedback.scrollIntoView({
      behavior:
        s.settings.motion && !matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'smooth'
          : 'instant',
      block: 'start',
    });
  }
  if (value !== UNKNOWN && (ok || result.leveled || result.evolved))
    tone(result.evolved ? 'evolve' : result.leveled ? 'level' : 'correct', s.settings.sound);
  if (result.evolved) evolution(true);
  else if (result.leveled) {
    toast('升级啦！Lv. ' + levelOf(s.xp));
    $('#toast').classList.remove('level-pop');
    void $('#toast').offsetWidth;
    $('#toast').classList.add('level-pop');
  }
}
let diagFeedback=null;
function reviewedAnswer(id, format = answerText) {
  let ref, selected, correct;
  if(page==='practice' && s.session?.selected!=null) {
    ref=s.session.items[s.session.index];selected=s.session.selected;
  } else if(page==='diagnosis' && dialog.open && diagFeedback) {
    ({ref,selected}=diagFeedback);
  } else if(page==='screen' && s.screening?.run?.feedback) {
    const check=s.screening.run.feedback;
    ref={id:check.id,mode:'vocab',format:'meaning'};selected=check.selected;
  } else if(page==='exam' && s.exam?.phase==='done' && Object.hasOwn(s.exam.keys,id)) {
    ref=catalog.get(id)?.ref;selected=s.exam.answers[id];correct=ref?reviewAnswer(question(ref),s.exam.keys[id]):undefined;
  }
  return ref && ref.id===id ? format(ref,question(ref),selected,correct) : null;
}
function exportSave() {
  syncPersonalVocab(s);
  const blob = new Blob([JSON.stringify(s, null, 2)], { type: 'application/json' }),
    url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = 'toeic-island-save.json';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function refreshVoices(){const group=dialog.querySelector('#voice-controls');if(dialog.open && group)group.innerHTML=voiceControls();}
window.speechSynthesis?.addEventListener?.('voiceschanged',refreshVoices);
window.addEventListener('focus',refreshVoices);
document.addEventListener('keydown', (e) => {
  if(['Enter',' '].includes(e.key)&&e.target.matches('[role=button][data-act]')){e.preventDefault();e.target.click();return;}
  if (
    e.key === 'Enter' &&
    e.target.id === 'dict-input' &&
    !e.isComposing &&
    s.session?.selected === null
  ) {
    e.preventDefault();
    answer(e.target.value);
  }
});
let incoming = null;
document.addEventListener('change', async (e) => {
  const el = e.target,
    k = el.dataset.pref;
  if(el.hasAttribute('data-method-disable')){s.settings.methodHints=!el.checked;save();return;}
  if(el.dataset.voiceSlot){s.settings.voiceSlots ||= {};s.settings.voiceSlots[el.dataset.voiceSlot]=el.value;save();return;}
  if(el.id==='exam-jump'){exam.jump(Number(el.value));return;}
  if (k) {
    s.settings[k] =
      el.type === 'checkbox' ? el.checked : ['rate','retention'].includes(k) ? Number(el.value) : el.value;
    save();
    applyPrefs();
    if(k==='translationLanguage' && document.querySelector('.translations'))translationUI().then(ui=>ui.applyTranslationLanguage(document,s.settings.translationLanguage)).catch(()=>toast('翻译界面暂时无法载入，联网后请重试。'));
    if (k === 'rate') $('#rate-val').textContent = el.value + '×';
    if(k==='vocabPictures')hydrateVocabArt(document);
    if(k==='audioMode'){hush();prepareVisibleAudio();}
    return;
  }
  if (el.id === 'library-theme') {
    themeFilter = el.value;
    render();
    return;
  }
  if (el.id === 'import-file' && el.files[0]) {
    try {
      if (el.files[0].size > 25e6) throw Error('文件过大（最多 25 MB）');
      const raw=await el.files[0].text();
      await loadBank(allBanks,{candidates:false});
      if(backupHasConfusable(raw))await loadBank(['confusables']);
      const candidate = decode(raw, catalog);
      incoming = candidate;
      modal(
        `<h2>恢复这份进度？</h2><p>备份中的伙伴是「${forms[incoming.stage]}」，共有 ${incoming.xp} XP。恢复后会替换当前设备的进度。</p>${act('restore', '恢复备份', 'primary')}`,
      );
    } catch (err) {
      toast('无法导入：' + err.message);
    }
    el.value = '';
  }
});
function filterPersonalWords(input){
  if(!input.isConnected||personalFilter===input.value)return;
  personalFilter=input.value;personalLimit=50;
  const start=input.selectionStart,end=input.selectionEnd,y=window.scrollY;
  render();const next=$('#personal-vocab-filter');next?.focus({preventScroll:true});
  try{next?.setSelectionRange(start,end);}catch{}
  window.scrollTo(0,y);
}
document.addEventListener('compositionstart',e=>{
  if(e.target.id==='personal-vocab-filter')personalComposing=true;
});
document.addEventListener('compositionend',e=>{
  if(e.target.id==='personal-vocab-filter'){personalComposing=false;filterPersonalWords(e.target);}
});
document.addEventListener('input', (e) => {
  if (e.target.dataset.pref === 'rate') $('#rate-val').textContent = e.target.value + '×';
  if(e.target.id==='personal-vocab-filter'&&!e.isComposing&&!personalComposing)filterPersonalWords(e.target);
});
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const { act: a, mode, page: p, i, filter, id } = el.dataset;
  if(a==='retry-restore'&&restorationPending){el.disabled=true;await boot();return;}
  if(restorationPending)return;
  if(a==='morpheme-retry'){hydrateWordEnrichment(el.parentElement.parentElement);return;}
  if(a==='morpheme-filter'&&page==='library'&&el.closest('[data-morpheme-index]')){morphologyFilter=el.dataset.filter;hydrateWordEnrichment(root);return;}
  if(['morpheme-family','morpheme-word','morpheme-ja','morpheme-en','morpheme-example','report-morpheme'].includes(a)){
    if(!morphologyAllowed(el))return;
    if(a==='morpheme-example'){const word=bank.vocab.find(w=>w.id===el.dataset.wordId);if(word)speak([{speaker:'A',text:word.word,bank:'vocab',key:word.id+'/meaning'}],s.settings,toast,{seed:word.id});return;}
    if(a==='morpheme-en'){speak([{speaker:'A',text:el.dataset.text,systemText:[...el.dataset.text.replace(/[^A-Za-z]/g,'')].map(c=>c.toUpperCase()+'.').join(' '),bank:'vocab',key:el.dataset.morphemeKey}],s.settings,toast);return;}
    if(a==='morpheme-ja'){speakJapanese(el.dataset.text,s.settings,toast,{bank:'vocab',key:el.dataset.morphemeKey});return;}
    try{const ui=await morphologyUI(),data=await ui.loadMorphemes();if(!el.isConnected||!morphologyAllowed(el))return;
      if(a==='report-morpheme'){
        const morphId=el.dataset.morphemeId;if(el.closest('[data-morpheme-family]')?.dataset.morphemeFamily!==morphId)return;
        const text=ui.morphemeIssueText(morphId,data,bank.vocab);if(!text)return;
        const reportId='morph-'+morphId;modal(issueForm(reportId,{word:true,title:'报告词根词缀'}));wordIssue={id:reportId,text};return;
      }
      if(a==='morpheme-family')modal(ui.morphemeFamilyView(el.dataset.morphemeId,data,bank.vocab,s),'word-detail');
      else{const word=bank.vocab.find(w=>w.id===el.dataset.wordId);if(word)modal(wordDetailView(word),'word-detail');}
    }catch(error){toast(error.message);}return;
  }
  if(a==='confusable-answer-retry'){hydrateAnswerComparison(el.closest('[data-answer-comparison]'));return;}
  if(a==='confusable-retry'){hydrateComparisons(el.parentElement.parentElement);return;}
  if(['confusable-speak','confusable-pair','confusable-difference'].includes(a)){
    const host=el.closest('[data-confusable-group]');
    const study=host?.dataset.confusableStudy;
    const allowed=host&&!host.closest('details:not([open]),[hidden]')&&(study?
      (page==='library'&&host.closest('.lib-card')||dialog.open&&host.closest('[data-option-word-study]')):
      reviewedAnswer(host.dataset.confusableReview,()=>true));
    const group=confusableData()?.groups.find(g=>g.id===host?.dataset.confusableGroup);
    if(!allowed||!group)return;
    if(a==='confusable-difference'){
      const language=el.dataset.language;if(!['en','ja'].includes(language))return;
      const text=group.difference[language],key=group.id+'/difference/0';stopReplay();
      if(language==='ja')speakJapanese(text,s.settings,toast,{bank:'vocab',key});
      else speak([{speaker:'A',text,bank:'vocab',key}],s.settings,toast);
      return;
    }
    const ids=a==='confusable-pair'?[el.dataset.first,el.dataset.second]:[el.dataset.word];
    if(ids.some(id=>!group.members.includes(id)))return;
    const words=ids.map(id=>confusableData().words[id]);stopReplay();
    const field=el.dataset.field;if(field&&field!=='example')return;
    if(a==='confusable-speak'&&el.dataset.language==='ja')speakJapanese(field?words[0].exampleJa:words[0].ja,s.settings,toast,{bank:'vocab',key:words[0].id+(field?'/example/0':'/meaning')});
    else speak(words.map(word=>({speaker:'A',text:field?word.example:word.word,bank:'vocab',key:word.id+(field?'/example/0':'/meaning')})),s.settings,toast);
    return;
  }
  if(['audio-download','audio-cancel','audio-delete'].includes(a)){
    if(!el.closest('#audio-downloads')||!dialog.open)return;
    if(a==='audio-delete')hush();
    try{await (await (audioSettingsModule??=import('./audio-settings.js'))).audioSettingsAction(a,el,toast);}catch{toast('音频操作暂时无法完成，请重试。');}
    return;
  }
  if(['humor-ja','humor-collect','humor-retry'].includes(a)) {
    const host=el.closest('[data-humor-id]'); if(!humorAllowed(host))return;
    if(a==='humor-retry'){delete host.dataset.loaded;hydrateHumor(host.parentElement);return;}
    // The displayed row is already loaded. Keep speech within the click gesture on iPhone.
    const row=host.humorRow; if(!row)return;
    if(a==='humor-ja'){stopReplay();speakJapanese(row.ja,s.settings,toast,{key:row.key,bank:'vocab'});return;}
    try {
      const saved=s.expressions?.items.some(item=>item.key===row.key);
      if(saved?removeExpression(s,row.key):collectExpression(s,{id:row.id,key:row.key,text:row.en,bank:'vocab'},row.zh,row.ja)){
        if(save())toast(saved?'已取消收藏':'已收藏到表达本，再点一次可取消');
      }
      const now=Boolean(s.expressions?.items.some(item=>item.key===row.key));
      el.setAttribute('aria-pressed',String(now));el.textContent=now?'★ 已收藏':'☆ 收藏到表达本';
    } catch(error){toast(error.message);}
    return;
  }
  if(a==='screen-last-word'&&page==='screen'){
    const run=s.screening?.run,id=run?.ids[run.index-1];
    if(run && !run.pending && id && s.screening.marks[id] && catalog.get(id)?.ref.mode==='vocab')modal(wordDetailView(catalog.get(id).data));
    return;
  }
  if(a==='read-aloud'){
    if(page==='exam'&&s.exam?.phase!=='done')return;
    const panel=el.closest('.translations'),method=el.closest('[data-method-card]');
    const allowed=panel?translationAllowed(panel):method?Boolean(methodById(method.dataset.methodCard)):
      (el.hasAttribute('data-read-study')&&((page==='library'&&el.closest('.lib-card'))||(dialog.open&&el.closest('[data-option-word-study]'))||(page==='expressions'&&el.closest('.expression-entry'))))||reviewedAnswer(el.dataset.readId,()=>true);
    if(allowed&&!el.closest('details:not([open]),[hidden]')){stopReplay();playReadAloud(el,s.settings,toast);}return;
  }
  if(a==='option-retry'){const host=el.closest('[data-options-id]');if(host){(await optionUI()).invalidateOptionDetails();optionPanels.delete(host);hydrateOptions(host.parentElement);}return;}
  if(['option-en','option-ja'].includes(a)){
    const host=el.closest('[data-options-id]'),current=host&&optionPanels.get(host);
    if(!current?.details||!reviewedAnswer(host.dataset.optionsId,()=>true))return;
    const index=Number(el.dataset.optionIndex),option=current.details.options[index];if(!option||option.kind==='position')return;
    const ref=current.details.ref,head=option.lexemes.find(l=>l.word.toLowerCase()===option.text.toLowerCase());
    const bankName=head?'vocab':({dialogue:'listening'})[ref.mode]||ref.mode;
    const key=head?(head.wordId||head.id)+'/meaning':ref.mode==='vocab'?undefined:ref.id+'/options/'+index+'/0';
    if(a==='option-en'){
      const turns=['meaning','meaning-ja'].includes(ref.format)?[...new Map(option.lexemes.map(l=>[l.word,{speaker:'A',text:l.word,bank:'vocab',key:(l.wordId||l.id)+'/meaning'}])).values()]:[{speaker:'A',text:option.spokenEnglish||option.text,bank:bankName,key}];
      speak(turns,s.settings,toast,{seed:head?.wordId||ref.id});
    }else speakJapanese(option.ja,s.settings,toast,{bank:bankName,key,seed:head?.wordId||ref.id});
    return;
  }
  if(['option-collect','option-word'].includes(a)){
    const host=el.closest('[data-options-id]'),current=host&&optionPanels.get(host);
    if(!current?.details||!reviewedAnswer(host.dataset.optionsId,()=>true))return;
    const option=current.details.options[Number(el.dataset.optionIndex)],lexeme=option?.lexemes[Number(el.dataset.lexemeIndex)];if(!lexeme)return;
    if(a==='option-word'){
      if(!lexeme.wordId)return;
      try{await loadBank(['vocab']);const word=catalog.get(lexeme.wordId);if(word?.ref.mode==='vocab'&&host.isConnected)modal(wordDetailView(word.data),'word-detail');}catch{toast('词卡暂未下载，联网后请重试。');}
    }else try{
      const key=lexeme.wordId||'personal-'+lexeme.id;
      const saved=Boolean(s.personalVocab?.items.some(item=>item.key===key));
      if(saved)uncollectPersonalWord(key);
      else{
        const fresh=Boolean(lexeme.wordId)&&!s.words?.[lexeme.wordId];
        if(collectPersonalWord(s,lexeme,{ref:current.details.ref,context:current.details.context,option:option.text}).added&&fresh)freshlyCollected.add(lexeme.wordId);
      }
      if(save()){
        const ui=await optionUI(),now=!saved;
        for(const button of host.querySelectorAll('[data-act="option-collect"]')){
          const item=current.details.options[Number(button.dataset.optionIndex)]?.lexemes[Number(button.dataset.lexemeIndex)];
          if(item&&(item.wordId||'personal-'+item.id)===key){button.setAttribute('aria-pressed',String(now));button.innerHTML=ui.collectLabel(item,now);}
        }
        toast(saved?'已从我的单词本移除':'已加入我的单词本，再点一次可取消');}
    }catch(error){toast(error.message);}
    return;
  }
  if(a==='personal-open'){try{await optionUI();personalPractice=false;personalLimit=50;personalComposing=false;go('personal');}catch{toast('我的单词本界面尚未缓存，联网后请重试。');}return;}
  if(a==='personal-resume'&&s.personalVocab?.run){try{await optionUI();personalPractice=true;go('personal');}catch{toast('我的单词本界面尚未缓存，联网后请重试。');}return;}
  if(a==='personal-more'&&page==='personal'&&!personalPractice){
    const y=window.scrollY;personalLimit+=50;
    if(appendPersonalVocab(root,s,{filter:personalFilter,limit:personalLimit}))hydrateVocabArt(root);
    window.scrollTo(0,y);return;
  }
  if(a==='personal-start'&&page==='personal'){if(beginPersonalVocab(s,el.dataset.direction)&&save()){personalPractice=true;render();}return;}
  if(a==='personal-flip'&&page==='personal'){if(flipPersonalWord(s)&&save())render();return;}
  if(a==='personal-rate'&&page==='personal'){if(ratePersonalWord(s,Number(el.dataset.grade))&&save())render();return;}
  if(a==='personal-remove'&&page==='personal'){if(uncollectPersonalWord(el.dataset.key)&&save())render();return;}
  if(a==='personal-speak'&&page==='personal'){
    const item=s.personalVocab.items.find(item=>item.key===el.dataset.key);if(!item)return;
    const language=el.dataset.language,run=s.personalVocab.run;
    if(personalPractice&&!run?.flipped&&(run?.direction.split('-')[0]!==language||run.keys[run.index]!==item.key))return;
    const field=el.dataset.field;
    if(field){
      if(personalPractice&&!run?.flipped)return;
      const text=field==='example'?item.example:field==='context'?item.source.context:null;
      if(text)speak([{speaker:'A',text,bank:item.wordId&&field==='example'?'vocab':undefined,key:item.wordId&&field==='example'?item.wordId+'/example/0':undefined}],s.settings,toast);
      return;
    }
    const key=(item.wordId||item.key.replace(/^personal-/,''))+'/meaning';
    if(language==='ja')speakJapanese(item.ja,s.settings,toast,{key,bank:'vocab'});
    else if(language==='en')speak([{speaker:'A',text:item.word,key,bank:'vocab'}],s.settings,toast);
    return;
  }
  const requested=[...requiredBanks(a,el)];
  // Canonical vocabulary can already be loaded by restore without its optional
  // candidate packet. A fresh exercise must still request that packet.
  if(a!=='import'&&requested.includes('vocab')&&!requested.includes('confusable-candidates'))requested.push('confusable-candidates');
  const needed=requested.filter(k=>!bank[k]);
  // Vocab may still be loading on a fresh island; unlock the first automatic word before awaiting it.
  if(a==='screen-open' && needed.length && s.settings.audioMode!=='system')unlockRecordedAudio();
  const startingVocabulary=el.dataset.mode==='vocab' && (a==='start'||a==='configured');
  const needsMethods=!startingVocabulary && s.settings.methodHints!==false && !methodById('photo') &&
    ['start','configured','replace','review-one','resume'].includes(a);
  if(needed.length || needsMethods){
    el.disabled=true;el.setAttribute('aria-busy','true');
    try{await Promise.all([loadBank(needed,{candidates:a!=='import'}),needsMethods ? loadMethods().catch(()=>{}) : null]);}catch{toast('题库未能打开，请检查连接后再试。');return;}
    finally{el.disabled=false;el.removeAttribute('aria-busy');}
    if(!el.isConnected)return;
  }
  if(a==='test-japanese'){speakJapanese('タクシー代を精算したいので、領収書をメールで送っていただけますか。',s.settings,toast,{key:'v-receipt/example/0',bank:'vocab'});return;}
  if(a==='preview-japanese'){
    speakJapanese('ご確認いただき、ありがとうございます。',s.settings,toast,{preview:el.dataset.voice});return;
  }
  if(a==='translation-ja'){
    const panel=el.closest('.translations');if(!translationAllowed(panel)||!translationRuntime)return;
    const unit=translationRuntime.unitsForPanel(panel).find(unit=>unit.key===el.dataset.key&&unit.bank===el.dataset.bank);
    if(unit&&!/^\s*\[\d+\]\s*$/.test(unit.text)){const text=translationRuntime.translated(unit.bank,unit.key,'ja');if(text){stopReplay();speakJapanese(text,s.settings,toast,{key:unit.key,bank:unit.bank==='confusables'?'vocab':unit.bank});}}
    return;
  }
  if(a==='meaning-ja-speak'){
    const id=el.dataset.vocabJa;
    if(!((page==='library'&&el.closest('.lib-card'))||(dialog.open&&el.closest('[data-option-word-study]'))||reviewedAnswer(id)))return;
    try{stopReplay();speakJapanese(japaneseMeaning(id),s.settings,toast,{key:id+'/meaning',bank:'vocab'});}catch{toast('日语释义尚未载入，请稍后重试。');}
    return;
  }
  if(a==='collect-expression') {
    const panel=el.closest('.translations');if(!translationAllowed(panel))return;
    try{
      const ui=await translationUI();if(!translationAllowed(panel))return;
      const unit=ui.unitsForPanel(panel).find(unit=>unit.key===el.dataset.key&&unit.bank===el.dataset.bank&&unit.kind==='sentence');
      if(!unit)return;
      const {translated}=await import('./translations.js');if(!translationAllowed(panel))return;
      const saved=Boolean(s.expressions?.items.some(item=>item.key===unit.key));
      if((saved?removeExpression(s,unit.key):collectExpression(s,unit,translated(unit.bank,unit.key,'zh'),translated(unit.bank,unit.key,'ja')))&&save()){
        for(const button of document.querySelectorAll('[data-act=collect-expression]'))if(button.dataset.key===unit.key)ui.setExpressionButton(button,!saved);
        // The humor sentence row shows the same bookmark.
        for(const button of document.querySelectorAll('[data-act=humor-collect]'))if(button.closest('[data-humor-id]')?.humorRow?.key===unit.key){button.setAttribute('aria-pressed',String(!saved));button.textContent=!saved?'★ 已收藏':'☆ 收藏到表达本';}
        toast(saved?'已取消收藏':'已收藏到表达本，再点一次可取消');
      }
    }catch(error){toast(error.message);}
    return;
  }
  if(a==='para-open'){await openParaphrase();return;}
  if(a==='snd-open'){await openSounds();return;}
  if(a.startsWith('snd-')&&page==='sounds'&&soundsUI){soundsUI.soundsAction(a,el,{state:()=>s,save,render,go,toast});return;}
  if(a.startsWith('para-')&&page==='paraphrase'&&paraphraseUI){paraphraseUI.paraphraseAction(a,el,{state:()=>s,save,render,go,toast});return;}
  if(a==='expression-open'){await openExpressions();return;}
  if(a==='expression-resume'&&s.expressions?.run){await openExpressions(true);return;}
  if(a==='expression-start'){
    if(beginExpressions(s,el.dataset.direction)&&save())await openExpressions(true);
    return;
  }
  if(a==='expression-flip'&&page==='expressions'){
    const run=s.expressions?.run;
    if(run&&run.index<run.keys.length){run.flipped=true;if(save())render();}
    return;
  }
  if(a==='expression-remove'&&page==='expressions'&&!expressionPractice){
    if(removeExpression(s,el.dataset.key)&&save()){toast('已取消收藏');render();}return;
  }
  if(a==='expression-rate'&&page==='expressions'){
    if(rateExpression(s,Number(el.dataset.grade))&&save())render();return;
  }
  if(a==='expression-speak'&&page==='expressions'){
    const item=s.expressions.items.find(item=>item.key===el.dataset.key);if(!item)return;
    const run=s.expressions.run,shown=!expressionPractice||run?.flipped||el.dataset.language===(run?.direction==='ja-en'?'ja':'en');
    if(!shown)return;
    if(el.dataset.language==='ja')speakJapanese(item.ja,s.settings,toast,{key:item.key,bank:item.bank});
    else if(el.dataset.language==='en')speak([{speaker:'A',text:item.en,key:item.key,bank:item.bank}],s.settings,toast,{seed:item.sourceId});
    return;
  }
  if(a==='load-word-meanings'){hydrateWordMeanings(document);return;}
  if(a==='translate') {
    const panel=el.closest('.translations');
    if(translationAllowed(panel)) {
      try{await (await translationUI()).expandTranslation(panel,s.settings,toast,s.expressions?.items);}catch{toast('翻译界面暂时无法载入，联网后请重试。');}
    }
    return;
  }
  if(a==='translation-language' && ['zh','ja','both'].includes(el.dataset.language)) {
    s.settings.translationLanguage=el.dataset.language;
    if(save())try{(await translationUI()).applyTranslationLanguage(document,s.settings.translationLanguage);}catch{toast('翻译界面暂时无法载入，联网后请重试。');}
    return;
  }
  if(a==='pred-range' || a==='pred-series'){
    if(a==='pred-range')predictionRange=el.dataset.range;else predictionSeries=el.dataset.series;
    render();$('#prediction')?.scrollIntoView({block:'start'});return;
  }
  if(a==='diag-skip'){skipDiagnosis(s);save();render();return;}
  if(a==='diag-open'){startDiagnosis(s,catalog);if(save())go('diagnosis');return;}
  if(a==='diag-leave'){go('home');return;}
  if(a==='diag-audio'&&page==='diagnosis'&&s.diagnosis?.active){
    const r=s.diagnosis.active.current,q=question(r);speak(q.turns,s.settings,toast,{seed:q.set?.id||r.id});return;
  }
  if(a==='diag-dismiss'){close();return;}
  if((a==='diag-answer'||a==='diag-unknown')&&page==='diagnosis'){
    const r=s.diagnosis?.active?.current;if(!r||r.id!==id)return;
    const q=question(r),unknown=a==='diag-unknown',choice=q.options[Number(i)];if(!unknown&&!choice)return;
    hush();
    const ok=!unknown && choice===q.answer, now=Date.now();
    pauseClock(false);
    reward(s,q,r,ok,now,{sourceType:'diagnosis',activeMs:s.diagnosis.active.answerMs||0});
    s.diagnosis.active.answerMs=0;
    recordStudy(s,r,q,ok,now,unknown?'unknown':undefined);
    answerDiagnosis(s,id,ok,catalog,now,unknown);
    diagFeedback=unknown?{ref:r,selected:UNKNOWN}:null;
    if(save()){render();window.scrollTo(0,0);if(unknown)modal(unknownDiagnosisView(r,q)+replayView(q,r)+reviewTools(id));}return;
  }
  if(a==='sentence-play'){
    const id=el.closest('[data-replay-id]')?.dataset.replayId;
    const session=s.session, ref=catalog.get(id)?.ref;
    const practiceAllowed=page==='practice' && session?.selected!=null && session.items[session.index]?.id===id;
    const examAllowed=page==='exam' && s.exam?.phase==='done' && s.exam.units.some(unit=>unit.ids.includes(id));
    if(ref && (practiceAllowed || examAllowed || (page==='diagnosis' && dialog.open && diagFeedback?.ref.id===id))) playLine(el,question(ref),ref,s.settings,toast);
    return;
  }
  stopReplay();
  if(a==='copy-claude') {
    const text=reviewedAnswer(id,claudeText);
    if(text)await copyText(text,modal,toast,'已复制，可粘贴给 Claude');
  }
  if(a==='report-word') {
    const host=el.closest('[data-word-study-id]'),word=bank.vocab?.find(w=>w.id===id);
    if(!word||host?.dataset.wordStudyId!==id||!allowedWordStudy(host)||page==='exam'&&s.exam?.phase!=='done')return;
    const snapshot=wordIssueText(word,japaneseMeaning(id));
    modal(issueForm(id,{word:true}));wordIssue={id,text:snapshot};return;
  }
  if(a==='save-word-issue') {
    const reason=$('#issue-reason')?.value,note=$('#issue-note')?.value.trim();
    if(!dialog.open||!wordIssue||wordIssue.id!==id||!reasons.includes(reason)||typeof note!=='string'||page==='exam'&&s.exam?.phase!=='done')return;
    (s.issues??=[]).push({id,reason,note,text:wordIssue.text});
    if(save()){close();toast('已保存词卡问题报告');}return;
  }
  if(a==='report-issue' && reviewedAnswer(id)) modal(issueForm(id));
  if(a==='save-issue') {
    const text=reviewedAnswer(id),reason=$('#issue-reason')?.value;
    if(text && reasons.includes(reason)) {
      (s.issues??=[]).push({id,reason,note:$('#issue-note').value.trim(),text});
      if(save()){close();toast('已保存问题报告');}
    }
  }
  if(a==='copy-issues' && s.issues?.length) await copyText(issuesText(s.issues),modal,toast,'已复制全部问题报告');
  if(a==='clear-issues') modal('<h2>清空本机的问题报告？</h2><p>共 '+(s.issues?.length||0)+' 条。已复制的内容和练习进度会保留。</p>'+act('confirm-clear-issues','清空报告','primary'));
  if(a==='confirm-clear-issues'){s.issues=[];if(save()){settings();toast('已清空报告');}}
  if(a.startsWith('screen-')){screening.action(a,el);return;}
  if(a.startsWith('exam-')){exam.action(a,el);return;}
  if (a === 'nav') {
    if (dialog.open) close();
    go(p);
  }
  if(a==='method-list'){
    try{await loadMethods();}catch{toast('方法卡未能载入，请重试。');return;}
    go('methods');return;
  }
  if(a==='method-open'){
    const card=methodById(el.dataset.method);if(card) modal(methodCard(card,false));return;
  }
  if(a==='method-skip'){
    if(dialog.querySelector('[data-method-disable]')?.checked){s.settings.methodHints=false;save();}
    close();return;
  }
  if(a==='method-try'){
    const id=el.dataset.method, ref=methodExample(id,catalog,s);
    if(!ref){toast('这个方法暂时没有可用例题');return;}
    s.methodsSeen ||= [];if(!s.methodsSeen.includes(id))s.methodsSeen.push(id);
    start(ref.mode,'','',false,'',ref);return;
  }
  if (a === 'configure') modal(configureView(mode, s));
  if (a === 'configured') {
    const f = $('#mode-filter')?.value || '',
      format = $('#vocab-format')?.value || '';
    if ($('#run-timed')) {
      s.settings.timed = $('#run-timed').checked;
      save();
    }
    start(mode, f, '', false, format);
  }
  if (a === 'library-tab') {
    tab = el.dataset.tab;
    render();
  }
  if (a === 'resume') {
    if (dialog.open) close();
    go('practice');
  }
  if (a === 'replace' && pending) {
    const x = pending;
    pending = null;
    start(x.mode, x.filter, x.only, true, x.format, x.methodRef);
  }
  if (a === 'home' || a === 'leave') {
    if (s.session?.index >= s.session?.items.length) {
      s.session = null;
      save();
    }
    go('home');
  }
  if (a === 'start') start(mode, filter);
  if (a === 'review-one') start('errors', '', id);
  if (a === 'settings') settings();
  if (a === 'evolution') evolution();
  if (a === 'close') close();
  if (a === 'begin') {
    s.session.intro = false;
    save();
    render();
    window.scrollTo(0, 0);
  }
  if (['answer', 'unknown', 'submit-dict', 'play', 'listen-choice'].includes(a)) {
    const ref = s.session?.items[s.session.index];
    if (!ref) return;
    const q = question(ref);
    if (a === 'unknown' && q.options?.length && page === 'practice') answer(UNKNOWN);
    if (a === 'answer') answer(q.options[Number(i)]);
    if (a === 'submit-dict') answer($('#dict-input').value);
    if (a === 'play' || a === 'listen-choice') {
      speak(
        a === 'play' ? q.turns : [{ text: q.options[Number(i)], speaker: 'B' }],
        s.settings,
        toast, {seed:q.set?.id || q.id},
      );
      if (a === 'play') {
        el.setAttribute('aria-label', '重新播放');
        const label = el.querySelector('[data-play-label]');
        if (label) label.textContent = '再听一次';
      }
    }
  }
  if (a === 'next' && s.session.selected !== null) {
    hush();
    const b = s.session;
    b.index++;
    b.answerMs=0;
    b.selected = null;
    const next = b.items[b.index];
    b.intro =
      !!next &&
      next.mode === 'grammar' &&
      catalog.get(next.id).data.topic.id !== catalog.get(b.items[b.index - 1].id).data.topic?.id;
    save();
    render();
    window.scrollTo(0, 0);
  }
  if(a==='preview-voice')speak([{text:'The next train leaves at nine thirty.',speaker:'A'}],s.settings,toast,{preview:el.dataset.voice});
  if (a === 'test')
    speak(
      [{ text: 'Could you email me the receipt so I can claim the taxi fare?', speaker: 'A',key:'v-receipt/example/0',bank:'vocab' }],
      s.settings,
      toast,
    );
  if (a === 'export') exportSave();
  if (a === 'import') $('#import-file').click();
  if (a === 'restore' && incoming) {
    pauseClock();
    answerClock=null;
    s = incoming;
    incoming = null;
    storageBroken = false;
    save();
    close();
    go('home');
    toast('已恢复进度');
  }
});
document.addEventListener('visibilitychange', () => {
  if (restorationPending || root.getAttribute('aria-busy') === 'true') return;
  if (document.hidden) {
  stopReplay();
    if(page==='examPrepare'){exam.cancelPreparation();page='examLobby';render();}
    if(page==='exam'&&exam.live){exam.suspend();page='examLobby';render();}
    pauseClock();
    hush();
    s.lastVisit = Date.now();
    save();
  } else {
    markVisit();
    if (page === 'practice') startClock();
    else render();
  }
});
// Opening another tab can update lastVisit without changing any learning state.
// A visit-only write must not pause a live exam or cancel a listening exercise.
function visitOnlyUpdate(before,after) {
  if(!before||!after)return false;
  try {
    const a=JSON.parse(before), b=JSON.parse(after);
    if(!Number.isSafeInteger(b.lastVisit)||b.lastVisit<0||a.lastVisit===b.lastVisit)return false;
    delete a.lastVisit; delete b.lastVisit;
    return JSON.stringify(a)===JSON.stringify(b);
  } catch { return false; }
}
window.addEventListener('storage', async (e) => {
  if (e.key !== KEY || !e.newValue || e.newValue === lastRaw) return;
  if(visitOnlyUpdate(lastRaw,e.newValue)){
    s.lastVisit=Math.max(s.lastVisit,JSON.parse(e.newValue).lastVisit);
    lastRaw=e.newValue;
    return;
  }
  try {
    await loadBank(allBanks,{candidates:false});
    if(backupHasConfusable(e.newValue))await loadBank(['confusables']);
    if(localStorage.getItem(KEY)!==e.newValue)return;
    const updated = decode(e.newValue, catalog);
    lastRaw = e.newValue;
    exam.stop();
    if(page==='exam')page='examLobby';
    s = updated;
    restorationPending=false;storageBroken=false;
    clockStart = 0;answerClock=null;
    clearInterval(tick);
    hush();
    if (dialog.open) close();
    if (page === 'practice' && !s.session) page = 'home';
    render();
  } catch {}
});
document.addEventListener('toggle', e=>{stopClosedReplay(e.target);if(e.target.open){hydrateHumor(e.target);hydrateTranslations(e.target);hydrateOptions(e.target);hydrateWordEnrichment(e.target);hydrateComparisons(e.target);}}, true);
window.addEventListener('pagehide',()=>{stopReplay();if(exam.live){exam.suspend();page='examLobby';render();}pauseClock();});
const allBanks=['vocab','part1','part2','grammar','listening','reading'];
const backupHasConfusable=raw=>/"mode"\s*:\s*"confusable"/.test(raw||'');
const routeFiles={vocab:'vocab',confusable:'confusables',part1:'part1',part2:'part2',grammar:'grammar',dictation:'listening',dialogue:'listening',reading:'reading'};
function requiredBanks(action,el){
  if(action==='method-try')return [methodBank(el.dataset.method)];
  if(action==='diag-open')return allBanks;
  if(action.startsWith('screen-'))return ['vocab'];
  if(action==='nav' && ['library','report'].includes(el.dataset.page) || action==='import' || action==='resume' || action==='exam-start' || action==='exam-lobby')return allBanks;
  if(['start','configure','configured'].includes(action))return routeFiles[el.dataset.mode]?[routeFiles[el.dataset.mode]]:allBanks;
  return [];
}
async function boot() {
  try {
    const raw=localStorage.getItem(KEY);
    restorationPending=Boolean(raw);storageBroken=restorationPending;
    if(raw){
      // Restoring retired IDs needs a complete catalog; a new island can render immediately.
      await loadBank(allBanks,{candidates:false});
      lastRaw=localStorage.getItem(KEY);
      if(backupHasConfusable(lastRaw))await loadBank(['confusables']);
      if(lastRaw)s=decode(lastRaw,catalog);
    }
    restorationPending=false;storageBroken=false;
  } catch(error) {
    if(allBanks.some(k=>!bank[k])||backupHasConfusable(lastRaw)&&!bank.confusables) {
      root.innerHTML='<h2>进度尚未载入</h2><p>请检查连接后重试，以恢复已保存的练习。原始进度已保留。</p><button class="primary" data-act="retry-restore">重试载入</button>';
      registerOfflineShell();
      return;
    }
    restorationPending=false;
    storageBroken=true;s=fresh();toast('原存档读取失败，已保留原始记录。可从设置导入备份。');
  }
  markVisit();
  tasks = ['vocab', 'part2', s.history.length && Math.random() < 0.5 ? 'reading' : 'grammar'];
  render();
  navigator.storage?.persist?.().catch(() => {});
  registerOfflineShell();
}
function registerOfflineShell() {
  if ('serviceWorker' in navigator && !offlineRegistration)
    offlineRegistration=navigator.serviceWorker
      .register('./sw.js',{updateViaCache:'none'})
      .then(registration=>{
        watchShellUpdates(registration,()=>page==='home'&&!dialog.open&&(!storageBroken||restorationPending),openedUnder);
        return navigator.serviceWorker.ready;
      })
      .then(() => {
        offlineReady = true;
        const status = $('#offline-status');
        if (status) status.textContent = '离线题库已就绪';
      })
      .catch(() => {offlineRegistration=null;toast('离线资源未就绪，请联网后重开。');});
}
boot();
