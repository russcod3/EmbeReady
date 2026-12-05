import { escapeHtml as esc } from './utils.js';
import { createEmberPuppet } from './ember-puppet.js';
import { initTheme } from './theme.js';
import { initWelcomeBackground } from './welcome-background.js';
import { photoCaptionMarkup, photoPreviewUrl } from './hazard-photo-credits.js';
import { openPhotoViewer } from './photo-viewer.js';
import { initAdminDashboard } from './admin-dashboard.js';

const el = id => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let dashboard=null;
let assessmentTimer;
const assessmentRequests=new Set();
const assessmentSelection=new Set();
let assessingBatch=false;
const unavailableFeedback=new Map();
const statusLabels = { pending:'Needs review', verified:'Verified', fake:'Fake' };
const riskLabels = { low:'Low', moderate:'Moderate', heavy:'High', live:'Live fire' };
const dateFormat = new Intl.DateTimeFormat('en-PH', {dateStyle:'medium',timeZone:'Asia/Manila'});
const state = { authorized:false, section:'reports', status:'pending', level:'all', source:'all', query:'', page:1, pages:1, total:0, counts:{all:0,pending:0,verified:0,fake:0}, records:[], review:null, pendingDecision:null, saving:false, deleting:false, pendingDelete:null, loading:false, request:0, detailRequest:0, signature:'', view:'grid', scanning:null };
const icons = {
    trash:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg>',
    pin:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z"/><circle cx="12" cy="10" r="2"/></svg>'
};
function date(value) {
    if (!value) return '—';
    const parsed = new Date(value.includes('T') ? value : value.replace(' ','T')+'Z');
    return Number.isNaN(parsed.getTime()) ? '—' : dateFormat.format(parsed);
}
function message(id, value = '') { el(id).textContent=value; el(id).hidden=!value; }
let toastTimer;
function toast(value) { el('admin-toast').textContent=value; el('admin-toast').hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(()=>{el('admin-toast').hidden=true;},7000); }
async function request(path, method='GET', body) {
    const response = await fetch('/api/admin'+path, {method,credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(path.endsWith('/photo-scan')?110000:20000),headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
    const result = await response.json();
    if (!response.ok) { const error=new Error(result.error||'The request could not be completed.');error.status=response.status;error.data=result.data;throw error; }
    return result;
}
function showLogin(error='') {
    for(const feedback of unavailableFeedback.values()){clearTimeout(feedback.timer);feedback.animation?.cancel();feedback.node.classList.remove('admin-card-selection-denied');}
    unavailableFeedback.clear();
    clearTimeout(assessmentTimer);assessmentSelection.clear();
    dashboard?.clear();
    el('password').value=''; el('password').type='password';
    el('password-visibility').setAttribute('aria-pressed','false');
    el('password-visibility').setAttribute('aria-label','Show password');
    state.authorized=false; state.request++; state.detailRequest++; state.review=null; state.pendingDecision=null; state.records=[]; state.signature='';
    el('workspace').hidden=true; el('workspace').classList.remove('is-active');
    el('view-landing').hidden=false; el('view-landing').classList.add('is-active');
    for(const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
    message('login-message',error); el('reports').replaceChildren(); el('full-photo').removeAttribute('src');
}
async function showWorkspace() {
    state.authorized=true;
    el('view-landing').classList.remove('is-active'); el('view-landing').hidden=true;
    el('workspace').hidden=false; el('workspace').classList.add('is-active');
    await loadCollection();
    if(state.authorized)dashboard?.load();
}
function updateControls() {
    dashboard?.setSection(state.section);
    const reports=state.section==='reports';
    if(!reports&&state.status==='fake')state.status='all';
    el('review-filters').hidden=false;
    el('admin-assessment-tools').hidden=!isVerifiedSection();
    if(!isVerifiedSection())assessmentSelection.clear();
    el('workspace-title').textContent=reports?'Community reports':'All hazards';
    el('workspace-subtitle').textContent=reports?'A clear view of what needs your attention.':'Manage the hazards shown on the community map.';
    el('example-note').textContent=reports?'Submitted reports only':'Hazards on the community map';
    el('source-filter').hidden=reports;
    document.querySelectorAll('[data-section]').forEach(button=>{if(button.dataset.section===state.section)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');});
    document.querySelectorAll('#review-filters [data-review-filter]').forEach(button=>{
        button.hidden=!reports&&button.dataset.reviewFilter==='fake';
        button.setAttribute('aria-pressed',String(button.dataset.reviewFilter===state.status));
    });
    document.querySelectorAll('#admin-metrics [data-review-filter]').forEach(button=>button.setAttribute('aria-pressed',String(reports&&button.dataset.reviewFilter===state.status)));
    document.querySelectorAll('[data-view]').forEach(button=>{if(button.tagName==='BUTTON')button.setAttribute('aria-pressed',String(button.dataset.view===state.view));});
    el('reports').dataset.view=state.view;
}
function photoUrl(row) {
    return row.has_photo && typeof row.photo_url==='string' && /^\/uploads\/(user|seed)\/[a-zA-Z0-9._/-]+$/.test(row.photo_url) && !row.photo_url.includes('..') ? row.photo_url : null;
}
const assessmentComplete=row=>Boolean(row?.assessment||row?.ai_status==='completed'||row?.assessment_request?.state==='completed'||row?.assessment_request?.code==='AI_ALREADY_ASSESSED');
const canReviewPending=row=>Boolean(row?.can_review&&row.review_status==='pending');
const isVerifiedSection=()=>state.section==='reports'&&state.status==='verified';
const canAssess=row=>row?.review_status==='verified'&&!assessmentComplete(row)&&Boolean(row.assessment_request?.can_request);
const canSelectAssessment=row=>isVerifiedSection()&&canAssess(row)&&!assessmentRequests.has(row.id);
const cardLabel=row=>assessmentComplete(row)?`${row.title}. Assessment already done. Cannot select for batch AI assessment.`:`${row.title}. ${assessmentSelection.has(row.id)?'Selected':'Not selected'} for batch AI assessment.`;
function showCompletedSelectionFeedback(row) {
    toast("Assessment already done. This report can't be selected.");
    const node=document.querySelector('.admin-report-card[data-hazard-id="'+row.id+'"]');if(!node)return;
    const previous=unavailableFeedback.get(row.id);
    if(previous){clearTimeout(previous.timer);previous.animation?.cancel();}
    node.dataset.assessmentSelected='false';node.dataset.cardSelectable='false';node.setAttribute('aria-label',cardLabel(row));
    node.classList.add('admin-card-selection-denied');
    let animation;
    if(!reduced.matches&&typeof node.animate==='function'){
        animation=node.animate([{transform:'translateX(0)'},{transform:'translateX(-4px)'},{transform:'translateX(4px)'},{transform:'translateX(-3px)'},{transform:'translateX(3px)'},{transform:'translateX(0)'}],{duration:340,easing:'ease-in-out'});
        animation.finished.catch(()=>{});
    }
    const feedback={node,animation,timer:null};
    feedback.timer=setTimeout(()=>{
        if(unavailableFeedback.get(row.id)!==feedback)return;
        node.classList.remove('admin-card-selection-denied');animation?.cancel();unavailableFeedback.delete(row.id);
    },850);
    unavailableFeedback.set(row.id,feedback);
}
function cardAssessmentAction(row) {
    const pending=assessmentRequests.has(row.id)||['queued','processing'].includes(row.assessment_request?.state);
    if(assessmentComplete(row)||row.review_status!=='verified'||(!row.assessment_request?.eligible&&!pending))return '';
    return `<button type="button" class="admin-assessment-run" data-run-assessment="${row.id}" ${!canAssess(row)||pending||assessingBatch?'disabled':''} aria-busy="${pending}" aria-label="${esc(pending?'Assessment in progress for '+row.title:'Run AI Assessment for '+row.title)}">${pending?'Assessment in progress…':'Run AI Assessment'}</button>`;
}
function risk(row) { return row.status==='active'?'live':row.reported_level||row.assessed_level||row.risk_level; }
function badges(row) {
    const level=risk(row), status=row.review_status;
    const action=row.assessment_request;
    const assessmentStatus=assessmentComplete(row)?'Assessment ready':action?.code==='AI_VERIFICATION_REQUIRED'?'Verify before AI':action&&(action.eligible||action.code==='AI_ALREADY_ASSESSED')
        ?action.state==='completed'?'Assessment ready':['queued','processing'].includes(action.state)?'Assessing':action.state==='not_started'?'Awaiting admin assessment':'Assessment unavailable':'';
    return `<span class="admin-badge admin-risk-${esc(level)}">${riskLabels[level]||'Not assessed'}</span>${status==='example'?'':`<span class="admin-badge admin-review-${esc(status)}">${status==='verified'?'✓ ':''}${statusLabels[status]||'Needs review'}</span>`}${assessmentStatus?`<span class="admin-badge">${assessmentStatus}</span>`:''}${status==='fake'?`<span class="admin-badge admin-deleted-badge" title="Deleted from the public map. Evidence retained.">${icons.trash}Deleted</span>`:''}`;
}
function card(row) {
    const photo=photoUrl(row);
    return `<article class="admin-report-card" data-hazard-id="${row.id}" role="group" aria-label="${esc(cardLabel(row))}" data-assessment-selected="${assessmentSelection.has(row.id)}" data-card-selectable="${canSelectAssessment(row)}" ${canSelectAssessment(row)||(isVerifiedSection()&&assessmentComplete(row))?'tabindex="0" aria-describedby="assessment-selection-help"':''}>
        ${photo?`<div class="admin-card-photo"><img src="${esc(photoPreviewUrl(photo))}" alt="Evidence for ${esc(row.title)}" loading="lazy" decoding="async"><button type="button" data-photo-id="${row.id}">View photo ↗</button></div>`:''}
        <div class="admin-card-body"><div class="admin-card-badges">${badges(row)}</div><h2>${esc(row.title)}</h2><p class="admin-card-description">${esc(row.description||'No description was provided.')}</p>
        <div class="admin-card-meta"><span class="admin-card-location">${icons.pin}${esc(row.barangay)}</span><span class="admin-card-reference"><span>${esc(row.ref_number||row.ref_code)}</span><span>${date(row.submitted_at||row.created_at)}</span></span></div>
        <div class="admin-card-actions">${cardAssessmentAction(row)}<button type="button" data-review-id="${row.id}">${row.can_review?(row.review_status==='pending'?'Review report':'View details'):'View hazard'} <span aria-hidden="true">↗</span></button>${row.review_status==='fake'?'':`<button type="button" class="admin-icon-button" data-delete-id="${row.id}" aria-label="Delete ${esc(row.title)}">${icons.trash}</button>`}</div></div></article>`;
}
function invalidateCollection() {
    state.request++;state.loading=false;
    el('refresh').disabled=false;el('reports').removeAttribute('aria-busy');
}
function updateAssessmentSelection() {
    const button=el('assess-selected');if(!button)return;
    button.disabled=assessingBatch||assessmentSelection.size===0;
    button.textContent=assessingBatch?'Queueing assessments…':`Run AI for selected (${assessmentSelection.size})`;
    const available=state.records.filter(row=>canSelectAssessment(row));
    const select=el('select-assessments');
    if(select){select.disabled=assessingBatch||!available.length;select.textContent=available.length&&available.every(row=>assessmentSelection.has(row.id))?'Clear selection':'Select verified on this page';}
}
function toggleAssessmentSelection(id) {
    if(!isVerifiedSection()||assessingBatch)return;
    const row=state.records.find(row=>row.id===Number(id));if(!row)return;
    if(assessmentComplete(row)){assessmentSelection.delete(row.id);updateAssessmentSelection();showCompletedSelectionFeedback(row);return;}
    if(!canSelectAssessment(row))return;
    if(assessmentSelection.has(row.id))assessmentSelection.delete(row.id);else assessmentSelection.add(row.id);
    updateAssessmentSelection();
    for(const node of document.querySelectorAll('.admin-report-card[data-hazard-id]')){
        const record=state.records.find(item=>item.id===Number(node.dataset.hazardId));if(!record)continue;
        node.dataset.assessmentSelected=String(assessmentSelection.has(record.id));node.setAttribute('aria-label',cardLabel(record));
    }
}
function selectCardFromEvent(event) {
    if(!isVerifiedSection())return;
    const target=event.target,card=target.closest('.admin-report-card[data-hazard-id]');if(!card)return;
    if(event.type==='keydown'){
        if(target!==card||![' ','Enter'].includes(event.key))return;
        event.preventDefault();
    }else{
        if(!target.matches('.admin-report-card,.admin-card-body,.admin-card-actions,.admin-card-badges,.admin-card-meta'))return;
        if(target.closest('button,a,input,select,textarea,label,[contenteditable="true"]')||window.getSelection?.()?.toString())return;
    }
    toggleAssessmentSelection(card.dataset.hazardId);
}
async function assessCard(id) {
    const row=state.records.find(item=>item.id===Number(id));
    if(!state.authorized||assessingBatch||!canAssess(row)||assessmentRequests.has(row.id))return;
    assessmentRequests.add(row.id);assessmentSelection.delete(row.id);renderCollection();
    try {
        const {data}=await request('/assessments/'+row.id+'/try','POST',{});
        if(!state.authorized)return;
        const current=state.records.find(item=>item.id===row.id);
        if(current){current.assessment_request=data;current.ai_status=data.state;}
        if(state.review?.id===row.id&&el('review-dialog').open){state.review.assessment_request=data;state.review.ai_status=data.state;renderAdminAssessment(state.review);}
        toast('AI assessment queued for '+row.title+'.');
    } catch(error) {
        if(error.status===401){showLogin('Your session ended. Sign in again.');return;}
        if(!state.authorized)return;
        const current=state.records.find(item=>item.id===row.id);
        if(current&&error.data){current.assessment_request=error.data;current.ai_status=error.data.state;}
        message('collection-message',error.message);
    } finally {assessmentRequests.delete(row.id);if(state.authorized)renderCollection();}
}
async function assessSelected() {
    if(!state.authorized||!isVerifiedSection()||assessingBatch||!assessmentSelection.size)return;
    const ids=[...assessmentSelection];assessingBatch=true;renderCollection();message('assessment-batch-message');
    try {
        const {data}=await request('/assessments/batch','POST',{ids});
        if(!state.authorized)return;
        for(const result of data.results)if(result.accepted)assessmentSelection.delete(result.id);
        message('assessment-batch-message',`${data.accepted} assessment${data.accepted===1?'':'s'} queued. ${data.results.length-data.accepted} could not be queued; open those reports for details. Verification decisions stay unchanged.`);
        await loadCollection(true,{force:true});
    } catch(error) {if(error.status===401)showLogin('Your session ended. Sign in again.');else message('assessment-batch-message',error.message);}
    finally {assessingBatch=false;if(state.authorized)renderCollection();}
}
function renderCollection() {
    for(const id of assessmentSelection)if(!state.records.some(row=>row.id===id&&canSelectAssessment(row)))assessmentSelection.delete(id);
    updateAssessmentSelection();
    for(const key of ['all','pending','verified','fake'])el('count-'+key).textContent=String(state.counts[key]);
    el('nav-pending').textContent=String(state.counts.pending);
    const signature=JSON.stringify([state.section,state.status,state.level,state.source,state.query,state.page,state.records,[...assessmentSelection]]);
    if(state.signature!==signature) { el('reports').innerHTML=state.records.map(card).join('');state.signature=signature; }
    el('empty-state').hidden=state.total>0;
    const clearQueue=state.section==='reports'&&state.status==='pending'&&!state.query&&state.level==='all';
    el('empty-state').querySelector('h2').textContent=clearQueue?'Your review queue is clear':state.query||state.status!=='all'||state.level!=='all'?'No matches found':state.section==='reports'?'Your inbox is clear':'No hazards to show';
    el('empty-state').querySelector('p').innerHTML=clearQueue?'New community reports will appear here.<br>Reviewed reports are in Verified, Fake, and Submitted reports.':state.query||state.status!=='all'||state.level!=='all'?'Try another search or filter.':state.section==='reports'?'New community reports will appear here.<br>Map hazards are in All hazards.':'Hazards added to the map will appear here.';
    el('result-count').textContent=state.total+' '+(state.section==='reports'?'submitted report':'hazard')+(state.total===1?'':'s')+(state.status==='pending'?' needing review':'');
    el('pagination').hidden=state.pages<=1;el('page-number').textContent=`${state.page} / ${state.pages}`;
    el('previous').disabled=state.page<=1;el('next').disabled=state.page>=state.pages;
}
function updateSavedRecord(previous, saved=null) {
    invalidateCollection();
    if(previous.can_review) {
        if(previous.review_status!==saved?.review_status) {
            if(previous.review_status in state.counts)state.counts[previous.review_status]=Math.max(0,state.counts[previous.review_status]-1);
            if(saved?.review_status in state.counts)state.counts[saved.review_status]++;
        }
        if(!saved)state.counts.all=Math.max(0,state.counts.all-1);
    }
    const before=state.records.length;
    const visibleSaved=saved&&!(state.section==='hazards'&&saved.review_status==='fake');
    state.records=state.records.flatMap(row=>row.id!==previous.id?[row]:visibleSaved&&(state.status==='all'||saved.review_status===state.status)?[saved]:[]);
    state.total=Math.max(state.records.length,state.total-(before-state.records.length));
    state.pages=Math.max(1,Math.ceil(state.total/24));state.page=Math.min(state.page,state.pages);
    renderCollection();
}
function refreshAfterChange() {
    if(!state.authorized)return;
    el('refresh').focus();
    void loadCollection(true,{force:true});
    dashboard?.load(true,{force:true});
}
async function loadCollection(silent=false,{force=false}={}) {
    if(!state.authorized||state.saving||state.deleting)return;
    const version=++state.request;
    state.loading=true; updateControls();
    el('refresh').disabled=true;
    if(!silent) { el('reports').setAttribute('aria-busy','true'); message('collection-message'); }
    try {
        const query=new URLSearchParams({q:state.query,status:state.status,level:state.level,source:state.source,page:String(state.page)});
        const data=await request((state.section==='reports'?'/dashboard':'/hazards')+'?'+query);
        // Background refreshes defer while a report control is in use.
        if(version!==state.request || (silent && !force && el('reports').contains(document.activeElement)))return;
        if(!silent)assessmentSelection.clear();
        state.records=data.data;state.page=data.page;state.pages=data.pages;state.total=data.total;state.counts={...data.counts};
        renderCollection();
    } catch(error) {
        if(version!==state.request)return;
        if(error.status===401)showLogin('Your session ended. Sign in again.');else message('collection-message',error.message);
    } finally { if(version===state.request) { state.loading=false;el('refresh').disabled=false;el('reports').removeAttribute('aria-busy'); } }
}
function closeDialog(dialog) {
    if(!dialog.open||dialog.dataset.busy==='true')return;
    if(reduced.matches){dialog.close();return;}
    if(dialog.dataset.closing)return;
    dialog.dataset.closing='true';
    const animation=dialog.animate([{opacity:1,transform:'translateY(0) scale(1)'},{opacity:0,transform:'translateY(9px) scale(.99)'}],{duration:170,easing:'ease-in',fill:'forwards'});
    animation.finished.then(()=>{dialog.close();animation.cancel();delete dialog.dataset.closing;});
}
function selected(id) { return state.review?.id===Number(id)?state.review:state.records.find(row=>row.id===Number(id)); }
function showPhoto(id) {
    const row=selected(id),url=row&&photoUrl(row);if(!url)return;
    openPhotoViewer({src:url,title:row.title,reference:row.ref_code,trigger:document.activeElement});
}
function scanMarkup(scan,allowDecision=canReviewPending(state.review)) {
    if(!scan)return '';
    return `<div class="admin-scan-result" data-flagged="${scan.flagged}"><strong>${scan.flagged?'Potential AI-generated image':'No strong AI signal'} · ${Math.round(scan.ai_score*100)}%</strong><span>${scan.flagged?'Above the 50% review threshold. Confirm it with your own sources.':'Below the 50% review threshold. This does not verify the report.'}</span>${scan.flagged&&allowDecision?'<button type="button" data-decision="dismissed">Mark as fake and delete</button>':''}</div>`;
}
function reviewedDecisionMarkup(row) {
    if(!row.can_review||!['verified','fake'].includes(row.review_status))return '';
    const verified=row.review_status==='verified';
    return `<section class="admin-saved-review" aria-label="Saved review decision"><h3>Saved review decision</h3><p class="admin-review-note">${verified?'This report has already been verified.':'This report was marked as fake and removed from the public map. Its evidence is retained.'}</p><span class="admin-badge admin-review-${row.review_status}">${verified?'✓ Verified':'Marked as fake'}</span><h3>Verification notes</h3><p class="admin-evidence-description">${esc(row.notes||'No notes were recorded.')}</p></section>${row.photo_scan?`<section class="admin-photo-check"><h3>Saved photo check</h3>${scanMarkup(row.photo_scan,false)}</section>`:''}`;
}
function barangayVerificationMarkup(row) {
    if (!canReviewPending(row)) return '';
    const contact = row.barangay_contact;
    const raw = String(contact?.phone_dialable || '').trim();
    const dial = /^[+\d ()-]+$/.test(raw) ? raw.replace(/[ ()-]/g,'') : '';
    const available = contact?.agency_type === 'Barangay' && contact.jurisdiction === row.barangay && !contact.is_placeholder && /^\+?\d{7,15}$/.test(dial);
    const nationalDigits = value => String(value || '').replace(/\D/g,'').replace(/^63(?=\d{9,10}$)/,'0');
    const display = available && nationalDigits(contact.phone_display) === nationalDigits(dial) ? contact.phone_display : dial;
    const details = available
        ? `<p class="admin-barangay-contact"><strong>${esc(contact.facility_name)}</strong><span>${esc(display)}</span></p><a class="admin-secondary admin-barangay-call" href="tel:${esc(dial)}">Call barangay</a>`
        : `<p class="admin-barangay-unavailable">${contact?.is_placeholder ? 'The saved barangay number is a sample. Calling is unavailable.' : 'No operational hotline is configured for this barangay.'}</p>`;
    return `<section class="admin-barangay-verification" aria-label="Barangay verification (optional)"><h3>Barangay verification (optional)</h3><p>Call the local barangay to help confirm this report. You can continue reviewing without making a call.</p>${details}</section>`;
}
function renderReview(row) {
    const photo=photoUrl(row);
    el('review-content').innerHTML=`<header class="admin-review-heading"><div><p class="admin-eyebrow">${row.can_review?(canReviewPending(row)?'REPORT REVIEW':row.review_status==='fake'?'FAKE REPORT':'VERIFIED REPORT'):'MAP HAZARD'} · ${esc(row.ref_number||row.ref_code)}</p><h2 id="review-title">${esc(row.title)}</h2></div><button type="button" data-close-dialog="review-dialog" class="admin-icon-button" aria-label="Close report details">×</button></header>
        <div class="admin-review-layout"><section class="admin-review-evidence"><div class="admin-card-badges" id="review-badges">${badges(row)}</div><dl class="admin-report-facts"><div><dt>Barangay</dt><dd>${esc(row.barangay)}</dd></div><div><dt>${row.can_review?'Submitted':'Added'}</dt><dd>${date(row.submitted_at||row.created_at)}</dd></div><div><dt>Reported level</dt><dd>${riskLabels[row.reported_level||risk(row)]||'Not assessed'}</dd></div><div><dt>Location</dt><dd>${Number(row.lat).toFixed(5)}, ${Number(row.lng).toFixed(5)}</dd></div></dl><h3 class="admin-section-label">Description</h3><p class="admin-evidence-description">${esc(row.description||'No description was provided.')}</p>${row.address?`<p class="admin-evidence-description">${esc(row.address)}</p>`:''}<h3 class="admin-section-label">Photo evidence</h3>${photo?`<button type="button" class="admin-evidence-photo" data-photo-id="${row.id}"><img src="${esc(photoPreviewUrl(photo))}" alt="Submitted evidence" decoding="async"><span>View full photo ↗</span></button>`:'<div class="admin-no-photo">No photo was submitted.</div>'}
        ${photoCaptionMarkup(photo,row.ref_code)}
        ${row.history?.length?`<details class="admin-review-history"><summary>Review history</summary><ol>${row.history.map(item=>`<li><strong>${item.decision==='validated'?'Verified':item.decision==='dismissed'?'Marked as fake':'Needs review'} · ${date(item.reviewed_at)}</strong>${esc(item.notes||'No notes added.')}<br>${esc(item.reviewer==='Shared admin'?'Admin':item.reviewer)}</li>`).join('')}</ol></details>`:''}</section>
        <section class="admin-review-actions"><div id="admin-assessment" class="admin-photo-check"></div>${reviewedDecisionMarkup(row)}${barangayVerificationMarkup(row)}${canReviewPending(row)?`<div class="admin-photo-check"><h3>Local photo check</h3><p>Photos stay on this server. The detector is a review signal, not proof of authenticity.</p><button type="button" id="scan-photo" class="admin-secondary" data-scan="${row.id}" ${!photo?'disabled':''}>${row.photo_scan?'Check photo again':'Scan for AI-generated content'}</button><div id="scan-result" role="status">${scanMarkup(row.photo_scan)}</div><p id="scan-message" class="admin-message" role="alert" hidden></p></div><div class="admin-verification"><label for="review-notes">Verification notes</label><textarea id="review-notes" rows="4" maxlength="2000" placeholder="What did you confirm with residents, observation, or other sources?">${esc(row.notes||'')}</textarea><div class="admin-decision-buttons"><button type="button" class="admin-primary" data-decision="validated">✓ Mark as verified</button><button type="button" class="admin-secondary admin-fake-button" data-decision="dismissed" ${row.review_status==='fake'?'disabled':''}>${row.review_status==='fake'?'Marked as fake':'Mark as fake and delete'}</button></div><p class="admin-review-note">Verified reports receive a badge on the public map. Fake reports are removed from the public map; their photos and details stay in Fake reports.</p><p id="review-message" class="admin-message" role="alert" hidden></p></div>`:''}${row.review_status==='fake'?'<p class="admin-review-note">Photo and details are kept in Fake reports.</p>':''}</section></div>`;
}
function renderAdminAssessment(row, notice='') {
    const panel=el('admin-assessment');if(!panel)return;
    clearTimeout(assessmentTimer);
    const action=row.assessment_request||{},assessment=row.assessment;
    const pending=['queued','processing'].includes(row.ai_status);
    const messages={
        AI_VERIFICATION_REQUIRED:'Verify this report first. AI assessment becomes available after the verification is saved.',
        AI_NOT_CONFIGURED:'Local assessments are unavailable. Check the Ollama service.',
        AI_RETRY_COOLDOWN:`Wait ${Math.ceil(action.retry_after_seconds||0)} seconds before retrying.`,
        AI_ATTEMPT_LIMIT:'This report has reached its assessment attempt limit.',
        AI_DAILY_LIMIT:'The daily assessment request limit has been reached.',
        AI_QUEUE_LIMIT:'The assessment queue is full. Try again shortly.'
    };
    const description=assessment?assessment.reasoning_summary:messages[action.code]||(pending?'Qwen is assessing this report. You can continue reviewing.':
        action.eligible?'Only signed-in administrators can start this assessment.':'This report does not require an assessment.');
    panel.innerHTML=`<h3>AI assessment</h3><p role="status">${esc(notice||description)}</p>${assessment?`<p><strong>${esc(riskLabels[assessment.assessed_level]||'More evidence needed')}</strong></p>`:''}
        ${row.review_status==='verified'&&action.eligible?`<button type="button" class="admin-secondary" data-assess="${row.id}" ${!action.can_request||assessmentRequests.has(row.id)?'disabled':''}>${pending?'Assessment in progress…':'Run AI Assessment'}</button>`:''}`;
    if(pending||action.code==='AI_RETRY_COOLDOWN') {
        const version=state.detailRequest,id=row.id;
        assessmentTimer=setTimeout(async()=>{
            if(!state.authorized||state.detailRequest!==version||state.review?.id!==id||!el('review-dialog').open)return;
            try {
                const {data}=await request('/hazards/'+id);
                if(state.detailRequest!==version||state.review?.id!==id||!el('review-dialog').open)return;
                const completed=state.review.ai_status!=='completed'&&data.ai_status==='completed';
                Object.assign(state.review,{assessment:data.assessment,ai_status:data.ai_status,assessment_request:data.assessment_request});
                renderAdminAssessment(state.review);
                if(completed)refreshAfterChange();
            } catch(error) {
                if(state.detailRequest!==version||state.review?.id!==id||!el('review-dialog').open)return;
                if(error.status===401)showLogin('Your session ended. Sign in again.');else renderAdminAssessment(state.review,'Could not refresh assessment status. Checking again…');
            }
        },pending?3000:Math.min(Math.max(action.retry_after_seconds||1,1),30)*1000);
    }
}
async function assessReport() {
    const row=state.review,version=state.detailRequest;
    if(!canAssess(row)||assessmentRequests.has(row.id))return;
    assessmentRequests.add(row.id);renderAdminAssessment(row,'Requesting assessment…');
    const current=()=>state.authorized&&state.detailRequest===version&&state.review?.id===row.id&&el('review-dialog').open;
    try {
        const {data}=await request('/assessments/'+row.id+'/try','POST',{});
        if(!current())return;
        row.assessment_request=data;row.ai_status=data.state;
    } catch(error) {
        if(error.status===401){showLogin('Your session ended. Sign in again.');return;}
        if(!current())return;
        if(error.data){row.assessment_request=error.data;row.ai_status=error.data.state;}
        assessmentRequests.delete(row.id);renderAdminAssessment(row,error.message);return;
    } finally {assessmentRequests.delete(row.id);}
    if(current())renderAdminAssessment(row);
}
async function openReview(id) {
    const version=++state.detailRequest;
    el('review-content').innerHTML='<div class="admin-empty"><h2 id="review-title">Loading report…</h2></div>';
    el('review-dialog').showModal();
    try {
        const {data}=await request('/hazards/'+Number(id));
        if(version!==state.detailRequest||!el('review-dialog').open)return;
        state.review=data; renderReview(data);renderAdminAssessment(data);
    } catch(error) { closeDialog(el('review-dialog'));if(error.status===401)showLogin('Your session ended. Sign in again.');else toast(error.message); }
}
async function scanPhoto() {
    const row=state.review;if(!canReviewPending(row)||state.scanning)return;
    const button=el('scan-photo');state.scanning=row.id;button.disabled=true;button.textContent='Checking image locally…';message('scan-message');
    try {
        const {data}=await request('/hazards/'+row.id+'/photo-scan','POST',{});
        if(state.review?.id!==row.id||!el('review-dialog').open)return;
        state.review.photo_scan=data;el('scan-result').innerHTML=scanMarkup(data);
    } catch(error) { if(state.review?.id===row.id&&el('scan-message'))message('scan-message',error.message); }
    finally { state.scanning=null;if(state.review?.id===row.id&&el('scan-photo')){el('scan-photo').disabled=false;el('scan-photo').textContent='Check photo again';} }
}
function openDecision(decision) {
    const row=state.review;if(!canReviewPending(row)||state.saving||state.deleting||!['validated','dismissed'].includes(decision))return;
    const notes=el('review-notes').value.trim();message('review-message');
    if(decision==='dismissed'&&!notes){message('review-message','Add a note explaining what you confirmed before marking this report as fake.');el('review-notes').focus();return;}
    state.pendingDecision={id:row.id,ref_number:row.ref_number,version:row.version,decision,notes,row:{...row}};
    const verified=decision==='validated';
    el('decision-title').textContent=verified?'Verify this report?':'Mark as fake and delete?';
    el('decision-report').textContent=(row.ref_number||row.ref_code)+' · '+row.title;
    el('decision-description').textContent=verified?'This adds a Verified badge to the report on the public map.':'This removes the report from the public map. Its photo and details are kept in Fake reports for reference.';
    el('decision-submit').textContent=verified?'Confirm verification':'Mark as fake and delete';
    message('decision-message');el('decision-dialog').showModal();
}
async function saveDecision() {
    const pending=state.pendingDecision;
    if(!pending||!canReviewPending(state.review)||state.saving||state.deleting||state.review?.id!==pending.id)return;
    const {decision,notes}=pending;
    state.saving=true;invalidateCollection();message('decision-message');
    let changed=false;
    const dialog=el('decision-dialog'),reviewDialog=el('review-dialog'),submit=el('decision-submit'),label=submit.textContent;
    dialog.dataset.busy='true';reviewDialog.dataset.busy='true';submit.disabled=true;submit.textContent='Saving…';
    const buttons=[...document.querySelectorAll('[data-decision]')];buttons.forEach(button=>button.disabled=true);
    try {
        const {data}=await request('/reports/'+encodeURIComponent(pending.ref_number),'PUT',{decision,evaluated_level:null,notes,version:pending.version,reason:null,correction_reason:notes.slice(0,500)});
        if(!state.authorized||state.review?.id!==pending.id)return;
        dialog.close();reviewDialog.close();state.review=null;state.pendingDecision=null;state.detailRequest++;
        const reviewStatus=data.decision==='validated'?'verified':'fake';
        updateSavedRecord(pending.row,{...pending.row,...data,review_status:reviewStatus});
        toast(data.decision==='validated'?'Report verified. Open it in Verified to run its AI assessment.':'Report marked as fake and deleted from the public map. Its photo and details are kept in Fake reports.');
        changed=true;
    } catch(error) { if(error.status===401)showLogin('Your session ended. Sign in again.');else message('decision-message',error.message); }
    finally { state.saving=false;delete dialog.dataset.busy;delete reviewDialog.dataset.busy;submit.disabled=false;submit.textContent=label;buttons.forEach(button=>button.disabled=false); }
    if(changed)refreshAfterChange();
}
el('decision-confirm').addEventListener('submit',event=>{event.preventDefault();saveDecision();});
el('decision-dialog').addEventListener('close',()=>{state.pendingDecision=null;});
function openDelete(id, reason='no_longer_exists') {
    const row=selected(id);if(!row||state.saving||state.deleting)return;
    if(row.review_status==='fake'){toast('Fake reports keep their photos and details in the Fake reports section.');return;}
    state.pendingDelete=row;
    el('delete-title').textContent=row.can_review?'Delete this report?':'Delete this hazard?';
    el('delete-description').textContent=row.title;
    el('delete-reason').value=reason;updateDeleteDetails();message('delete-message');el('delete-dialog').showModal();
}
function updateDeleteDetails() {
    const archive=state.pendingDelete?.can_review&&el('delete-reason').value==='fake_report';
    el('delete-note').textContent=archive?'This removes the report from the public map. Its photo and details are kept in Fake reports for reference.':'This permanently removes the hazard pin, its submitted report, and the uploaded photo.';
    el('delete-submit').textContent=archive?'Mark as fake and delete':'Delete permanently';
}
async function saveDeletion() {
    const row=state.pendingDelete;if(!row||state.deleting||state.saving)return;
    state.deleting=true;invalidateCollection();let changed=false;
    el('delete-submit').disabled=true;el('delete-dialog').dataset.busy='true';message('delete-message');
    try {
        const reason=el('delete-reason').value;
        const {data}=await request('/hazards/'+row.id,'DELETE',{confirm:true,ref_code:row.ref_code,reason,...(reason==='fake_report'&&row.can_review?{version:row.version}:{})});
        if(!state.authorized)return;
        el('delete-dialog').close();if(state.review?.id===row.id){el('review-dialog').close();state.review=null;state.detailRequest++;}
        state.pendingDelete=null;
        if(data.review_status==='fake'){
            updateSavedRecord(row,{...row,...data});
            toast('Report marked as fake and deleted from the public map. Its photo and details are kept in Fake reports.');
        }else{
            updateSavedRecord(row);dashboard?.removeHazard?.(row.id);toast('The hazard and its report were removed from the website.');
        }
        changed=true;
    } catch(error) { if(error.status===401)showLogin('Your session ended. Sign in again.');else message('delete-message',error.message); }
    finally { state.deleting=false;el('delete-submit').disabled=false;delete el('delete-dialog').dataset.busy; }
    if(changed)refreshAfterChange();
}
el('delete-confirm').addEventListener('submit',event=>{event.preventDefault();saveDeletion();});
el('delete-reason').addEventListener('change',updateDeleteDetails);
el('delete-dialog').addEventListener('close',()=>{state.pendingDelete=null;});
el('sign-in').addEventListener('submit',async event=>{
    event.preventDefault();const button=el('sign-in-submit');button.disabled=true;button.firstChild.textContent='Signing in…';message('login-message');
    try { await request('/login','POST',{username:el('username').value,password:el('password').value});el('password').value='';await showWorkspace(); }
    catch(error){message('login-message',error.message);}
    finally {button.disabled=false;button.firstChild.textContent='Sign in';}
});
el('password-visibility').addEventListener('click',()=>{
    const visible=el('password').type==='password';el('password').type=visible?'text':'password';el('password-visibility').setAttribute('aria-pressed',String(visible));el('password-visibility').setAttribute('aria-label',visible?'Hide password':'Show password');
});
el('sign-out').addEventListener('click',async()=>{try{await request('/logout','POST',{});showLogin();}catch(error){toast(error.message);}});
document.addEventListener('click',event=>{
    const button=event.target.closest('button');if(!button){selectCardFromEvent(event);return;}
    if(button.dataset.closeDialog){closeDialog(el(button.dataset.closeDialog));return;}
    if(button.dataset.reviewId){openReview(button.dataset.reviewId);return;}
    if(button.dataset.photoId){showPhoto(button.dataset.photoId);return;}
    if(button.dataset.deleteId){openDelete(button.dataset.deleteId,button.dataset.deleteReason);return;}
    if(button.dataset.scan){scanPhoto();return;}
    if(button.dataset.assess){assessReport();return;}
    if(button.dataset.runAssessment){assessCard(button.dataset.runAssessment);return;}
    if(button.dataset.decision){openDecision(button.dataset.decision);return;}
    if(button.dataset.section){el('workspace').scrollTop=0;state.section=button.dataset.section;state.status=state.section==='reports'?'pending':'all';state.source='all';state.query='';state.level='all';state.page=1;el('search-query').value='';el('risk-filter').value='all';el('source-filter').value='all';loadCollection();return;}
    if(button.dataset.reviewFilter){if(button.closest('#admin-metrics')){state.section='reports';el('workspace').scrollTop=0;}state.status=button.dataset.reviewFilter;state.page=1;const loaded=loadCollection();if(button.closest('.admin-welcome-panel'))loaded.then(()=>{if(state.authorized)el('reports').parentElement.scrollIntoView({block:'start',behavior:reduced.matches?'auto':'smooth'});});return;}
    if(button.dataset.view){state.view=button.dataset.view;updateControls();try{localStorage.setItem('embeready-admin-view',state.view);}catch{};}
});
document.addEventListener('keydown',selectCardFromEvent);
for(const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('cancel',event=>{event.preventDefault();closeDialog(dialog);});
    dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)closeDialog(dialog);}});
}
let searchTimer;
el('search-query').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{state.query=el('search-query').value.trim();state.page=1;loadCollection();},250);});
el('risk-filter').addEventListener('change',()=>{state.level=el('risk-filter').value;state.page=1;loadCollection();});
el('source-filter').addEventListener('change',()=>{state.source=el('source-filter').value;state.page=1;loadCollection();});
el('refresh').addEventListener('click',()=>{loadCollection();dashboard?.load();});
el('assess-selected').addEventListener('click',assessSelected);
el('select-assessments').addEventListener('click',()=>{
    if(assessingBatch)return;
    const available=state.records.filter(row=>canSelectAssessment(row));
    const clear=available.every(row=>assessmentSelection.has(row.id));
    assessmentSelection.clear();if(!clear)available.forEach(row=>assessmentSelection.add(row.id));
    state.signature='';renderCollection();
});
el('previous').addEventListener('click',()=>{if(state.page>1){state.page--;loadCollection().then(()=>el('reports').scrollIntoView({block:'start',behavior:reduced.matches?'auto':'smooth'}));}});
el('next').addEventListener('click',()=>{if(state.page<state.pages){state.page++;loadCollection().then(()=>el('reports').scrollIntoView({block:'start',behavior:reduced.matches?'auto':'smooth'}));}});
try { const saved=localStorage.getItem('embeready-admin-view');if(['grid','list'].includes(saved))state.view=saved; } catch {}
initTheme();
el('admin-ember').append(createEmberPuppet('admin-peek-puppet'));
initWelcomeBackground({pauseLabel:'Pause animations',resumeLabel:'Play animations',reducedLabel:'Motion off · system preference'});
dashboard=initAdminDashboard({request,createEmberPuppet,onUnauthorized:()=>showLogin('Your session ended. Sign in again.'),onLanguageChange:()=>{if(state.authorized){updateControls();el('reports').innerHTML=state.records.map(card).join('');state.signature='';}}});
setInterval(()=>{if(state.authorized&&!document.hidden&&!state.loading&&!document.querySelector('dialog[open]')){loadCollection(true);dashboard?.load(true);}},30000);
request('/session').then(showWorkspace).catch(error=>showLogin(error.status===401?'':error.message));
