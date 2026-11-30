'use strict';

const { randomBytes, createHash } = require('node:crypto');
const db = require('./db');
const { tokenDays } = require('./security-config');
const cookieName = req => req.secure ? '__Host-embeready_reporter' : 'embeready_reporter';
const lifetime = tokenDays * 86400000;
const hash = token => createHash('sha256').update(token).digest('hex');

function tokenFrom(req) {
    return new RegExp(`(?:^|;\\s*)${cookieName(req)}=([a-f0-9]{64})(?:;|$)`).exec(req.headers.cookie || '')?.[1];
}

function ownerHash(req) {
    const token = tokenFrom(req);
    return token ? hash(token) : null;
}

function createAccess(req) {
    const existing = tokenFrom(req);
    const known = existing && db.prepare('SELECT 1 FROM report_access WHERE token_hash = ? AND expires_at > ? LIMIT 1')
        .get(hash(existing), new Date().toISOString());
    const token = known ? existing : randomBytes(32).toString('hex');
    return { token, hash: hash(token), expires: new Date(Date.now() + lifetime).toISOString() };
}

function saveAccess(reportId, access) {
    db.prepare('INSERT INTO report_access (report_id, token_hash, expires_at) VALUES (?, ?, ?)')
        .run(reportId, access.hash, access.expires);
}

function setAccessCookie(req, res, access) {
    res.cookie(cookieName(req), access.token, {
        httpOnly: true, sameSite: 'strict', secure: req.secure,
        path: req.secure ? '/' : '/api', maxAge: lifetime
    });
    res.set('Cache-Control', 'no-store');
}

// JSON-only mutations provide an additional boundary for browsers without Fetch Metadata.
function sameOrigin(req, res, next) {
    const origin = req.get('Origin');
    let allowed = req.get('Sec-Fetch-Site') !== 'cross-site';
    if (origin) {
        try {
            const target = process.env.PUBLIC_ORIGIN || `${req.protocol}://${req.get('host')}`;
            allowed = allowed && origin !== 'null' && new URL(origin).origin === new URL(target).origin;
        } catch { allowed = false; }
    }
    if (!allowed) return res.status(403).json({ success: false, error: 'Submit this request from the EmbeReady website.' });
    next();
}

function requireReportOwner(req, res, next) {
    res.set('Cache-Control', 'no-store');
    const credential = ownerHash(req);
    const report = credential && db.prepare(`
        SELECT r.id, r.hazard_id FROM reports r JOIN report_access a ON a.report_id = r.id
        WHERE r.ref_number = ? AND a.token_hash = ? AND a.expires_at > ? AND r.honeypot_triggered = 0
        AND NOT EXISTS (SELECT 1 FROM review_demo_hazards d WHERE d.hazard_id = r.hazard_id)
    `).get(req.params.ref, credential, new Date().toISOString());
    if (!report) return res.status(403).json({ success: false, error: 'This browser is not authorized to update that report.' });
    req.ownedReport = report;
    next();
}

module.exports = { createAccess, saveAccess, setAccessCookie, ownerHash, sameOrigin, requireReportOwner };
