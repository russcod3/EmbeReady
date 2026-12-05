'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadFrontend, element } = require('./frontend-helpers');

function fixture({reducedMotion=true,status='pending'}={}) {
    const nodes = new Map(), events = new Map(), calls = [], overviewLoads=[], removedPhotos=[];
    const cardNodes=new Map(),timers=new Map();let timerId=0;
    const get = id => {
        if (!nodes.has(id)) {
            const listeners = new Map();
            nodes.set(id, { ...element(), id, open:false, disabled:false, innerHTML:'',
                addEventListener(name, handler) { listeners.set(name, handler); },
                emit(name, event = {}) { return listeners.get(name)?.(event); },
                showModal() { this.open = true; },
                close() { this.open = false; this.emit('close'); },
                focus() { this.focused = true; }, append() {}, replaceChildren() {}, removeAttribute() {},
                contains: node => node?.collection === id,
                querySelector: selector => get(id + selector)
            });
        }
        return nodes.get(id);
    };
    const filters = ['all','pending','verified','fake'].map(reviewFilter => element({reviewFilter}));
    const metrics = ['all','pending','verified','fake'].map(reviewFilter => element({reviewFilter}));
    const decisions = ['validated','dismissed'].map(decision => element({decision}));
    let respond = async () => ({success:true,data:[],counts:{all:0,pending:0,verified:0,fake:0},page:1,pages:1,total:0});
    const focus = { activeElement:null };
    const { exports:api } = loadFrontend('public/js/admin.js', ['state','openDecision','saveDecision','openDelete','saveDeletion','closeDialog','loadCollection','updateControls','renderCollection','renderReview','card','badges','assessReport','renderAdminAssessment','assessSelected','toggleAssessmentSelection','assessmentSelection','assessCard','selectCardFromEvent','cardAssessmentAction','showCompletedSelectionFeedback','scanPhoto'], {
        document: {
            get activeElement() { return focus.activeElement; },
            getElementById:get,
            addEventListener:(name,handler) => events.set(name,handler),
            querySelector:selector=>cardNodes.get(Number(selector.match(/^\.admin-report-card\[data-hazard-id="(\d+)"\]$/)?.[1]))||null,
            querySelectorAll: selector => selector === '[data-decision]' ? decisions :
                selector === '#review-filters [data-review-filter]' ? filters :
                selector === '#admin-metrics [data-review-filter]' ? metrics :
                selector === 'dialog' ? ['review-dialog','decision-dialog','delete-dialog'].map(get) :
                selector === '.admin-report-card[data-hazard-id]' ? [...cardNodes.values()] : []
        },
        matchMedia:() => ({matches:reducedMotion}), window:{addEventListener() {}},
        localStorage:{getItem() {return null;}}, initTheme() {}, createEmberPuppet() {}, initWelcomeBackground() {},
        initAdminDashboard:()=>({load(...args){overviewLoads.push(args);},removeHazard(id){removedPhotos.push(id);},clear(){},setSection(){}}),adminText:value=>value,
        photoPreviewUrl:url=>url,photoCaptionMarkup:()=>'',
        esc:value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
        setTimeout:callback=>{const id=++timerId;timers.set(id,callback);return id;},clearTimeout:id=>timers.delete(id),setInterval() {},URLSearchParams,AbortSignal,
        fetch:async (url,options) => {
            if (url === '/api/admin/session') return new Promise(() => {});
            calls.push({url,...options,body:options.body ? JSON.parse(options.body) : undefined});
            const result = await respond(url,options);
            return {ok:!result.status || result.status < 400,status:result.status || 200,json:async () => result};
        }
    });
    api.state.authorized = true; api.state.status=status;
    const row = {id:42,ref_number:'QA-42',ref_code:'HZ-42',title:'Review fixture',can_review:true,review_status:'pending',version:0,description:'Evidence',barangay:'Test barangay'};
    api.state.review = {...row}; api.state.records = [{...row}];api.state.total=1;api.state.counts={all:1,pending:1,verified:0,fake:0};get('review-dialog').open = true;
    return {api,get,calls,filters,metrics,decisions,row,focus,overviewLoads,removedPhotos,cardNodes,timers,respond:handler => {respond = handler;},
        click:dataset => events.get('click')({target:{closest:() => ({dataset})}})};
}

test('Reports starts on Needs review and returning from All hazards restores the queue', async () => {
    const f = fixture();
    assert.equal(f.api.state.status,'pending');
    f.api.updateControls();
    assert.equal(f.filters[1].getAttribute('aria-pressed'),'true');
    assert.equal(f.metrics[1].getAttribute('aria-pressed'),'true');
    f.click({section:'hazards'});
    assert.equal(f.api.state.status,'all');
    f.click({section:'reports'});
    assert.equal(f.api.state.status,'pending');
    assert.ok(f.calls.at(-1).url.includes('/dashboard?'));
    assert.ok(f.calls.at(-1).url.includes('status=pending'));
});

test('existing map records retain their risk label without an example or invented verification badge',()=>{
    const f=fixture();
    const html=f.api.badges({review_status:'example',reported_level:'heavy'});
    assert.match(html,/>High</);assert.doesNotMatch(html,/Example|Needs review|Verified|admin-review-/);
    assert.match(f.api.badges({review_status:'verified',reported_level:'low'}),/✓ Verified/);
});

test('opening and cancelling a decision never saves or removes the report', () => {
    const f = fixture();
    f.api.openDecision('validated');
    assert.equal(f.get('decision-dialog').open,true);
    assert.equal(f.get('decision-description').textContent,'This adds a Verified badge to the report on the public map.');
    assert.equal(f.calls.length,0);
    f.api.closeDialog(f.get('decision-dialog'));
    assert.equal(f.api.state.pendingDecision,null);
    assert.equal(f.api.state.records.length,1);
    assert.equal(f.get('review-dialog').open,true);
    assert.equal(f.calls.length,0);
});

for (const [decision,status] of [['validated','verified'],['dismissed','fake']]) {
    test(`${status} saves once, closes both dialogs, removes the pending card and refreshes counts`, async () => {
        const f = fixture(); let finish;
        f.get('review-notes').value = 'Confirmed with residents.';
        f.respond(async (url,options) => options.method === 'PUT' ? new Promise(resolve => {finish = resolve;}) :
            {data:[],counts:{all:1,pending:0,verified:Number(status==='verified'),fake:Number(status==='fake')},page:1,pages:1,total:0});
        f.api.openDecision(decision);
        const save = f.api.saveDecision();
        await f.api.saveDecision();
        assert.equal(f.calls.filter(call => call.method==='PUT').length,1);
        assert.equal(f.get('decision-submit').disabled,true);
        f.api.closeDialog(f.get('decision-dialog'));
        f.api.closeDialog(f.get('review-dialog'));
        assert.equal(f.get('decision-dialog').open,true);
        assert.equal(f.get('review-dialog').open,true);
        assert.equal(f.api.state.records.length,1,'the card stays until the server confirms the save');
        finish({data:{decision,notes:'Confirmed with residents.',version:1}});
        await save;
        assert.equal(f.get('decision-dialog').open,false);
        assert.equal(f.get('review-dialog').open,false);
        assert.equal(f.api.state.records.length,0);
        assert.equal(f.api.state.review,null);
        assert.equal(f.get('admin-toast').hidden,false);
        assert.match(f.get('admin-toast').textContent,status==='verified'?/Report verified/:/marked as fake/);
        assert.equal(f.get('count-pending').textContent,'0');
        assert.equal(f.get('count-'+status).textContent,'1');
        assert.equal(f.get('empty-state').hidden,false);
        assert.equal(f.get('empty-stateh2').textContent,'Your review queue is clear');
        assert.equal(f.get('decision-submit').disabled,false);
        assert.equal(f.api.state.saving,false);
    });
}

test('fake reports require notes before the confirmation opens', () => {
    const f = fixture();
    f.get('review-notes').value = '   ';
    f.api.openDecision('dismissed');
    assert.equal(f.get('decision-dialog').open,false);
    assert.equal(f.api.state.pendingDecision,null);
    assert.match(f.get('review-message').textContent,/Add a note/);
    assert.equal(f.get('review-notes').focused,true);
    assert.equal(f.calls.length,0);
});

test('failed or conflicting saves preserve the queue, notes and confirmation for retry', async () => {
    for (const status of [409,500]) {
        const f = fixture();
        f.get('review-notes').value = 'Original notes';
        f.respond(async () => ({status,error:'Save was not completed.'}));
        f.api.openDecision('validated');
        await f.api.saveDecision();
        assert.equal(f.api.state.records.length,1);
        assert.equal(f.get('review-dialog').open,true);
        assert.equal(f.get('decision-dialog').open,true);
        assert.equal(f.get('review-notes').value,'Original notes');
        assert.equal(f.get('decision-message').hidden,false);
        assert.equal(f.get('admin-toast').hidden,true);
        assert.equal(f.get('decision-submit').disabled,false);
        assert.equal(f.get('review-dialog').dataset.busy,undefined);
        assert.equal(f.calls.length,1);
    }
});

test('All reports retains the saved record with its new status even if refreshing fails', async () => {
    const f = fixture(); f.api.state.status = 'all';
    f.respond(async (url,options) => options.method==='PUT' ? {data:{decision:'validated',version:1,notes:''}} : {status:503,error:'Refresh unavailable.'});
    f.api.openDecision('validated');
    await f.api.saveDecision();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.api.state.records.length,1);
    assert.equal(f.api.state.records[0].review_status,'verified');
    assert.match(f.get('reports').innerHTML,/View details/);
    assert.equal(f.get('collection-message').textContent,'Refresh unavailable.');
    assert.equal(f.get('admin-toast').hidden,false);
});

test('a successful deletion removes its card, counts and recent photo before a slow refresh finishes',async()=>{
    const f=fixture();let finishDelete,finishRefresh;
    f.api.renderCollection();
    f.respond((url,options)=>options.method==='DELETE'?new Promise(resolve=>{finishDelete=resolve;}):new Promise(resolve=>{finishRefresh=resolve;}));
    f.api.openDelete(f.row.id);const save=f.api.saveDeletion();await f.api.saveDeletion();
    assert.equal(f.calls.filter(call=>call.method==='DELETE').length,1);
    assert.equal(f.api.state.records.length,1,'keep the report until the server confirms removal');
    finishDelete({data:{deleted:true,id:f.row.id}});await save;
    assert.equal(f.api.state.records.length,0);assert.equal(f.get('reports').innerHTML,'');
    assert.equal(f.get('count-all').textContent,'0');assert.equal(f.get('count-pending').textContent,'0');
    assert.equal(f.get('empty-state').hidden,false);assert.match(f.get('result-count').textContent,/^0 /);
    assert.equal(f.api.state.deleting,false);assert.equal(f.get('delete-submit').disabled,false);
    assert.deepEqual(f.removedPhotos,[f.row.id]);assert.equal(f.overviewLoads.at(-1)[1].force,true);
    finishRefresh({data:[],counts:{all:0,pending:0,verified:0,fake:0},page:1,pages:1,total:0});
    await new Promise(resolve=>setImmediate(resolve));
});

test('verification immediately updates counts and permits the next review while refresh is pending',async()=>{
    const f=fixture();let finishRefresh;
    const next={...f.row,id:43,ref_number:'QA-43'};
    f.api.state.records.push(next);f.api.state.total=2;f.api.state.counts={all:2,pending:2,verified:0,fake:0};
    f.respond((url,options)=>options.method==='PUT'?{data:{decision:'validated',version:1,notes:''}}:new Promise(resolve=>{finishRefresh=resolve;}));
    f.api.openDecision('validated');await f.api.saveDecision();
    assert.deepEqual(Array.from(f.api.state.records,row=>row.id),[43]);
    assert.equal(f.get('count-pending').textContent,'1');assert.equal(f.get('count-verified').textContent,'1');
    assert.equal(f.get('count-all').textContent,'2');assert.equal(f.api.state.saving,false);
    assert.equal(f.get('decision-submit').disabled,false);assert.equal(f.overviewLoads.length,1);
    f.api.state.review=next;f.api.openDecision('validated');assert.equal(f.api.state.pendingDecision.id,43);
    f.focus.activeElement={collection:'reports'};
    finishRefresh({data:[next,{...next,id:44}],counts:{all:3,pending:2,verified:1,fake:0},page:1,pages:1,total:2});
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(Array.from(f.api.state.records,row=>row.id),[43,44],'post-save refresh applies even when another card has focus');
});

test('a response started before deletion cannot put the deleted card back',async()=>{
    const f=fixture();let finishOld,finishNew;let reads=0;
    f.respond((url,options)=>options.method==='DELETE'?{data:{deleted:true}}:new Promise(resolve=>{if(++reads===1)finishOld=resolve;else finishNew=resolve;}));
    const old=f.api.loadCollection(true);f.api.openDelete(f.row.id);await f.api.saveDeletion();
    finishOld({data:[f.row],counts:{all:1,pending:1,verified:0,fake:0},page:1,pages:1,total:1});await old;
    assert.equal(f.api.state.records.length,0);assert.equal(f.get('reports').innerHTML,'');
    finishNew({data:[],counts:{all:0,pending:0,verified:0,fake:0},page:1,pages:1,total:0});
    await new Promise(resolve=>setImmediate(resolve));
});

test('failed deletion keeps its card and confirmation available for retry',async()=>{
    const f=fixture();f.api.renderCollection();
    f.respond(()=>({status:500,error:'Deletion unavailable.'}));
    f.api.openDelete(f.row.id);await f.api.saveDeletion();
    assert.equal(f.api.state.records.length,1);assert.match(f.get('reports').innerHTML,/data-hazard-id="42"/);
    assert.equal(f.get('delete-dialog').open,true);assert.equal(f.get('delete-message').textContent,'Deletion unavailable.');
    assert.equal(f.get('delete-submit').disabled,false);assert.equal(f.api.state.deleting,false);
    assert.equal(f.get('count-pending').textContent,'1');assert.equal(f.overviewLoads.length,0);
});

test('instant fake removal retains the Submitted reports entry and updates Fake immediately even if refresh fails',async()=>{
    const f=fixture({status:'all'});let finish;
    const photo='/uploads/user/instant-fake-evidence.jpg';Object.assign(f.api.state.review,{has_photo:true,photo_url:photo});
    f.respond((url,options)=>options.method==='DELETE'?new Promise(resolve=>{finish=resolve;}):{status:503,error:'Refresh unavailable.'});
    f.api.openDelete(f.row.id);f.get('delete-reason').value='fake_report';f.get('delete-reason').emit('change');
    assert.equal(f.get('delete-submit').textContent,'Mark as fake and delete');
    assert.match(f.get('delete-note').textContent,/photo and details are kept in Fake reports/);
    const saving=f.api.saveDeletion();await f.api.saveDeletion();
    f.click({closeDialog:'delete-dialog'});assert.equal(f.get('delete-dialog').open,true,'cannot cancel an in-flight removal');
    assert.equal(f.calls.filter(call=>call.method==='DELETE').length,1);
    assert.deepEqual(f.calls[0].body,{confirm:true,ref_code:f.row.ref_code,reason:'fake_report',version:0});
    finish({data:{id:f.row.id,deleted:false,removed_from_map:true,photo_deleted:false,decision:'dismissed',review_status:'fake',version:1,notes:'The report is fake or misleading.'}});
    await saving;await new Promise(resolve=>setImmediate(resolve));
    const saved=f.api.state.records[0];assert.equal(saved.review_status,'fake');assert.equal(saved.photo_url,photo);
    assert.match(f.get('reports').innerHTML,/instant-fake-evidence.jpg/);assert.doesNotMatch(f.get('reports').innerHTML,/data-delete-id/);
    assert.equal(f.get('count-fake').textContent,'1');assert.equal(f.get('count-pending').textContent,'0');assert.equal(f.get('count-all').textContent,'1');
    assert.equal(f.get('delete-dialog').open,false);assert.equal(f.api.state.pendingDelete,null);
    assert.equal(f.api.state.deleting,false);assert.equal(f.get('delete-submit').disabled,false);
    assert.deepEqual(f.removedPhotos,[]);assert.equal(f.overviewLoads.at(-1)[1].force,true);
});

test('delete reason changes the confirmation and the close button cancels without a request',()=>{
    const f=fixture();f.api.openDelete(f.row.id,'fake_report');
    assert.equal(f.get('delete-submit').textContent,'Mark as fake and delete');
    f.get('delete-reason').value='requested_removal';f.get('delete-reason').emit('change');
    assert.equal(f.get('delete-submit').textContent,'Delete permanently');assert.match(f.get('delete-note').textContent,/permanently removes/);
    f.click({closeDialog:'delete-dialog'});
    assert.equal(f.get('delete-dialog').open,false);assert.equal(f.api.state.pendingDelete,null);assert.equal(f.calls.length,0);
    const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'../server/views/admin.html'),'utf8');
    assert.match(html,/<button type="button" class="admin-delete-symbol" data-close-dialog="delete-dialog" aria-label="Close deletion dialog">×<\/button>/);
});

test('review details omit the redundant deletion link while cards retain their trash action',()=>{
    const f=fixture();
    for(const review_status of ['pending','verified','fake','example']){
        const row={...f.row,review_status,can_review:review_status!=='example'};f.api.renderReview(row);
        assert.doesNotMatch(f.get('review-content').innerHTML,/admin-remove-link|Delete report and hazard from the website|Delete hazard from the website/);
        if(review_status!=='fake')assert.match(f.api.card(row),/data-delete-id="42"/);
    }
});

test('mark as fake and delete retains the photo and details in Fake cards after a failed refresh',async()=>{
    const f=fixture();f.api.state.status='all';
    const photo='/uploads/user/retained-evidence.jpg';Object.assign(f.api.state.review,{has_photo:true,photo_url:photo});
    f.get('review-notes').value='Confirmed false by residents.';
    f.api.renderReview(f.api.state.review);assert.match(f.get('review-content').innerHTML,/Mark as fake and delete/);
    f.respond((url,options)=>options.method==='PUT'?{data:{decision:'dismissed',version:1,notes:'Confirmed false by residents.'}}:{status:503,error:'Refresh unavailable.'});
    f.api.openDecision('dismissed');assert.equal(f.get('decision-submit').textContent,'Mark as fake and delete');
    assert.match(f.get('decision-description').textContent,/photo and details are kept in Fake reports/);
    await f.api.saveDecision();await new Promise(resolve=>setImmediate(resolve));
    const saved=f.api.state.records[0];assert.equal(saved.review_status,'fake');assert.equal(saved.photo_url,photo);
    assert.match(f.get('reports').innerHTML,/retained-evidence.jpg/);assert.doesNotMatch(f.get('reports').innerHTML,/data-delete-id/);
    assert.equal(f.get('count-fake').textContent,'1');assert.equal(f.get('count-pending').textContent,'0');
    f.api.state.review=saved;f.api.renderReview(saved);
    assert.match(f.get('review-content').innerHTML,/Photo and details are kept in Fake reports/);
    assert.doesNotMatch(f.get('review-content').innerHTML,/data-delete-id/);
    f.api.openDelete(saved.id);assert.equal(f.get('delete-dialog').open,false);
    assert.equal(f.calls.filter(call=>call.method==='DELETE').length,0);
});

test('long verification notes retain their full text within the separate correction-reason limit', async () => {
    const f = fixture(); const notes = 'Verified evidence. '.repeat(70);
    f.get('review-notes').value = notes;
    f.respond(async (url,options) => options.method==='PUT' ? {data:{decision:'validated',version:1,notes}} :
        {data:[],counts:{all:1,pending:0,verified:1,fake:0},page:1,pages:1,total:0});
    f.api.openDecision('validated');
    await f.api.saveDecision();
    assert.equal(f.calls[0].body.notes,notes.trim());
    assert.equal(f.calls[0].body.correction_reason.length,500);
    assert.equal(f.get('refresh').focused,true);
});

test('silent refresh defers replacement if a report receives focus while the request is pending', async () => {
    const f=fixture(); let finish;
    f.get('reports').innerHTML='Existing focused report';
    f.respond(()=>new Promise(resolve=>{finish=resolve;}));
    const refresh=f.api.loadCollection(true);
    f.focus.activeElement={collection:'reports'};
    finish({data:[],counts:{all:0,pending:0,verified:0,fake:0},page:1,pages:1,total:0});
    await refresh;
    assert.equal(f.get('reports').innerHTML,'Existing focused report');
    assert.equal(f.api.state.records[0].id,f.row.id);
    assert.equal(f.api.state.loading,false);
    assert.equal(f.get('refresh').disabled,false);
    f.focus.activeElement=null;
    f.respond(async()=>({data:[],counts:{all:0,pending:0,verified:0,fake:0},page:1,pages:1,total:0}));
    await f.api.loadCollection(true);
    assert.equal(f.get('reports').innerHTML,'');
    assert.equal(f.api.state.records.length,0);
});

test('analytics chart supports zero and single buckets and has equivalent tabular data in both languages',()=>{
    let language='en';
    const {exports:overview}=loadFrontend('public/js/admin-dashboard.js',['analyticsChart','adminText'],{getLanguage:()=>language,esc:value=>String(value)});
    const data={period:'daily',total:0,points:[{key:'2026-12-03',count:0}]};
    const html=overview.analyticsChart(data);
    assert.doesNotMatch(html,/NaN|Infinity|00:00/);assert.match(html,/<table>/);assert.match(html,/<td>12-03-2026<\/td>/);assert.match(html,/<th>Date<\/th>/);assert.match(html,/View chart data/);
    assert.doesNotMatch(overview.analyticsChart({...data,points:[]}),/NaN|Infinity/);
    language='tl';assert.match(overview.analyticsChart(data),/Tingnan ang datos/);
    assert.equal(overview.adminText('2 submitted reports needing review'),'2 isinumiteng ulat na kailangang suriin');
    language='en';assert.equal(overview.adminText('Reports'),'Reports');
});

test('weekly and monthly chart tooltips match their table periods and counts in both languages',()=>{
    let language='en';
    const {exports:overview}=loadFrontend('public/js/admin-dashboard.js',['analyticsChart'],{getLanguage:()=>language,esc:value=>String(value)});
    for(const [period,point,label,heading,translated] of [
        ['weekly',{key:'2024-12-30',end_key:'2025-01-05',count:4},'12-30-2024','Week','Linggo'],
        ['monthly',{key:'2025-01',count:8},'January 2025','Month','Buwan']
    ]){
        language='en';const data={period,total:point.count,points:[point]},html=overview.analyticsChart(data);
        assert.match(html,new RegExp(`<title>${label}: ${point.count}</title>`));
        assert.match(html,new RegExp(`<td>${label}</td><td>${point.count}</td>`));
        assert.match(html,new RegExp(`<th>${heading}</th>`));
        language='tl';assert.match(overview.analyticsChart(data),new RegExp(`<th>${translated}</th>`));
    }
});

test('analytics labels show each consecutive day, each seven-day start and full month names',()=>{
    const {exports:overview}=loadFrontend('public/js/admin-dashboard.js',['analyticsChart'],{getLanguage:()=> 'en',esc:value=>String(value)});
    for(const [period,keys,labels] of [
        ['daily',['2026-12-05','2026-12-06','2026-12-07'],['12-05-2026','12-06-2026','12-07-2026']],
        ['weekly',['2026-12-05','2026-12-12','2026-12-19'],['12-05-2026','12-12-2026','12-19-2026']],
        ['monthly',['2026-10','2026-11','2026-12'],['October 2026','November 2026','December 2026']]
    ]){
        const html=overview.analyticsChart({period,total:0,points:keys.map(key=>({key,count:0}))});
        for(const label of labels){assert.match(html,new RegExp(`>${label}</text>`));assert.match(html,new RegExp(`<td>${label}</td>`));}
        assert.doesNotMatch(html,/T00|NaN|Infinity/);
    }
});

test('liquid selection follows only status and layout choices, without dimming or animating metric cards',()=>{
    const preference={matches:false},observers=[];let fluid=null,left=10,animations=0;
    const group={...element(),clientLeft:0,clientTop:0,
        querySelector:selector=>selector==='.admin-selection-fluid'?fluid:{getBoundingClientRect:()=>({left,top:20,width:70,height:44})},
        getBoundingClientRect:()=>({left:10,top:20}),prepend:node=>{fluid=node;}
    };
    const root={querySelectorAll(selector){assert.equal(selector,'#workspace #review-filters,#workspace .admin-view-switch');return [group];},
        createElement(){return {style:{},setAttribute(){},animate(frames){animations++;assert.ok(frames.every(frame=>!('backgroundColor' in frame)&&!('opacity' in frame)&&!('boxShadow' in frame)));}};}
    };
    const {exports:effects}=loadFrontend('public/js/admin-dashboard.js',['initAdminLiquidControls'],{
        matchMedia:()=>preference,requestAnimationFrame:fn=>fn(),window:{addEventListener(){}},
        MutationObserver:class{constructor(callback){observers.push(callback);}observe(){}}
    });
    effects.initAdminLiquidControls(root);assert.equal(animations,0);
    left=90;observers[0]();assert.equal(animations,1);assert.match(fluid.style.cssText,/left:80px/);
    preference.matches=true;left=150;observers[0]();assert.equal(animations,1);assert.match(fluid.style.cssText,/left:140px/);
});

test('admin assessment action prevents duplicate requests and preserves verification notes',async()=>{
    const f=fixture();let finish;
    Object.assign(f.api.state.review,{review_status:'verified',assessment_request:{eligible:true,can_request:true,state:'not_started'},ai_status:'not_started'});
    f.get('review-notes').value='Unsaved verification notes';
    f.respond(()=>new Promise(resolve=>finish=resolve));
    const pending=f.api.assessReport();await f.api.assessReport();
    assert.equal(f.calls.length,1);assert.equal(f.calls[0].url,'/api/admin/assessments/42/try');
    assert.match(f.get('admin-assessment').innerHTML,/disabled/);
    finish({success:true,data:{eligible:true,can_request:false,state:'processing',code:'AI_IN_FLIGHT'}});
    await pending;
    assert.equal(f.get('review-notes').value,'Unsaved verification notes');
    assert.equal(f.api.state.review.ai_status,'processing');
    assert.match(f.get('admin-assessment').innerHTML,/Assessment in progress/);
});

test('admin assessment ignores late responses after opening another report',async()=>{
    const f=fixture();let finish;
    Object.assign(f.api.state.review,{review_status:'verified',assessment_request:{eligible:true,can_request:true},ai_status:'not_started'});
    f.respond(()=>new Promise(resolve=>finish=resolve));
    const pending=f.api.assessReport();
    f.api.state.detailRequest++;f.api.state.review={id:43,ai_status:'not_started'};
    finish({success:true,data:{eligible:true,state:'queued',can_request:false}});await pending;
    assert.equal(f.api.state.review.id,43);assert.equal(f.api.state.review.ai_status,'not_started');
});

test('admin assessment shows limits and preserves notes on a rejected request',async()=>{
    const f=fixture();
    Object.assign(f.api.state.review,{review_status:'verified',assessment_request:{eligible:true,can_request:true},ai_status:'unavailable'});
    f.get('review-notes').value='Keep these notes';
    f.respond(async()=>({status:429,error:'Please wait before trying this report again.',data:{eligible:true,can_request:false,state:'unavailable',code:'AI_RETRY_COOLDOWN',retry_after_seconds:60}}));
    await f.api.assessReport();
    assert.equal(f.get('review-notes').value,'Keep these notes');
    assert.equal(f.api.state.review.assessment_request.code,'AI_RETRY_COOLDOWN');
    assert.match(f.get('admin-assessment').innerHTML,/disabled/);
    assert.match(f.get('admin-assessment').innerHTML,/Please wait/);
});

test('admin batch sends only selected reports once and never submits a verification decision',async()=>{
    const f=fixture({status:'verified'});let finish;
    f.api.state.records=[42,43,44].map(id=>({id,review_status:'verified',assessment_request:{eligible:true,can_request:id!==44}}));
    f.api.toggleAssessmentSelection(42);f.api.toggleAssessmentSelection(44);
    assert.deepEqual([...f.api.assessmentSelection],[42]);
    f.respond(()=>new Promise(resolve=>finish=resolve));
    const pending=f.api.assessSelected();await f.api.assessSelected();
    assert.equal(f.calls.length,1);assert.equal(f.calls[0].url,'/api/admin/assessments/batch');
    assert.deepEqual(f.calls[0].body,{ids:[42]});assert.equal(f.get('assess-selected').disabled,true);
    f.respond(async()=>({success:true,data:[],counts:{all:0,pending:0,verified:0,fake:0},page:1,pages:1,total:0}));
    finish({success:true,data:{accepted:1,results:[{id:42,accepted:true}]}});await pending;
    assert.equal(f.api.assessmentSelection.size,0);
    assert.match(f.get('assessment-batch-message').textContent,/1 assessment queued/);
    assert.ok(f.calls.every(call=>call.method!=='PUT'));
});

test('pending reports cannot show or use AI actions even if an old response advertises permission',async()=>{
    const f=fixture({status:'verified'});
    Object.assign(f.api.state.review,{review_status:'pending',ai_status:'not_started',assessment_request:{eligible:false,can_request:false,code:'AI_VERIFICATION_REQUIRED'}});
    f.api.renderAdminAssessment(f.api.state.review);
    assert.match(f.get('admin-assessment').innerHTML,/Verify this report first/);
    assert.doesNotMatch(f.get('admin-assessment').innerHTML,/data-assess=/);
    f.api.state.review.assessment_request={eligible:true,can_request:true};
    await f.api.assessReport();assert.equal(f.calls.length,0);
    f.api.state.records=[{id:42,review_status:'pending',assessment_request:{can_request:true}},{id:43,review_status:'fake',assessment_request:{can_request:true}},{id:44,review_status:'verified',assessment_request:{eligible:true,can_request:true}}];
    f.api.toggleAssessmentSelection(42);f.api.toggleAssessmentSelection(43);f.api.toggleAssessmentSelection(44);
    assert.deepEqual([...f.api.assessmentSelection],[44]);
    assert.doesNotMatch(f.api.card(f.api.state.records[0]),/data-run-assessment/);
    assert.match(f.api.card(f.api.state.records[2]),/data-run-assessment/);
});

test('Run AI Assessment queues exactly the clicked report and ignores repeated clicks',async()=>{
    const f=fixture({status:'verified'});let finish;
    const ready=id=>({...f.row,id,review_status:'verified',assessment_request:{eligible:true,can_request:true,state:'not_started'}});
    f.api.state.records=[ready(42),ready(43)];f.api.state.review=null;
    f.api.toggleAssessmentSelection(42);f.api.toggleAssessmentSelection(43);
    const markup=f.api.card(f.api.state.records[0]);
    assert.match(markup,/Run AI Assessment/);assert.match(markup,/data-run-assessment="42"/);assert.doesNotMatch(markup,/Select for AI|data-select-assessment/);
    f.respond(()=>new Promise(resolve=>finish=resolve));
    const pending=f.api.assessCard(42);await f.api.assessCard(42);
    assert.equal(f.calls.length,1);assert.equal(f.calls[0].url,'/api/admin/assessments/42/try');assert.equal(f.calls[0].method,'POST');
    assert.deepEqual([...f.api.assessmentSelection],[43]);
    assert.match(f.api.card(f.api.state.records[0]),/disabled/);
    finish({success:true,data:{eligible:true,can_request:false,state:'queued',code:null}});await pending;
    assert.equal(f.api.state.records[0].assessment_request.state,'queued');
    assert.equal(f.api.state.records[1].assessment_request.state,'not_started');
    assert.match(f.api.card(f.api.state.records[0]),/Assessment in progress/);
    assert.equal(f.get('review-dialog').innerHTML,'');
});

test('card whitespace and keyboard selection never send model requests',()=>{
    const f=fixture({status:'verified'});
    f.api.state.records=[{...f.row,review_status:'verified',assessment_request:{eligible:true,can_request:true}}];
    const card={dataset:{hazardId:'42'},closest:()=>card,matches:()=>true};
    const blank={closest:selector=>selector.startsWith('.admin-report-card')?card:null,matches:()=>true};
    f.api.selectCardFromEvent({type:'click',target:blank});
    assert.deepEqual([...f.api.assessmentSelection],[42]);
    assert.match(f.api.card(f.api.state.records[0]),/data-assessment-selected="true"/);
    f.api.selectCardFromEvent({type:'click',target:blank});assert.equal(f.api.assessmentSelection.size,0);
    let prevented=false;
    f.api.selectCardFromEvent({type:'keydown',key:' ',target:card,preventDefault(){prevented=true;}});
    assert.equal(prevented,true);assert.deepEqual([...f.api.assessmentSelection],[42]);
    assert.equal(f.calls.length,0);
});

test('buttons, photos and report text cannot toggle card selection',()=>{
    const f=fixture({status:'verified'});
    f.api.state.records=[{...f.row,review_status:'verified',assessment_request:{eligible:true,can_request:true}}];
    const card={dataset:{hazardId:'42'}};
    for(const element of ['button','img','h2','p','a','textarea']){
        f.api.selectCardFromEvent({type:'click',target:{closest:()=>card,matches:()=>false}});
        assert.equal(f.api.assessmentSelection.size,0,element);
    }
    f.click({photoId:'42'});
    assert.equal(f.api.assessmentSelection.size,0);
    assert.equal(f.calls.length,0);
});

test('card requests cannot run pending reports and do not change unrelated cards after navigation',async()=>{
    const f=fixture();let finish;
    f.api.state.records=[{...f.row,assessment_request:{eligible:true,can_request:true}}];
    await f.api.assessCard(42);assert.equal(f.calls.length,0);
    f.api.state.records[0].review_status='verified';
    f.respond(()=>new Promise(resolve=>finish=resolve));
    const pending=f.api.assessCard(42);
    f.api.state.records=[{...f.row,id:43,review_status:'verified',assessment_request:{eligible:true,can_request:true,state:'not_started'}}];
    finish({success:true,data:{eligible:true,can_request:false,state:'queued'}});await pending;
    assert.equal(f.api.state.records[0].id,43);assert.equal(f.api.state.records[0].assessment_request.state,'not_started');
});

test('card assessment displays rejection messages and retains saved review notes',async()=>{
    const f=fixture();
    f.api.state.records=[{...f.row,review_status:'verified',assessment_request:{eligible:true,can_request:true}}];
    f.get('review-notes').value='Keep these notes';
    f.respond(async()=>({status:409,error:'Verify this report before requesting an AI assessment.',data:{eligible:false,can_request:false,state:'not_started',code:'AI_VERIFICATION_REQUIRED'}}));
    await f.api.assessCard(42);
    assert.match(f.get('collection-message').textContent,/Verify this report/);
    assert.equal(f.get('review-notes').value,'Keep these notes');
    assert.equal(f.api.state.records[0].assessment_request.can_request,false);
});

for(const status of ['verified','fake'])test(status+' reports open as saved details without review or scan controls',async()=>{
    const f=fixture();
    const row={...f.row,review_status:status,notes:'Saved <notes>\nSecond line.',photo_scan:{flagged:true,ai_score:.59},has_photo:true,photo_url:'/uploads/user/evidence.jpg',history:[{decision:status==='verified'?'validated':'dismissed',notes:'Saved decision.',reviewer:'reviewer',reviewed_at:'2026-12-04 04:00:00'}]};
    f.api.state.review=row;f.api.renderReview(row);
    const markup=f.get('review-content').innerHTML;
    assert.match(markup,/Saved review decision/);assert.match(markup,/Saved &lt;notes&gt;/);assert.match(markup,/Review history/);assert.match(markup,/data-photo-id/);
    assert.doesNotMatch(markup,/<textarea|data-decision=|data-scan=|id="scan-photo"|data-delete-id=/);
    assert.match(f.api.card(row),/View details/);
    f.api.openDecision('validated');assert.equal(f.api.state.pendingDecision,null);
    await f.api.scanPhoto();assert.equal(f.calls.length,0);
    f.api.state.pendingDecision={id:row.id,decision:'validated',notes:'Attempted edit'};
    await f.api.saveDecision();assert.equal(f.calls.length,0);
});

test('pending review remains editable and a verified report can still request its first assessment',()=>{
    const f=fixture();f.api.renderReview(f.api.state.review);
    assert.match(f.get('review-content').innerHTML,/data-decision="validated"/);
    assert.match(f.get('review-content').innerHTML,/<textarea/);
    Object.assign(f.api.state.review,{review_status:'verified',assessment_request:{eligible:true,can_request:true,state:'not_started'},ai_status:'not_started'});
    f.api.renderReview(f.api.state.review);f.api.renderAdminAssessment(f.api.state.review);
    assert.doesNotMatch(f.get('review-content').innerHTML,/data-decision=/);
    assert.match(f.get('admin-assessment').innerHTML,/Run AI Assessment/);
});

test('Needs review offers an optional call to the matching barangay without changing the decision',()=>{
    const f=fixture();
    const row={...f.row,barangay_contact:{agency_type:'Barangay',jurisdiction:f.row.barangay,facility_name:'Local desk <verified>',phone_display:'(043) 123 4567',phone_dialable:'+63431234567',is_placeholder:0}};
    f.api.state.review=row;f.api.renderReview(row);
    const markup=f.get('review-content').innerHTML;
    assert.match(markup,/Barangay verification \(optional\)/);
    assert.match(markup,/continue reviewing without making a call/);
    assert.match(markup,/Local desk &lt;verified&gt;/);
    assert.match(markup,/href="tel:\+63431234567"/);
    assert.match(markup,/\(043\) 123 4567/);
    assert.match(markup,/data-decision="validated"/);
    assert.equal(f.calls.length,0);assert.equal(f.api.state.pendingDecision,null);
    for(const review_status of ['verified','fake']){
        f.api.renderReview({...row,review_status});
        assert.doesNotMatch(f.get('review-content').innerHTML,/admin-barangay-call|Barangay verification \(optional\)/);
    }
});

test('missing, sample, mismatched and malformed barangay numbers cannot be called and do not block review',()=>{
    const f=fixture();
    const contact={agency_type:'Barangay',jurisdiction:f.row.barangay,facility_name:'Local desk',phone_display:'0431234567',phone_dialable:'0431234567',is_placeholder:0};
    for(const barangay_contact of [null,{...contact,is_placeholder:1},{...contact,jurisdiction:'Different barangay'},{...contact,phone_dialable:'javascript:alert(1234567)'}]){
        f.api.renderReview({...f.row,barangay_contact});
        const markup=f.get('review-content').innerHTML;
        assert.match(markup,/Barangay verification \(optional\)/);
        assert.doesNotMatch(markup,/href="tel:|javascript:/);
        assert.match(markup,/data-decision="validated"/);
        assert.match(markup,/data-decision="dismissed"/);
    }
});

test('completed assessment selection shows feedback and cannot request AI even with stale permission',async()=>{
    const f=fixture({status:'verified'});
    const row={...f.row,review_status:'verified',assessment_request:{eligible:true,can_request:true,state:'completed'}};
    f.api.state.records=[row];f.api.state.review=row;
    f.api.toggleAssessmentSelection(42);
    assert.equal(f.api.assessmentSelection.size,0);assert.match(f.get('admin-toast').textContent,/Assessment already done.*can't be selected/);
    assert.equal(f.api.cardAssessmentAction(row),'');
    assert.match(f.api.card(row),/tabindex="0"/);assert.match(f.api.card(row),/Cannot select for batch/);
    await f.api.assessCard(42);await f.api.assessReport();assert.equal(f.calls.length,0);
});

test('completed card shakes briefly and its red glow cleans up safely after repeated clicks',()=>{
    const f=fixture({reducedMotion:false,status:'verified'}),animations=[];let cancelled=0;
    const node={...element({hazardId:'42'}),animate(frames,options){animations.push({frames,options});return {finished:Promise.resolve(),cancel(){cancelled++;}};}};
    f.cardNodes.set(42,node);f.api.state.records=[{...f.row,review_status:'verified',assessment_request:{state:'completed',can_request:false}}];
    f.api.toggleAssessmentSelection(42);
    assert.equal(node.classList.contains('admin-card-selection-denied'),true);assert.equal(animations.length,1);assert.equal(animations[0].options.duration,340);
    const oldCleanup=[...f.timers.values()].at(-1);
    f.api.toggleAssessmentSelection(42);assert.equal(animations.length,2);assert.equal(cancelled,1);
    oldCleanup();assert.equal(node.classList.contains('admin-card-selection-denied'),true);
    [...f.timers.values()].at(-1)();assert.equal(node.classList.contains('admin-card-selection-denied'),false);
    assert.equal(cancelled,2);assert.equal(f.calls.length,0);
});

test('reduced motion keeps the completed-card message and glow without shaking',()=>{
    const f=fixture({status:'verified'});let animations=0,prevented=false;
    const node={...element({hazardId:'42'}),animate(){animations++;}};node.closest=()=>node;
    f.cardNodes.set(42,node);f.api.state.records=[{...f.row,review_status:'verified',assessment_request:{state:'completed'}}];
    f.api.selectCardFromEvent({type:'keydown',key:' ',target:node,preventDefault(){prevented=true;}});
    assert.equal(prevented,true);assert.equal(animations,0);assert.equal(f.api.assessmentSelection.size,0);
    assert.equal(node.classList.contains('admin-card-selection-denied'),true);
    assert.match(f.get('admin-toast').textContent,/Assessment already done/);
    [...f.timers.values()].at(-1)();assert.equal(node.classList.contains('admin-card-selection-denied'),false);
    assert.equal(f.calls.length,0);
});

test('AI assessment tools are shown only in the Reports Verified tab',()=>{
    const f=fixture();
    for(const section of ['reports','hazards'])for(const status of ['pending','all','verified','fake']){
        f.api.state.section=section;f.api.state.status=status;f.api.updateControls();
        assert.equal(f.get('admin-assessment-tools').hidden,!(section==='reports'&&status==='verified'),section+' '+status);
    }
    assert.equal(f.calls.length,0);
});

test('leaving Verified clears batch selection and hidden tools cannot submit a batch',async()=>{
    const f=fixture({status:'verified'});
    const row={...f.row,review_status:'verified',assessment_request:{eligible:true,can_request:true}};
    f.api.state.records=[row];f.api.toggleAssessmentSelection(42);assert.equal(f.api.assessmentSelection.size,1);
    f.api.state.status='fake';f.api.updateControls();
    assert.equal(f.api.assessmentSelection.size,0);assert.equal(f.get('admin-assessment-tools').hidden,true);
    f.api.toggleAssessmentSelection(42);await f.api.assessSelected();assert.equal(f.calls.length,0);
    assert.match(f.api.card(row),/Run AI Assessment/);assert.match(f.api.card(row),/data-card-selectable="false"/);
});

test('fake hazard cards show a Deleted badge that explains public removal and evidence retention',()=>{
    const f=fixture(),fake={...f.row,review_status:'fake'};
    const markup=f.api.card(fake);
    assert.match(markup,/admin-deleted-badge/);assert.match(markup,/>Deleted<\/span>/);
    assert.match(markup,/Deleted from the public map\. Evidence retained\./);
    assert.doesNotMatch(markup,/data-delete-id=/);
    for(const status of ['pending','verified','example'])assert.doesNotMatch(f.api.badges({...f.row,review_status:status}),/admin-deleted-badge/);
});

test('All hazards keeps its review filters available and preserves the selected filter',()=>{
    const f=fixture({status:'verified'});f.api.state.section='hazards';f.api.updateControls();
    assert.equal(f.get('review-filters').hidden,false);assert.equal(f.api.state.status,'verified');
    assert.equal(f.get('source-filter').hidden,false);
    f.api.state.section='reports';f.api.updateControls();assert.equal(f.get('review-filters').hidden,false);
});

test('Fake filter is unavailable in All hazards and remains available in Community reports',()=>{
    const f=fixture({status:'fake'});f.api.state.section='hazards';f.api.updateControls();
    assert.equal(f.filters[3].hidden,true);assert.equal(f.api.state.status,'all');
    for(const filter of f.filters.slice(0,3))assert.equal(filter.hidden,false);
    f.api.state.section='reports';f.api.state.status='fake';f.api.updateControls();
    assert.equal(f.filters[3].hidden,false);assert.equal(f.filters[3].getAttribute('aria-pressed'),'true');
    assert.equal(f.api.state.status,'fake');assert.equal(f.calls.length,0);
});

test('pre-seeded hazards display Assessment ready only when a saved assessment exists',()=>{
    const f=fixture();f.api.state.section='hazards';
    const seeded={...f.row,is_demo:1,can_review:false,review_status:'example',assessment_request:{state:'completed',code:'AI_NOT_ELIGIBLE',eligible:false,can_request:false}};
    assert.match(f.api.badges(seeded),/Assessment ready/);
    assert.doesNotMatch(f.api.card(seeded),/data-run-assessment/);
    assert.doesNotMatch(f.api.badges({...seeded,assessment_request:{...seeded.assessment_request,state:'not_started'}}),/Assessment ready/);
    assert.equal(f.calls.length,0);
});

test('a fake decision removes the card from All hazards before its refresh completes',async()=>{
    const f=fixture({status:'all'});let finish;
    f.api.state.section='hazards';f.get('review-notes').value='Confirmed fake.';
    f.respond(async(url,options)=>options.method==='PUT'?{data:{decision:'dismissed',version:1,notes:'Confirmed fake.'}}:new Promise(resolve=>finish=resolve));
    f.api.openDecision('dismissed');await f.api.saveDecision();
    assert.equal(f.api.state.records.length,0);assert.equal(f.api.state.total,0);
    assert.doesNotMatch(f.get('reports').innerHTML,/QA-42/);
    finish({data:[],counts:{all:1,pending:0,verified:0,fake:1},page:1,pages:1,total:0});
});

test('Community reports tab and count card both say Submitted reports',()=>{
    const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'../server/views/admin.html'),'utf8');
    assert.match(html,/id="review-filters"[^>]*>[\s\S]*?data-review-filter="all"[^>]*>Submitted reports<\/button>/);
    assert.match(html,/id="admin-metrics"[\s\S]*?data-review-filter="all"[^>]*><span>Submitted reports<\/span>/);
    assert.doesNotMatch(html,/>All reports<\/button>/);
    const {exports:overview}=loadFrontend('public/js/admin-dashboard.js',['adminText'],{getLanguage:()=> 'tl',esc:value=>String(value)});
    assert.equal(overview.adminText('Submitted reports'),'Mga isinumiteng ulat');
});
