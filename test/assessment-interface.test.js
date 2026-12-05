'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {loadFrontend}=require('./frontend-helpers');
const {exports:copy}=loadFrontend('public/js/assessment-copy.js',['assessmentText','isPreparedAssessment']);
const {exports:strings}=loadFrontend('public/strings.js',['S','getStrings','getLanguage','setLanguage'],{
    localStorage:{getItem(){return null;},setItem(){}},window:{dispatchEvent(){}},CustomEvent:class {}
});

test('seeded factor prose is cleaned for display without changing stored results or Gemini prose',()=>{
    const fixtures=require('../server/data/demo-assessments.json');
    const original=JSON.stringify(fixtures);
    for(const fixture of Object.values(fixtures))for(const factor of Object.values(JSON.parse(fixture.result.assessment.factors_json))){
        const text=copy.assessmentText(factor.reason,true);
        assert.ok(text.trim());
        assert.doesNotMatch(text,/\b(mock|fictional|synthetic|demo)\b/i);
        assert.equal(copy.assessmentText(factor.reason,false),factor.reason);
    }
    assert.equal(JSON.stringify(fixtures),original);
    assert.equal(copy.isPreparedAssessment({engine:'mock'}),true);
    assert.equal(copy.isPreparedAssessment({engine:'llm',model_version:'gemini-2.5-flash-lite'}),false);
});

test('risk cards render in English and Tagalog and keep original observation wording',()=>{
    const {exports:cards}=loadFrontend('public/js/risk-cards.js',['riskCardsMarkup'],{S:strings.S,escapeHtml:value=>String(value||'')});
    const factors={ignition_sources:{score:3,max_score:20,reason:'Recorded observation'}};
    strings.setLanguage('en');
    assert.match(cards.riskCardsMarkup(factors),/Ignition/);
    strings.setLanguage('tl');
    const markup=cards.riskCardsMarkup(factors);
    assert.match(markup,/Pinagmumulan ng apoy/);
    assert.match(markup,/Susunod na salik/);
    assert.equal(factors.ignition_sources.reason,'Recorded observation');
    strings.setLanguage('en');
});

test('every declarative translation key exists in both languages',()=>{
    const files=['public/index.html','public/js/experience.js','public/js/ember.js'];
    for(const file of files){
        const source=fs.readFileSync(path.join(__dirname,'..',file),'utf8');
        for(const [,key] of source.matchAll(/data-i18n(?:-placeholder|-aria-label|-title)?="([^"]+)"/g)){
            for(const language of ['en','tl']){
                const value=key.split('.').reduce((object,part)=>object?.[part],strings.getStrings(language));
                assert.equal(typeof value,'string',`${language}: ${key}`);
            }
        }
    }
});

test('saved Tagalog preference loads safely and unavailable storage does not break the interface',()=>{
    const blocked=()=>{throw new Error('Storage is disabled');};
    const load=getItem=>loadFrontend('public/strings.js',['S','getLanguage','setLanguage'],{
        localStorage:{getItem,setItem:blocked},window:{dispatchEvent(){}},CustomEvent:class {}
    }).exports;
    const saved=load(()=> 'fil');
    assert.equal(saved.getLanguage(),'tl');
    assert.equal(saved.S.map.filterAll,'Lahat');
    assert.doesNotThrow(()=>saved.setLanguage('en'));
    assert.equal(saved.S.map.filterAll,'All');
    const unavailable=load(blocked);
    assert.equal(unavailable.getLanguage(),'en');
    assert.doesNotThrow(()=>unavailable.setLanguage('tl'));
    assert.equal(unavailable.S.map.filterAll,'Lahat');
});

test('success effect never starts before a confirmed, visible saved report',()=>{
    let creates=0;
    const {exports:effect}=loadFrontend('public/js/report-success.js',['playReportSuccess'],{document:{createElement(){creates++;throw new Error('Unexpected effect');}}});
    const dialog={open:true,querySelector(){return null;}};
    effect.playReportSuccess(dialog,{pending:true,ref_number:'sample'});
    effect.playReportSuccess(dialog,{});
    effect.playReportSuccess({...dialog,open:false},{ref_number:'sample'});
    assert.equal(creates,0);
});

test('responder contacts use the selected barangay hotline and skip legacy placeholders',()=>{
    const {exports:{responderContacts}}=loadFrontend('public/js/report-contacts.js',['responderContacts']);
    const contacts=[
        {agency_type:'Barangay',jurisdiction:'Bucal',facility_name:'Old barangay entry',phone_display:'REPLACE-ME',is_placeholder:1},
        {agency_type:'Barangay',jurisdiction:'Bucal',facility_name:'Demo barangay desk',phone_display:'(043) 965 1496',phone_dialable:null,is_placeholder:1},
        {agency_type:'Barangay',jurisdiction:'Bucal',facility_name:'Barangay Hall / Tanod — Bucal',phone_display:'0927 777 0253',phone_dialable:'09277770253',is_placeholder:0},
        {agency_type:'Barangay',jurisdiction:'Gulod Labac',facility_name:'Another barangay',phone_display:'(043) 783 4617',phone_dialable:'0437834617',is_placeholder:0}
    ];
    const barangay=responderContacts(contacts,'Bucal').find(contact=>contact.agency==='barangay');
    assert.equal(barangay.number,'0927 777 0253');
    assert.equal(barangay.jurisdiction,'Bucal');
    assert.equal(barangay.unavailable,false);
    assert.equal(barangay.mock,false);
});

test('the report panel displays all 105 saved barangay numbers, including 52 mock hotlines',()=>{
    const {exports:{responderContacts}}=loadFrontend('public/js/report-contacts.js',['responderContacts']);
    const catalogue=require('../server/contacts.json');
    const barangays=catalogue.filter(contact=>contact.agency_type==='Barangay');
    assert.equal(barangays.length,105);
    assert.equal(barangays.filter(contact=>contact.is_placeholder).length,52);
    for(const saved of barangays){
        const displayed=responderContacts(catalogue,saved.jurisdiction).find(contact=>contact.agency==='barangay');
        assert.equal(displayed.number,saved.phone_display,saved.jurisdiction);
        assert.equal(displayed.unavailable,false,saved.jurisdiction);
        assert.equal(displayed.mock,saved.is_placeholder,saved.jurisdiction);
        if(displayed.mock){
            assert.match(displayed.number,/^\(043\) [7-9]\d{2} \d{4}$/);
            assert.equal(saved.phone_dialable,null);
        }
    }
});

test('unavailable hotlines never receive invented fallback numbers',()=>{
    const {exports:{responderContacts}}=loadFrontend('public/js/report-contacts.js',['responderContacts']);
    for(const contacts of [[],[
        {agency_type:'Barangay',jurisdiction:'Conde Labac',facility_name:'Barangay Hall / Tanod — Conde Labac',phone_display:'N/A',phone_dialable:null,is_placeholder:1},
        {agency_type:'Barangay',jurisdiction:'Cuta',facility_name:'Other barangay',phone_display:'(043) 723 3470',phone_dialable:'0437233470',is_placeholder:0}
    ]]){
        for(const contact of responderContacts(contacts,'Conde Labac')){
            assert.equal(contact.unavailable,true);
            assert.equal(contact.number,'');
        }
    }
});

test('the city response card and public call link use the supplied City Hall hotline',()=>{
    const contacts=require('../server/contacts.json');
    const {exports:{responderContacts}}=loadFrontend('public/js/report-contacts.js',['responderContacts']);
    const city=responderContacts(contacts,'Alangilan').find(contact=>contact.agency==='municipality');
    assert.equal(city.name,'Batangas City Hall');assert.equal(city.number,'(043) 723 1511');assert.equal(city.unavailable,false);assert.equal(city.mock,false);
    const {exports:{contactSectionsMarkup}}=loadFrontend('public/js/drawer-sections.js',['contactSectionsMarkup'],{S:strings.S,escapeHtml:String});
    const markup=contactSectionsMarkup(contacts.filter(contact=>contact.facility_name==='Batangas City Hall'));
    assert.match(markup,/Batangas City Hall/);assert.match(markup,/tel:\+63437231511/);assert.match(markup,/\(043\) 723 1511/);
});

test('seeded assessments show exactly the four current cards with their saved scores',()=>{
    const {exports:cards}=loadFrontend('public/js/risk-cards.js',['riskCardsMarkup','factorEntries'],{
        S:strings.S,escapeHtml:value=>value
    });
    const fixtures=require('../server/data/demo-assessments.json');
    const current=require('../server/report-factor-options.json');
    for(const fixture of Object.values(fixtures)){
        const saved=JSON.parse(fixture.result.assessment.factors_json);
        const entries=Array.from(cards.factorEntries(saved));
        assert.deepEqual(entries.map(([key])=>key),Object.keys(current));
        for(const [key,factor] of entries)assert.equal(factor,saved[key]);
        assert.equal((cards.riskCardsMarkup(saved).match(/data-factor-index=/g)||[]).length,4);
    }
});

test('drawer totals match the visible cards across seeded, current and incomplete assessments',()=>{
    const fixtures=require('../server/data/demo-assessments.json');
    const {exports:cards}=loadFrontend('public/js/risk-cards.js',['factorTotalLabel','riskCardsMarkup'],{
        S:strings.S,escapeHtml:String
    });
    const {exports:{assessmentRiskLabel}}=loadFrontend('public/js/assessment-copy.js',['assessmentRiskLabel'],{S:strings.S});
    const content={querySelectorAll:()=>[],querySelector:selector=>selector==='.drawer-header'?{after(){}}:null};
    const {exports:drawer,context}=loadFrontend('public/js/drawer.js',['renderHazardContent'],{
        S:strings.S,escapeHtml:String,content,clearTimeout,...cards,...copy,assessmentRiskLabel,
        initRiskCards:()=>()=>{},photoCaptionMarkup:()=>'',guidanceSectionsMarkup:()=>'',contactSectionsMarkup:()=>''
    });
    require('node:vm').runInContext('_contentEl=content',context);
    const hazard={id:1,title:'Example hazard',status:'potential'};
    const overview=assessment=>{
        drawer.renderHazardContent({hazard,assessment});
        const markup=content.innerHTML.match(/<div class="risk-overview">([\s\S]*?)<\/div>/)[1];
        assert.doesNotMatch(markup,/\/100|points from/);
        return markup;
    };
    const keys=['ignition_sources','fuel_combustibles','proximity_to_people','truck_access'];
    for(const fixture of Object.values(fixtures)){
        const saved=fixture.result.assessment;
        const factors=JSON.parse(saved.factors_json);
        const total=keys.reduce((sum,key)=>sum+factors[key].score,0);
        assert.ok(overview({...saved,factors}).includes(`${total}/60`));
    }
    const factors=Object.fromEntries(keys.map((key,i)=>[key,{score:[10,8,7,5][i],max_score:[20,15,15,10][i]}]));
    const assessment={assessed_level:'low',confidence_level:'medium',overall_score:30,factors};
    assert.match(overview(assessment),/Low risk[\s\S]*Medium confidence[\s\S]*30\/60/);
    const seeded=fixtures['HZ-0006'].result.assessment;
    assert.match(overview({...seeded,factors:JSON.parse(seeded.factors_json)}),/54\/60/);
    factors.proximity_to_people.score=null;
    assert.match(overview({...assessment,assessed_level:null}),/More evidence needed[\s\S]*23–38\/60/);
    for(const factor of Object.values(factors))factor.score=null;
    assert.doesNotMatch(overview({...assessment,assessed_level:null}),/risk-factor-total/);
    factors.truck_access.score=0;
    assert.match(overview({...assessment,assessed_level:null}),/0–50\/60/);
});

test('live incident drawers suppress saved scores while preserving guidance, contacts and location',()=>{
    const {exports:cards}=loadFrontend('public/js/risk-cards.js',['factorTotalLabel','riskCardsMarkup'],{S:strings.S,escapeHtml:String});
    const {exports:sections}=loadFrontend('public/js/drawer-sections.js',['guidanceSectionsMarkup','contactSectionsMarkup'],{S:strings.S,escapeHtml:String});
    const {authoredPlan}=require('../server/precautions');
    const saved=require('../server/data/demo-assessments.json')['HZ-0015'].result.assessment;
    const assessment={...saved,factors:JSON.parse(saved.factors_json)};
    const content={querySelectorAll:()=>[],querySelector:selector=>selector==='.drawer-header'?{after(){}}:null};
    const {exports:drawer,context}=loadFrontend('public/js/drawer.js',['renderHazardContent'],{
        S:strings.S,escapeHtml:String,content,clearTimeout,...cards,...copy,...sections,
        initRiskCards:()=>{throw new Error('Live fire initialized score cards');},
        assessmentRiskLabel:()=>{throw new Error('Live fire displayed a risk level');},
        photoCaptionMarkup:()=>'',setInterval:()=>1,clearInterval(){}
    });
    require('node:vm').runInContext('_contentEl=content',context);
    for(const is_demo of [0,1])for(const status of ['active','contained','resolved']){
        const hazard={id:1,title:'Live incident',status,is_demo,active_started_at:'2026-12-04T00:00:00Z',barangay_name:'Test barangay',lat:13.75,lng:121.05,reported_level:'heavy',photo_url:is_demo?'/uploads/seed/hazard-15.jpg':null};
        drawer.renderHazardContent({hazard,assessment,plan:authoredPlan(hazard),contacts:[{name:'Test responder',agency_type:'BFP',phone:'0431234567'}]});
        assert.doesNotMatch(content.innerHTML,/risk-overview|risk-factor-total|factor-carousel|risk-summary/);
        assert.doesNotMatch(content.innerHTML,/risk-panel|assessment-empty|data-emergency-jump/);
        assert.ok(content.innerHTML.includes(strings.S.drawer.noPhotoUploaded));
        assert.doesNotMatch(content.innerHTML,/\/uploads\/seed\/hazard-15/);
        assert.match(content.innerHTML,/Test barangay/);
        assert.doesNotMatch(content.innerHTML,/data-drawer-section="emergency"/);
        assert.match(content.innerHTML,/<h3 class="precaution-subheading">What to do<\/h3>/);
        assert.match(content.innerHTML,/<h3 class="precaution-subheading">What not to do<\/h3>/);
        assert.match(content.innerHTML,/After the fire subsides/);
        assert.match(content.innerHTML,/Test responder/);
    }
});

test('future live-fire photos render, expand and fail gracefully without claiming no upload',()=>{
    const {exports:cards}=loadFrontend('public/js/risk-cards.js',['factorTotalLabel','riskCardsMarkup'],{S:strings.S,escapeHtml:String});
    const {exports:sections}=loadFrontend('public/js/drawer-sections.js',['guidanceSectionsMarkup','contactSectionsMarkup'],{S:strings.S,escapeHtml:String});
    const events=new Map(),expanded=[];
    const photo={complete:true,naturalWidth:10,style:{},nextElementSibling:{style:{}},addEventListener:(key,handler)=>events.set(key,handler)};
    const expand={hidden:false,addEventListener:(key,handler)=>events.set('expand-'+key,handler)};
    const content={querySelectorAll:()=>[],querySelector:selector=>selector==='.hazard-photo'?photo:selector==='.hazard-photo-expand'?expand:null};
    const {exports:drawer,context}=loadFrontend('public/js/drawer.js',['renderHazardContent'],{
        S:strings.S,escapeHtml:String,content,clearTimeout,...cards,...copy,...sections,
        photoCaptionMarkup:()=>'',photoPreviewUrl:value=>value,
        expandPhotoButton:()=>'<button class="hazard-photo-expand">Expand</button>',
        openPhotoViewer:options=>expanded.push(options),setInterval:()=>1,clearInterval(){}
    });
    require('node:vm').runInContext('_contentEl=content',context);
    const hazard={id:2,title:'Uploaded live fire',ref_code:'ER-PHOTO',is_demo:0,status:'active',photo_url:'/uploads/user/report-test.webp'};
    drawer.renderHazardContent({hazard,contacts:[]});
    assert.match(content.innerHTML,/<img src="\/uploads\/user\/report-test.webp"/);
    assert.ok(!content.innerHTML.includes(strings.S.drawer.noPhotoUploaded));
    events.get('click')();events.get('expand-click')();
    assert.deepEqual(expanded.map(item=>item.src),[hazard.photo_url,hazard.photo_url]);
    events.get('error')();
    assert.equal(photo.style.display,'none');assert.equal(photo.nextElementSibling.style.display,'flex');assert.equal(expand.hidden,true);
    assert.ok(content.innerHTML.includes(strings.S.drawer.photoUnavailable));
});
