const assert=require('node:assert/strict');
// 「换个说法」: answer, see the rewording map, leave mid-round, resume, finish.
module.exports=async({page,act,nav,state,store})=>{
  const bank=await page.evaluate(async()=>(await fetch('./data/paraphrase.json')).json());
  const byId=new Map(bank.items.map(i=>[i.id,i]));
  const current=async()=>{const s=await state();return byId.get(s.paraphrase.run.ids[s.paraphrase.run.index]);};

  await nav('learn');
  await page.locator('[data-act=para-open]').click();
  await page.getByRole('heading',{name:'换个说法',exact:true}).waitFor();
  assert.match(await page.locator('.pp-progress').innerText(),new RegExp('0 / '+bank.items.length));
  assert.equal(await page.locator('.pp-kinds li').count(),bank.types.length);
  const before=(await state()).xp;
  await act('para-start');

  // The question hides the reworded phrase until it is answered, and hides the tab bar.
  let item=await current();
  assert.equal(await page.locator('.pp-original mark').count(),0);
  assert(!(await page.locator('#mobile-nav').isVisible()),'focus mode while answering');
  assert.equal(await page.locator('.pp-original [lang=en]').innerText(),item.original);
  await page.locator('[data-act=para-speak]').click();
  await page.waitForFunction(text=>window.played.at(-1)===text,item.original);
  await page.locator('.lesson-option').filter({hasText:item.answer}).click();
  const feedback=page.locator('[data-paraphrase-feedback]');
  await feedback.waitFor();
  assert.match(await feedback.locator('h2').innerText(),/认出来了/);
  assert.equal(await feedback.locator('.pp-side.is-answer mark').innerText(),item.to);
  assert.equal((await feedback.locator('.pp-side:not(.is-answer) mark').innerText()).toLowerCase(),item.from.toLowerCase());
  assert.equal(await page.locator('.lesson-option.is-correct').count(),1);
  assert.match(await page.locator('.lesson-option').filter({hasText:item.trap}).innerText(),/原词陷阱/);
  assert(await page.locator('[data-act=para-next]').isVisible(),'next stays on screen');
  let s=await state();
  assert.equal(s.xp,before+6);assert.equal(s.paraphrase.items[item.id].ok,true);

  // A wrong pick is marked, and the trap explanation is given.
  await act('para-next');
  item=await current();
  await page.locator('.lesson-option').filter({hasText:item.trap}).click();
  await feedback.waitFor();
  assert.match(await feedback.locator('h2').innerText(),/再看一下/);
  assert.equal(await page.locator('.lesson-option.is-wrong').count(),1);
  assert.equal(await feedback.locator('.pp-why').innerText(),item.why);

  // Leaving keeps the round; the practice map offers to continue it.
  await act('para-next');
  await act('para-leave');
  await page.locator('[data-act=para-open]').waitFor();
  assert.match(await page.locator('[data-act=para-open]').innerText(),/继续上一轮 · 3 \/ 10/);
  await page.reload();await page.locator('.habitat').waitFor();
  await nav('learn');await page.locator('[data-act=para-open]').click();
  assert.equal(await page.locator('.lesson-counter').innerText(),'3 / 10');
  assert.equal((await current()).id,(await state()).paraphrase.run.ids[2]);

  // Finish with 不知道 and read the summary.
  for(let i=2;i<10;i++){await act('para-unknown');await act('para-next');}
  await page.getByRole('heading',{name:'本轮完成'}).waitFor();
  assert.equal(await page.locator('.pp-recap li').count(),10);
  assert.equal(await page.locator('.pp-recap li.is-right').count(),1);
  s=await state();
  assert.equal(s.paraphrase.run.right,1);assert.equal(s.xp,before+6+2+8*2);
  assert(await page.locator('#mobile-nav').isVisible(),'the summary is not a focus screen');

  // 先听原文: the original waits behind its recording until the answer, and the choice is kept.
  await act('para-listen');
  assert.equal(await page.locator('[data-act=para-listen]').getAttribute('aria-checked'),'true');
  assert.equal((await state()).paraphrase.listen,true);
  await act('para-start');
  item=await current();
  assert.equal(await page.locator('.pp-original [lang=en]').count(),0,'text hidden while listening');
  await act('para-speak');
  await page.waitForFunction(text=>window.played.at(-1)===text,item.original);
  await act('para-peek');
  assert.equal(await page.locator('.pp-original [lang=en]').innerText(),item.original);
  await page.locator('.lesson-option').filter({hasText:item.answer}).click();
  assert.equal(await page.locator('.pp-original mark').count(),1,'answered: the text returns with its mark');
  await act('para-next');
  assert.equal(await page.locator('.pp-original [lang=en]').count(),0,'the next question hides its text again');
  await act('para-leave');
  await page.locator('[data-act=para-open]').click();
  await page.locator('.pp-original.is-hidden').waitFor();
  await act('para-leave');
  // Turning it off again restores the written original.
  const back=await state();back.paraphrase.run=null;await store(back);
  await nav('learn');await page.locator('[data-act=para-open]').click();
  await act('para-listen');
  assert.equal((await state()).paraphrase.listen,false);
  await act('para-start');
  s=await state();
  assert.equal(s.paraphrase.run.index,0);
  const missed=Object.entries(s.paraphrase.items).filter(([,v])=>!v.ok).map(([id])=>id);
  assert.equal(s.paraphrase.run.ids.filter(id=>missed.includes(id)).length,3,'up to three missed items come back first');
};
