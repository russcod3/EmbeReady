'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadFrontend, element } = require('./frontend-helpers');

function fixture() {
    const nodes = new Map(), events = new Map(), calls = [];
    const get = id => {
        if (!nodes.has(id)) {
            const listeners = new Map();
            nodes.set(id, { ...element(), id, open:false, disabled:false, innerHTML:'',
                addEventListener(name, handler) { listeners.set(name, handler); },
                emit(name, event = {}) { return listeners.get(name)?.(event); },
                showModal() { this.open = true; },
                close() { this.open = false; this.emit('close'); },
                focus() { this.focused = true; }, append() {}, replaceChildren() {}, removeAttribute() {},
                querySelector: selector => get(id + selector)
            });
        }
        return nodes.get(id);
    };
    const filters = ['all','pending','verified','fake'].map(reviewFilter => element({reviewFilter}));
    const metrics = ['all','pending','verified','fake'].map(reviewFilter => element({reviewFilter}));
    const decisions = ['validated','dismissed'].map(decision => element({decision}));
    let respond = async () => ({success:true,data:[],counts:{all:0,pending:0,verified:0,fake:0},page:1,pages:1,total:0});
    const { exports:api } = loadFrontend('public/js/admin.js', ['state','openDecision','saveDecision','closeDialog','loadCollection','updateControls'], {
        document: {
            getElementById:get,
            addEventListener:(name,handler) => events.set(name,handler),
            querySelector:() => null,
            querySelectorAll: selector => selector === '[data-decision]' ? decisions :
                selector === '#review-filters [data-review-filter]' ? filters :
                selector === '#admin-metrics [data-review-filter]' ? metrics :
                selector === 'dialog' ? ['review-dialog','decision-dialog','delete-dialog'].map(get) : []
        },
        matchMedia:() => ({matches:true}), window:{addEventListener() {}},
        localStorage:{getItem() {return null;}}, initTheme() {}, createEmberPuppet() {}, initWelcomeBackground() {},
        esc:value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
        setTimeout:() => 1,clearTimeout() {},setInterval() {},URLSearchParams,AbortSignal,
        fetch:async (url,options) => {
            if (url === '/api/admin/session') return new Promise(() => {});
            calls.push({url,...options,body:options.body ? JSON.parse(options.body) : undefined});
            const result = await respond(url,options);
            return {ok:!result.status || result.status < 400,status:result.status || 200,json:async () => result};
        }
    });
    api.state.authorized = true;
    const row = {id:42,ref_number:'QA-42',ref_code:'HZ-42',title:'Review fixture',can_review:true,review_status:'pending',version:0,description:'Evidence',barangay:'Test barangay'};
    api.state.review = {...row}; api.state.records = [{...row}]; get('review-dialog').open = true;
    return {api,get,calls,filters,metrics,decisions,row,respond:handler => {respond = handler;},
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

test('opening and cancelling a decision never saves or removes the report', () => {
    const f = fixture();
    f.api.openDecision('validated');
    assert.equal(f.get('decision-dialog').open,true);
    assert.match(f.get('decision-description').textContent,/leave Needs review/);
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
    assert.equal(f.api.state.records.length,1);
    assert.equal(f.api.state.records[0].review_status,'verified');
    assert.match(f.get('reports').innerHTML,/View review/);
    assert.equal(f.get('collection-message').textContent,'Refresh unavailable.');
    assert.equal(f.get('admin-toast').hidden,false);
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
