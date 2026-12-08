'use strict';

const { workerData } = require('node:worker_threads');
const { Pool, types } = require('pg');
const { connectionString, port } = workerData;

// The application uses SQLite's number-shaped aggregate and predicate results.
types.setTypeParser(20, value => {
    const number = Number(value);
    if (!Number.isSafeInteger(number)) throw new RangeError('A database integer is too large.');
    return number;
});
types.setTypeParser(16, value => Number(value === 't'));

const pool = new Pool({
    connectionString, max: 1, connectionTimeoutMillis: 7500, idleTimeoutMillis: 15000,
    query_timeout: 8500
});
pool.on('error', error => console.error('[Postgres pool]', error.code || error.name));
const writeLock = 'SELECT pg_advisory_xact_lock(2043846321)';
let transactionClient;

async function execute({ sql, values, transaction }) {
    if (transaction === 'begin') {
        if (transactionClient) throw new Error('A database transaction is already open.');
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            await client.query("SET LOCAL lock_timeout = '5s'");
            await client.query(writeLock);
        } catch (error) {
            client.release(true);
            throw error;
        }
        transactionClient = client;
        return null;
    }
    if (transaction) {
        if (!transactionClient) return null;
        const client = transactionClient;
        transactionClient = null;
        try {
            await client.query(transaction === 'commit' ? 'COMMIT' : 'ROLLBACK');
            client.release();
        } catch (error) {
            client.release(true);
            throw error;
        }
        return null;
    }

    const args = values.map(value => value instanceof Uint8Array ? Buffer.from(value) : value);
    const result = await (transactionClient || pool).query(sql, args);
    return { rows: result.rows, rowCount: result.rowCount };
}

port.on('message', async message => {
    try {
        port.postMessage({ result: await execute(message) });
    } catch (error) {
        // Do not include connection strings, values, or Postgres error details in logs.
        port.postMessage({ error: { message: 'Hosted database query failed.', code: error.code || 'DATABASE_ERROR' } });
    } finally {
        Atomics.store(message.done, 0, 1);
        Atomics.notify(message.done, 0);
    }
});
