'use strict';

const express   = require('express');
const crypto    = require('crypto');
const rateLimit = require('../rate-limit');
const db        = require('../db');
const assessments = require('../assessment-service');
const { validateReport } = require('../report-validation');
const { createAccess, saveAccess, setAccessCookie, sameOrigin, requireReportOwner } = require('../report-access');
const { uploadParser, validateImage, saveImage, removeImage } = require('../report-uploads');
const cloudPhotos = require('../vercel-photos');
const router    = express.Router();
const asyncRoute = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

const reportLimiter = rateLimit('report-submission', {
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000', 10),
    max:      parseInt(process.env.RATE_LIMIT_MAX       || '5',      10),
    standardHeaders: true,
    legacyHeaders:   false,
    message: {
        success: false,
        errors:  ['Too many reports submitted from this device. Please wait 15 minutes before trying again.']
    }
});

function generateRef() {
    const now  = new Date();
    const date = `${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}`;
    const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `ER-${date}-${rand}`;
}

function hashIP(ip) {
    return crypto.createHash('sha256').update(ip || 'unknown').digest('hex').slice(0, 16);
}

router.post('/photo-upload', sameOrigin, rateLimit('report-photo', {
    windowMs: 900000, max: 8, standardHeaders: true, legacyHeaders: false
}), asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!db.hosted) return res.json({ success: true, direct: false });
    if (!req.is('application/json')) return res.status(415).json({ success: false, error: 'Send an application/json request.' });
    try {
        const data = await cloudPhotos.issueUpload(db, req.body?.type, req.body?.size);
        res.json({ success: true, direct: true, ...data });
    } catch (error) {
        if (!error.status) throw error;
        res.status(error.status).json({ success: false, error: error.message });
    }
}));

router.post('/', sameOrigin, reportLimiter, uploadParser(), asyncRoute(async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    // Honeypots receive a success-shaped response to avoid revealing the spam check.
    if (typeof req.body?.website === 'string' && req.body.website.trim() !== '') {
        return res.json({ success: true, ref_number: generateRef(), honeypot: true });
    }

    const { errors, report } = validateReport(req.body || {});
    let { title, category, risk_level, status, description, address, barangay_id } = report;
    const parsedLat = report.lat;
    const parsedLng = report.lng;

    if (errors.length > 0) {
        return res.status(400).json({ success: false, errors });
    }

    const barangay = db.prepare('SELECT * FROM barangays WHERE id = ?').get(barangay_id);
    if (!barangay) {
        return res.status(400).json({ success: false, errors: ['Invalid barangay selected.'] });
    }
    barangay_id = barangay.id;
    if (status === 'active') title = `Live fire near ${barangay.name}`;

    // Validation and image decoding finish before any upload is written to disk.
    let savedPhoto, access;
    const ticket = req.body.photo_ticket;
    try {
        access = createAccess(req);
        if (ticket && (!db.hosted || req.file)) {
            return res.status(400).json({ success: false, errors: ['Submit one report photo.'] });
        }
        const file = ticket ? await cloudPhotos.readUpload(db, ticket) : req.file;
        await validateImage(file);
        if (req.aborted || res.destroyed) return;
        savedPhoto = await saveImage(file);
    } catch (error) {
        if (error.status) {
            if (error.status === 503) res.set('Retry-After', '5');
            return res.status(error.status).json({ success: false, errors: [error.message] });
        }
        return next(error);
    }
    const photo_url = savedPhoto?.url || null;
    if (req.aborted || res.destroyed) { await removeImage(savedPhoto); return; }
    const ip_hash    = hashIP(req.ip);
    const active_started_at = status === 'active' ? new Date().toISOString() : null;

    let ref_number;
    let hazardId;
    const MAX_REF_RETRIES = 5;
    try {
    for (let i = 0; i < MAX_REF_RETRIES; i++) {
        ref_number = generateRef();
        const existing = db.prepare('SELECT 1 FROM hazards WHERE ref_code = ?').get(ref_number);
        if (!existing) break;
        if (i === MAX_REF_RETRIES - 1) {
            await removeImage(savedPhoto);
            return res.status(500).json({ success: false, error: 'Unable to generate unique reference. Please try again.' });
        }
    }

        db.runTransaction(() => {
            if (ticket) cloudPhotos.consumeUpload(db, ticket);
            const result = db.prepare(`
                INSERT INTO hazards
                    (ref_code, title, barangay_id, category, risk_level, status,
                     lat, lng, address, description, photo_url, is_demo, active_started_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
            `).run(
                ref_number, title.trim(), barangay_id, category, risk_level, status,
                parsedLat, parsedLng, (address||'').trim(), (description||'').trim(),
                photo_url, active_started_at
            );
            // Number() cast: node:sqlite returns BigInt, better-sqlite3 returns Number
            hazardId = Number(result.lastInsertRowid);

            const submitted = db.prepare(`
                INSERT INTO reports (ref_number, hazard_id, reporter_ip_hash, reported_level)
                VALUES (?, ?, ?, ?)
            `).run(ref_number, hazardId, ip_hash, status === 'active' ? null : risk_level);
            saveAccess(Number(submitted.lastInsertRowid), access);
            if (status !== 'active') db.prepare('INSERT INTO hazard_observations (hazard_id,data_json) VALUES (?,?)').run(hazardId, JSON.stringify({source:'community_report',observed_at:new Date().toISOString(),fields:report.observations}));
        });
    } catch (err) {
        console.error('[POST /api/reports] DB insert failed:', err);
        // If a hosted commit was interrupted, keep the photo unless the database confirms it is unused.
        try {
            if (!savedPhoto?.pathname || !db.prepare('SELECT 1 FROM hazards WHERE photo_url=?').get(savedPhoto.url)) {
                await removeImage(savedPhoto);
            }
        } catch (cleanupError) {
            console.warn('[upload cleanup deferred]', cleanupError.code || cleanupError.name);
        }
        if (err.status === 409) return res.status(409).json({ success: false, errors: [err.message] });
        return res.status(500).json({ success: false, error: 'Database error. Please try again.' });
    }

    setAccessCookie(req, res, access);
    // Public submission saves evidence; model work requires a separate admin request.
    const aiResult = null;
    const aiStatus = status === 'active' ? 'not_requested' : (assessments.detail(hazardId).ai_status);

    const contacts = db.prepare(`
        SELECT * FROM emergency_contacts
        WHERE jurisdiction = 'Citywide' OR jurisdiction = ?
        ORDER BY sort_order ASC
    `).all(barangay.name);

    res.status(201).json({
        success: true,
        ref_number,
        hazard_id: hazardId,
        ai_result: aiResult,
        ai_status: aiStatus,
        status,
        barangay: { id: barangay.id, name: barangay.name, inferred: false },
        contacts
    });
}));

router.post('/:ref/action', sameOrigin, (req, res, next) => {
    if (!req.is('application/json')) return res.status(415).json({ success: false, error: 'Send an application/json request.' });
    next();
}, rateLimit('report-action', { windowMs: 60000, max: 30, standardHeaders: true, legacyHeaders: false }), requireReportOwner, (req, res) => {
    const { ref } = req.params;
    const { action } = req.body || {};
    if (!['bfp','barangay','none'].includes(action)) {
        return res.status(400).json({ success: false, error: 'Invalid action.' });
    }
    try {
        db.prepare(`
            UPDATE reports SET selected_action = ?, action_logged_at = datetime('now')
            WHERE ref_number = ? AND NOT EXISTS (SELECT 1 FROM review_demo_hazards WHERE hazard_id = reports.hazard_id)
        `).run(action, ref);
        res.json({ success: true });
    } catch (err) {
        console.error('[POST /reports/:ref/action]', err);
        res.status(500).json({ success: false, error: 'Database error.' });
    }
});

router.get('/:ref', (req, res) => {
    try {
        const report = db.prepare(`SELECT ref_number, hazard_id, reported_level, selected_action, action_logged_at, created_at
            FROM reports WHERE ref_number = ? AND honeypot_triggered = 0
            AND NOT EXISTS (SELECT 1 FROM review_demo_hazards WHERE hazard_id = reports.hazard_id)`).get(req.params.ref);
        if (!report) return res.status(404).json({ success: false, error: 'Report not found.' });
        res.json({ success: true, data: report });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Database error.' });
    }
});

module.exports = router;
