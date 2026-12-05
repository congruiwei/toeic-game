const assert=require('node:assert/strict'),crypto=require('node:crypto');
// 「音变」: waits for its recordings, then plays the natural take for the gap,
// answers, compares careful and natural takes, leaves mid-round, resumes, finishes.
module.exports=async({page,context,act,nav,state})=>{
  const bank=await page.evaluate(async()=>(await fetch('./data/sounds.json')).json());
  const byId=new Map(bank.items.map(i=>[i.id,i]));
  const option=text=>page.getByRole('button',{name:new RegExp('^[A-D] '+text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$')});
  const current=async()=>{const s=await state();return byId.get(s.sounds.run.ids[s.sounds.run.index]);};

  // Before the recordings are published the page explains and does not start.
  await nav('learn');
  await page.locator('[data-act=snd-open]').click();
  await page.getByRole('heading',{name:'音变',exact:true}).waitFor();
  assert(await page.locator('[data-act=snd-start]').isDisabled());
  assert.match(await page.locator('.snd-pending').innerText(),/录音还在准备中/);
  assert.match(await page.locator('.snd-note').innerText(),/Kokoro/,'device speech is set, so the page says it will not be used');
  assert.equal(await page.locator('.pp-kinds li').count(),bank.types.length);
  assert.equal(await page.locator('.snd-example .snd-map mark').count()>0,true);

  // Publish a pack whose careful and natural takes have their own files.
  const manifest=await page.evaluate(async()=>(await fetch('./data/audio/manifest.json')).json());
  const src=key=>`./audio/generated/en/af_bella/${crypto.createHash('sha256').update(key).digest('hex').slice(0,32)}.m4a`;
  const clips={};
  for(const item of bank.items)for(const take of ['careful','natural'])
    clips[`${item.id}/${take}`]={text:item.text,language:'en',voiceId:'af_bella',required:true,src:src(`${item.id}/${take}`),duration:1.6,bytes:2000,sha256:'a'.repeat(64)};
  const body=JSON.stringify({version:1,sourceSha256:manifest.sourceSha256,bank:'sounds',language:'en',clips});
  manifest.packs.push({bank:'sounds',language:'en',src:'./data/audio/en/sounds.json',count:Object.keys(clips).length,complete:true,
    bytes:Buffer.byteLength(body),sha256:crypto.createHash('sha256').update(body).digest('hex')});
  await page.route('**/data/audio/manifest.json',route=>route.fulfill({contentType:'application/json',body:JSON.stringify(manifest)}));
  await page.route('**/data/audio/en/sounds.json',route=>route.fulfill({contentType:'application/json',body}));
  await context.addInitScript(()=>{
    window.mediaPlays=[];
    HTMLMediaElement.prototype.play=function(){if(!this.src.startsWith('data:'))window.mediaPlays.push(this.src);return Promise.resolve();};
    HTMLMediaElement.prototype.load=function(){};HTMLMediaElement.prototype.pause=function(){};
  });
  await page.reload();await page.locator('.habitat').waitFor();
  await nav('learn');await page.locator('[data-act=snd-open]').click();
  await page.locator('[data-act=snd-start]:not([disabled])').waitFor();
  const heard=async key=>page.waitForFunction(end=>window.mediaPlays.some(s=>s.endsWith(end)),src(key).slice(1));
  await page.locator('.snd-example [data-act=snd-demo][data-take=careful]').click();
  await heard('snd-001/careful');

  const before=(await state()).xp;
  await act('snd-start');
  let item=await current();
  assert(!(await page.locator('#mobile-nav').isVisible()),'focus mode while answering');
  assert.equal(await page.locator('.snd-line mark').count(),0,'the gap hides the words');
  assert.equal(await page.locator('.snd-gap').count(),1);
  await act('snd-play');
  await heard(item.id+'/natural');
  await option(item.focus).click();
  const feedback=page.locator('[data-sounds-feedback]');
  await feedback.waitFor();
  assert.match(await feedback.locator('h2').innerText(),/听出来了/);
  assert.equal(await page.locator('.snd-line mark').innerText(),item.focus);
  assert(await feedback.locator('.snd-row.is-heard mark').count()>0||item.type==='elision');
  assert.match(await feedback.locator('.snd-ipa').innerText(),new RegExp(item.ipa));
  await feedback.locator('[data-take=careful]').click();
  await heard(item.id+'/careful');
  let s=await state();
  assert.equal(s.xp,before+5);assert.equal(s.sounds.items[item.id].ok,true);

  // A wrong pick is marked and explained.
  await act('snd-next');
  item=await current();
  const wrong=item.options.find(o=>o!==item.focus);
  await option(wrong).click();
  await feedback.waitFor();
  assert.match(await feedback.locator('h2').innerText(),/再对照听一遍/);
  assert.equal(await page.locator('.lesson-option.is-wrong').count(),1);
  assert.equal(await feedback.locator('.pp-why').innerText(),item.why);

  // Leaving keeps the round; the practice map offers to continue it.
  await act('snd-next');
  await act('snd-leave');
  await page.locator('[data-act=snd-open]').waitFor();
  assert.match(await page.locator('[data-act=snd-open]').innerText(),/继续上一轮 · 3 \/ 10/);
  await page.reload();await page.locator('.habitat').waitFor();
  await nav('learn');await page.locator('[data-act=snd-open]').click();
  assert.equal(await page.locator('.lesson-counter').innerText(),'3 / 10');

  for(let i=2;i<10;i++){await act('snd-unknown');await act('snd-next');}
  await page.getByRole('heading',{name:'本轮完成'}).waitFor();
  assert.equal(await page.locator('.pp-recap li').count(),10);
  assert.equal(await page.locator('.pp-recap li.is-right').count(),1);
  s=await state();
  assert.equal(s.xp,before+5+2+8*2);
  assert(await page.locator('#mobile-nav').isVisible(),'the summary is not a focus screen');
};
