import {getLanguage,setLanguage} from '../strings.js';
import {escapeHtml as esc} from './utils.js';
import {photoPreviewUrl} from './hazard-photo-credits.js';

const tagalog={
 'Barangay verification (optional)':'Pagpapatunay sa barangay (opsyonal)',
 'Call the local barangay to help confirm this report. You can continue reviewing without making a call.':'Tawagan ang lokal na barangay upang makatulong sa pagkumpirma ng ulat. Maaari kang magpatuloy sa pagsusuri nang hindi tumatawag.',
 'Call barangay':'Tawagan ang barangay',
 'The saved barangay number is a sample. Calling is unavailable.':'Halimbawa lamang ang nakatalang numero ng barangay. Hindi ito maaaring tawagan.',
 'No operational hotline is configured for this barangay.':'Walang nakatalang magagamit na hotline para sa barangay na ito.',
 'Reports':'Mga ulat','All hazards':'Lahat ng panganib','Public site':'Pampublikong mapa','To public site':'Sa pampublikong mapa','Open public site':'Buksan ang pampublikong mapa','Sign out':'Mag-sign out',
 'Community reports':'Mga ulat ng komunidad','Community oversight':'Pangangasiwa ng komunidad','COMMUNITY OVERSIGHT':'PANGANGASIWA NG KOMUNIDAD','WORKSPACE':'WORKSPACE',
 'A clear view of what needs your attention.':'Makita ang mga ulat na kailangan mong suriin.','Manage the hazards shown on the community map.':'Pamahalaan ang mga panganib sa mapa ng komunidad.',
 'Submitted reports':'Mga isinumiteng ulat','Community submissions':'Mula sa komunidad','Needs review':'Kailangang suriin','Awaiting your decision':'Naghihintay ng iyong pasya','Verified':'Beripikado','Confirmed by an admin':'Kinumpirma ng admin','Marked as fake':'Minarkahang hindi totoo','Hidden from the public map':'Nakatago sa pampublikong mapa',
 'Fake':'Hindi totoo','Refresh':'I-refresh','Grid view':'Grid na ayos','List view':'Listahang ayos','Review status':'Katayuan ng pagsusuri','Report layout':'Ayos ng mga ulat','Search reports':'Maghanap ng ulat','Search title, reference, or barangay':'Hanapin ang pamagat, reference o barangay','Filter risk level':'Piliin ang antas ng panganib','All risk levels':'Lahat ng antas','Live fire':'Kasalukuyang sunog','High':'Mataas','Moderate':'Katamtaman','Low':'Mababa','Not assessed':'Hindi pa nasusuri',
 'Submitted reports only':'Mga isinumiteng ulat lamang','Hazards on the community map':'Mga panganib sa mapa ng komunidad','All sources':'Lahat ng pinagmulan','Community':'Komunidad','Map records':'Mga tala sa mapa','Filter hazard source':'Piliin ang pinagmulan',
 'Your review queue is clear':'Wala nang ulat na kailangang suriin','Your inbox is clear':'Walang laman ang inbox','No matches found':'Walang tumugmang ulat','No hazards to show':'Walang panganib na maipapakita','Try another search or filter.':'Subukan ang ibang paghahanap o filter.','New community reports will appear here.':'Dito lalabas ang mga bagong ulat ng komunidad.','Reviewed reports are in Verified, Fake, and Submitted reports.':'Nasa Beripikado, Hindi totoo at Mga isinumiteng ulat ang mga nasuri na.','Map hazards are in All hazards.':'Nasa Lahat ng panganib ang mga tala sa mapa.','Hazards added to the map will appear here.':'Dito lalabas ang mga panganib na idinagdag sa mapa.',
 'Review report':'Suriin ang ulat','View review':'Tingnan ang pagsusuri','View hazard':'Tingnan ang panganib','View photo ↗':'Tingnan ang larawan ↗','No description was provided.':'Walang ibinigay na paglalarawan.','Previous':'Nakaraan','Next':'Susunod',
 'Human review first':'Pagsusuri ng tao muna','Use your observations and external sources to confirm each report.':'Gamitin ang iyong obserbasyon at ibang sanggunian upang kumpirmahin ang ulat.',
 'Keep Batangas ready.':'Panatilihing handa ang Batangas.','Review what matters. Help the community prepare.':'Suriin ang mahahalagang ulat. Tumulong sa paghahanda ng komunidad.','Review pending reports':'Suriin ang mga naghihintay na ulat',
 'Report analytics':'Estadistika ng mga ulat','Daily':'Arawan','Weekly':'Lingguhan','Monthly':'Buwanan','Report analytics period':'Panahon ng estadistika','Last 90 days':'Huling 90 araw','Scroll horizontally to view all dates':'Mag-scroll pahalang upang makita ang lahat ng petsa','Report trend; scroll horizontally to view all dates':'Trend ng mga ulat; mag-scroll pahalang upang makita ang lahat ng petsa','Date':'Petsa','Week':'Linggo','Month':'Buwan','Reports submitted':'Mga ulat na isinumite','Manila time':'Oras sa Maynila','No reports in this period.':'Walang isinumiteng ulat sa panahong ito.','Loading report analytics…':'Kinukuha ang estadistika…','Could not load report analytics. Try again.':'Hindi makuha ang estadistika. Subukan muli.','Try again':'Subukan muli','View chart data':'Tingnan ang datos ng graph','Period':'Panahon','Reports received':'Mga natanggap na ulat',
 'Recent uploads':'Mga bagong larawan','Latest community report photos':'Mga pinakabagong larawan mula sa komunidad','No uploaded report photos yet.':'Wala pang na-upload na larawan ng ulat.','Photos from new community reports will appear here.':'Dito lalabas ang mga larawan mula sa mga bagong ulat.','Review workspace':'Workspace ng pagsusuri','Back to top':'Bumalik sa itaas',
 'Close report details':'Isara ang detalye ng ulat','Close deletion dialog':'Isara ang pagkumpirma ng pagtanggal','Barangay':'Barangay','Submitted':'Isinumite','Added':'Idinagdag','Reported level':'Iniulat na antas','Location':'Lokasyon','Description':'Paglalarawan','DESCRIPTION':'PAGLALARAWAN','Photo evidence':'Larawang ebidensiya','PHOTO EVIDENCE':'LARAWANG EBIDENSIYA','No photo was submitted.':'Walang isinumiteng larawan.','View full photo ↗':'Tingnan ang buong larawan ↗','Review history':'Kasaysayan ng pagsusuri','Verification notes':'Mga tala sa beripikasyon','Local photo check':'Lokal na pagsusuri ng larawan','Scan for AI-generated content':'Suriin kung gawa ng AI ang larawan','Check photo again':'Suriin muli ang larawan','✓ Mark as verified':'✓ Markahang beripikado','Mark as fake':'Markahang hindi totoo','Cancel':'Kanselahin','Confirm verification':'Kumpirmahin ang beripikasyon','Confirm as fake':'Kumpirmahing hindi totoo','Delete permanently':'Tuluyang burahin','Reason for removal':'Dahilan ng pagtanggal','The hazard no longer exists':'Wala na ang panganib','The report is fake or misleading':'Hindi totoo o mapanlinlang ang ulat','Requested removal':'Hiniling na pagtanggal',
 'Photos stay on this server. The detector is a review signal, not proof of authenticity.':'Nananatili ang mga larawan sa server na ito. Gabay lamang ang detector at hindi patunay ng pagiging tunay.',
 'Verified reports receive a badge on the public map. Reports marked as fake are hidden from it.':'May badge sa pampublikong mapa ang mga beripikadong ulat. Nakatago rito ang mga ulat na minarkahang hindi totoo.',
 'Delete report and hazard from the website':'Burahin ang ulat at panganib sa website','Delete hazard from the website':'Burahin ang panganib sa website','Delete this report?':'Burahin ang ulat na ito?','Delete this hazard?':'Burahin ang panganib na ito?','Verify this report?':'Beripikahin ang ulat na ito?','Mark this report as fake?':'Markahang hindi totoo ang ulat na ito?',
 'This report will leave Needs review and receive a Verified badge on the public map. You can find it in Verified or Submitted reports.':'Aalis ang ulat sa Kailangang suriin at magkakaroon ng Beripikado na badge sa mapa. Makikita ito sa Beripikado o Mga isinumiteng ulat.',
 'This report will leave Needs review and be hidden from the public map. You can still find it in Fake or Submitted reports.':'Aalis ang ulat sa Kailangang suriin at itatago sa mapa. Makikita pa rin ito sa Hindi totoo o Mga isinumiteng ulat.',
 'This permanently removes the hazard pin, its submitted report, and the uploaded photo.':'Tuluyang mabubura ang pin ng panganib, ang ulat nito at ang na-upload na larawan.',
 'What did you confirm with residents, observation, or other sources?':'Ano ang nakumpirma mo mula sa mga residente, obserbasyon o ibang sanggunian?','Saving…':'Sine-save…','Checking image locally…':'Sinusuri ang larawan…','Loading report…':'Kinukuha ang ulat…',
 'Mark as fake and delete':'Markahang hindi totoo at alisin','Mark as fake and delete?':'Markahang hindi totoo at alisin?','Marked as fake':'Minarkahang hindi totoo',
 'This removes the report from the public map. Its photo and details are kept in Fake reports for reference.':'Aalisin ang ulat sa pampublikong mapa. Itatago ang larawan at detalye nito sa mga Hindi totoong ulat bilang sanggunian.',
 'Verified reports receive a badge on the public map. Fake reports are removed from the public map; their photos and details stay in Fake reports.':'May badge sa mapa ang beripikadong ulat. Aalisin sa mapa ang hindi totoong ulat; mananatili ang larawan at detalye nito sa mga Hindi totoong ulat.',
 'Photo and details are kept in Fake reports.':'Nananatili ang larawan at detalye sa mga Hindi totoong ulat.'
};
export function adminText(text){
 if(getLanguage()!=='tl')return text;
 const count=/^(\d+) (submitted reports?|hazards?)( needing review)?$/.exec(text);
 if(count)return `${count[1]} ${count[2].startsWith('submitted')?'isinumiteng ulat':'panganib'}${count[3]?' na kailangang suriin':''}`;
 return tagalog[text]||text;
}

export function analyticsChart(data) {
 const points=data.points||[],max=Math.max(1,...points.map(p=>p.count));
 const width=Math.max(680,80+(points.length-1)*110),right=width-40;
 const x=index=>40+(points.length===1?(width-80)/2:index*(width-80)/(points.length-1)),y=count=>155-count/max*120;
 const formatDate=key=>`${key.slice(5,7)}-${key.slice(8,10)}-${key.slice(0,4)}`;
 const monthFormat=new Intl.DateTimeFormat(getLanguage()==='tl'?'fil-PH':'en-US',{month:'long',year:'numeric',timeZone:'UTC'});
 const labels=points.map(p=>data.period==='monthly'?monthFormat.format(new Date(p.key+'-01T00:00:00Z')):formatDate(p.key));
 const periods=labels;
 const dots=points.map((p,i)=>`${x(i)},${y(p.count)}`).join(' ');
 const text=adminText;
 return `<div class="admin-trend-frame"><svg class="admin-trend-axis" viewBox="0 0 28 200" aria-hidden="true"><text x="0" y="40">${max}</text><text x="8" y="160">0</text></svg><div class="admin-trend-scroll" tabindex="0" role="region" aria-label="${esc(text('Report trend; scroll horizontally to view all dates'))}"><svg class="admin-trend${data.period==='monthly'?'':' admin-trend-dates'}" style="min-width:${width}px" viewBox="0 0 ${width} 200" preserveAspectRatio="none" role="img" aria-label="${esc(text('Reports received'))}: ${data.total}">
 ${[0,1,2].map(i=>`<line x1="40" x2="${right}" y1="${35+i*60}" y2="${35+i*60}" class="admin-chart-grid"/>`).join('')}
 <polyline points="${dots}" class="admin-chart-line"/>
 ${points.map((p,i)=>`<circle cx="${x(i)}" cy="${y(p.count)}" r="${p.count?4:2}" class="admin-chart-dot"><title>${esc(periods[i])}: ${p.count}</title></circle>`).join('')}
 ${labels.map((label,i)=>`<text x="${x(i)}" y="188" text-anchor="${data.period==='monthly'?(i===0?'start':i===points.length-1?'end':'middle'):'middle'}">${esc(label)}</text>`).join('')}</svg></div></div><p class="admin-chart-scroll-hint">${text('Scroll horizontally to view all dates')}</p>
 <details class="admin-chart-data"><summary>${text('View chart data')}</summary><table><caption>${text('Reports received')} · ${text('Manila time')}</caption><thead><tr><th>${text({daily:'Date',weekly:'Week',monthly:'Month'}[data.period])}</th><th>${text('Reports')}</th></tr></thead><tbody>${points.map((p,i)=>`<tr><td>${esc(periods[i])}</td><td>${p.count}</td></tr>`).join('')}</tbody></table></details>`;
}

export function initAdminLiquidControls(root=document) {
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 root.querySelectorAll('#workspace #review-filters,#workspace .admin-view-switch').forEach(group=>{
  if(group.querySelector('.admin-selection-fluid'))return;
  group.classList.add('admin-selection-group');
  const fluid=root.createElement('span');fluid.className='admin-selection-fluid';fluid.setAttribute('aria-hidden','true');group.prepend(fluid);
  let previous=null;
  const update=()=>{
   const active=group.querySelector('button[aria-pressed="true"]');
   if(!active){fluid.hidden=true;return;}
   const box=active.getBoundingClientRect(),parent=group.getBoundingClientRect();
   if(!box.width||!box.height){fluid.hidden=true;return;}
   const next={x:box.left-parent.left-group.clientLeft,y:box.top-parent.top-group.clientTop,w:box.width,h:box.height};
   fluid.hidden=false;fluid.style.cssText=`left:${next.x}px;top:${next.y}px;width:${next.w}px;height:${next.h}px`;
   if(previous&&!reduced.matches&&(previous.x!==next.x||previous.y!==next.y||previous.w!==next.w)){
    fluid.animate([{transform:`translate(${previous.x-next.x}px,${previous.y-next.y}px) scale(${previous.w/next.w},1.08)`},{transform:'scale(1.025,.97)',offset:.72},{transform:'none'}],{duration:440,easing:'cubic-bezier(.22,1,.36,1)'});
   }
   previous=next;
  };
  const schedule=()=>requestAnimationFrame(update);
  new MutationObserver(schedule).observe(group,{subtree:true,attributes:true,attributeFilter:['aria-pressed'],childList:true,characterData:true});
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(schedule).observe(group);
  window.addEventListener('resize',()=>{previous=null;schedule();});
  schedule();
 });
}

export function initAdminDashboard({request,createEmberPuppet,onUnauthorized,onLanguageChange}) {
 const workspace=document.getElementById('workspace'),content=workspace.querySelector('.admin-content');
 const panel=document.createElement('section');panel.className='admin-dashboard-overview';panel.setAttribute('aria-label','Report overview');
 panel.innerHTML=`<section class="admin-welcome-panel"><div><p class="admin-welcome-kicker">EmbeReady · Batangas City</p><h2>Keep Batangas ready.</h2><p>Review what matters. Help the community prepare.</p><button type="button" data-review-filter="pending" class="admin-primary">Review pending reports <span aria-hidden="true">↗</span></button></div><div class="admin-welcome-ember" aria-hidden="true"></div></section>
 <div class="admin-overview-grid"><section class="admin-analytics" aria-labelledby="admin-analytics-title"><header><div><h2 id="admin-analytics-title">Report analytics</h2><p class="admin-period-caption"></p></div><label class="admin-period-label"><select id="admin-analytics-period" aria-label="Report analytics period"><option value="daily">Daily</option><option value="weekly" selected>Weekly</option><option value="monthly">Monthly</option></select></label></header><div class="admin-chart-summary"><strong id="admin-period-total">—</strong><span>Reports submitted</span></div><p class="admin-overview-message" role="status">Loading report analytics…</p><button type="button" class="admin-overview-retry admin-secondary" hidden>Try again</button><div class="admin-chart-container"></div></section>
 <section class="admin-recent" aria-labelledby="admin-recent-title"><header><h2 id="admin-recent-title">Recent uploads</h2><p>Latest community report photos</p></header><div class="admin-recent-photos"></div></section></div>`;
 content.querySelector('.admin-page-heading').after(panel);panel.querySelector('.admin-welcome-ember').append(createEmberPuppet('admin-dashboard-puppet'));
 const side=document.createElement('aside');side.className='admin-overview-side';
 side.append(workspace.querySelector('#admin-metrics'),panel.querySelector('.admin-recent'));
 const analytics=panel.querySelector('.admin-analytics');panel.querySelector('.admin-overview-grid').replaceWith(analytics);panel.append(side);
 const controls=document.createElement('div');controls.className='admin-dashboard-language language-switch';controls.setAttribute('role','group');controls.setAttribute('aria-label','Language');
 controls.innerHTML='<button type="button" data-admin-language="en">English</button><button type="button" data-admin-language="tl">Tagalog</button>';
 workspace.querySelector('.admin-top-actions').prepend(controls);
 const nav=workspace.querySelector('.admin-sidebar nav'),fluid=document.createElement('span');fluid.className='admin-nav-fluid';fluid.setAttribute('aria-hidden','true');nav.prepend(fluid);
 const railBrand=document.createElement('a');railBrand.className='admin-rail-brand';railBrand.href='/admin';railBrand.setAttribute('aria-label','EmbeReady admin');railBrand.innerHTML='<img src="/images/ember-icon.png" width="40" height="40" alt="">';nav.prepend(railBrand);
 nav.querySelectorAll('[data-section]').forEach(button=>{
  const label=button.dataset.section==='reports'?'Reports':'All hazards';button.setAttribute('aria-label',label);button.title=label;
  for(const node of [...button.childNodes])if(node.nodeType===Node.TEXT_NODE&&node.textContent.trim()){const span=document.createElement('span');span.className='admin-rail-label';span.textContent=node.textContent;node.replaceWith(span);}
 });
 const exit=workspace.querySelector('#sign-out');exit.classList.add('admin-rail-exit');exit.title='Sign out';nav.append(exit);
 const motion=matchMedia('(prefers-reduced-motion: reduce)');
 let previousRect=null;
 const updateNav=()=>{
  const active=nav.querySelector('[aria-current="page"]');if(!active)return;
  const box=active.getBoundingClientRect(),parent=nav.getBoundingClientRect(),compact=matchMedia('(max-width: 650px)').matches;
  const next={x:compact?box.left-parent.left:18,y:box.top-parent.top,w:compact?box.width:parent.width-18,h:box.height};
  fluid.style.cssText=`left:${next.x}px;top:${next.y}px;width:${next.w}px;height:${next.h}px`;
  if(previousRect&&!motion.matches&&(previousRect.x!==next.x||previousRect.y!==next.y))fluid.animate([{transform:`translate(${previousRect.x-next.x}px,${previousRect.y-next.y}px) scale(.92,1.1)`},{transform:'translate(0,0) scale(1.035,.96)',offset:.7},{transform:'none'}],{duration:520,easing:'cubic-bezier(.22,1,.36,1)'});
  previousRect=next;
 };
 const textNodes=new WeakMap(),attributes=new WeakMap();let translating=false;
 const translate=(root=workspace)=>{
  if(translating)return;translating=true;
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
  while(walker.nextNode()){
   const node=walker.currentNode;if(node.parentElement.closest('h2[id="review-title"],.admin-card-description,.admin-evidence-description,.admin-report-card h2,.admin-recent-photos,textarea,.admin-decision-report,#delete-description'))continue;
   const current=node.data,trim=current.trim(),known=textNodes.get(node);
   const original=known&&(trim===known.en||trim===known.tl)?known.en:trim;
   if(!tagalog[original]&&!/^(\d+) (submitted reports?|hazards?)( needing review)?$/.test(original))continue;
   const translated=adminText(original);textNodes.set(node,{en:original,tl:tagalog[original]||adminText(original)});
   if(trim!==translated)node.data=current.replace(trim,translated);
  }
  root.querySelectorAll('[aria-label],[placeholder],[title]').forEach(el=>{
   let originals=attributes.get(el);if(!originals){originals={};attributes.set(el,originals);}
   for(const key of ['aria-label','placeholder','title']){const current=el.getAttribute(key);if(!current)continue;const original=originals[key]||current;if(tagalog[original]){originals[key]=original;const value=adminText(original);if(current!==value)el.setAttribute(key,value);}}
  });
  translating=false;
 };
 let version=0,data=null,disposed=false,chartSignature='',photoSignature='';
 const selector=panel.querySelector('#admin-analytics-period'),message=panel.querySelector('.admin-overview-message'),retry=panel.querySelector('.admin-overview-retry');
 function render(){
  const period=selector.value;
  panel.querySelector('.admin-period-caption').textContent=adminText('Last 90 days')+' · '+adminText('Manila time');
  if(!data)return;
  panel.querySelector('#admin-period-total').textContent=String(data.total);
  const graph=panel.querySelector('.admin-chart-container'),chartKey=JSON.stringify([data.period,data.total,data.points,getLanguage()]);
  if(chartSignature!==chartKey||!graph.firstElementChild){
   const expanded=graph.querySelector('details')?.open;
   const scrollLeft=graph.querySelector('.admin-trend-scroll')?.scrollLeft;
   graph.innerHTML=analyticsChart(data);chartSignature=chartKey;
   const scroll=graph.querySelector('.admin-trend-scroll');scroll.scrollLeft=scrollLeft??scroll.scrollWidth;
   if(expanded)graph.querySelector('details').open=true;
  }
  const photos=data.recent_uploads||[];
  const gallery=panel.querySelector('.admin-recent-photos'),photoKey=JSON.stringify([photos,getLanguage()]);
  if(photoSignature!==photoKey||!gallery.firstElementChild){
   gallery.innerHTML=photos.length?photos.map(row=>`<button type="button" class="admin-recent-photo" data-review-id="${Number(row.id)}"><img src="${esc(photoPreviewUrl(row.photo_url))}" alt="${esc(row.title)}" loading="lazy" width="80" height="80"><span><strong>${esc(row.title)}</strong><small>${esc(row.barangay)}</small><time datetime="${esc(row.submitted_at)}">${new Intl.DateTimeFormat(getLanguage()==='tl'?'fil-PH':'en-PH',{month:'short',day:'numeric',timeZone:'Asia/Manila'}).format(new Date(row.submitted_at.includes('T')?row.submitted_at:row.submitted_at.replace(' ','T')+'Z'))}</time></span><span aria-hidden="true">↗</span></button>`).join(''):`<div class="admin-recent-empty"><p>${adminText('No uploaded report photos yet.')}</p><span>${adminText('Photos from new community reports will appear here.')}</span></div>`;
   photoSignature=photoKey;
  }
  translate(panel);
 }
 async function load(silent=false,{force=false}={}){
  const current=++version;disposed=false;retry.hidden=true;
  if(!silent){message.textContent=adminText('Loading report analytics…');message.hidden=false;panel.querySelector('.admin-chart-container').setAttribute('aria-busy','true');}
  try{
   const response=await request('/overview?period='+selector.value);
   if(current!==version||disposed||(silent&&!force&&panel.contains(document.activeElement)))return;
   data=response.data;message.textContent=data.total?'':adminText('No reports in this period.');message.hidden=Boolean(data.total);render();
  }catch(error){
   if(current!==version||disposed)return;
   if(error.status===401){onUnauthorized();return;}
   message.textContent=adminText('Could not load report analytics. Try again.');message.hidden=false;retry.hidden=false;
  }finally{if(current===version)panel.querySelector('.admin-chart-container').removeAttribute('aria-busy');}
 }
 selector.addEventListener('change',()=>{data=null;panel.querySelector('#admin-period-total').textContent='—';panel.querySelector('.admin-chart-container').replaceChildren();render();load();});
 retry.addEventListener('click',()=>load());
 controls.querySelectorAll('button').forEach(button=>button.addEventListener('click',()=>setLanguage(button.dataset.adminLanguage)));
 const language=()=>{controls.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.adminLanguage===getLanguage())));document.documentElement.lang=getLanguage();render();translate();document.querySelectorAll('dialog').forEach(dialog=>translate(dialog));onLanguageChange();requestAnimationFrame(updateNav);};
 window.addEventListener('language:changed',language);
 const observer=new MutationObserver(()=>{translate();document.querySelectorAll('dialog[open]').forEach(dialog=>translate(dialog));});
 observer.observe(workspace,{subtree:true,childList:true,characterData:true});
 document.querySelectorAll('dialog').forEach(dialog=>observer.observe(dialog,{subtree:true,childList:true,characterData:true}));
 window.addEventListener('resize',()=>{previousRect=null;updateNav();});
 language();
 initAdminLiquidControls();
 return {load,removeHazard(id){version++;if(data){data.recent_uploads=(data.recent_uploads||[]).filter(row=>row.id!==id);render();}},clear(){disposed=true;version++;data=null;panel.querySelector('#admin-period-total').textContent='—';panel.querySelector('.admin-chart-container').replaceChildren();panel.querySelector('.admin-recent-photos').replaceChildren();},setSection(section){panel.hidden=section!=='reports';requestAnimationFrame(updateNav);}};
}
