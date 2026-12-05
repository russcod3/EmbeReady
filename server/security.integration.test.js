'use strict';

const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const express = require('express');
const sharp = require('sharp');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'embeready-security-'));
Object.assign(process.env, {
    DB_PATH: path.join(directory, 'security.db'), REPORT_UPLOAD_DIR: path.join(directory, 'uploads'),
    RATE_LIMIT_MAX: '1000', MAX_UPLOAD_MB: '1', MAX_IMAGE_PIXELS: '10000', MAX_IMAGE_DIMENSION: '128',
    AI_MAX_QUEUE: '2', AI_DAILY_REQUEST_LIMIT: '2', AI_RETRY_COOLDOWN_SECONDS: '60',
    AI_MAX_ATTEMPTS_PER_REPORT: '3', AI_PROVIDER: 'ollama',
    ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'isolated-security-admin'
});
delete process.env.PUBLIC_ORIGIN;
const db = require('./db');
const ai = require('./ai');
const providerAssess = ai.assessReport;
const service = require('./assessment-service');
const nativeFetch = global.fetch;
let server, base, testIp=0;
const result = () => ({
    assessment: { overall_score: 75, assessed_level: 'heavy', factors_json: '{}', reasoning_summary: 'Security fixture.' },
    plan: null
});
const fields = patch => ({ observation_ignition_sources:'unknown',observation_fuel_combustibles:'unknown',observation_proximity_to_people:'unknown',observation_truck_access:'unknown', title: 'Security test wiring hazard', category: 'faulty_wiring', reported_level: 'low', lat: '13.7565', lng: '121.0583', barangay_id: '1', ...patch });
const files = () => fs.existsSync(process.env.REPORT_UPLOAD_DIR) ? fs.readdirSync(process.env.REPORT_UPLOAD_DIR) : [];
const ageAttempts = () => db.prepare('UPDATE assessment_attempts SET attempted_at = attempted_at - 61000').run();

async function call(route, { method = 'GET', body, cookie, headers = {} } = {}) {
    const form = body instanceof FormData;
    const response = await nativeFetch(base + route, {
        method, headers: { 'X-Forwarded-For': `192.0.2.${testIp}`, ...(cookie ? { Cookie: cookie } : {}),
            ...(body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body === undefined ? undefined : form ? body : JSON.stringify(body)
    });
    return { status: response.status, headers: response.headers, body: await response.json(),
        cookie: response.headers.get('set-cookie')?.split(';')[0] };
}
const submit = (patch, cookie) => call('/api/reports', { method: 'POST', body: fields(patch), cookie });
const retry = cookie => call('/api/assessments/start', { method: 'POST', body: { retry: true }, cookie });
async function formFor(patch = {}, photo, mime = 'image/png') {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields(patch))) form.append(key, value);
    if (photo) form.append('photo', new Blob([photo], { type: mime }), 'untrusted-name.png');
    return form;
}
const multipart = body => call('/api/reports', { method: 'POST', body });
const image = (width = 16, height = 16, format = 'png') => sharp({ create: { width, height, channels: 3, background: '#e48731' } }).toFormat(format).toBuffer();

before(async () => {
    db.prepare('INSERT INTO barangays(id,name,classification,center_lat,center_lng) VALUES (1,?,?,?,?)')
        .run('Security fixture barangay', 'urban', 13.7565, 121.0583);
    const app = express();
    app.set('trust proxy', 'loopback');
    app.use(express.json({ limit: '1mb' }));
    app.use('/api/reports', require('./routes/reports'));
    app.use('/api/hazards', require('./routes/hazards'));
    app.use('/api/assessments', require('./routes/assessments'));
    app.use('/api/admin', require('./routes/admin'));
    app.use('/api/report-follow-up', require('./reporter-followups').publicRouter);
    app.use((error, req, res, next) => res.status(500).json({ success: false, error: 'Isolated test server error.' }));
    server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(async () => {
    testIp++;
    await service.waitForIdle();
    db.exec('DELETE FROM hazards; DELETE FROM assessment_attempts; DELETE FROM ai_daily_usage;');
    for (const filename of files()) fs.unlinkSync(path.join(process.env.REPORT_UPLOAD_DIR, filename));
    ai.assessReport = async () => { throw Object.assign(new Error('Isolated provider unavailable'), { code: 'AI_FIXTURE_UNAVAILABLE' }); };
    global.fetch = nativeFetch;
});
after(async () => {
    global.fetch = nativeFetch;
    await service.waitForIdle();
    await new Promise(resolve => server.close(resolve));
    db.close();
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(directory).startsWith('embeready-security-'));
    fs.rmSync(directory, { recursive: true, force: true });
});

test('valid JPEG, PNG and WebP photos retain exact evidence bytes and random server filenames', async () => {
    for (const [format, mime] of [['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp']]) {
        const photo = await image(16, 16, format);
        const saved = await multipart(await formFor({}, photo, mime));
        assert.equal(saved.status, 201);
        await service.waitForIdle();
        const hazard = db.prepare('SELECT photo_url FROM hazards WHERE id = ?').get(saved.body.hazard_id);
        assert.match(hazard.photo_url, /^\/uploads\/user\/report-[a-f0-9]{32}\.(jpg|png|webp)$/);
        assert.deepEqual(fs.readFileSync(path.join(process.env.REPORT_UPLOAD_DIR, path.basename(hazard.photo_url))), photo);
    }
});

test('signature-only, truncated, mismatched, oversized and excessive-dimension images never persist', async () => {
    const valid = await image();
    for (const [bytes, mime] of [
        [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]), 'image/png'],
        [valid.subarray(0, 40), 'image/png'], [valid, 'image/jpeg'],
        [await image(101, 100), 'image/png'], [await image(129, 1), 'image/png'],
        [Buffer.alloc(1024 * 1024 + 1), 'image/png']
    ]) assert.equal((await multipart(await formFor({}, bytes, mime))).status, 400);
    assert.deepEqual(files(), []);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hazards').get().n, 0);
});

test('live fire saves optional scene photos with exact bytes and never invokes Gemini', async () => {
    let calls=0;ai.assessReport=async()=>{calls++;return result();};
    for(const [format,mime] of [['jpeg','image/jpeg'],['png','image/png'],['webp','image/webp']]){
        const photo=await image(16,16,format);
        const saved=await multipart(await formFor({report_type:'live_fire'},photo,mime));
        assert.equal(saved.status,201);assert.equal(saved.body.ai_status,'not_requested');
        assert.deepEqual(saved.body.barangay,{id:1,name:'Security fixture barangay',inferred:false});
        const hazard=db.prepare('SELECT status,photo_url,barangay_id FROM hazards WHERE id=?').get(saved.body.hazard_id);
        assert.equal(hazard.status,'active');assert.equal(hazard.barangay_id,1);
        assert.deepEqual(fs.readFileSync(path.join(process.env.REPORT_UPLOAD_DIR,path.basename(hazard.photo_url))),photo);
        const detail=(await(await fetch(base+'/api/hazards/'+saved.body.hazard_id)).json()).data;
        assert.equal(detail.hazard.photo_url,hazard.photo_url);
        assert.equal(detail.assessment,null);
        assert.match(detail.plan.what_to_do.join(' '),/After the fire subsides/);
    }
    const without=await submit({report_type:'live_fire'});assert.equal(without.status,201);
    assert.equal(db.prepare('SELECT photo_url FROM hazards WHERE id=?').get(without.body.hazard_id).photo_url,null);
    await service.waitForIdle();assert.equal(calls,0);
});

test('invalid live-fire photos and unselected or unknown barangays persist no photos or reports',async()=>{
    const photo=await image();
    assert.equal((await multipart(await formFor({report_type:'live_fire'},Buffer.from('not an image')))).status,400);
    for(const report_type of ['hazard','live_fire'])for(const barangay_id of ['', 'nearest barangay', '999999']){
        const rejected=await multipart(await formFor({report_type,barangay_id},photo));
        assert.equal(rejected.status,400);
    }
    assert.deepEqual(files(),[]);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hazards').get().n,0);
});

test('the existing photo scanner can decode, convert and resize with the patched shared decoder', async () => {
    const { RawImage } = await import('@huggingface/transformers');
    for (const format of ['png', 'jpeg', 'webp']) {
        const source = await RawImage.fromBlob(new Blob([await image(16, 16, format)]));
        const resized = await source.rgb().resize(8, 8);
        assert.equal(resized.width, 8); assert.equal(resized.height, 8); assert.equal(resized.channels, 3);
    }
});

test('multipart rejects extra files, excessive fields, nested names and oversized fields', async () => {
    let form = await formFor({}, await image());
    form.append('photo', new Blob([await image()], { type: 'image/png' }), 'second.png');
    assert.equal((await multipart(form)).status, 400);
    form = await formFor();
    for (let n = 0; n < 33; n++) form.append('extra' + n, 'value');
    assert.equal((await multipart(form)).status, 400);
    form = await formFor(); form.append('items[4294967294]', 'not accepted');
    assert.equal((await multipart(form)).status, 400);
    form = await formFor(); form.append('description', 'x'.repeat(16385));
    assert.equal((await multipart(form)).status, 400);
    assert.deepEqual(files(), []);
    assert.equal((await submit()).status, 201);
});

test('honeypots, invalid forms and database rollback leave no uploaded files or partial reports', async () => {
    const photo = await image();
    const honeypot = await multipart(await formFor({ website: 'bot' }, photo));
    assert.equal(honeypot.status, 200); assert.equal(honeypot.cookie, undefined);
    assert.equal((await multipart(await formFor({ title: 'x' }, photo))).status, 400);
    db.exec("CREATE TRIGGER reject_security_report BEFORE INSERT ON reports BEGIN SELECT RAISE(ABORT, 'fixture rollback'); END");
    try { assert.equal((await multipart(await formFor({}, photo))).status, 500); }
    finally { db.exec('DROP TRIGGER reject_security_report'); }
    assert.deepEqual(files(), []);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hazards').get().n, 0);
});

test('malformed multipart returns a controlled error and the server accepts the next report', async () => {
    const response = await nativeFetch(base + '/api/reports', { method: 'POST',
        headers: { 'Content-Type': 'multipart/form-data; boundary=fixture' }, body: '--fixture\r\nunfinished' });
    assert.equal(response.status, 400);
    assert.equal((await submit()).status, 201);
    assert.deepEqual(files(), []);
});

test('private ownership cookies authorize only the submitting browser and never appear in public payloads', async () => {
    const first = await submit(); const second = await submit({ title: 'Another independent browser report' });
    const route = '/api/reports/' + first.body.ref_number + '/action';
    assert.match(first.headers.get('set-cookie'), /HttpOnly/);
    assert.match(first.headers.get('set-cookie'), /SameSite=Strict/);
    assert.equal((await call(route, { method: 'POST', body: { action: 'bfp' } })).status, 403);
    assert.equal((await call(route, { method: 'POST', body: { action: 'bfp' }, cookie: second.cookie })).status, 403);
    assert.equal((await call(route, { method: 'POST', body: { action: 'bfp' }, cookie: first.cookie })).status, 200);
    assert.equal(db.prepare('SELECT selected_action FROM reports WHERE ref_number = ?').get(first.body.ref_number).selected_action, 'bfp');
    const raw = first.cookie.split('=')[1];
    assert.equal(db.prepare('SELECT token_hash FROM report_access WHERE report_id=(SELECT id FROM reports WHERE ref_number=?)')
        .get(first.body.ref_number).token_hash, createHash('sha256').update(raw).digest('hex'));
    const lookup = await call('/api/reports/' + first.body.ref_number);
    const detail = await call('/api/hazards/' + first.body.hazard_id);
    for (const response of [first, lookup, detail]) assert.ok(!JSON.stringify(response.body).includes(raw));
    db.prepare("UPDATE report_access SET expires_at='2000-01-01T00:00:00.000Z'").run();
    assert.equal((await call(route, { method: 'POST', body: { action: 'barangay' }, cookie: first.cookie })).status, 403);
});

test('unknown preset cookies are replaced and HTTPS cookies use the Host prefix and Secure flag', async () => {
    const preset = 'embeready_reporter=' + '0'.repeat(64);
    const saved = await submit({}, preset); assert.notEqual(saved.cookie, preset);
    const next = await submit({}, saved.cookie); assert.equal(next.cookie, saved.cookie);
    const https = await call('/api/reports', { method: 'POST', body: fields(), headers: { 'X-Forwarded-Proto': 'https' } });
    const cookie = https.headers.get('set-cookie');
    assert.match(cookie, /^__Host-embeready_reporter=/); assert.match(cookie, /; Secure/); assert.match(cookie, /; Path=\//);
});

test('cross-origin and non-JSON action requests cannot change a report', async () => {
    const saved = await submit(); const route = '/api/reports/' + saved.body.ref_number + '/action';
    for (const headers of [{ Origin: 'https://attacker.invalid' }, { Origin: 'null' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
        assert.equal((await call(route, { method: 'POST', body: { action: 'bfp' }, cookie: saved.cookie, headers })).status, 403);
    }
    assert.equal((await call(route, { method: 'POST', body: { action: 'bfp' }, cookie: saved.cookie, headers: { 'Content-Type': 'text/plain' } })).status, 415);
    assert.equal((await call(route, { method: 'POST', body: { action: 'bfp' }, cookie: saved.cookie, headers: { Origin: base } })).status, 200);
});

const adminLogin = async () => {
    const login=await call('/api/admin/login',{method:'POST',body:{username:'admin',password:process.env.ADMIN_PASSWORD}});
    assert.equal(login.status,200);return login.cookie;
};
const adminTry = (saved,cookie,headers={}) => call('/api/admin/assessments/'+saved.body.hazard_id+'/try',{method:'POST',body:{},cookie,headers});
async function verifyReport(saved,cookie) {
    const reviewed=await call('/api/admin/reports/'+saved.body.ref_number,{method:'PUT',cookie,body:{decision:'validated',evaluated_level:null,notes:'Verified in isolated test.',version:0,reason:null}});
    assert.equal(reviewed.status,200);return saved;
}
const verifiedSubmit=async(cookie,patch)=>verifyReport(await submit(patch),cookie);


test('public submission, loading, ownership and forged admin fields cannot start Qwen',async()=>{
    let calls=0;ai.assessReport=async()=>{calls++;return result();};
    const saved=await submit({admin:true,retry:true});
    assert.equal(saved.status,201);assert.equal(saved.body.ai_status,'not_started');
    assert.ok(saved.body.contacts);assert.equal(calls,0);
    for(const cookie of [undefined,saved.cookie]){
        assert.equal((await retry(cookie)).status,403);
        const denied=await call('/api/assessments/'+saved.body.hazard_id+'/try',{method:'POST',body:{admin:true},cookie});
        assert.equal(denied.status,403);assert.equal(denied.body.code,'AI_ADMIN_REQUIRED');
        assert.equal((await adminTry(saved,cookie)).status,401);
        const detail=await call('/api/hazards/'+saved.body.hazard_id,{cookie});
        assert.equal(detail.body.data.assessment_request.eligible,false);
        assert.equal(detail.body.data.assessment_request.can_request,false);
        assert.equal((await call('/api/assessments/status',{cookie})).body.data.retryable,0);
    }
    await call('/api/assessments/start',{method:'POST',body:{retry:false}});
    assert.equal(service.enqueue(saved.body.hazard_id).code,'AI_ADMIN_REQUIRED');
    assert.equal(service.requestIndividual(saved.body.hazard_id).code,'AI_ADMIN_REQUIRED');
    assert.equal(service.retryFailed({ownerHash:'forged'}).accepted,0);
    service.startAll({retry:true});await service.waitForIdle();
    assert.equal(calls,0);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assessment_attempts').get().n,0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assessment_jobs').get().n,0);
});

test('admin assesses only the chosen report and public readers see the saved result',async()=>{
    const cookie=await adminLogin();let calls=0;ai.assessReport=async()=>{calls++;return result();};
    const first=await verifiedSubmit(cookie),second=await submit();
    assert.equal((await call('/api/admin/hazards/'+first.body.hazard_id,{cookie})).body.data.assessment_request.can_request,true);
    assert.equal((await adminTry(first,cookie)).status,202);await service.waitForIdle();
    assert.equal(calls,1);assert.equal(service.detail(second.body.hazard_id).ai_status,'not_started');
    const detail=(await call('/api/hazards/'+first.body.hazard_id)).body.data;
    assert.equal(detail.assessment.reasoning_summary,'Security fixture.');
    const original=JSON.stringify(service.detail(first.body.hazard_id));
    const repeated=await adminTry(first,cookie);
    assert.equal(repeated.status,409);assert.equal(repeated.body.code,'AI_ALREADY_ASSESSED');
    assert.equal(JSON.stringify(service.detail(first.body.hazard_id)),original);assert.equal(calls,1);
});

test('admin action enforces origin, JSON, valid IDs and duplicate-work guards',async()=>{
    const cookie=await adminLogin(),saved=await verifiedSubmit(cookie);let release,calls=0;
    ai.assessReport=()=>{calls++;return new Promise(resolve=>release=resolve);};
    try {
        assert.equal((await adminTry(saved,cookie,{Origin:'https://attacker.invalid'})).status,403);
        assert.equal((await adminTry(saved,cookie,{'Content-Type':'text/plain'})).status,415);
        assert.equal((await call('/api/admin/assessments/invalid/try',{method:'POST',body:{},cookie})).status,400);
        assert.equal((await call('/api/admin/assessments/999999/try',{method:'POST',body:{},cookie})).status,404);
        assert.equal((await adminTry(saved,cookie)).status,202);
        const duplicate=await adminTry(saved,cookie);
        assert.equal(duplicate.status,409);assert.equal(duplicate.body.code,'AI_IN_FLIGHT');assert.equal(calls,1);
    } finally {release?.(result());await service.waitForIdle();}
});

test('admin retries preserve cooldowns, attempt limits, force limits and daily budget',async()=>{
    const cookie=await adminLogin(),saved=await verifiedSubmit(cookie);
    assert.equal((await adminTry(saved,cookie)).status,202);await service.waitForIdle();
    const waiting=await adminTry(saved,cookie);
    assert.equal(waiting.status,429);assert.equal(waiting.body.code,'AI_RETRY_COOLDOWN');assert.ok(Number(waiting.headers.get('retry-after'))>0);
    for(let n=0;n<2;n++){ageAttempts();assert.equal((await adminTry(saved,cookie)).status,202);await service.waitForIdle();}
    ageAttempts();const capped=await adminTry(saved,cookie);
    assert.equal(capped.status,429);assert.equal(capped.body.code,'AI_ATTEMPT_LIMIT');
    assert.equal(service.enqueue(saved.body.hazard_id,{admin:true,force:true}).code,'AI_ATTEMPT_LIMIT');
    const another=await verifiedSubmit(cookie);
    db.prepare('INSERT INTO ai_daily_usage(day,requests) VALUES (?,2)').run(new Date().toISOString().slice(0,10));
    const budget=await adminTry(another,cookie);
    assert.equal(budget.status,429);assert.equal(budget.body.code,'AI_DAILY_LIMIT');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assessment_attempts WHERE hazard_id=?').get(another.body.hazard_id).n,0);
});

test('extra attempt is scoped to the configured report and admin manual action',async t=>{
    const config=require('./security-config'),original=config.extraAttemptReportRef;
    t.after(()=>{config.extraAttemptReportRef=original;});
    const cookie=await adminLogin(),target=await verifiedSubmit(cookie),other=await verifiedSubmit(cookie);
    config.extraAttemptReportRef=target.body.ref_number;
    for(const saved of [target,other])for(let n=0;n<3;n++)db.prepare('INSERT INTO assessment_attempts(hazard_id,attempted_at) VALUES (?,?)').run(saved.body.hazard_id,Date.now());
    assert.equal((await adminTry(target,cookie)).body.code,'AI_RETRY_COOLDOWN');ageAttempts();
    assert.equal((await adminTry(other,cookie)).body.code,'AI_ATTEMPT_LIMIT');
    assert.equal(service.retryFailed({admin:true}).accepted,0);
    assert.equal((await retry(target.cookie)).status,403);
    assert.equal((await adminTry(target,cookie)).status,202);await service.waitForIdle();ageAttempts();
    assert.equal((await adminTry(target,cookie)).body.code,'AI_ATTEMPT_LIMIT');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assessment_attempts WHERE hazard_id=?').get(target.body.hazard_id).n,4);
});

test('admin cannot assess live fires, former live fires, examples, training or dismissed reports',async()=>{
    const cookie=await adminLogin();let calls=0;ai.assessReport=async()=>{calls++;return result();};
    const live=await submit({report_type:'live_fire'});
    assert.equal((await adminTry(live,cookie)).body.code,'AI_NOT_ELIGIBLE');
    db.prepare("UPDATE hazards SET status='contained' WHERE id=?").run(live.body.hazard_id);
    assert.equal((await adminTry(live,cookie)).body.code,'AI_NOT_ELIGIBLE');
    const demo=await submit();db.prepare('UPDATE hazards SET is_demo=1 WHERE id=?').run(demo.body.hazard_id);
    assert.equal((await adminTry(demo,cookie)).body.code,'AI_NOT_ELIGIBLE');
    const fake=await submit();
    const savedReview=await call('/api/admin/reports/'+fake.body.ref_number,{method:'PUT',cookie,body:{decision:'dismissed',notes:'Confirmed false report.',version:0,evaluated_level:null,reason:null,correction_reason:'Confirmed false report.'}});
    assert.equal(savedReview.status,200);assert.equal((await adminTry(fake,cookie)).body.code,'AI_NOT_ELIGIBLE');
    assert.equal(calls,0);
});

test('admin queue is bounded, overflow saves reports and only one worker runs',async()=>{
    const cookie=await adminLogin();let blocking=true,active=0,peak=0;const releases=[];
    ai.assessReport=async()=>{active++;peak=Math.max(peak,active);try{if(blocking)await new Promise(resolve=>releases.push(resolve));return result();}finally{active--;}};
    try {
        for(let n=0;n<3;n++)assert.equal((await adminTry(await verifiedSubmit(cookie,{title:'Queue fixture '+n}),cookie)).status,202);
        const overflow=await verifiedSubmit(cookie,{title:'Overflow still saves a report'});assert.equal(overflow.status,201);
        const denied=await adminTry(overflow,cookie);assert.equal(denied.status,429);assert.equal(denied.body.code,'AI_QUEUE_LIMIT');
        assert.equal(service.status().queued,2);assert.equal(peak,1);
    }finally{blocking=false;releases.forEach(resolve=>resolve());await service.waitForIdle();}
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hazards').get().n,4);
});

test('every actual provider call including response repair consumes the durable daily budget', async () => {
    const { FACTORS } = require('./ai/contract');
    let calls = 0;
    const valid = {
        assessment: { overall_score: 60, assessed_level: 'heavy', confidence_level: 'high', action_priority: 'immediate',
            missing_information: [], reasoning_summary: 'Documented fixture evidence.',
            factors_json: Object.fromEntries(Object.entries(FACTORS).map(([key, factor]) => [key, {
                score: factor.max, max_score: factor.max, reason: 'Fixture observation.', evidence_refs: ['report.title']
            }])) },
        plan: { ...Object.fromEntries(['what_to_do', 'what_not_to_do', 'emergency_steps', 'evacuation_tips']
            .map(key => [key, ['Keep clear.', 'Contact responders.']])), local_context_notes: 'Fixture only.' }
    };
    global.fetch = async () => {
        calls++;
        return { ok: true, json: async () => ({ done: true, message: { content: calls === 1 ? '{}' : JSON.stringify(valid) } }) };
    };
    ai.assessReport = providerAssess;
    const cookie=await adminLogin(); const first = await verifiedSubmit(cookie); await adminTry(first,cookie); await service.waitForIdle();
    assert.equal(service.detail(first.body.hazard_id).ai_status, 'completed');
    const second = await verifiedSubmit(cookie); const denied=await adminTry(second,cookie); await service.waitForIdle();
    assert.equal(denied.status,429);assert.equal(denied.body.code,'AI_DAILY_LIMIT');
    assert.equal(service.detail(second.body.hazard_id).ai_status, 'not_started');
    assert.equal(calls, 2);
    assert.equal(db.prepare('SELECT requests FROM ai_daily_usage').get().requests, 2);
    const restart = execFileSync(process.execPath, ['-e', "try{require('./server/assessment-limits').reserveProviderRequest();process.exitCode=1}catch(e){console.log(e.code)}"],
        { cwd: path.resolve(__dirname, '..'), env: process.env, encoding: 'utf8' });
    assert.match(restart, /AI_DAILY_LIMIT/);
});

test('bulk retries require an authenticated supervisor and still obey resource limits', async () => {
    const saved = await verifiedSubmit(await adminLogin()); service.enqueue(saved.body.hazard_id,{admin:true}); await service.waitForIdle(); ageAttempts();
    assert.equal((await call('/api/admin/assessments/retry', { method: 'POST', body: {} })).status, 401);
    const login = await call('/api/admin/login', { method: 'POST', body: { username: 'admin', password: process.env.ADMIN_PASSWORD } });
    assert.equal(login.status, 200);
    assert.equal((await call('/api/admin/reviewers', { method: 'POST', body: { username: 'security-reviewer', password: 'security-reviewer-test' }, cookie: login.cookie })).status, 201);
    const reviewer = await call('/api/admin/login', { method: 'POST', body: { username: 'security-reviewer', password: 'security-reviewer-test' } });
    assert.equal((await call('/api/admin/assessments/retry', { method: 'POST', body: {}, cookie: reviewer.cookie })).status, 403);
    const retryAll = await call('/api/admin/assessments/retry', { method: 'POST', body: {}, cookie: login.cookie });
    assert.equal(retryAll.status, 202); assert.equal(retryAll.body.accepted, 1);
    await service.waitForIdle();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assessment_attempts WHERE hazard_id=?').get(saved.body.hazard_id).n, 2);
});

test('selected batch requires admin authorization, validates the entire selection and preserves moderation',async()=>{
    const first=await submit(),second=await submit(),untouched=await submit();
    let moderationBefore;
    let calls=0;ai.assessReport=async()=>{calls++;return result();};
    const route='/api/admin/assessments/batch',body={ids:[first.body.hazard_id,second.body.hazard_id]};
    assert.equal((await call(route,{method:'POST',body})).status,401);
    assert.equal((await call(route,{method:'POST',body,cookie:first.cookie})).status,401);
    const cookie=await adminLogin();
    await verifyReport(first,cookie);await verifyReport(second,cookie);
    moderationBefore=db.prepare('SELECT * FROM report_reviews ORDER BY report_id').all();
    assert.equal((await call(route,{method:'POST',body,cookie,headers:{Origin:'https://attacker.invalid'}})).status,403);
    for(const ids of [[first.body.hazard_id,first.body.hazard_id],[first.body.hazard_id,'2'],Array.from({length:25},(_,i)=>i+1)]){
        assert.equal((await call(route,{method:'POST',body:{ids},cookie})).status,400);
        assert.equal(calls,0);
    }
    const batch=await call(route,{method:'POST',body,cookie});assert.equal(batch.status,202);assert.equal(batch.body.data.accepted,2);
    await service.waitForIdle();assert.equal(calls,2);
    assert.equal(service.detail(untouched.body.hazard_id).ai_status,'not_started');
    assert.deepEqual(db.prepare('SELECT * FROM report_reviews ORDER BY report_id').all(),moderationBefore);
    const repeated=await call(route,{method:'POST',body,cookie});
    assert.equal(repeated.body.data.accepted,0);
    assert.ok(repeated.body.data.results.every(result=>result.code==='AI_ALREADY_ASSESSED'));
    assert.equal(calls,2);
});

test('named reviewers can assess individual reports but signed-out sessions cannot',async()=>{
    const owner=await adminLogin(),saved=await verifiedSubmit(owner);
    const credentials={username:'assessment-reviewer',password:'assessment-reviewer-fixture'};
    assert.equal((await call('/api/admin/reviewers',{method:'POST',body:credentials,cookie:owner})).status,201);
    const login=await call('/api/admin/login',{method:'POST',body:credentials});
    assert.equal(login.status,200);
    let calls=0;ai.assessReport=async()=>{calls++;return result();};
    assert.equal((await adminTry(saved,login.cookie)).status,202);await service.waitForIdle();assert.equal(calls,1);
    await call('/api/admin/logout',{method:'POST',body:{},cookie:login.cookie});
    assert.equal((await adminTry(await submit(),login.cookie)).status,401);
    assert.equal(calls,1);
});

test('pending and needs-verification reports cannot spend AI resources even through authenticated or forced calls',async()=>{
    const cookie=await adminLogin(),saved=await submit();let calls=0;
    ai.assessReport=async()=>{calls++;return result();};
    for(const needsReview of [false,true]){
        if(needsReview)assert.equal((await call('/api/admin/reports/'+saved.body.ref_number,{method:'PUT',cookie,body:{decision:'needs_verification',evaluated_level:null,notes:'Needs field verification.',reason:'other',version:0}})).status,200);
        const denied=await call('/api/admin/assessments/'+saved.body.hazard_id+'/try',{method:'POST',cookie,body:{decision:'validated',verified:true,admin:true}});
        assert.equal(denied.status,409);assert.equal(denied.body.code,'AI_VERIFICATION_REQUIRED');
        const action=(await call('/api/admin/hazards/'+saved.body.hazard_id,{cookie})).body.data.assessment_request;
        assert.equal(action.eligible,false);assert.equal(action.can_request,false);
        const batch=await call('/api/admin/assessments/batch',{method:'POST',cookie,body:{ids:[saved.body.hazard_id]}});
        assert.equal(batch.body.data.accepted,0);assert.equal(batch.body.data.results[0].code,'AI_VERIFICATION_REQUIRED');
        assert.equal(service.enqueue(saved.body.hazard_id,{admin:true,force:true}).code,'AI_VERIFICATION_REQUIRED');
    }
    await service.waitForIdle();assert.equal(calls,0);
    for(const table of ['assessment_jobs','assessment_attempts','ai_daily_usage'])assert.equal(db.prepare('SELECT COUNT(*) AS n FROM '+table).get().n,0);
});

test('verification alone never starts AI; a mixed batch assesses only saved verified reports',async()=>{
    const cookie=await adminLogin(),verified=await verifiedSubmit(cookie),pending=await submit(),fake=await submit();let calls=0;
    ai.assessReport=async()=>{calls++;return result();};
    assert.equal((await call('/api/admin/reports/'+fake.body.ref_number,{method:'PUT',cookie,body:{decision:'dismissed',evaluated_level:null,notes:'Confirmed fake.',version:0,reason:null}})).status,200);
    assert.equal(calls,0);assert.equal(service.detail(verified.body.hazard_id).ai_status,'not_started');
    const batch=await call('/api/admin/assessments/batch',{method:'POST',cookie,body:{ids:[verified.body.hazard_id,pending.body.hazard_id,fake.body.hazard_id]}});
    assert.equal(batch.body.data.accepted,1);
    assert.deepEqual(batch.body.data.results.map(result=>result.code),[null,'AI_VERIFICATION_REQUIRED','AI_NOT_ELIGIBLE']);
    await service.waitForIdle();assert.equal(calls,1);
    assert.equal(service.detail(pending.body.hazard_id).ai_status,'not_started');
    const publicDetail=(await call('/api/hazards/'+verified.body.hazard_id)).body.data;
    assert.equal(publicDetail.hazard.verification_status,'verified');assert.ok(publicDetail.assessment);
});

test('supervisor and local operator bulk retries skip unverified saved jobs',async()=>{
    const cookie=await adminLogin(),verified=await verifiedSubmit(cookie),pending=await submit();let calls=0;
    ai.assessReport=async()=>{calls++;throw new Error('Isolated failure');};
    for(const saved of [verified,pending])db.prepare("INSERT INTO assessment_jobs(hazard_id,state,input_hash,error_code) VALUES(?,'unavailable','old-input','AI_RETRY_REQUIRED')").run(saved.body.hazard_id);
    const batch=await call('/api/admin/assessments/retry',{method:'POST',body:{},cookie});assert.equal(batch.body.accepted,1);
    await service.waitForIdle();assert.equal(calls,1);
    service.startAll({retry:true,admin:true});await service.waitForIdle();assert.equal(calls,1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assessment_attempts WHERE hazard_id=?').get(pending.body.hazard_id).n,0);
});

test('a queued assessment loses authorization if verification is withdrawn before it starts',async()=>{
    const cookie=await adminLogin(),first=await verifiedSubmit(cookie),queued=await verifiedSubmit(cookie);let release,calls=0;
    ai.assessReport=()=>{calls++;return new Promise(resolve=>release=resolve);};
    try {
        assert.equal((await adminTry(first,cookie)).status,202);assert.equal((await adminTry(queued,cookie)).status,202);
        const changed=await call('/api/admin/reports/'+queued.body.ref_number,{method:'PUT',cookie,body:{decision:'needs_verification',evaluated_level:null,notes:'Verification withdrawn.',reason:'other',version:1}});
        assert.equal(changed.status,200);
    } finally {release?.(result());await service.waitForIdle();}
    assert.equal(calls,1);assert.equal(service.detail(queued.body.hazard_id).ai_error,'AI_VERIFICATION_REQUIRED');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assessment_attempts WHERE hazard_id=?').get(queued.body.hazard_id).n,0);
});

test('an assessment cannot publish a late result after verification is withdrawn',async()=>{
    const cookie=await adminLogin(),saved=await verifiedSubmit(cookie);let release;
    ai.assessReport=()=>new Promise(resolve=>release=resolve);
    try {
        assert.equal((await adminTry(saved,cookie)).status,202);
        const changed=await call('/api/admin/reports/'+saved.body.ref_number,{method:'PUT',cookie,body:{decision:'needs_verification',evaluated_level:null,notes:'Verification withdrawn.',reason:'other',version:1}});
        assert.equal(changed.status,200);
    } finally {release?.(result());await service.waitForIdle();}
    assert.equal(service.detail(saved.body.hazard_id).assessment,null);
    assert.equal(service.detail(saved.body.hazard_id).ai_error,'AI_VERIFICATION_REQUIRED');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assessment_runs WHERE hazard_id=?').get(saved.body.hazard_id).n,0);
});

test('verification is rechecked before a repair request consumes more daily allowance',async()=>{
    const cookie=await adminLogin(),saved=await verifiedSubmit(cookie);let calls=0;
    ai.assessReport=providerAssess;
    global.fetch=async()=>{
        calls++;
        return {ok:true,json:async()=>{
            db.prepare("UPDATE report_reviews SET decision='needs_verification' WHERE report_id=(SELECT id FROM reports WHERE hazard_id=?)").run(saved.body.hazard_id);
            return {done:true,message:{content:'{}'}};
        }};
    };
    assert.equal((await adminTry(saved,cookie)).status,202);await service.waitForIdle();
    assert.equal(calls,1);assert.equal(db.prepare('SELECT requests FROM ai_daily_usage').get().requests,1);
    assert.equal(service.detail(saved.body.hazard_id).ai_error,'AI_VERIFICATION_REQUIRED');
});

test('an earlier verified submission cannot authorize a newer unreviewed submission for the same hazard',async()=>{
    const cookie=await adminLogin(),saved=await verifiedSubmit(cookie);let calls=0;
    ai.assessReport=async()=>{calls++;return result();};
    db.prepare("INSERT INTO reports(ref_number,hazard_id,reported_level) VALUES('LATEST-UNREVIEWED',?,'low')").run(saved.body.hazard_id);
    const denied=await adminTry(saved,cookie);assert.equal(denied.body.code,'AI_VERIFICATION_REQUIRED');assert.equal(calls,0);
    await verifyReport({body:{...saved.body,ref_number:'LATEST-UNREVIEWED'}},cookie);
    assert.equal((await adminTry(saved,cookie)).status,202);await service.waitForIdle();assert.equal(calls,1);
});
