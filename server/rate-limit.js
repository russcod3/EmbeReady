'use strict';

const { createHash } = require('node:crypto');
const rateLimit = require('express-rate-limit');
const db = require('./db');

module.exports = function createRateLimit(bucket, options) {
    if (!db.hosted) return rateLimit(options);
    const digest = key => createHash('sha256').update(key).digest('hex');
    let nextCleanup = 0;
    const store = {
        async increment(key) {
            const now = Date.now();
            if (now >= nextCleanup) {
                nextCleanup = now + 300000;
                db.prepare(`DELETE FROM request_limits AS limit_row USING (
                    SELECT bucket,client_key FROM request_limits WHERE reset_at<=? ORDER BY reset_at LIMIT 128
                ) AS expired
                WHERE limit_row.bucket=expired.bucket AND limit_row.client_key=expired.client_key
                AND limit_row.reset_at<=?`).run(now, now);
            }
            const row = db.prepare(`
                INSERT INTO request_limits(bucket,client_key,hits,reset_at) VALUES(?,?,1,?)
                ON CONFLICT(bucket,client_key) DO UPDATE SET
                    hits=CASE WHEN request_limits.reset_at<=? THEN 1 ELSE request_limits.hits+1 END,
                    reset_at=CASE WHEN request_limits.reset_at<=? THEN excluded.reset_at ELSE request_limits.reset_at END
                RETURNING hits,reset_at
            `).get(bucket, digest(key), now + options.windowMs, now, now);
            return { totalHits: row.hits, resetTime: new Date(row.reset_at) };
        },
        async decrement(key) {
            db.prepare('UPDATE request_limits SET hits=GREATEST(0,hits-1) WHERE bucket=? AND client_key=?')
                .run(bucket, digest(key));
        },
        async resetKey(key) {
            db.prepare('DELETE FROM request_limits WHERE bucket=? AND client_key=?').run(bucket, digest(key));
        }
    };
    return rateLimit({ ...options, store });
};
