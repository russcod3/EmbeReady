'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loadFrontend, element } = require('./frontend-helpers');

function notice(storage = new Map(), blocked = false) {
    const nodes = Object.fromEntries(['dialog','acknowledgement','policy-acknowledgement','continue','form','back','ember']
        .map(name => [`responsible-entry-${name}`, element()]));
    const listeners = new Map();
    for (const [id, node] of Object.entries(nodes)) {
        node.addEventListener = (name, handler) => listeners.set(`${id}:${name}`, handler);
        node.append = puppet => { node.puppet = puppet; };
    }
    const dialog = nodes['responsible-entry-dialog'];
    dialog.open = false;
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; listeners.get('responsible-entry-dialog:close')?.(); };
    const { exports: controller } = loadFrontend('public/js/responsible-entry.js',
        ['initResponsibleEntry','requestResponsibleEntry'], {
            document: { getElementById: id => nodes[id] },
            sessionStorage: {
                getItem(key) { if (blocked) throw new Error('Storage blocked'); return storage.get(key); },
                setItem(key, value) { if (blocked) throw new Error('Storage blocked'); storage.set(key, value); }
            },
            createEmberPuppet: className => ({ className })
        });
    controller.initResponsibleEntry();
    const fire = (name, type) => listeners.get(`responsible-entry-${name}:${type}`)?.({ preventDefault() {} });
    const checkOne = (name, value) => { nodes[`responsible-entry-${name}`].checked = value; fire(name,'change'); };
    const check = value => {
        checkOne('acknowledgement', value);
        checkOne('policy-acknowledgement', value);
    };
    return { ...controller, nodes, dialog, storage, fire, check, checkOne };
}

test('entry requires both acknowledgements and runs the pending action only once', () => {
    const ui = notice();
    let entered = 0;
    ui.requestResponsibleEntry(() => entered++);
    assert.equal(ui.dialog.open, true);
    assert.equal(ui.nodes['responsible-entry-continue'].disabled, true);
    ui.fire('form','submit');
    assert.equal(entered, 0);
    ui.check(true);
    assert.equal(ui.nodes['responsible-entry-continue'].disabled, false);
    ui.check(false);
    assert.equal(ui.nodes['responsible-entry-continue'].disabled, true);
    ui.fire('form','submit');
    assert.equal(entered, 0);
    ui.check(true);
    ui.fire('form','submit');
    ui.fire('form','submit');
    assert.equal(entered, 1);
    assert.equal(ui.dialog.open, false);
    assert.equal(ui.nodes['responsible-entry-ember'].puppet.className, 'entry-peek-puppet');
    const restored = notice(ui.storage);
    restored.requestResponsibleEntry(() => entered++);
    assert.equal(restored.dialog.open, false);
    assert.equal(entered, 2);
    assert.equal(notice().dialog.open, false);
});

test('either checkbox alone cannot enable or submit entry, and unchecking either blocks it again', () => {
    for (const first of ['acknowledgement', 'policy-acknowledgement']) {
        const second = first === 'acknowledgement' ? 'policy-acknowledgement' : 'acknowledgement';
        const ui = notice();
        let entered = 0;
        ui.requestResponsibleEntry(() => entered++);
        ui.checkOne(first, true);
        assert.equal(ui.nodes['responsible-entry-continue'].disabled, true);
        ui.fire('form','submit');
        assert.equal(entered, 0);
        ui.checkOne(second, true);
        assert.equal(ui.nodes['responsible-entry-continue'].disabled, false);
        ui.checkOne(first, false);
        assert.equal(ui.nodes['responsible-entry-continue'].disabled, true);
        ui.fire('form','submit');
        assert.equal(entered, 0);
        ui.checkOne(first, true);
        ui.fire('form','submit');
        assert.equal(entered, 1);
    }
});

test('acceptance of the older notice does not bypass the new policy acknowledgement', () => {
    const ui = notice(new Map([['embeready-responsible-entry-v1', 'accepted']]));
    let entered = 0;
    ui.requestResponsibleEntry(() => entered++);
    assert.equal(ui.dialog.open, true);
    assert.equal(entered, 0);
    ui.check(true);
    ui.fire('form','submit');
    assert.equal(entered, 1);
    assert.equal(ui.storage.get('embeready-responsible-entry-v2'), 'accepted');
});

test('Back and Escape leave the map closed and reset any unchecked acceptance', () => {
    for (const dismiss of ['back','escape']) {
        const ui = notice();
        let entered = 0;
        ui.requestResponsibleEntry(() => entered++);
        ui.check(true);
        if (dismiss === 'back') ui.fire('back','click');
        else { ui.fire('dialog','cancel'); ui.dialog.close(); }
        assert.equal(ui.dialog.open, false);
        assert.equal(ui.storage.size, 0);
        assert.equal(entered, 0);
        ui.requestResponsibleEntry(() => entered++);
        assert.equal(ui.nodes['responsible-entry-acknowledgement'].checked, false);
        assert.equal(ui.nodes['responsible-entry-policy-acknowledgement'].checked, false);
        assert.equal(ui.nodes['responsible-entry-continue'].disabled, true);
        ui.fire('form','submit');
        assert.equal(entered, 0);
        // A delayed close event from the previous opening can arrive during the new opening.
        ui.fire('dialog','close');
        ui.check(true);
        ui.fire('form','submit');
        assert.equal(entered, 1);
    }
});

test('blocked session storage still requires acknowledgement and permits entry afterward', () => {
    const ui = notice(new Map(), true);
    let entered = 0;
    ui.requestResponsibleEntry(() => entered++);
    assert.equal(entered, 0);
    ui.check(true);
    assert.doesNotThrow(() => ui.fire('form','submit'));
    ui.requestResponsibleEntry(() => entered++);
    assert.equal(entered, 2);
    const fresh = notice(new Map(), true);
    fresh.requestResponsibleEntry(() => entered++);
    assert.equal(fresh.dialog.open, true);
    assert.equal(entered, 2);
});

test('the map button, landing search and quick jumps all wait for the entry notice', () => {
    const nodes = Object.fromEntries(['view-landing','view-map','landing-explore-btn','landing-quickjump-list']
        .map(id => [id, element()]));
    const chip = element();
    for (const [key, value] of Object.entries({ 'data-lat':13.75, 'data-lng':121.05, 'data-label':'Test barangay' })) chip.setAttribute(key, value);
    nodes['landing-quickjump-list'].querySelectorAll = () => [chip];
    nodes['view-landing'].classList.add('is-active');
    let pending, resets = 0, highlights = 0;
    const { exports: app, context } = loadFrontend('public/js/app.js',
        ['setupNavigation','setupQuickJumps','executeSearchJump','switchView'], {
            document: { addEventListener() {}, getElementById:id => nodes[id] },
            window: { scrollTo() {} }, createActiveLevels:() => new Set(),
            requestResponsibleEntry: enter => { pending = enter; },
            QUICK_JUMPS:[{lat:13.75,lng:121.05,label:'Test barangay'}], escapeAttr:String, escapeHtml:String,
            setTimeout: callback => callback(), invalidateSize() {}, closeDrawer() {},
            resetView:() => resets++, highlightLocation:() => highlights++
        });
    vm.runInContext('showToast=()=>{}', context);
    app.setupNavigation();
    app.setupQuickJumps();
    for (const start of [() => nodes['landing-explore-btn'].click(),
        () => app.executeSearchJump(13.75,121.05,'Test barangay'), () => chip.click()]) {
        pending = null;
        start();
        assert.equal(typeof pending, 'function');
        assert.equal(nodes['view-map'].classList.contains('is-active'), false);
        const before = resets + highlights;
        pending();
        assert.equal(nodes['view-map'].classList.contains('is-active'), true);
        assert.equal(resets + highlights, before + 1);
        app.switchView('landing');
    }
});

test('the notice has the approved legal reference, both languages, and no Ember introduction', () => {
    const html = fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
    const markup = html.match(/<dialog id="responsible-entry-dialog"[\s\S]*?<\/dialog>/)[0];
    assert.match(markup,/aria-labelledby="responsible-entry-title"/);
    assert.equal([...markup.matchAll(/type="checkbox"[^>]*required/g)].length, 2);
    assert.match(markup,/id="responsible-entry-continue" disabled/);
    assert.match(markup,/https:\/\/lawphil.net\/statutes\/repacts\/ra2017\/ra_10951_2017.html/);
    assert.match(markup, /href="\.\/terms-and-privacy\.html" target="_blank" rel="noopener noreferrer"/);
    const { exports: { getStrings } } = loadFrontend('public/strings.js',['getStrings'], {
        localStorage:{getItem:() => null},window:{dispatchEvent() {}},CustomEvent:class {}
    });
    for (const language of ['en','tl']) {
        const copy = getStrings(language).entryNotice;
        assert.match(copy.law,/154\(1\).*18.*10951/);
        for (const [,key] of markup.matchAll(/data-i18n="entryNotice\.([^"]+)"/g)) assert.ok(copy[key]?.trim(),`${language}: ${key}`);
        assert.doesNotMatch(Object.values(copy).join(' '),/I[’']m Ember|Ako si Ember/);
    }
});

test('the linked policy is readable in both languages without the omitted metadata', () => {
    const html = fs.readFileSync(path.join(__dirname,'../public/terms-and-privacy.html'),'utf8');
    const { exports: { getStrings } } = loadFrontend('public/strings.js',['getStrings'], {
        localStorage:{getItem:() => null},window:{dispatchEvent() {}},CustomEvent:class {}
    });
    for (const language of ['en','tl']) {
        const copy = getStrings(language).legal;
        for (const [,key] of html.matchAll(/data-i18n(?:-aria-label)?="legal\.([^"]+)"/g)) {
            assert.ok(copy[key]?.trim(),`${language}: ${key}`);
        }
        assert.doesNotMatch(Object.values(copy).join(' '), /effective date|data controller|privacy contact|\[.*?\]/i);
    }
    assert.match(html, /id="terms"/);
    assert.match(html, /id="privacy"/);
});
