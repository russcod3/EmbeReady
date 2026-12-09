'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {loadFrontend, element} = require('./frontend-helpers');
const {exports:stepModule} = loadFrontend('public/js/report-steps.js', ['createReportSteps']);
const factors = ['ignition_sources','fuel_combustibles','proximity_to_people','truck_access'];
const basic = ['category','title',...factors,'barangay','location','photo','review'];
const inputs = {category:'report-category',title:'report-title',photo:'report-photo-input',
    barangay:'report-barangay', ...Object.fromEntries(factors.map(key=>[key,'report-'+key]))};

test('the field sequence unlocks exactly one next question, including optional fields', () => {
    const flow=stepModule.createReportSteps();flow.chooseRisk(false);
    for (const [index,step] of basic.entries()) {
        assert.equal(flow.active,step);
        for(const future of basic.slice(index+1))assert.equal(flow.available(future),false,`${future} appeared early`);
        flow.advance();
    }
    assert.equal(flow.active,'review');
});

test('hazards go from barangay to location before optional photo, and completed answers can be revisited', () => {
    const flow=stepModule.createReportSteps();flow.chooseRisk(false);
    while(flow.active!=='location')flow.advance();
    assert.equal(flow.active,'location');
    assert.equal(flow.visit('review'),false,'the final action cannot bypass location');
    assert.equal(flow.visit('title'),true);
    assert.equal(flow.active,'title');
    flow.fold();assert.equal(flow.folded,true);flow.visit('title');assert.equal(flow.folded,false);
    assert.equal(flow.completed('category'),true);
    flow.chooseRisk(true);
    assert.deepEqual([...flow.path],['barangay','location','photo','review']);
    assert.equal(flow.available('title'),false);
    flow.chooseRisk(false);
    assert.equal(flow.available('title'),true,'returning from live fire retains completed answers');
});

test('starting with live fire cannot unlock later hazard fields when changing the risk choice', () => {
    const flow=stepModule.createReportSteps();flow.chooseRisk(true);
    assert.equal(flow.available('barangay'),true);
    assert.equal(flow.available('location'),false);
    flow.chooseRisk(false);
    assert.equal(flow.active,'category');
    for(const step of basic.slice(1))assert.equal(flow.available(step),false,`${step} leaked from live fire`);
});

function reportFixture({defer=false}={}) {
    const nodes=new Map(),frames=[],callbacks=[],centers=[];
    let finishExit;
    const get=id=>{
        if(!nodes.has(id))nodes.set(id,{...element(),id,value:'',disabled:false,open:false,files:[],
            clientWidth:336,clientHeight:220,selectedOptions:[{textContent:'Faulty wiring'}],
            querySelectorAll:()=>[],after(){},focus(){},scrollIntoView(){},showModal(){this.open=true;},close(){this.open=false;}});
        return nodes.get(id);
    };
    const questions=basic.slice(0,-1).map(step=>{
        const node=get(`report-${step}-step`);node.dataset.reportStep=step;
        node.querySelector=selector=>selector==='.report-step-body'?get(step+'-body'):selector==='[data-step-answer]'?get(step+'-answer'):get(inputs[step]);
        return node;
    });
    get('report-section').open=true;
    get('report-section').querySelectorAll=()=>questions;
    get('report-section').querySelector=()=>get('report-footer');
    get('report-type').value='hazard';
    let maps=0,invalidations=0,pinLocation;
    const strings={flow:{levels:{heavy:'High risk',live_fire:'Live fire'},chooseRisk:'Choose',question:'Question',liveTitle:'Live',hazardTitle:'Hazard',
        selectedBarangay:name=>name,continue:'Continue',skip:'Skip',skipped:'Skipped',optional:'optional',submit:'Submit',alert:'Alert',pin:'Pin',photoSizeError:'Photo too large',photoTypeError:'Invalid photo type'}};
    const loaded=loadFrontend('public/js/report.js', ['_steps','updateReportProgress','advanceReport','chooseRisk','refreshMiniMap','openReportPanel','closeReportPanel','handleReportViewportChange','stepReady'], {
        document:{getElementById:get},S:strings,...stepModule,
        changeReportLayout:(dialog,change)=>change(),afterReportMotion:(dialog,callback)=>defer?callbacks.push(callback):callback(),
        cancelReportMotion(){finishExit=undefined;},enterReportDialog(){},
        exitReportDialog(dialog,finish){finishExit=finish;},
        requestAnimationFrame:callback=>{frames.push(callback);return frames.length;},
        initReportMiniMap:(_id, onLocationChange)=>{
            maps++;
            pinLocation=onLocationChange;
            return {invalidate:()=>invalidations++,centerOn:(lat,lng)=>centers.push([lat,lng])};
        },
        window:{matchMedia:()=>({matches:true})}
    });
    vm.runInContext("_barangays=[{id:1,name:'Test barangay',center_lat:13.755,center_lng:121.055},{id:2,name:'Second barangay',center_lat:13.78,center_lng:121.07}]",loaded.context);
    return {...loaded,get,questions,frames,callbacks,centers,maps:()=>maps,invalidations:()=>invalidations,
        finishExit:()=>finishExit?.(),
        placePin:(lat,lng)=>pinLocation(lat,lng),
        open:()=>questions.filter(node=>!node.hidden&&node.open).map(node=>node.dataset.reportStep)};
}

test('hazard questions open individually and an explicit listed barangay is required', () => {
    const f=reportFixture(),api=f.exports;
    const expect=step=>{
        assert.deepEqual(f.open(),step?[step]:[]);
        for(const node of f.questions)if(node.dataset.reportStep!==step)assert.equal(f.get(node.dataset.reportStep+'-body').inert,true);
    };
    api.updateReportProgress();expect(null);
    api.chooseRisk('heavy');expect('category');
    api.advanceReport();expect('category');assert.equal(f.get('report-title-step').hidden,true);
    f.get('report-category').value='faulty_wiring';api.advanceReport();expect('title');
    assert.equal(f.get('report-ignition_sources-step').hidden,true);
    f.get('report-title').value='Exposed wiring near a timber house';api.updateReportProgress();expect('title');
    assert.equal(f.get('report-ignition_sources-step').hidden,true,'typing does not drop the next field');
    api.advanceReport();expect(factors[0]);
    for (const [i,factor] of factors.entries()) {
        expect(factor);
        assert.equal(f.get('report-submit-btn').disabled,true);
        api.advanceReport();expect(factor);
        f.get(inputs[factor]).value='unknown';
        api.advanceReport();expect(factors[i+1]||'barangay');
    }
    assert.equal(f.get('report-submit-btn').disabled,true);
    f.get('report-barangay').value='nearest barangay';api.updateReportProgress();
    assert.equal(f.get('report-submit-btn').disabled,true);
    f.get('report-barangay').value='999';api.advanceReport();expect('barangay');
    f.get('report-barangay').value='1';api.advanceReport();expect('location');
    f.frames.shift()();
    assert.deepEqual(f.centers,[[13.755,121.055]]);
    assert.equal(f.get('report-submit-btn').disabled,true);
    vm.runInContext('_pinConfirmed=true',f.context);
    f.get('report-lat').value='13.75';f.get('report-lng').value='121.05';api.advanceReport();expect('photo');
    assert.equal(f.get('report-submit-btn').textContent,'Skip');
    f.get('report-photo-input').files=[{name:'unsafe.exe',size:20,type:'application/octet-stream'}];
    api.updateReportProgress();assert.equal(f.get('report-submit-btn').disabled,true);
    api.advanceReport();expect('photo');
    f.get('report-photo-input').files=[];api.updateReportProgress();
    api.advanceReport();expect(null);assert.equal(api._steps.active,'review');assert.equal(f.get('report-submit-btn').disabled,false);
    assert.equal(f.get('report-title').value,'Exposed wiring near a timber house');
    assert.equal(f.get(inputs.ignition_sources).value,'unknown');
    f.get('report-barangay').value='';api.updateReportProgress();
    assert.equal(f.get('report-submit-btn').disabled,true,'review cannot submit after its barangay is cleared');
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
    assert.equal(f.get('report-ignition_sources-step').hidden,true);
});

test('closing after category selection survives a viewport resize and preserves the draft', () => {
    const f=reportFixture({defer:true}),api=f.exports;
    api.chooseRisk('heavy');f.get('report-category').value='faulty_wiring';api.advanceReport();
    const panel=f.get('report-section');
    api.closeReportPanel();
    assert.equal(panel.dataset.closing,'true');
    api.handleReportViewportChange();
    f.callbacks.shift()();
    f.finishExit();
    assert.equal(panel.open,false);
    assert.equal(panel.dataset.closing,undefined);
    api.openReportPanel();
    assert.deepEqual(f.open(),['title']);
    assert.equal(f.get('report-category').value,'faulty_wiring');
    assert.equal(f.get('report-ignition_sources-step').hidden,true);
});

test('live fire requires pin and barangay, allows a valid photo or Skip, and retains hazard answers', () => {
    const f=reportFixture(),api=f.exports;
    f.get('report-title').value='Keep my title';f.get(inputs.ignition_sources).value='unknown';
    f.get('report-photo-input').files=[{name:'keep.png',size:20,type:'image/png'}];
    api.chooseRisk('live_fire');
    assert.deepEqual(f.open(),['barangay']);
    assert.equal(f.get('report-location-step').hidden,true);
    assert.equal(f.get('report-hazard-fields').disabled,true);
    assert.equal(f.get('report-submit-btn').disabled,true);
    api.advanceReport();assert.deepEqual(f.open(),['barangay']);
    f.get('report-barangay').value='1';api.advanceReport();assert.deepEqual(f.open(),['location']);
    assert.equal(f.get('report-submit-btn').disabled,true);
    vm.runInContext('_pinConfirmed=true',f.context);
    f.get('report-lat').value='13.75';f.get('report-lng').value='121.05';api.updateReportProgress();
    assert.equal(f.get('report-submit-btn').disabled,false);
    assert.equal(f.get('report-submit-btn').textContent,'Continue');
    api.advanceReport();assert.deepEqual(f.open(),['photo']);
    assert.equal(f.get('report-photo-input').disabled,false);
    f.get('report-photo-input').files=[{name:'bad.exe',size:20,type:'application/octet-stream'}];
    api.updateReportProgress();assert.equal(f.get('report-submit-btn').disabled,true);
    f.get('report-photo-input').files=[{name:'large.png',size:5*1024*1024+1,type:'image/png'}];
    api.updateReportProgress();assert.equal(f.get('report-submit-btn').disabled,true);
    f.get('report-photo-input').files=[];api.updateReportProgress();
    assert.equal(f.get('report-submit-btn').textContent,'Skip');
    api.advanceReport();assert.equal(api._steps.active,'review');
    assert.equal(f.get('report-submit-btn').textContent,'Alert');
    assert.equal(f.get('report-submit-btn').disabled,false);
    f.get('report-submit-btn').setAttribute('aria-busy','true');api.updateReportProgress();
    assert.equal(f.get('report-submit-btn').disabled,true);
    f.get('report-submit-btn').setAttribute('aria-busy','false');f.get('report-lat').value='0';api.updateReportProgress();
    assert.equal(f.get('report-submit-btn').disabled,true);
    api.chooseRisk('heavy');assert.deepEqual(f.open(),['category']);
    assert.equal(f.get('report-location-step').hidden,true,'live-fire progress must not expose a future hazard field');
    assert.equal(f.get('report-title').value,'Keep my title');assert.equal(f.get(inputs.ignition_sources).value,'unknown');
    assert.equal(f.get('report-photo-input').files.length,0);
});

test('a live fire photo can be kept and passed through review without unlocking hazard fields', () => {
    const f=reportFixture(),api=f.exports;
    api.chooseRisk('live_fire');
    f.get('report-barangay').value='1';api.advanceReport();
    vm.runInContext('_pinConfirmed=true',f.context);
    f.get('report-lat').value='13.75';f.get('report-lng').value='121.05';api.advanceReport();
    f.get('report-photo-input').files=[{name:'fire-scene.webp',size:1024,type:'image/webp'}];
    api.updateReportProgress();assert.equal(f.get('report-submit-btn').textContent,'Continue');
    api.advanceReport();assert.equal(api._steps.active,'review');
    assert.equal(f.get('report-submit-btn').disabled,false);
    assert.equal(f.get('report-title-step').hidden,true);
    assert.equal(f.get('report-photo-input').files[0].name,'fire-scene.webp');
});

test('the mini-map stays lazy, coalesces refreshes and ignores unchanged dimensions', () => {
    const f=reportFixture(),api=f.exports;
    api.refreshMiniMap();assert.equal(f.frames.length,0);
    api.chooseRisk('heavy');api.refreshMiniMap();assert.equal(f.frames.length,0);
    api.chooseRisk('live_fire');api.refreshMiniMap();assert.equal(f.frames.length,0);
    f.get('report-barangay').value='1';api.advanceReport();api.refreshMiniMap();api.refreshMiniMap();
    assert.equal(f.maps(),0);assert.equal(f.frames.length,1);
    f.frames.shift()();assert.equal(f.maps(),1);assert.equal(f.invalidations(),1);
    assert.deepEqual(f.centers,[[13.755,121.055]]);
    assert.equal(f.get('report-lat').value,'');
    assert.equal(f.get('report-lng').value,'');
    api.refreshMiniMap();f.frames.shift()();assert.equal(f.invalidations(),1);
    f.get('report-minimap').clientWidth=300;api.refreshMiniMap();f.frames.shift()();assert.equal(f.invalidations(),2);
    assert.equal(f.centers.length,1,'layout refreshes should preserve the user’s map view');
    f.get('report-section').open=false;api.refreshMiniMap();assert.equal(f.frames.length,0);
});

test('changing the barangay refocuses the map while preserving an explicitly placed pin', () => {
    const f=reportFixture(),api=f.exports;
    api.chooseRisk('live_fire');
    f.get('report-barangay').value='1';
    api.advanceReport();
    f.frames.shift()();
    f.placePin(13.756,121.056);

    api._steps.visit('barangay');
    api.updateReportProgress();
    f.get('report-barangay').value='2';
    api.advanceReport();
    f.frames.shift()();

    assert.deepEqual(f.centers,[[13.755,121.055],[13.78,121.07]]);
    assert.equal(f.get('report-lat').value,'13.756000');
    assert.equal(f.get('report-lng').value,'121.056000');
});

function motionFixture(reduce=false) {
    const animations=[];
    const dialog={open:true,dataset:{},animate(frames){
        let resolve,reject;const finished=new Promise((yes,no)=>{resolve=yes;reject=no;});
        const animation={finished,frames,cancel(){reject(new Error('cancelled'));},finish:resolve};
        animations.push(animation);return animation;
    }};
    const {exports:motion}=loadFrontend('public/js/report-motion.js', ['changeReportLayout','enterReportDialog','exitReportDialog','cancelReportMotion','afterReportMotion'], {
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

test('layout transitions restore scrolling after settling, interruption, or cancellation', async () => {
    const {dialog,animations,motion}=motionFixture();let height=400;
    dialog.getBoundingClientRect=()=>({height,top:0});
    dialog.querySelectorAll=()=>[];
    dialog.querySelector=selector=>selector==='.report-section-inner'?{animate:dialog.animate}:null;
    motion.changeReportLayout(dialog,()=>{height=600;});
    assert.equal(dialog.dataset.layoutMotion,'true');
    const interrupted=[...animations];
    motion.changeReportLayout(dialog,()=>{height=450;});
    interrupted.forEach(animation=>animation.finish());
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(dialog.dataset.layoutMotion,'true','an interrupted animation cannot unlock scrolling during its replacement');
    animations.forEach(animation=>animation.finish());
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(dialog.dataset.layoutMotion,undefined);
    motion.changeReportLayout(dialog,()=>{height=700;});
    assert.equal(dialog.dataset.layoutMotion,'true');
    motion.cancelReportMotion(dialog);
    assert.equal(dialog.dataset.layoutMotion,undefined);
});

test('the public factor dropdowns use exactly the choices allowed by the API',()=>{
    const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'../public/index.html'),'utf8');
    const choices=require('../server/report-factor-options.json');
    for(const [factor,{options}] of Object.entries(choices)){
        const select=html.match(new RegExp('<select[^>]+name="observation_'+factor+'"[^>]*>(.*?)</select>'));
        assert.ok(select);
        assert.match(select[0],/ required>/);
        assert.match(select[1],/<option value="" disabled selected hidden/);
        assert.deepEqual([...select[1].matchAll(/value="([^"]+)"/g)].map(match=>match[1]),[...Object.keys(options), ...(factor==='proximity_to_people'?[]:['other'])]);
    }
});

test('Other keeps its factor open until custom text is entered',()=>{
    const f=reportFixture(),api=f.exports;
    api.chooseRisk('heavy');
    f.get('report-category').value='faulty_wiring';api.advanceReport();
    f.get('report-title').value='Sparking wires';api.advanceReport();
    const factor=f.get('report-ignition_sources'),custom=f.get(factor.id+'-custom');
    factor.value='other';api.updateReportProgress();
    assert.equal(f.get(custom.id+'-wrap').hidden,false);
    assert.equal(custom.required,true);
    api.advanceReport();assert.equal(api._steps.active,'ignition_sources');
    custom.value='Embers visible beside the outlet.';api.advanceReport();
    assert.equal(api._steps.active,'fuel_combustibles');
    assert.equal(f.get('ignition_sources-answer').textContent,custom.value);
    factor.value='unknown';api.updateReportProgress();
    assert.equal(custom.disabled,true);
    assert.equal(f.get(custom.id+'-wrap').hidden,true);
});

test('barangay keyboard navigation previews options and commits only on selection',()=>{
    const f=reportFixture(),api=f.exports,list=f.get('report-barangay-options'),select=f.get('report-barangay');
    const items=[],handlers=new Map();
    const doc=vm.runInContext('document',f.context);
    doc.createElement=()=>({...element(),offsetTop:0,offsetHeight:30});
    doc.getElementById=id=>id==null?null:items.find(item=>item.id===id)||f.get(id);
    select.append=()=>{};
    select.dispatchEvent=()=>{
        vm.runInContext('updateBarangayLabel()',f.context);
        api.advanceReport();
    };
    list.replaceChildren=(...nodes)=>items.push(...nodes);
    list.querySelectorAll=()=>items;
    list.addEventListener=(name,handler)=>handlers.set(name,handler);
    vm.runInContext("setupBarangayOptions([{id:1,name:'Alpha'},{id:2,name:'Bravo'}])",f.context);
    api.chooseRisk('heavy');
    while(api._steps.active!=='barangay')api._steps.advance();
    api.updateReportProgress();
    assert.equal(select.hidden,true);
    assert.equal(list.hidden,false);
    handlers.get('focus')();
    handlers.get('keydown')({key:'End',preventDefault(){}});
    assert.equal(list.getAttribute('aria-activedescendant'),'report-barangay-option-2');
    assert.equal(select.value,'');
    vm.runInContext("Event=class Event {}",f.context);
    handlers.get('keydown')({key:'Enter',preventDefault(){}});
    assert.equal(select.value,'2');
    assert.equal(items[1].getAttribute('aria-selected'),'true');
    assert.equal(api._steps.active,'location');
});
