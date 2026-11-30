import { playReportSuccess } from './report-success.js';
import S from '../strings.js';
import { escapeHtml } from './utils.js';
import { fetchBarangays, fetchContacts, submitReport, logReportAction } from './api.js';
import { initReportMiniMap } from './map.js';
import { responderContacts } from './report-contacts.js';
import { changeReportLayout, enterReportDialog, exitReportDialog, cancelReportMotion, afterReportMotion } from './report-motion.js';
import { createReportSteps, OBSERVATION_STEPS } from './report-steps.js';

let _formEl, _modalEl, _miniMapCtrl, _onReportSuccess;
let _barangays = [], _contacts = [], _nearest = null, _pinConfirmed = false;
let _miniMapFrame = 0, _miniMapSize = '';
const _steps = createReportSteps();
let _riskExpanded = false, _transitioning = false, _pendingTransition = null;
const STEP_INPUTS = {
    category:'report-category', title:'report-title', address:'report-address', description:'report-desc', photo:'report-photo-input',
    structure:'observation-structure_material', people:'observation-proximity_to_people', exits:'observation-escape_routes',
    access:'observation-truck_access', safeguards:'observation-safeguards', barangay:'report-barangay'
};
const OPTIONAL_STEPS = new Set(['address','description','photo',...OBSERVATION_STEPS]);
const el = id => document.getElementById(id);
const isLive = () => el('report-type').value === 'live_fire';
const inBounds = (lat,lng) => Number.isFinite(lat) && Number.isFinite(lng) && lat>=13.60 && lat<=13.85 && lng>=120.93 && lng<=121.14;

export function initReportForm(onReportSuccess) {
    _onReportSuccess=onReportSuccess;
    _formEl=el('hazard-report-form'); _modalEl=el('report-modal');
    if (!_formEl) return;
    el('report-section').dataset.reportMotion='true';
    _modalEl.dataset.reportMotion='true';
    setupRiskDropdown(); setupPhotoUpload();
    _modalEl.addEventListener('cancel',event=>{event.preventDefault();closeModal();});
    el('report-section').addEventListener('cancel',event=>{event.preventDefault();closeReportPanel();});
    document.querySelectorAll('[data-report-step]').forEach(setupFieldStep);
    document.querySelectorAll('[data-observations-choice]').forEach(button=>button.addEventListener('click',()=>{
        if(_steps.active!=='observations'||_transitioning)return;
        transitionReport(()=>{_steps.observations(button.dataset.observationsChoice==='add');_steps.advance();});
    }));
    _formEl.addEventListener('submit',handleFormSubmit);
    _modalEl.querySelector('.modal-close-btn').addEventListener('click',closeModal);
    el('modal-action-done').addEventListener('click',closeModal);
    _modalEl.addEventListener('close',()=>{cancelReportMotion(_modalEl);_modalEl.classList.remove('is-visible');delete _modalEl.dataset.closing;});
    el('report-section').addEventListener('close',()=>{cancelReportMotion(el('report-section'));el('report-section').classList.remove('is-open');delete el('report-section').dataset.closing;});
    el('back-to-map-btn').addEventListener('click',closeReportPanel);
    el('report-location-step').addEventListener('toggle',()=>{if(el('report-location-step').open) refreshMiniMap();});
    el('report-barangay').addEventListener('change',()=>{updateNearestLabel();if(_steps.active==='barangay')advanceReport();});
    el('report-category').addEventListener('change',()=>{if(_steps.active==='category')advanceReport();});
    _formEl.addEventListener('input',updateReportProgress);
    window.addEventListener('resize',()=>{cancelReportMotion(el('report-section'));settleReportTransition();updateReportProgress();refreshMiniMap();});
    window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',()=>{
        cancelReportMotion(el('report-section'));settleReportTransition();updateReportProgress();refreshMiniMap();
    });
    updateReportText(); updateReportProgress();
    fetchBarangays().then(rows=>{
        _barangays=rows;
        const select=el('report-barangay');
        for(const b of rows) { const option=document.createElement('option');option.value=b.id;option.textContent=b.name;select.append(option); }
        if (_pinConfirmed) updateNearestLabel();
    }).catch(()=>{});
    fetchContacts().then(rows=>{_contacts=rows;}).catch(()=>{});
    window.addEventListener('language:changed', () => {
        updateReportText();updateReportProgress();
        if (!_pinConfirmed) el('report-coords-display').textContent=S.flow.noPin;
        else el('report-location-summary').textContent=inBounds(Number(el('report-lat').value),Number(el('report-lng').value))?S.flow.pinned:S.flow.outside;
        if (!el('report-photo-input').files?.length) el('photo-upload-label').textContent=S.flow.photoPrompt;
        updateNearestLabel();
        _miniMapCtrl?.setZoomLabels(S.flow.zoomIn,S.flow.zoomOut);
    });
}
export function openReportPanel() {
    const panel=el('report-section');
    const opening=!panel.open;
    cancelReportMotion(panel);delete panel.dataset.closing;
    settleReportTransition();updateReportProgress();
    if (opening) panel.showModal();
    panel.classList.add('is-open');
    el('report-risk-trigger').focus({preventScroll:true});
    if(opening)enterReportDialog(panel);
    afterReportMotion(panel,refreshMiniMap);
}
function dismissDialog(dialog,className){
    if(!dialog.open||dialog.dataset.closing)return;
    const finish=()=>{dialog.close();cancelReportMotion(dialog);dialog.classList.remove(className);delete dialog.dataset.closing;};
    dialog.dataset.closing='true';exitReportDialog(dialog,finish);
}
export function closeReportPanel(){dismissDialog(el('report-section'),'is-open');}
function setupFieldStep(details){
    details.querySelector('summary').addEventListener('click',event=>{
        event.preventDefault();
        const step=details.dataset.reportStep;
        if(_transitioning||!_steps.available(step))return;
        if(details.open){changeReportLayout(el('report-section'),()=>{_steps.fold();updateReportProgress();},{duration:260});return;}
        transitionReport(()=>{_riskExpanded=false;_steps.visit(step);});
    });
}
function settleReportTransition() {
    const change=_pendingTransition;_pendingTransition=null;_transitioning=false;
    if(change)change();
}
function transitionReport(change,{openingDuration=380}={}) {
    if(_transitioning)return;
    const panel=el('report-section');
    _pendingTransition=change;_transitioning=true;
    changeReportLayout(panel,()=>{_riskExpanded=false;applyDropdownOpen(false);updateReportProgress();},{duration:260});
    afterReportMotion(panel,()=>{
        if(!_pendingTransition||!panel.open||panel.dataset.closing)return;
        changeReportLayout(panel,()=>{settleReportTransition();updateReportProgress();},{duration:openingDuration});
        afterReportMotion(panel,()=>{focusCurrentStep();refreshMiniMap();});
    });
}
function focusCurrentStep() {
    if(!el('report-section').open||el('report-section').dataset.closing||_transitioning)return;
    if(_riskExpanded)return;
    const step=el(`report-${_steps.active}-step`);
    if(!step?.open)return;
    const target=step.querySelector('input:not([type="hidden"]):not([type="file"]),select,textarea,.photo-upload-area,[data-observations-choice]');
    target?.focus({preventScroll:true});
    step.scrollIntoView({block:'nearest',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
}
export function refreshMiniMap() {
    const panel=el('report-section');
    if(!panel.open||panel.dataset.closing||el('report-followup').hidden||el('report-location-step').hidden||!el('report-location-step').open||_miniMapFrame)return;
    afterReportMotion(panel,()=>{
        if(_miniMapFrame)return;
        _miniMapFrame=requestAnimationFrame(()=>{_miniMapFrame=0;renderMiniMap();});
    });
}
function renderMiniMap() {
    if(!el('report-section').open||el('report-section').dataset.closing||el('report-location-step').hidden||!el('report-location-step').open)return;
    const map=el('report-minimap'),size=`${map.clientWidth}:${map.clientHeight}`;
    if(!map.clientWidth||!map.clientHeight)return;
    if (!_miniMapCtrl) {
        _miniMapCtrl=initReportMiniMap('report-minimap',(lat,lng)=>{
            _pinConfirmed=true;
            el('report-lat').value=lat.toFixed(6);el('report-lng').value=lng.toFixed(6);
            el('report-coords-display').textContent=`${lat.toFixed(5)}°N, ${lng.toFixed(5)}°E`;
            el('report-location-summary').textContent=inBounds(lat,lng)?S.flow.pinned:S.flow.outside;
            updateNearestLabel();
            updateReportProgress();
        });
    }
    if (_miniMapCtrl&&size!==_miniMapSize) {_miniMapSize=size;_miniMapCtrl.invalidate();}
}
function updateNearestLabel() {
    const lat=Number(el('report-lat').value), lng=Number(el('report-lng').value);
    const distance=b=>(Number(b.center_lat)-lat)**2+((Number(b.center_lng)-lng)*Math.cos(lat*Math.PI/180))**2;
    _nearest=_pinConfirmed?_barangays.reduce((nearest,b)=>!nearest||distance(b)<distance(nearest)?b:nearest,null):null;
    const selected=_barangays.find(b=>String(b.id)===el('report-barangay').value);
    el('report-nearest-barangay').textContent=selected?S.flow.selectedBarangay(selected.name):_nearest?S.flow.nearestBarangay(_nearest.name):'';
}
function setDropdownOpen(open,focusOption=false) {
    if(_transitioning||_riskExpanded===open)return;
    const panel=el('report-section');
    const change=()=>{_riskExpanded=open;applyDropdownOpen(open);};
    if(_steps.active==='risk'&&open) {
        changeReportLayout(panel,()=>{change();updateReportProgress();},{duration:420});
    } else transitionReport(change,{openingDuration:open?420:380});
    if(open&&focusOption)afterReportMotion(panel,()=>{
        if(!_riskExpanded||_transitioning)return;
        const options=[...el('report-risk-options').querySelectorAll('[data-report-risk]')];
        (options.find(b=>b.getAttribute('aria-selected')==='true')||options[0])?.focus({preventScroll:true});
    });
}
function applyDropdownOpen(open) {
    const box=el('report-risk-dropdown'),trigger=el('report-risk-trigger'),list=el('report-risk-options');
    box.classList.toggle('is-open',open);trigger.setAttribute('aria-expanded',String(open));list.inert=!open;
    const options=[...list.querySelectorAll('[data-report-risk]')];
    options.forEach(button=>button.tabIndex=open?0:-1);
}
function setupRiskDropdown() {
    const trigger=el('report-risk-trigger'),list=el('report-risk-options');
    trigger.addEventListener('click',()=>setDropdownOpen(!_riskExpanded));
    trigger.addEventListener('keydown',event=>{
        if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();setDropdownOpen(true,true);}
        else if(event.key==='Escape'&&trigger.getAttribute('aria-expanded')==='true'){event.preventDefault();event.stopPropagation();setDropdownOpen(false);}
    });
    list.querySelectorAll('[data-report-risk]').forEach(button=>{
        button.tabIndex=-1;
        button.addEventListener('click',()=>{
            if(_transitioning)return;
            transitionReport(()=>chooseRisk(button.dataset.reportRisk));
            trigger.focus({preventScroll:true});
        });
    });
    list.addEventListener('keydown',event=>{
        const options=[...list.querySelectorAll('[data-report-risk]')],index=options.indexOf(document.activeElement);
        if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setDropdownOpen(false);trigger.focus();}
        else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)) {event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?options.length-1:(index+(event.key==='ArrowDown'?1:-1)+options.length)%options.length;options[next].focus();}
    });
    document.addEventListener('click',event=>{if(!el('report-risk-dropdown').contains(event.target))setDropdownOpen(false);});
    document.addEventListener('focusin',event=>{if(!el('report-risk-dropdown').contains(event.target))setDropdownOpen(false);});
}
function chooseRisk(level) {
    const live=level==='live_fire';
    if(level)_steps.chooseRisk(live);else _steps.reset();
    _riskExpanded=false;applyDropdownOpen(false);
    el('report-level').value=live?'':level;
    el('report-type').value=live?'live_fire':'hazard';
    updateReportText();
    el('report-section').dataset.mode=live?'live':'hazard';
    el('report-status').value=live?'active':'potential';
    el('report-risk-options').querySelectorAll('[data-report-risk]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.reportRisk===level)));
    updateReportProgress();
}
function validPin() {
    return _pinConfirmed&&inBounds(Number(el('report-lat').value),Number(el('report-lng').value));
}
function photoError() {
    const photo=el('report-photo-input').files?.[0];
    return photo?.size>5*1024*1024?S.flow.photoSizeError:photo?.size&&!['image/jpeg','image/png','image/webp'].includes(photo.type)?S.flow.photoTypeError:'';
}
function stepReady(step=_steps.active) {
    if(step==='risk')return false;
    if(step==='category')return Boolean(el('report-category').value);
    if(step==='title'){const length=el('report-title').value.trim().length;return length>=5&&length<=180;}
    if(step==='photo')return !photoError();
    if(step==='observations')return _steps.includeObservations!==null;
    if(step==='location')return validPin();
    if(step==='review')return Boolean(el('report-level').value)&&stepReady('category')&&stepReady('title')&&stepReady('photo')&&validPin();
    return true;
}
function stepAnswer(step) {
    if(step==='location')return _pinConfirmed?el('report-coords-display').textContent:S.flow.pin;
    if(step==='observations')return _steps.includeObservations?S.flow.addObservations:S.flow.skipped;
    const input=el(STEP_INPUTS[step]);
    if(step==='photo')return input.files?.[0]?.name||S.flow.skipped;
    if(step==='category')return input.value?input.selectedOptions[0].textContent:'';
    if(step==='barangay')return input.selectedOptions[0]?.textContent||S.flow.nearestOption;
    return input?.value.trim()||S.flow.skipped;
}
function updateReportProgress() {
    const live=isLive(),level=live?'live_fire':el('report-level').value;
    const panel=el('report-section');
    panel.dataset.step=_steps.active;
    panel.dataset.transitioning=String(_transitioning);
    el('report-followup').hidden=!level;
    el('report-hazard-step').hidden=live||!level;
    el('report-hazard-fields').disabled=live||!level;
    el('report-barangay').disabled=live;
    el('report-live-note').hidden=!live;
    for(const step of OBSERVATION_STEPS)el(STEP_INPUTS[step]).disabled=live||!_steps.includeObservations;
    for(const details of panel.querySelectorAll('[data-report-step]')) {
        const step=details.dataset.reportStep,available=Boolean(level)&&_steps.available(step);
        const expanded=available&&step===_steps.active&&!_steps.folded&&!_transitioning&&!_riskExpanded;
        details.hidden=!available;
        if(details.open!==expanded)details.open=expanded;
        details.querySelector('.report-step-body').inert=!expanded;
        const answer=details.querySelector('[data-step-answer]');
        const text=expanded?(OPTIONAL_STEPS.has(step)?S.flow.optional:''):_steps.completed(step)||step==='location'?stepAnswer(step):'';
        if(answer.textContent!==text)answer.textContent=text;
    }
    const busy=el('report-submit-btn').getAttribute('aria-busy')==='true';
    el('report-submit-btn').disabled=busy||_transitioning||_riskExpanded||!level||!stepReady();
    const optionalEmpty=OPTIONAL_STEPS.has(_steps.active)&&!el(STEP_INPUTS[_steps.active]).value;
    const text=busy?(live?S.flow.savingLocation:S.flow.savingReport):live?S.flow.alert:_steps.active==='review'?S.flow.submit:optionalEmpty?S.flow.skip:S.flow.continue;
    if(el('report-submit-btn').textContent!==text)el('report-submit-btn').textContent=text;
    panel.querySelector('.report-submit-area').hidden=_steps.active==='observations'&&!_transitioning;
    el('report-submit-note').hidden=!live&&_steps.active!=='review';
}
function advanceReport() {
    if(_transitioning||_riskExpanded||!stepReady())return;
    transitionReport(()=>_steps.advance());
}
function updateReportText() {
    const live=isLive(),level=live?'live_fire':el('report-level').value;
    el('report-risk-value').textContent=S.flow.levels[level]||S.flow.chooseRisk;
    el('report-heading-text').textContent=!level?S.flow.question:live?S.flow.liveTitle:S.flow.hazardTitle;
    el('report-intro').textContent=!level?S.flow.intro:live?S.flow.liveIntro:S.flow.hazardIntro;
    el('report-submit-btn').textContent=el('report-submit-btn').getAttribute('aria-busy')==='true'?(live?S.flow.savingLocation:S.flow.savingReport):(live?S.flow.alert:S.flow.submit);
    el('report-submit-note').textContent=live?S.flow.liveSubmitNote:S.flow.submitNote;
}
function setupPhotoUpload() {
    const area=el('photo-dropzone'),input=el('report-photo-input'),label=el('photo-upload-label');
    const showFile=()=>{
        const file=input.files?.[0];area.classList.toggle('has-file',Boolean(file));
        label.textContent=file?`${file.name} · ${Math.round(file.size/1024)} KB`:S.flow.photoPrompt;
        updateReportProgress();const error=photoError();
        if(error)showErrors([error]);else el('form-errors').classList.remove('is-visible');
    };
    area.addEventListener('click',()=>input.click());
    area.addEventListener('keydown',event=>{if(['Enter',' '].includes(event.key)){event.preventDefault();input.click();}});
    input.addEventListener('change',showFile);
    ['dragenter','dragover','dragleave','drop'].forEach(name=>area.addEventListener(name,event=>{event.preventDefault();area.classList.toggle('is-dragging',name==='dragenter'||name==='dragover');}));
    area.addEventListener('drop',event=>{if(!isLive()&&event.dataTransfer.files.length){input.files=event.dataTransfer.files;showFile();}});
}
function showErrors(messages) {
    el('form-errors-list').innerHTML=messages.map(message=>`<li>${escapeHtml(message)}</li>`).join('');
    el('form-errors').classList.add('is-visible');el('form-errors').focus();
}
async function handleFormSubmit(event) {
    event.preventDefault();
    const submit=el('report-submit-btn');if(submit.disabled)return;
    if(!isLive()&&_steps.active!=='review'){advanceReport();return;}
    el('form-errors').classList.remove('is-visible');
    const live=isLive(),data=new FormData(_formEl),errors=[];
    const title=String(data.get('title')||'').trim(),lat=Number(data.get('lat')),lng=Number(data.get('lng')),photo=data.get('photo');
    if(!live&&!data.get('reported_level'))errors.push(S.flow.chooseLevelError);
    if(!live&&!data.get('category'))errors.push(S.flow.categoryError);
    if(!_pinConfirmed||!data.get('lat')||!data.get('lng')||!inBounds(lat,lng))errors.push(S.flow.pinError);
    if(!live&&(title.length<5||title.length>180))errors.push(S.flow.titleError);
    if(!live&&photo?.size>5*1024*1024)errors.push(S.flow.photoSizeError);
    if(!live&&photo?.size&&!['image/jpeg','image/png','image/webp'].includes(photo.type))errors.push(S.flow.photoTypeError);
    if(errors.length){showErrors(errors);return;}
    if(live){for(const key of ['title','description','address','photo','barangay_id','reported_level'])data.delete(key);}
    const selected=_barangays.find(b=>String(b.id)===el('report-barangay').value);
    const barangayName=(!live&&selected?selected:_nearest)?.name;
    submit.disabled=true;submit.setAttribute('aria-busy','true');submit.textContent=live?S.flow.savingLocation:S.flow.savingReport;
    // Show contacts in the same interaction: neither a network request nor Gemini blocks access.
    if(live)showSuccessModal({status:'active',pending:true,contacts:_contacts,barangay:{name:barangayName,inferred:true}});
    try {
        const result=await submitReport(data);
        const showResult=!live||_modalEl.open;
        resetReport();
        if(_onReportSuccess) _onReportSuccess(result.hazard_id);
        if(!live)window.dispatchEvent(new CustomEvent('assessment:requested'));
        showSuccessModal(result,showResult);
    }catch(error){
        showErrors(error.details||[error.message||S.flow.saveError]);
        if(live){el('modal-ref-number').textContent=S.flow.notSaved;el('modal-ai-score-box').textContent=S.flow.contactSaveError;_modalEl.dataset.state='failed';}
    }finally{
        submit.removeAttribute('aria-busy');updateReportText();updateReportProgress();
    }
}
function resetReport() {
    _formEl.reset();_pinConfirmed=false;_nearest=null;
    _steps.reset();_pendingTransition=null;_transitioning=false;_riskExpanded=false;
    _miniMapCtrl?.clear();
    el('report-coords-display').textContent=S.flow.noPin;el('report-location-summary').textContent=S.flow.pin;el('report-nearest-barangay').textContent='';
    el('photo-dropzone').classList.remove('has-file');el('photo-upload-label').textContent=S.flow.photoPrompt;
    chooseRisk('');
}
function showSuccessModal(data,open=true) {
    const live=data.status==='active';
    _modalEl.dataset.state=data.pending?'saving':'saved';
    el('modal-title-text').textContent=live?S.flow.responders:S.flow.saved;
    el('modal-ref-number').textContent=data.pending?S.flow.savingPin:data.ref_number||'';
    const scoreBox=el('modal-ai-score-box');
    if(live)scoreBox.textContent=data.pending?S.flow.liveSaving:S.flow.liveSaved;
    else if(data.ai_result?.assessment){const a=data.ai_result.assessment;scoreBox.textContent=`Gemini assessment: ${a.assessed_level==='heavy'?'High':a.assessed_level} · ${a.overall_score}/100. ${a.reasoning_summary}`;}
    else scoreBox.textContent=['queued','processing'].includes(data.ai_status)?S.flow.assessing:S.flow.unavailable;
    const contacts=responderContacts(data.contacts||[],data.barangay?.name);
    el('report-contact-list').innerHTML=contacts.map((contact,index)=>`<article class="responder-card"><div class="responder-card-heading"><strong>${escapeHtml(contact.name)}</strong>${contact.mock?`<span class="sample-contact-tag">${S.flow.sampleContact}</span>`:''}</div><small>${escapeHtml(contact.jurisdiction)}${data.barangay?.inferred&&contact.agency==='barangay'?' · '+S.flow.nearestPin:''}</small>${contact.unavailable?`<p class="field-hint">${S.flow.contactUnavailable}</p>`:`<div class="contact-copy-row"><input readonly class="contact-copy-number" aria-label="${escapeHtml(contact.name)} number" value="${escapeHtml(contact.number)}"><button type="button" class="copy-contact" data-contact-index="${index}">${S.flow.copy}</button></div>`}</article>`).join('');
    el('report-contact-list').querySelectorAll('.copy-contact').forEach(button=>button.addEventListener('click',async()=>{
        const contact=contacts[Number(button.dataset.contactIndex)];
        try {if(!navigator.clipboard?.writeText)throw new Error('Clipboard unavailable');await navigator.clipboard.writeText(contact.number);button.textContent=S.flow.copied;el('report-contact-status').textContent=contact.mock?S.flow.sampleCopied:S.flow.copiedNote;}
        catch {const input=button.previousElementSibling;input.focus();input.select();el('report-contact-status').textContent=S.flow.selectCopy;}
        if(!contact.mock&&data.ref_number&&['bfp','barangay'].includes(contact.agency))logReportAction(data.ref_number,contact.agency).catch(()=>{});
    }));
    el('report-contact-status').textContent='';
    if(open){
        const opening=!_modalEl.open;
        if(opening){_modalEl.showModal();enterReportDialog(_modalEl);}
        else if(_modalEl.dataset.closing)cancelReportMotion(_modalEl);
        delete _modalEl.dataset.closing;
        _modalEl.classList.add('is-visible');playReportSuccess(_modalEl,data);
    }
}
export function closeModal(){dismissDialog(_modalEl,'is-visible');}
