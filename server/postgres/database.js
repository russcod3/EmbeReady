'use strict';

const path = require('node:path');
const { Worker, MessageChannel, receiveMessageOnPort } = require('node:worker_threads');
const { translate } = require('./sql');

function openPostgres(connectionString = process.env.DATABASE_URL) {
    if (!connectionString) throw new Error('Set DATABASE_URL before enabling Vercel storage.');

    let worker, channel;
    function stop() {
        channel?.port1.close();
        worker?.terminate().catch(() => {});
        worker = channel = null;
    }
    function query(sql, values = [], transaction = null) {
        if (!worker) {
            channel = new MessageChannel();
            worker = new Worker(path.join(__dirname, 'worker.js'), {
                workerData: { connectionString, port: channel.port2 },
                transferList: [channel.port2]
            });
            const currentWorker = worker;
            worker.on('error', error => {
                console.error('[Postgres worker]', error.code || error.name);
                if (worker === currentWorker) stop();
            });
            worker.unref();
            channel.port1.unref();
        }
        const done = new Int32Array(new SharedArrayBuffer(4));
        channel.port1.postMessage({ sql, values, transaction, done });
        if (Atomics.wait(done, 0, 0, 18000) === 'timed-out') {
            stop();
            throw Object.assign(new Error('The database did not respond in time.'), { code: 'DATABASE_TIMEOUT' });
        }
        const reply = receiveMessageOnPort(channel.port1)?.message;
        if (!reply) {
            stop();
            throw new Error('No result from the database worker.');
        }
        if (reply.error) throw Object.assign(new Error(reply.error.message), { code: reply.error.code });
        return reply.result;
    }

    return {
        hosted: true,
        prepare(sql) {
            const statement = translate(sql);
            return {
                all: (...values) => query(statement, values).rows,
                get: (...values) => query(statement, values).rows[0],
                run: (...values) => {
                    const { rows, rowCount } = query(translate(sql, true), values);
                    return { changes: rowCount, lastInsertRowid: rows[0]?.id };
                }
            };
        },
        runTransaction(fn) {
            query(null, [], 'begin');
            try {
                const result = fn();
                query(null, [], 'commit');
                return result;
            } catch (error) {
                if (worker) {
                    try { query(null, [], 'rollback'); } catch { stop(); }
                }
                throw error;
            }
        },
        // Local operator scripts use the raw SQLite connection. Hosted initialization is separate.
        close: stop
    };
}

module.exports = { openPostgres };
