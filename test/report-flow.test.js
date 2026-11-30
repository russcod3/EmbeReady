'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {loadFrontend, element} = require('./frontend-helpers');
const {exports:stepModule} = loadFrontend('public/js/report-steps.js', ['createReportSteps','OBSERVATION_STEPS']);
const basic = ['category','title','address','description','photo','observations','location','barangay','review'];
const inputs = {category:'report-category',title:'report-title',address:'report-address',description:'report-desc',photo:'report-photo-input',
    structure:'observation-structure_material',people:'observation-proximity_to_people',exits:'observation-escape_routes',
    access:'observation-truck_access',safeguards:'observation-safeguards',barangay:'report-barangay'};

test('the field sequence unlocks exactly one next question, including optional fields', () => {
    const flow=stepModule.createReportSteps();flow.chooseRisk(false);
    for (const [index,step] of basic.entries()) {
        assert.equal(flow.active,step);
        for(const future of basic.slice(index+1))assert.equal(flow.available(future),false,`${future} appeared early`);
        if(step==='observations')flow.observations(false);
        flow.advance();
    }
    assert.equal(flow.active,'review');
});

test('additional observations are five separate questions and completed answers can be revisited', () => {
    const flow=stepModule.createReportSteps();flow.chooseRisk(false);
    while(flow.active!=='observations')flow.advance();
    flow.observations(true);flow.advance();
    for(const question of stepModule.OBSERVATION_STEPS){assert.equal(flow.active,question);flow.advance();}
    assert.equal(flow.active,'location');
    assert.equal(flow.visit('review'),false,'the final action cannot bypass location');
    assert.equal(flow.visit('title'),true);
    assert.equal(flow.active,'title');
    flow.fold();assert.equal(flow.folded,true);flow.visit('title');assert.equal(flow.folded,false);
    assert.equal(flow.completed('category'),true);
    flow.chooseRisk(true);
    assert.deepEqual([...flow.path],['location']);
    assert.equal(flow.available('title'),false);
    flow.chooseRisk(false);
    assert.equal(flow.available('title'),true,'returning from live fire retains completed answers');
});

test('starting with live fire cannot unlock later hazard fields when changing the risk choice', () => {
    const flow=stepModule.createReportSteps();flow.chooseRisk(true);
    assert.equal(flow.available('location'),true);
    flow.chooseRisk(false);
    assert.equal(flow.active,'category');
    for(const step of basic.slice(1))assert.equal(flow.available(step),false,`${step} leaked from live fire`);
});

function reportFixture({defer=false}={}) {
    const nodes=new Map(),frames=[],callbacks=[];
    const get=id=>{
        if(!nodes.has(id))nodes.set(id,{...element(),id,value:'',disabled:false,open:false,files:[],
            clientWidth:336,clientHeight:220,selectedOptions:[{textContent:'Faulty wiring'}],
            querySelectorAll:()=>[],focus(){},scrollIntoView(){},showModal(){this.open=true;}});
        return nodes.get(id);
    };
    const questions=[...new Set([...basic.slice(0,-1),...stepModule.OBSERVATION_STEPS])].map(step=>{
        const node=get(`report-${step}-step`);node.dataset.reportStep=step;
        node.querySelector=selector=>selector==='.report-step-body'?get(step+'-body'):selector==='[data-step-answer]'?get(step+'-answer'):get(inputs[step]);
        return node;
    });
    get('report-section').open=true;
    get('report-section').querySelectorAll=()=>questions;
    get('report-section').querySelector=()=>get('report-footer');
    get('report-type').value='hazard';
    let maps=0,invalidations=0;
    const strings={flow:{levels:{heavy:'High risk',live_fire:'Live fire'},chooseRisk:'Choose',question:'Question',liveTitle:'Live',hazardTitle:'Hazard',
        continue:'Continue',skip:'Skip',skipped:'Skipped',optional:'optional',submit:'Submit',alert:'Alert',pin:'Pin',addObservations:'Add observations',photoSizeError:'Photo too large',photoTypeError:'Invalid photo type'}};
    const loaded=loadFrontend('public/js/report.js', ['_steps','updateReportProgress','advanceReport','chooseRisk','refreshMiniMap','openReportPanel','stepReady'], {
        document:{getElementById:get},S:strings,...stepModule,
        changeReportLayout:(dialog,change)=>change(),afterReportMotion:(dialog,callback)=>defer?callbacks.push(callback):callback(),
        cancelReportMotion(){},enterReportDialog(){},
        requestAnimationFrame:callback=>{frames.push(callback);return frames.length;},
        initReportMiniMap:()=>{maps++;return {invalidate:()=>invalidations++};},
        window:{matchMedia:()=>({matches:true})}
    });
    return {...loaded,get,questions,frames,callbacks,maps:()=>maps,invalidations:()=>invalidations,
        open:()=>questions.filter(node=>!node.hidden&&node.open).map(node=>node.dataset.reportStep)};
}

test('rendered title, address, description, photo and observations never open as a group', () => {
    const f=reportFixture(),api=f.exports;
    const expect=step=>{
        assert.deepEqual(f.open(),step?[step]:[]);
        for(const node of f.questions)if(node.dataset.reportStep!==step)assert.equal(f.get(node.dataset.reportStep+'-body').inert,true);
    };
    api.updateReportProgress();expect(null);
    api.chooseRisk('heavy');expect('category');
    api.advanceReport();expect('category');assert.equal(f.get('report-title-step').hidden,true);
    f.get('report-category').value='faulty_wiring';api.advanceReport();expect('title');
    assert.equal(f.get('report-address-step').hidden,true);
    f.get('report-title').value='Exposed wiring near a timber house';api.updateReportProgress();expect('title');
    assert.equal(f.get('report-address-step').hidden,true,'typing does not drop the next field');
    api.advanceReport();expect('address');
    assert.equal(f.get('report-description-step').hidden,true);
    assert.equal(f.get('report-submit-btn').textContent,'Skip');
    api.advanceReport();expect('description');
    f.get('report-desc').value='Visible damaged insulation';api.advanceReport();expect('photo');
    f.get('report-photo-input').files=[{name:'unsafe.exe',size:20,type:'application/octet-stream'}];
    api.updateReportProgress();assert.equal(f.get('report-submit-btn').disabled,true);
    api.advanceReport();expect('photo');
    f.get('report-photo-input').files=[];api.updateReportProgress();api.advanceReport();expect('observations');
    api._steps.observations(true);api.advanceReport();
    for(const step of stepModule.OBSERVATION_STEPS){expect(step);f.get(inputs[step]).value=step+' answer';api.advanceReport();}
    expect('location');assert.equal(f.get('report-submit-btn').disabled,true);
    vm.runInContext('_pinConfirmed=true',f.context);
    f.get('report-lat').value='13.75';f.get('report-lng').value='121.05';api.updateReportProgress();api.advanceReport();expect('barangay');
    api.advanceReport();expect(null);assert.equal(api._steps.active,'review');assert.equal(f.get('report-submit-btn').disabled,false);
    assert.equal(f.get('report-title').value,'Exposed wiring near a timber house');
    assert.equal(f.get('report-desc').value,'Visible damaged insulation');
    for(const step of stepModule.OBSERVATION_STEPS){assert.equal(f.get(inputs[step]).value,step+' answer');assert.equal(f.get(inputs[step]).disabled,false);}
});

test('a field finishes collapsing before the next field is unlocked, and repeated clicks do not skip fields', () => {
    const f=reportFixture({defer:true}),api=f.exports;
    api.chooseRisk('heavy');f.get('report-category').value='faulty_wiring';
    api.advanceReport();api.advanceReport();
    assert.deepEqual(f.open(),[]);
    assert.equal(f.get('report-title-step').hidden,true);
    assert.equal(f.callbacks.length,1);
    f.callbacks.shift()();
    assert.deepEqual(f.open(),['title']);
    assert.equal(f.get('report-address-step').hidden,true);
});

test('closing during a collapse resumes at exactly the next field when reopened', () => {
    const f=reportFixture({defer:true}),api=f.exports;
    api.chooseRisk('heavy');f.get('report-category').value='faulty_wiring';api.advanceReport();
    f.get('report-section').open=false;f.callbacks.shift()();
    api.openReportPanel();
    assert.deepEqual(f.open(),['title']);
    assert.equal(f.get('report-address-step').hidden,true);
});

test('live fire skips the hazard questions, retains answers and requires a valid explicit pin', () => {
    const f=reportFixture(),api=f.exports;
    f.get('report-title').value='Keep my title';f.get('report-address').value='Keep my address';
    f.get('report-photo-input').files=[{name:'keep.png',size:20,type:'image/png'}];
    api.chooseRisk('live_fire');
    assert.deepEqual(f.open(),['location']);
    assert.equal(f.get('report-hazard-fields').disabled,true);
    assert.equal(f.get('report-submit-btn').disabled,true);
    vm.runInContext('_pinConfirmed=true',f.context);
    f.get('report-lat').value='13.75';f.get('report-lng').value='121.05';api.updateReportProgress();
    assert.equal(f.get('report-submit-btn').disabled,false);
    f.get('report-submit-btn').setAttribute('aria-busy','true');api.updateReportProgress();
    assert.equal(f.get('report-submit-btn').disabled,true);
    f.get('report-submit-btn').setAttribute('aria-busy','false');f.get('report-lat').value='0';api.updateReportProgress();
    assert.equal(f.get('report-submit-btn').disabled,true);
    api.chooseRisk('heavy');assert.deepEqual(f.open(),['category']);
    assert.equal(f.get('report-location-step').hidden,true,'live-fire progress must not expose a future hazard field');
    assert.equal(f.get('report-title').value,'Keep my title');assert.equal(f.get('report-address').value,'Keep my address');
    assert.equal(f.get('report-photo-input').files[0].name,'keep.png');
});

test('the mini-map stays lazy, coalesces refreshes and ignores unchanged dimensions', () => {
    const f=reportFixture(),api=f.exports;
    api.refreshMiniMap();assert.equal(f.frames.length,0);
    api.chooseRisk('heavy');api.refreshMiniMap();assert.equal(f.frames.length,0);
    api.chooseRisk('live_fire');api.refreshMiniMap();api.refreshMiniMap();api.refreshMiniMap();
    assert.equal(f.maps(),0);assert.equal(f.frames.length,1);
    f.frames.shift()();assert.equal(f.maps(),1);assert.equal(f.invalidations(),1);
    api.refreshMiniMap();f.frames.shift()();assert.equal(f.invalidations(),1);
    f.get('report-minimap').clientWidth=300;api.refreshMiniMap();f.frames.shift()();assert.equal(f.invalidations(),2);
    f.get('report-section').open=false;api.refreshMiniMap();assert.equal(f.frames.length,0);
});

function motionFixture(reduce=false) {
    const animations=[];
    const dialog={open:true,animate(frames){
        let resolve,reject;const finished=new Promise((yes,no)=>{resolve=yes;reject=no;});
        const animation={finished,frames,cancel(){reject(new Error('cancelled'));},finish:resolve};
        animations.push(animation);return animation;
    }};
    const {exports:motion}=loadFrontend('public/js/report-motion.js', ['enterReportDialog','exitReportDialog','cancelReportMotion','afterReportMotion'], {
        window:{matchMedia:()=>({matches:reduce})}
    });
    return {dialog,animations,motion};
}

test('reopening cancels a pending close instead of letting an old completion close the dialog', async () => {
    const {dialog,animations,motion}=motionFixture();let closed=0;
    motion.exitReportDialog(dialog,()=>closed++);motion.enterReportDialog(dialog);
    animations[0].finish();animations[1].finish();await new Promise(resolve=>setImmediate(resolve));assert.equal(closed,0);
});

test('reduced motion completes dialog transitions immediately', () => {
    const {dialog,animations,motion}=motionFixture(true);let closed=0,settled=0;
    motion.enterReportDialog(dialog);motion.exitReportDialog(dialog,()=>closed++);motion.afterReportMotion(dialog,()=>settled++);
    assert.equal(animations.length,0);assert.equal(closed,1);assert.equal(settled,1);
});
