'use strict';

const path    = require('path');
const fs      = require('fs');

const DB_PATH  = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'embeready.db');
const DATA_DIR = path.dirname(DB_PATH);
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

let db;

try {
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(DB_PATH);
    if (!db.pragma) {
        db.pragma = function(pragmaStr) {
            try {
                return db.exec(`PRAGMA ${pragmaStr};`);
            } catch (err) {
            }
        };
    }
} catch (e) {
    try {
        const Database = require('better-sqlite3');
        db = new Database(DB_PATH);
    } catch (err) {
        throw new Error(
            'No SQLite driver available. EmbeReady requires Node >= 22.5.0 (for built-in node:sqlite) or better-sqlite3.'
        );
    }
}

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('synchronous = NORMAL');
db.pragma('busy_timeout = 2500');
db.pragma('cache_size = -8000');   // 8 MB page cache

const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
db.exec(schemaSql);

/* The SQLite write lock spans this synchronous callback. */
db.runTransaction = function runTransaction(fn, { immediate = false } = {}) {
    db.exec(immediate ? 'BEGIN IMMEDIATE' : 'BEGIN');
    try {
        const result = fn();
        db.exec('COMMIT');
        return result;
    } catch (err) {
        try { db.exec('ROLLBACK'); } catch (_) { /* already rolled back */ }
        throw err;
    }
};

console.log(`[DB] Connected → ${DB_PATH}`);

require('./fire-stations').syncFireStations(db);
require('./contact-directory').syncCityHallContact(db);
require('./load-mock-observations')(db);
require('./install-saved-assessments')(db);
// A restarted server cannot resume requests owned by its previous process.
db.prepare("UPDATE assessment_jobs SET state='unavailable',error_code='AI_RETRY_REQUIRED',updated_at=datetime('now') WHERE state IN ('queued','processing')").run();
module.exports = db;
