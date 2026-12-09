import { assessmentRiskLabel } from './assessment-copy.js';
import { factorTotalLabel } from './risk-cards.js';
import { playReportSuccess } from './report-success.js';
import S from '../strings.js';
import { escapeHtml } from './utils.js';
import { fetchBarangays, fetchContacts, submitReport, logReportAction } from './api.js';
import { initReportMiniMap } from './map.js';
import { responderContacts } from './report-contacts.js';
import { changeReportLayout, enterReportDialog, exitReportDialog, cancelReportMotion, afterReportMotion } from './report-motion.js';
import { createReportSteps } from './report-steps.js';

let _formEl, _modalEl, _miniMapCtrl, _onReportSuccess;
let _barangays = [], _contacts = [], _pinConfirmed = false;
let _miniMapFrame = 0, _miniMapSize = '';
let _miniMapBarangayId = null;
const _steps = createReportSteps();
let _riskExpanded = false, _transitioning = false, _pendingTransition = null;
const STEP_INPUTS = {
    category:'report-category', title:'report-title', photo:'report-photo-input',
    barangay:'report-barangay'
};
const FACTOR_STEPS = ['ignition_sources', 'fuel_combustibles', 'proximity_to_people', 'truck_access'];
const CUSTOM_FACTOR_STEPS = FACTOR_STEPS.filter(step=>step!=='proximity_to_people');
for (const step of FACTOR_STEPS) STEP_INPUTS[step] = 'report-' + step;
const el = id => document.getElementById(id);
const isLive = () => el('report-type').value === 'live_fire';
const selectedBarangay = () => _barangays.find(barangay => String(barangay.id) === el('report-barangay').value);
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
    _formEl.addEventListener('submit',handleFormSubmit);
    _modalEl.querySelector('.modal-close-btn').addEventListener('click',closeModal);
    el('modal-action-done').addEventListener('click',closeModal);
    _modalEl.addEventListener('close',()=>{cancelReportMotion(_modalEl);_modalEl.classList.remove('is-visible');delete _modalEl.dataset.closing;});
    el('report-section').addEventListener('close',event=>{
        const panel=event.currentTarget;
        if(panel.open)return;
        cancelReportMotion(panel);panel.classList.remove('is-open');delete panel.dataset.closing;
    });
    el('back-to-map-btn').addEventListener('click',closeReportPanel);
    el('report-location-step').addEventListener('toggle',()=>{if(el('report-location-step').open) refreshMiniMap();});
    el('report-barangay').addEventListener('change',()=>{updateBarangayLabel();updateReportProgress();if(_steps.active==='barangay')advanceReport();});
    for (const step of ['category', ...FACTOR_STEPS]) {
        el(STEP_INPUTS[step]).addEventListener('change',()=>{
            updateReportProgress();
            if(_steps.active!==step)return;
            if(CUSTOM_FACTOR_STEPS.includes(step)&&el(STEP_INPUTS[step]).value==='other'){
                el(STEP_INPUTS[step]+'-custom').focus({preventScroll:true});
                return;
            }
            advanceReport();
        });
    }
    _formEl.addEventListener('input',updateReportProgress);
    window.addEventListener('resize',handleReportViewportChange);
    window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',handleReportViewportChange);
    updateReportText(); updateReportProgress();
    fetchBarangays().then(setupBarangayOptions).catch(()=>{});
    fetchContacts().then(rows=>{_contacts=rows;}).catch(()=>{});
    window.addEventListener('language:changed', () => {
        updateReportText();updateReportProgress();
        if (!_pinConfirmed) el('report-coords-display').textContent=S.flow.noPin;
        else el('report-location-summary').textContent=inBounds(Number(el('report-lat').value),Number(el('report-lng').value))?S.flow.pinned:S.flow.outside;
        const photo=el('report-photo-input').files?.[0];
        el('photo-upload-label').textContent=photo?`${photo.name} · ${Math.round(photo.size/1024)} KB`:S.flow.photoPrompt;
        updateBarangayLabel();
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
function handleReportViewportChange() {
    const panel=el('report-section');
    if(!panel.open||panel.dataset.closing)return;
    cancelReportMotion(panel);settleReportTransition();updateReportProgress();refreshMiniMap();
}
function setupFieldStep(details){
    details.querySelector('summary').addEventListener('click',event=>{
        event.preventDefault();
        const step=details.dataset.reportStep;
        const panel=el('report-section');
        if(_transitioning||panel.dataset.closing||!_steps.available(step))return;
        if(details.open){changeReportLayout(panel,()=>{_steps.fold();updateReportProgress();},{duration:260});return;}
        transitionReport(()=>{_riskExpanded=false;_steps.visit(step);});
    });
}
function settleReportTransition() {
    const change=_pendingTransition;_pendingTransition=null;_transitioning=false;
    if(change)change();
}
function transitionReport(change,{openingDuration=380}={}) {
    const panel=el('report-section');
    if(_transitioning||!panel.open||panel.dataset.closing)return;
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
    const target=step.querySelector('input:not([type="hidden"]):not([type="file"]),select:not([hidden]),[role="listbox"]:not([hidden]),textarea,.photo-upload-area');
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
            updateBarangayLabel();
            updateReportProgress();
        });
    }
    if (!_miniMapCtrl) return;
    if (size!==_miniMapSize) {_miniMapSize=size;_miniMapCtrl.invalidate();}

    const barangay = selectedBarangay();
    if (barangay && barangay.id !== _miniMapBarangayId && inBounds(barangay.center_lat, barangay.center_lng)) {
        _miniMapCtrl.centerOn(barangay.center_lat, barangay.center_lng);
        _miniMapBarangayId = barangay.id;
    }
}
function setupBarangayOptions(rows) {
    _barangays=rows;
    if(!rows.length)return;
    const select=el('report-barangay'),list=el('report-barangay-options');
    const options=rows.map(row=>{
        const option=document.createElement('option');
        option.value=row.id;option.textContent=row.name;select.append(option);
        const item=document.createElement('div');
        item.id='report-barangay-option-'+row.id;
        item.dataset.value=String(row.id);
        item.setAttribute('role','option');
        item.setAttribute('aria-selected','false');
        item.textContent=row.name;
        return item;
    });
    list.replaceChildren(...options);
    function activate(item) {
        const previous=el(list.getAttribute('aria-activedescendant'));
        if(previous)delete previous.dataset.active;
        item.dataset.active='true';
        list.setAttribute('aria-activedescendant',item.id);
        if(item.offsetTop<list.scrollTop)list.scrollTop=item.offsetTop;
        else if(item.offsetTop+item.offsetHeight>list.scrollTop+list.clientHeight){
            list.scrollTop=item.offsetTop+item.offsetHeight-list.clientHeight;
        }
    }
    function choose(item) {
        if(_steps.active!=='barangay'||_transitioning||!_barangays.some(row=>String(row.id)===item.dataset.value))return;
        select.value=item.dataset.value;
        select.dispatchEvent(new Event('change',{bubbles:true}));
    }
    list.addEventListener('focus',()=>activate(options.find(item=>item.dataset.value===select.value)||options[0]));
    list.addEventListener('click',event=>{
        const item=event.target.closest('[role="option"]');
        if(item)choose(item);
    });
    list.addEventListener('keydown',event=>{
        const index=Math.max(0,options.indexOf(el(list.getAttribute('aria-activedescendant'))));
        if(event.key==='Enter'||event.key===' '){event.preventDefault();choose(options[index]);return;}
        const next={ArrowDown:Math.min(options.length-1,index+1),ArrowUp:Math.max(0,index-1),Home:0,End:options.length-1}[event.key];
        if(!Number.isInteger(next))return;
        event.preventDefault();activate(options[next]);
    });
    const focused=document.activeElement===select;
    select.hidden=true;
    list.hidden=false;
    updateBarangayLabel();
    updateReportProgress();
    if(focused)list.focus({preventScroll:true});
}
function updateBarangayLabel() {
    const selected=selectedBarangay();
    el('report-barangay-options').querySelectorAll('[role="option"]').forEach(item=>{
        item.setAttribute('aria-selected',String(item.dataset.value===String(selected?.id)));
    });
    el('report-nearest-barangay').textContent=selected?S.flow.selectedBarangay(selected.name):'';
}
function setDropdownOpen(open,focusOption=false) {
    const panel=el('report-section');
    if(_transitioning||!panel.open||panel.dataset.closing||_riskExpanded===open)return;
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
function validBarangay() {
    return Boolean(selectedBarangay());
}
function photoError() {
    const photo=el('report-photo-input').files?.[0];
    return photo?.size>5*1024*1024?S.flow.photoSizeError:photo?.size&&!['image/jpeg','image/png','image/webp'].includes(photo.type)?S.flow.photoTypeError:'';
}
function stepReady(step=_steps.active) {
    if(step==='risk')return false;
    if(step==='category')return Boolean(el(STEP_INPUTS[step]).value);
    if(FACTOR_STEPS.includes(step)){
        const answer=el(STEP_INPUTS[step]).value;
        if(answer!=='other')return Boolean(answer);
        if(!CUSTOM_FACTOR_STEPS.includes(step))return false;
        const observation=el(STEP_INPUTS[step]+'-custom').value.trim();
        return observation.length>0&&observation.length<=300;
    }
    if(step==='title'){const length=el('report-title').value.trim().length;return length>=5&&length<=180;}
    if(step==='photo')return !photoError();
    if(step==='barangay')return validBarangay();
    if(step==='location')return validPin();
    if(step==='review')return validPin()&&validBarangay()&&stepReady('photo')&&(isLive()||Boolean(el('report-level').value)&&stepReady('category')&&stepReady('title')&&FACTOR_STEPS.every(stepReady));
    return true;
}
function stepAnswer(step) {
    if(step==='location')return _pinConfirmed?el('report-coords-display').textContent:S.flow.pin;
    const input=el(STEP_INPUTS[step]);
    if(step==='photo')return input.files?.[0]?.name||S.flow.skipped;
    if(CUSTOM_FACTOR_STEPS.includes(step)&&input.value==='other')return el(input.id+'-custom').value.trim();
    if(step==='category'||FACTOR_STEPS.includes(step))return input.value?input.selectedOptions[0].textContent:'';
    if(step==='barangay')return selectedBarangay()?.name||'';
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
    el('report-barangay').disabled=!level;
    el('report-photo-input').disabled=!level;
    el('report-live-note').hidden=!live;
    for(const step of CUSTOM_FACTOR_STEPS){
        const id=STEP_INPUTS[step];
        const other=!live&&el(id).value==='other';
        const custom=el(id+'-custom');
        el(id+'-custom-wrap').hidden=!other;
        custom.disabled=!other;
        custom.required=other;
    }
    for(const details of panel.querySelectorAll('[data-report-step]')) {
        const step=details.dataset.reportStep,available=Boolean(level)&&_steps.available(step);
        const expanded=available&&step===_steps.active&&!_steps.folded&&!_transitioning&&!_riskExpanded;
        details.hidden=!available;
        if(details.open!==expanded)details.open=expanded;
        details.querySelector('.report-step-body').inert=!expanded;
        const answer=details.querySelector('[data-step-answer]');
        const text=expanded?(step==='photo'?S.flow.optional:''):_steps.completed(step)||step==='location'?stepAnswer(step):'';
        if(answer.textContent!==text)answer.textContent=text;
    }
    const busy=el('report-submit-btn').getAttribute('aria-busy')==='true';
    el('report-submit-btn').disabled=busy||_transitioning||_riskExpanded||!level||!stepReady();
    const optionalEmpty=_steps.active==='photo'&&!el('report-photo-input').files?.length;
    const text=busy?(live?S.flow.savingLocation:S.flow.savingReport):_steps.active==='review'?(live?S.flow.alert:S.flow.submit):optionalEmpty?S.flow.skip:S.flow.continue;
    if(el('report-submit-btn').textContent!==text)el('report-submit-btn').textContent=text;
    el('report-submit-note').hidden=_steps.active!=='review';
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
    el('report-photo-label').setAttribute('data-i18n',live?'flow.livePhoto':'flow.photo');
    el('report-photo-label').textContent=live?S.flow.livePhoto:S.flow.photo;
    el('photo-dropzone').setAttribute('aria-label',live?S.flow.chooseFirePhoto:S.flow.choosePhoto);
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
    area.addEventListener('drop',event=>{if(event.dataTransfer.files.length){input.files=event.dataTransfer.files;showFile();}});
}
function showErrors(messages) {
    el('form-errors-list').innerHTML=messages.map(message=>`<li>${escapeHtml(message)}</li>`).join('');
    el('form-errors').classList.add('is-visible');el('form-errors').focus();
}
async function handleFormSubmit(event) {
    event.preventDefault();
    const submit=el('report-submit-btn');if(submit.disabled||el('report-section').dataset.closing)return;
    if(_steps.active!=='review'){advanceReport();return;}
    el('form-errors').classList.remove('is-visible');
    const live=isLive(),data=new FormData(_formEl),errors=[];
    const title=String(data.get('title')||'').trim(),lat=Number(data.get('lat')),lng=Number(data.get('lng')),photo=data.get('photo');
    if(!live&&!data.get('reported_level'))errors.push(S.flow.chooseLevelError);
    if(!live&&!data.get('category'))errors.push(S.flow.categoryError);
    if(!_pinConfirmed||!data.get('lat')||!data.get('lng')||!inBounds(lat,lng))errors.push(S.flow.pinError);
    if(!validBarangay())errors.push(S.flow.barangayError);
    if(!live&&(title.length<5||title.length>180))errors.push(S.flow.titleError);
    if(photo?.size>5*1024*1024)errors.push(S.flow.photoSizeError);
    if(photo?.size&&!['image/jpeg','image/png','image/webp'].includes(photo.type))errors.push(S.flow.photoTypeError);
    if(errors.length){showErrors(errors);return;}
    if(live){for(const key of ['title','reported_level'])data.delete(key);}
    const selected=selectedBarangay();
    const barangayName=selected?.name;
    submit.disabled=true;submit.setAttribute('aria-busy','true');submit.textContent=live?S.flow.savingLocation:S.flow.savingReport;
    // Emergency contacts appear immediately, independently of network or model requests.
    if(live)showSuccessModal({status:'active',pending:true,contacts:_contacts,barangay:{name:barangayName,inferred:false}});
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
    _formEl.reset();_pinConfirmed=false;
    _miniMapBarangayId = null;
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
    else if(data.ai_result?.assessment){
        const assessment=data.ai_result.assessment;
        scoreBox.textContent=[assessmentRiskLabel(assessment), factorTotalLabel(assessment.display_factors || assessment.factors), assessment.reasoning_summary].filter(Boolean).join(' · ');
    }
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
