'use strict';

const { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const rateLimit = require('./rate-limit');
const db = require('./db');

const deriveKey = promisify(scrypt);
const usernamePattern = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const sharedPassword = process.env.ADMIN_PASSWORD;
const adminUsername = (process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase();
const sharedDigest = sharedPassword?.length >= 8 ? digest(sharedPassword) : null;
const sessionLifetime = 8 * 60 * 60 * 1000;
const sessions = new Map();
const hasEnabledAccounts = db.prepare('SELECT 1 FROM reviewer_accounts WHERE enabled = 1 LIMIT 1');
const accountEnabled = db.prepare(`
    SELECT a.enabled, s.username IS NOT NULL AS supervisor FROM reviewer_accounts a
    LEFT JOIN supervisor_accounts s ON s.username = a.username WHERE a.username = ?
`);
const accountByName = db.prepare('SELECT username, password_hash FROM reviewer_accounts WHERE username = ?');

function digest(value) {
    return createHash('sha256').update(value).digest();
}

function sessionKey(token) {
    return sharedDigest ? createHmac('sha256', sharedDigest).update(token).digest('hex') : digest(token).toString('hex');
}

function storeSession(token, reviewer, now) {
    const expiry = now + sessionLifetime;
    if (db.hosted) {
        db.runTransaction(() => {
            db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').run(now);
            db.prepare('DELETE FROM admin_sessions WHERE token_hash IN (SELECT token_hash FROM admin_sessions ORDER BY expires_at DESC OFFSET 999)').run();
            db.prepare('INSERT INTO admin_sessions(token_hash,username,is_owner,expires_at) VALUES(?,?,?,?)')
                .run(sessionKey(token), reviewer.username, Number(reviewer.owner), expiry);
        });
        return;
    }
    for (const [key, session] of sessions) {
        if (session.expiry <= now) sessions.delete(key);
    }
    if (sessions.size >= 1000) sessions.delete(sessions.keys().next().value);
    sessions.set(token, { reviewer, expiry });
}

function getSession(token) {
    if (!db.hosted) return sessions.get(token);
    if (!token) return null;
    const row = db.prepare('SELECT username,is_owner,expires_at FROM admin_sessions WHERE token_hash=?')
        .get(sessionKey(token));
    return row && { reviewer: { username: row.username, owner: Boolean(row.is_owner) }, expiry: row.expires_at };
}

function removeSession(token) {
    if (!token) return;
    if (db.hosted) db.prepare('DELETE FROM admin_sessions WHERE token_hash=?').run(sessionKey(token));
    else sessions.delete(token);
}

function fail(res, status, error) {
    return res.status(status).json({ success: false, error });
}

function cookieOptions(req) {
    return { httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/api/admin' };
}

function usernameOf(value) {
    return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function requireManager(req, res, next) {
    if (!req.reviewer.owner && !req.reviewer.supervisor) return fail(res, 403, 'A supervisor account is required to manage reviewers.');
    next();
}

function installAdminAuth(router) {
    router.use((req, res, next) => {
        res.set('Cache-Control', 'no-store');
        if (!sharedDigest && !hasEnabledAccounts.get()) {
            return fail(res, 503, 'Set ADMIN_PASSWORD to at least 8 characters to enable report review.');
        }
        // Cross-origin forms cannot send JSON, and this server grants no CORS access.
        if (['POST', 'PUT', 'DELETE'].includes(req.method) && !req.is('application/json')) {
            return fail(res, 415, 'Send an application/json request.');
        }
        next();
    });

    router.post('/login', rateLimit('admin-login', {
        windowMs: 15 * 60 * 1000,
        max: 10,
        standardHeaders: true,
        legacyHeaders: false,
        skipSuccessfulRequests: true,
        message: { success: false, error: 'Too many sign-in attempts. Try again in 15 minutes.' }
    }), async (req, res, next) => {
        try {
            const { username: rawName = '', password } = req.body ?? {};
            const username = usernameOf(rawName);
            if (typeof rawName !== 'string' || typeof password !== 'string' || password.length > 1024) {
                return fail(res, 401, 'Incorrect username or password.');
            }
            let reviewer;
            if (username === adminUsername) {
                if (sharedDigest && timingSafeEqual(digest(password), sharedDigest)) {
                    reviewer = { username: adminUsername, owner: true, supervisor: true };
                }
            } else if (!username) {
                if (sharedDigest && timingSafeEqual(digest(password), sharedDigest)) {
                    reviewer = { username: 'Shared admin', owner: true, supervisor: true };
                }
            } else {
                const account = usernamePattern.test(username) && accountByName.get(username);
                const [salt, stored] = account ? account.password_hash.split(':') : ['0'.repeat(32), '0'.repeat(64)];
                const key = await deriveKey(password, salt, 32);
                const access = account && accountEnabled.get(username);
                if (timingSafeEqual(key, Buffer.from(stored, 'hex')) && access?.enabled) {
                    reviewer = { username: account.username, owner: false, supervisor: Boolean(access.supervisor) };
                }
            }
            if (!reviewer) return fail(res, 401, 'Incorrect username or password.');

            const now = Date.now();
            const token = randomBytes(32).toString('hex');
            storeSession(token, reviewer, now);
            res.cookie('embeready_admin', token, { ...cookieOptions(req), maxAge: sessionLifetime });
            res.json({ success: true, reviewer });
        } catch (err) {
            next(err);
        }
    });

    router.use((req, res, next) => {
        const token = /(?:^|;\s*)embeready_admin=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
        const session = getSession(token);
        const access = session && !session.reviewer.owner ? accountEnabled.get(session.reviewer.username) : null;
        if (!session || session.expiry <= Date.now() || (!session.reviewer.owner && !access?.enabled)) {
            removeSession(token);
            return fail(res, 401, 'Sign in to review reports.');
        }
        req.adminToken = token;
        req.reviewer = { ...session.reviewer, supervisor: session.reviewer.owner || Boolean(access?.supervisor) };
        next();
    });

    router.post('/logout', (req, res) => {
        removeSession(req.adminToken);
        res.clearCookie('embeready_admin', cookieOptions(req));
        res.json({ success: true });
    });

    router.get('/reviewers', requireManager, (req, res) => {
        const data = db.prepare(`
            SELECT a.username, a.enabled, CASE WHEN s.username IS NOT NULL THEN 'supervisor' ELSE 'reviewer' END AS role
            FROM reviewer_accounts a LEFT JOIN supervisor_accounts s ON s.username = a.username ORDER BY a.username
        `).all();
        res.json({ success: true, data });
    });

    router.post('/reviewers', requireManager, async (req, res, next) => {
        try {
            const username = usernameOf(req.body?.username);
            const password = req.body?.password;
            const role = req.body?.role ?? 'reviewer';
            if (!['reviewer', 'supervisor'].includes(role)) return fail(res, 400, 'Choose a valid account role.');
            if (role === 'supervisor' && !req.reviewer.owner) return fail(res, 403, 'Only the shared admin can grant supervisor access.');
            if (!usernamePattern.test(username) || typeof password !== 'string' || password.length < 8 || password.length > 1024) {
                return fail(res, 400, 'Use a 3–32 character username with letters, digits, dots, underscores, or hyphens, and a password of at least 8 characters.');
            }
            const salt = randomBytes(16).toString('hex');
            const key = await deriveKey(password, salt, 32);
            const inserted = db.runTransaction(() => {
                const result = db.prepare(`
                    INSERT INTO reviewer_accounts (username, password_hash) VALUES (?, ?)
                    ON CONFLICT (username) DO NOTHING
                `).run(username, salt + ':' + key.toString('hex'));
                if (result.changes && role === 'supervisor') {
                    db.prepare('INSERT INTO supervisor_accounts (username) VALUES (?)').run(username);
                }
                return result;
            }, { immediate: true });
            if (!inserted.changes) return fail(res, 409, 'That username is already in use.');
            res.status(201).json({ success: true });
        } catch (err) {
            next(err);
        }
    });

    router.put('/reviewers/:username', requireManager, (req, res) => {
        const { enabled, role } = req.body ?? {};
        if ((enabled === undefined && role === undefined) ||
            (enabled !== undefined && typeof enabled !== 'boolean') ||
            (role !== undefined && !['reviewer', 'supervisor'].includes(role))) {
            return fail(res, 400, 'Choose a valid account role or access setting.');
        }
        const username = usernameOf(req.params.username);
        const result = db.runTransaction(() => {
            const account = accountEnabled.get(username);
            if (!account) return [404, 'Reviewer not found.'];
            if (!req.reviewer.owner && (account.supervisor || role !== undefined)) {
                return [403, 'Only the shared admin can manage supervisor access.'];
            }
            if (enabled !== undefined) {
                db.prepare('UPDATE reviewer_accounts SET enabled = ? WHERE username = ?').run(Number(enabled), username);
            }
            if (role === 'supervisor') db.prepare('INSERT OR IGNORE INTO supervisor_accounts (username) VALUES (?)').run(username);
            if (role === 'reviewer') db.prepare('DELETE FROM supervisor_accounts WHERE username = ?').run(username);
            return null;
        }, { immediate: true });
        if (result) return fail(res, ...result);
        if (enabled === false) {
            if (db.hosted) db.prepare('DELETE FROM admin_sessions WHERE username=? AND is_owner=0').run(username);
            else for (const [token, session] of sessions) {
                if (session.reviewer.username === username) sessions.delete(token);
            }
        }
        res.json({ success: true });
    });
}

module.exports = { installAdminAuth, fail };
