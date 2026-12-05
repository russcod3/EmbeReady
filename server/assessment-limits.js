'use strict';

const db = require('./db');
const config = require('./security-config');
const day = () => new Date().toISOString().slice(0, 10);

function dailyUsed() {
    return db.prepare('SELECT requests FROM ai_daily_usage WHERE day = ?').get(day())?.requests || 0;
}

function blocked(id, { retry = false, manualRetry = false } = {}) {
    const attempts = db.prepare('SELECT COUNT(*) AS n, MAX(attempted_at) AS latest FROM assessment_attempts WHERE hazard_id = ?').get(id);
    if (attempts.n >= config.attemptsPerReport) {
        const extraAttempt = manualRetry && attempts.n === config.attemptsPerReport && config.extraAttemptReportRef &&
            db.prepare('SELECT 1 FROM hazards WHERE id = ? AND ref_code = ?').get(id, config.extraAttemptReportRef);
        if (!extraAttempt) return { code: 'AI_ATTEMPT_LIMIT', retryAfter: 0 };
    }
    const wait = attempts.latest == null ? 0 : Math.ceil((attempts.latest + config.retryCooldown * 1000 - Date.now()) / 1000);
    if (retry && wait > 0) return { code: 'AI_RETRY_COOLDOWN', retryAfter: wait };
    if (dailyUsed() >= config.dailyRequests) {
        return { code: 'AI_DAILY_LIMIT', retryAfter: Math.ceil((Date.parse(day() + 'T00:00:00Z') + 86400000 - Date.now()) / 1000) };
    }
    return null;
}

function reserveAttempt(id, options) {
    db.runTransaction(() => {
        const reason = blocked(id, options);
        if (reason) throw Object.assign(new Error(reason.code), reason);
        db.prepare('INSERT INTO assessment_attempts (hazard_id, attempted_at) VALUES (?, ?)').run(id, Date.now());
    }, { immediate: true });
}

function reserveProviderRequest() {
    // An atomic conditional increment also covers concurrent workers and server restarts.
    const reserved = db.prepare(`
        INSERT INTO ai_daily_usage (day, requests) VALUES (?, 1)
        ON CONFLICT(day) DO UPDATE SET requests = ai_daily_usage.requests + 1
        WHERE ai_daily_usage.requests < ? RETURNING requests
    `).get(day(), config.dailyRequests);
    if (!reserved) throw Object.assign(new Error('The daily Qwen request limit has been reached.'), { code: 'AI_DAILY_LIMIT' });
}

module.exports = { blocked, reserveAttempt, reserveProviderRequest };
