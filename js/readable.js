const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);

// These helpers are only called by answered views or by study cards. The app
// also checks the current study/exam state before routing a playback action.
export function readButton(text,{key='',bank='',seed='',id='',study=false}={}){
  if(!String(text??'').trim()||/^\s*\[[1-4]\]\s*$/.test(text))return '';
  return `<button type="button" lang="zh-Hans" class="read-aloud" data-act="read-aloud" data-text="${esc(text)}" data-key="${esc(key)}" data-bank="${esc(bank)}" data-seed="${esc(seed)}" data-read-id="${esc(id)}" ${study?'data-read-study':''} aria-label="朗读英文：${esc(text)}" aria-pressed="false"><svg class="read-icon" viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h4l5-5v16l-5-5H3zm12 0q3 3 0 6m3-9q6 6 0 12"/></svg><span class="read-label">朗读</span></button>`;
}
export function readable(text,options={}){
  return `<span class="readable-line" data-read-text="${esc(text)}"><span lang="en">${options.html??esc(text)}</span>${readButton(text,options)}</span>`;
}
