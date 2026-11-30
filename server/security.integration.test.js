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
    AI_MAX_ATTEMPTS_PER_REPORT: '3', GEMINI_API_KEY: 'isolated-security-fixture',
    ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'isolated-security-admin'
});
delete process.env.PUBLIC_ORIGIN;
const db = require('./db');
const ai = require('./ai');
const providerAssess = ai.assessReport;
const service = require('./assessment-service');
const nativeFetch = global.fetch;
let server, base;
const result = () => ({
    assessment: { overall_score: 75, assessed_level: 'heavy', factors_json: '{}', reasoning_summary: 'Security fixture.' },
    plan: null
});
const fields = patch => ({ title: 'Security test wiring hazard', category: 'faulty_wiring', reported_level: 'low', lat: '13.7565', lng: '121.0583', ...patch });
const files = () => fs.existsSync(process.env.REPORT_UPLOAD_DIR) ? fs.readdirSync(process.env.REPORT_UPLOAD_DIR) : [];
const ageAttempts = () => db.prepare('UPDATE assessment_attempts SET attempted_at = attempted_at - 61000').run();

async function call(route, { method = 'GET', body, cookie, headers = {} } = {}) {
    const form = body instanceof FormData;
    const response = await nativeFetch(base + route, {
        method, headers: { ...(cookie ? { Cookie: cookie } : {}),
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

test('public retries need ownership, respect cooldown and never retry another browser report', async () => {
    let calls = 0; ai.assessReport = async () => { calls++; throw new Error('Fixture failure'); };
    const own = await submit(); const other = await submit(); await service.waitForIdle();
    assert.equal((await retry()).status, 403);
    assert.equal((await retry(own.cookie)).status, 202); await service.waitForIdle(); assert.equal(calls, 2);
    ageAttempts();
    assert.equal((await call('/api/assessments/status', { cookie: own.cookie })).body.data.retryable, 1);
    await retry(own.cookie); await service.waitForIdle();
    assert.equal(calls, 3);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assessment_attempts WHERE hazard_id=?').get(other.body.hazard_id).n, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assessment_attempts WHERE hazard_id=?').get(own.body.hazard_id).n, 2);
});

test('attempt limits persist and neither explicit force nor repeated HTTP retries bypass them', async () => {
    const saved = await submit(); await service.waitForIdle();
    for (let attempt = 0; attempt < 2; attempt++) { ageAttempts(); await retry(saved.cookie); await service.waitForIdle(); }
    ageAttempts();
    assert.equal(service.enqueue(saved.body.hazard_id, { force: true }).code, 'AI_ATTEMPT_LIMIT');
    await retry(saved.cookie); await service.waitForIdle();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assessment_attempts WHERE hazard_id=?').get(saved.body.hazard_id).n, 3);
    assert.equal((await call('/api/assessments/status', { cookie: saved.cookie })).body.data.retryable, 0);
});

test('the bounded queue preserves reports and never exceeds two provider workers', async () => {
    let blocking = true, active = 0, peak = 0; const releases = [];
    ai.assessReport = async () => {
        active++; peak = Math.max(peak, active);
        try { if (blocking) await new Promise(resolve => releases.push(resolve)); return result(); }
        finally { active--; }
    };
    try {
        for (let n = 0; n < 4; n++) assert.equal((await submit({ title: 'Queue fixture ' + n })).status, 201);
        const overflow = await submit({ title: 'Overflow still saves a report' });
        assert.equal(overflow.status, 201);
        assert.equal(service.detail(overflow.body.hazard_id).ai_error, 'AI_QUEUE_LIMIT');
        assert.equal(service.status().queued, 2); assert.equal(peak, 2);
    } finally { blocking = false; releases.forEach(resolve => resolve()); await service.waitForIdle(); }
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hazards').get().n, 5);
});

test('every actual provider call including response repair consumes the durable daily budget', async () => {
    const { FACTORS } = require('./ai/contract');
    let calls = 0;
    const valid = {
        assessment: { overall_score: 100, assessed_level: 'heavy', confidence_level: 'high', action_priority: 'immediate',
            missing_information: [], reasoning_summary: 'Documented fixture evidence.',
            factors_json: Object.fromEntries(Object.entries(FACTORS).map(([key, factor]) => [key, {
                score: factor.max, max_score: factor.max, reason: 'Fixture observation.', evidence_refs: ['report.description']
            }])) },
        plan: { ...Object.fromEntries(['before_steps', 'during_steps', 'after_steps', 'evacuation_tips', 'prohibited_actions']
            .map(key => [key, ['Keep clear.', 'Contact responders.']])), local_context_notes: 'Fixture only.' }
    };
    global.fetch = async () => {
        calls++;
        return { ok: true, json: async () => ({ status: 'completed', output_text: calls === 1 ? '{}' : JSON.stringify(valid) }) };
    };
    ai.assessReport = providerAssess;
    const first = await submit(); await service.waitForIdle();
    assert.equal(service.detail(first.body.hazard_id).ai_status, 'completed');
    const second = await submit(); await service.waitForIdle();
    assert.equal(service.detail(second.body.hazard_id).ai_error, 'AI_DAILY_LIMIT');
    assert.equal(calls, 2);
    assert.equal(db.prepare('SELECT requests FROM ai_daily_usage').get().requests, 2);
    const restart = execFileSync(process.execPath, ['-e', "try{require('./server/assessment-limits').reserveProviderRequest();process.exitCode=1}catch(e){console.log(e.code)}"],
        { cwd: path.resolve(__dirname, '..'), env: process.env, encoding: 'utf8' });
    assert.match(restart, /AI_DAILY_LIMIT/);
});

test('bulk retries require an authenticated supervisor and still obey resource limits', async () => {
    const saved = await submit(); await service.waitForIdle(); ageAttempts();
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
