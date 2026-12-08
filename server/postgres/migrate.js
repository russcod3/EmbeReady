'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { Pool } = require('pg');
const { compatibilityFunctions, schemaFromSqlite, identityTables } = require('./sql');

const sqliteSchema = fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8');
const legacySchema = `
ALTER TABLE barangays ADD COLUMN IF NOT EXISTS psgc TEXT;
CREATE TABLE IF NOT EXISTS llm_cache (
    input_hash TEXT PRIMARY KEY,
    result_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (embeready_datetime('now'))
);
`;
const postgresSchema = schemaFromSqlite(sqliteSchema) + legacySchema;
const tables = [...sqliteSchema.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map(match => match[1]).concat('llm_cache');

const hostedSchema = `
CREATE TABLE IF NOT EXISTS embeready_import (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    source_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_sessions (
    token_hash TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    is_owner INTEGER NOT NULL,
    expires_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_expiry ON admin_sessions(expires_at);
CREATE TABLE IF NOT EXISTS request_limits (
    bucket TEXT NOT NULL,
    client_key TEXT NOT NULL,
    hits INTEGER NOT NULL,
    reset_at BIGINT NOT NULL,
    PRIMARY KEY (bucket, client_key)
);
CREATE INDEX IF NOT EXISTS idx_request_limits_expiry ON request_limits(reset_at);
CREATE TABLE IF NOT EXISTS staged_report_photos (
    ticket TEXT PRIMARY KEY,
    mime TEXT NOT NULL,
    expires_at BIGINT NOT NULL,
    consumed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_staged_report_photos_expiry ON staged_report_photos(expires_at);
`;

const ident = name => '"' + name.replaceAll('"', '""') + '"';

function openSnapshot(filename) {
    if (!filename || !fs.statSync(filename).isFile()) throw new Error('Pass a verified SQLite backup file.');
    if (fs.existsSync(filename + '-wal') && fs.statSync(filename + '-wal').size) {
        throw new Error('Use a standalone SQLite backup with no pending WAL.');
    }
    const source = new DatabaseSync(filename, { readOnly: true });
    try {
        if (source.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
            source.prepare('PRAGMA foreign_key_check').all().length) throw new Error('SQLite backup integrity check failed.');
        const actual = source.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
        if (actual.some(({ name }) => !tables.includes(name))) throw new Error('The backup contains an unrecognized table.');
        return source;
    } catch (error) {
        source.close();
        throw error;
    }
}

async function migrateSnapshot(client, filename, beforeImport = async () => {}) {
    const source = openSnapshot(filename);
    const hash = createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
    let began = false;
    try {
        await client.query('BEGIN');
        began = true;
        if ((await client.query('SHOW server_encoding')).rows[0].server_encoding !== 'UTF8') {
            throw new Error('The target database must use UTF-8 encoding.');
        }
        await client.query('SELECT pg_advisory_xact_lock(2043846321)');
        await client.query(hostedSchema);
        const previous = (await client.query('SELECT source_hash FROM embeready_import WHERE singleton=1')).rows[0];
        if (previous) {
            if (previous.source_hash !== hash) throw new Error('The target already has a different EmbeReady import.');
            await client.query('COMMIT');
            return { alreadyImported: true };
        }
        await client.query(compatibilityFunctions);
        await client.query(postgresSchema);
        // Validate the entire destination before writing any application rows or photos.
        for (const table of tables) {
            if ((await client.query('SELECT 1 FROM ' + ident(table) + ' LIMIT 1')).rowCount) {
                throw new Error('The target already contains EmbeReady records in ' + table + '.');
            }
        }
        await beforeImport(source);
        const counts = {};
        for (const table of tables) {
            const columns = source.prepare('PRAGMA table_info(' + ident(table) + ')').all().map(row => row.name);
            if (!columns.length && table === 'llm_cache') continue;
            if (!columns.length) throw new Error('The backup is missing application table ' + table + '.');
            const list = columns.map(ident).join(', ');
            const parameters = columns.map((_, i) => '$' + (i + 1)).join(', ');
            const statement = 'INSERT INTO ' + ident(table) + ' (' + list + ') VALUES (' + parameters + ')';
            let count = 0;
            for (const row of source.prepare('SELECT ' + list + ' FROM ' + ident(table)).iterate()) {
                await client.query(statement, columns.map(column =>
                    row[column] instanceof Uint8Array ? Buffer.from(row[column]) : row[column]));
                count++;
            }
            if (Number((await client.query('SELECT count(*) AS count FROM ' + ident(table))).rows[0].count) !== count) {
                throw new Error('Imported row count did not match for ' + table + '.');
            }
            counts[table] = count;
            if (identityTables.has(table)) {
                const seq = source.prepare('SELECT seq FROM sqlite_sequence WHERE name=?').get(table)?.seq || 0;
                const max = source.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM ' + ident(table)).get().id;
                await client.query('SELECT setval(pg_get_serial_sequence($1, $2), $3, $4)',
                    [table, 'id', Math.max(1, seq, max), Math.max(seq, max) > 0]);
            }
        }
        await client.query('INSERT INTO embeready_import(singleton,source_hash) VALUES(1,$1)', [hash]);
        await client.query('COMMIT');
        return counts;
    } catch (error) {
        if (began) await client.query('ROLLBACK').catch(() => {});
        throw error;
    } finally {
        source.close();
    }
}

async function main() {
    const [backup, photos] = process.argv.slice(2);
    const connectionString = process.env.EMBEREADY_IMPORT_DATABASE_URL;
    if (!connectionString) throw new Error('Set EMBEREADY_IMPORT_DATABASE_URL to the intended target Postgres database.');
    const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 10000 });
    try {
        const client = await pool.connect();
        try {
            const { importPhotos } = require('../vercel-photos');
            const result = await migrateSnapshot(client, backup, source => importPhotos(source, photos));
            console.log('EmbeReady import:', result);
        } finally { client.release(); }
    } finally { await pool.end(); }
}

if (require.main === module) main().catch(error => {
    console.error(error.code ? 'Import failed (' + error.code + ').' : error.message);
    process.exitCode = 1;
});

module.exports = { migrateSnapshot };
