'use strict';

const express = require('express');
const db      = require('../db');
const router  = express.Router();
const assessments = require('../assessment-service');
const { publicHazard } = require('../report-workflow');
const { precautionsFor } = require('../precautions');
const { hazardDirectory } = require('../hazard-directory');

router.get('/', (req, res) => {
    const { status, risk_level, category, barangay_id, is_demo, active_only } = req.query;
    const riskLevelSql = "CASE WHEN h.status='active' OR h.active_started_at IS NOT NULL THEN NULL ELSE COALESCE(json_extract(ar.result_json,'$.assessment.assessed_level'),rp.reported_level) END";

    let sql = `
        SELECT
            h.id, h.barangay_id, h.ref_code, h.title, h.category,
            ${riskLevelSql} AS risk_level,
            rp.reported_level,h.status,h.lat,h.lng,h.address,h.description,
            CASE WHEN h.is_demo=1 AND (h.status='active' OR h.active_started_at IS NOT NULL) THEN NULL ELSE h.photo_url END AS photo_url,h.is_demo,
            h.active_started_at,h.created_at,h.updated_at,b.name AS barangay_name,b.classification AS barangay_classification,
            json_extract(ar.result_json,'$.assessment.overall_score') AS overall_score,
            json_extract(ar.result_json,'$.assessment.assessed_level') AS assessed_level,
            CASE WHEN h.status='active' OR h.active_started_at IS NOT NULL THEN 'not_requested' ELSE COALESCE(j.state,'not_started') END AS ai_status,
            CASE WHEN h.is_demo = 0 AND rp.id IS NOT NULL
                THEN CASE WHEN rv.decision = 'validated' THEN 'verified' ELSE 'unverified' END
            END AS verification_status
        FROM hazards h
        JOIN barangays b ON h.barangay_id=b.id
        LEFT JOIN reports rp ON rp.id=(SELECT MAX(id) FROM reports WHERE hazard_id=h.id)
        LEFT JOIN report_reviews rv ON rv.report_id = rp.id
        LEFT JOIN assessment_jobs j ON j.hazard_id=h.id AND h.status<>'active' AND h.active_started_at IS NULL
        LEFT JOIN assessment_runs ar ON ar.id=j.run_id AND j.state='completed'
        WHERE ${publicHazard}
    `;
    const params = [];

    if (active_only === '1' || active_only === 'true') {
        sql += ' AND h.status = ?';
        params.push('active');
    } else if (status) {
        sql += ' AND h.status = ?';
        params.push(status);
    }
    if (risk_level) { sql += ` AND (${riskLevelSql}) = ?`;  params.push(risk_level); }
    if (category)   { sql += ' AND h.category = ?';    params.push(category);   }
    if (barangay_id) {
        const barangay = Number(barangay_id);
        if (!Number.isInteger(barangay) || barangay <= 0 || (db.hosted && barangay > 2147483647)) {
            return res.json({ success: true, count: 0, data: [] });
        }
        sql += ' AND h.barangay_id = ?';
        params.push(barangay);
    }
    if (is_demo !== undefined) {
        sql += ' AND h.is_demo = ?';
        params.push(is_demo === '1' || is_demo === 'true' ? 1 : 0);
    }

    sql += ` ORDER BY
        CASE h.status WHEN 'active' THEN 0 WHEN 'potential' THEN 1 WHEN 'contained' THEN 2 WHEN 'resolved' THEN 3 ELSE 4 END,
        CASE (${riskLevelSql}) WHEN 'heavy' THEN 0 WHEN 'moderate' THEN 1 WHEN 'low' THEN 2 ELSE 3 END,
        h.updated_at DESC`;

    try {
        const rows = db.prepare(sql).all(...params);
        res.json({ success: true, count: rows.length, data: rows });
    } catch (err) {
        console.error('[GET /api/hazards]', err);
        res.status(500).json({ success: false, error: 'Database error' });
    }
});

router.get('/:id', (req, res) => {
    res.set('Cache-Control','no-store');
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0 || (db.hosted && id > 2147483647)) {
        return res.status(404).json({ success: false, error: 'Not found' });
    }
    try {
        const hazard = db.prepare(`
            SELECT h.*, b.name AS barangay_name, b.classification AS barangay_classification,
                   b.center_lat AS barangay_lat, b.center_lng AS barangay_lng,
                   b.evacuation_center_name
            FROM hazards h
            JOIN barangays b ON h.barangay_id = b.id
            WHERE h.id = ? AND ${publicHazard}
        `).get(id);

        if (!hazard) return res.status(404).json({ success: false, error: 'Not found' });

        const {assessment,plan,ai_status,ai_error}=assessments.detail(Number(id));
        const latestReport = db.prepare(`
            SELECT r.reported_level, v.decision FROM reports r
            LEFT JOIN report_reviews v ON v.report_id = r.id
            WHERE r.hazard_id = ? ORDER BY r.id DESC LIMIT 1
        `).get(id);
        hazard.reported_level = latestReport?.reported_level || null;
        hazard.verification_status = !hazard.is_demo && latestReport
            ? (latestReport.decision === 'validated' ? 'verified' : 'unverified') : null;
        const wasLive = hazard.status === 'active' || Boolean(hazard.active_started_at);
        if (hazard.is_demo && wasLive) hazard.photo_url = null;
        hazard.risk_level=wasLive?null:assessment?.assessed_level||hazard.reported_level||null;
        hazard.ai_status=ai_status;
        hazard.ai_error=ai_error;

        const history = db.prepare(`
            SELECT * FROM fire_history
            WHERE (hazard_id = ? OR barangay_id = (
                SELECT barangay_id FROM hazards WHERE id = ?
            )) AND (is_demo=0 OR ?=1)
            ORDER BY incident_year DESC
            LIMIT 5
        `).all(id, id, hazard.is_demo);

        const { evacuationSite, contacts } = hazardDirectory(hazard);
        hazard.evacuation_center_name = evacuationSite;

        if (assessment?.factors_json) {
            try { assessment.factors = JSON.parse(assessment.factors_json); } catch { assessment.factors = {}; }
        }
        if (plan?.source === 'ollama') {
            // The directory is displayed separately from model-generated uncertainty.
            if (Array.isArray(assessment?.missing_information)) {
                assessment.missing_information = assessment.missing_information.filter(item =>
                    !/\b(?:evacuation (?:site|cent(?:er|re)|details?)|shelter (?:site|availability)|contacts?|phone numbers?)\b/i.test(item)
                );
            }
            plan.local_context_notes = 'The assessment uses reported observations. A photo may show only part of the scene.';
        }
        if (plan) {
            for (const field of ['before_steps_json','during_steps_json','after_steps_json','evacuation_tips_json','prohibited_actions_json']) {
                try { plan[field.replace('_json','')] = JSON.parse(plan[field]); } catch { plan[field.replace('_json','')] = []; }
            }
        }

        const assessment_request=assessments.individualStatus(Number(id));
        res.json({ success: true, data: { hazard, assessment, assessment_request, plan: precautionsFor(hazard,plan), history, contacts } });
    } catch (err) {
        console.error(`[GET /api/hazards/${id}]`, err);
        res.status(500).json({ success: false, error: 'Database error' });
    }
});

router.get('/meta/barangays', (req, res) => {
    try {
        const rows = db.prepare('SELECT * FROM barangays ORDER BY name ASC').all();
        res.json({ success: true, data: rows });
    } catch (err) {
        console.error('[GET /api/barangays]', err);
        res.status(500).json({ success: false, error: 'Database error' });
    }
});

// Google Maps place-listing coordinates reviewed on 2026-12-03.
const BATANGAS_LANDMARKS = require('../../public/data/map-locations.json');

function escapeLike(str) {
    return str.replace(/[%_\\]/g, '\\$&');
}

router.get('/meta/geocode', (req, res) => {
    const q = (req.query.q || '').trim().toLowerCase();
    if (!q) return res.json({ success: true, data: [] });
    const qEsc = escapeLike(q);

    try {
        const barangays = db.prepare(`
            SELECT name, center_lat AS lat, center_lng AS lng, 'Barangay' AS type
            FROM barangays
            WHERE lower(name) LIKE ? ESCAPE '\\'
            ORDER BY
                CASE WHEN lower(name) = ? THEN 1
                     WHEN lower(name) LIKE ? ESCAPE '\\' THEN 2
                     ELSE 3 END,
                name ASC
            LIMIT 5
        `).all(`%${qEsc}%`, q, `${qEsc}%`);

        const matchedLandmarks = BATANGAS_LANDMARKS.filter(lm =>
            [lm.name,lm.barangay_name,...(lm.aliases||[])].some(value=>value.toLowerCase().includes(q))
        ).slice(0, 3);

        // Evacuation sites lack verified facility coordinates; barangay centres cannot identify individual shelters.
        const evacCenters = [];

        const isHazardKeyword = ['fire', 'sunog', 'wiring', 'lpg', 'grass', 'burning', 'outlets', 'chemical'].some(k => q.includes(k));
        let hazards = [];
        if (isHazardKeyword) {
            hazards = db.prepare(`
                SELECT h.title AS name, h.lat, h.lng, 'Hazard' AS type, b.name AS barangay_name
                FROM hazards h JOIN barangays b ON h.barangay_id = b.id
                WHERE ${publicHazard} AND lower(h.title) LIKE ? ESCAPE '\\'
                LIMIT 2
            `).all(`%${qEsc}%`);
        }

        res.json({ success: true, data: [...barangays, ...matchedLandmarks, ...evacCenters, ...hazards] });
    } catch (err) {
        console.error('[GET /api/geocode]', err);
        res.status(500).json({ success: false, error: 'Database error' });
    }
});

module.exports = router;
