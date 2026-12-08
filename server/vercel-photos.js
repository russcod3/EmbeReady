'use strict';

const { createHash, randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { del, get, issueSignedToken, presignUrl, put } = require('@vercel/blob');
const limits = require('./security-config');

const photoTypes = {
    'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp'
};
const legacyTypes = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const hosted = process.env.EMBEREADY_STORAGE === 'vercel';
const digest = data => createHash('sha256').update(data).digest('hex');

function storeOptions() {
    const namespace = process.env.EMBEREADY_BLOB_PREFIX;
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(namespace || '')) {
        throw new Error('Set a distinct EMBEREADY_BLOB_PREFIX for this environment.');
    }
    return { prefix: 'embeready/' + namespace + '/', access: 'private' };
}

function fileName(url) {
    return typeof url === 'string' && /^\/uploads\/user\/([a-z\d][a-z\d._-]*\.(?:jpe?g|png|webp))$/i.exec(url)?.[1];
}

const photoPath = name => storeOptions().prefix + 'reports/' + name;
const stagedPath = ticket => storeOptions().prefix + 'staged/' + ticket;
const timeout = () => AbortSignal.timeout(12000);

async function read(pathname) {
    const blob = await get(pathname, { access: 'private', abortSignal: timeout() });
    if (!blob || blob.statusCode !== 200 || !blob.stream) return null;
    if (blob.blob.size > limits.uploadBytes) {
        await blob.stream.cancel();
        return null;
    }
    const body = Buffer.from(await new Response(blob.stream).arrayBuffer());
    return body.length <= limits.uploadBytes ? body : null;
}

async function sign(pathname, operation, options = {}) {
    const validUntil = Date.now() + (operation === 'put' ? 5 : 2) * 60000;
    const token = await issueSignedToken({
        pathname, operations: [operation], validUntil, abortSignal: timeout(), ...options
    });
    return (await presignUrl(token, { pathname, operation, access: 'private', validUntil, ...options })).presignedUrl;
}

async function cleanExpired(db) {
    const rows = db.prepare('SELECT ticket FROM staged_report_photos WHERE expires_at <= ? ORDER BY expires_at LIMIT 8').all(Date.now());
    if (!rows.length) return;
    await del(rows.map(({ ticket }) => stagedPath(ticket)), { abortSignal: timeout() });
    for (const { ticket } of rows) {
        db.prepare('DELETE FROM staged_report_photos WHERE ticket=? AND expires_at<=?').run(ticket, Date.now());
    }
}

async function issueUpload(db, mime, size) {
    if (!Object.hasOwn(photoTypes, mime) || !Number.isSafeInteger(size) || size <= 0 || size > limits.uploadBytes) {
        throw Object.assign(new Error('Choose a JPG, PNG, or WebP photo within the upload limit.'), { status: 400 });
    }
    const ticket = randomBytes(32).toString('hex');
    const putUrl = await sign(stagedPath(ticket), 'put', {
        allowedContentTypes: [mime], maximumSizeInBytes: size
    });
    // Keep the row until the upload URL expires, including when a report claims it.
    db.prepare('INSERT INTO staged_report_photos(ticket,mime,expires_at) VALUES(?,?,?)')
        .run(ticket, mime, Date.now() + 6 * 60000);
    try { await cleanExpired(db); } catch (error) { console.warn('[staged photo cleanup]', error.code || error.name); }
    return { ticket, putUrl };
}

async function readUpload(db, ticket) {
    const row = typeof ticket === 'string' && /^[a-f\d]{64}$/.test(ticket) &&
        db.prepare('SELECT mime FROM staged_report_photos WHERE ticket=? AND expires_at>? AND consumed=0').get(ticket, Date.now());
    const buffer = row && await read(stagedPath(ticket));
    if (!buffer) throw Object.assign(new Error('Upload the photo again before submitting this report.'), { status: 400 });
    return { mimetype: row.mime, buffer };
}

function consumeUpload(db, ticket) {
    const claimed = db.prepare('UPDATE staged_report_photos SET consumed=1 WHERE ticket=? AND expires_at>? AND consumed=0')
        .run(ticket, Date.now());
    if (!claimed.changes) throw Object.assign(new Error('Upload the photo again before submitting this report.'), { status: 409 });
}

async function save(file, name) {
    const pathname = photoPath(name);
    await put(pathname, file.buffer, { access: 'private', addRandomSuffix: false, allowOverwrite: false,
        contentType: file.mimetype, abortSignal: timeout() });
    return { filename: name, pathname, url: '/uploads/user/' + name };
}

async function remove(url) {
    const name = fileName(url);
    if (!name) return false;
    await del(photoPath(name), { abortSignal: timeout() });
    return true;
}

async function withReportPhoto(url, callback) {
    const name = fileName(url);
    const bytes = name ? await read(photoPath(name)) : null;
    return callback(bytes, name);
}

async function downloadUrl(name) {
    return sign(photoPath(name), 'get');
}

async function importPhotos(source, directory) {
    const refs = source.prepare("SELECT DISTINCT photo_url FROM hazards WHERE photo_url LIKE '/uploads/user/%'").all();
    if (!refs.length) return;
    if (!directory) throw new Error('Pass the report photos folder from the SQLite backup.');
    const root = await fs.realpath(directory);
    for (const { photo_url } of refs) {
        const name = fileName(photo_url);
        if (!name) throw new Error('The backup contains an unsupported report photo path.');
        const realPath = await fs.realpath(path.join(root, name));
        if (path.dirname(realPath) !== root) throw new Error('A report photo resolves outside the backup folder.');
        const bytes = await fs.readFile(realPath);
        const existing = await read(photoPath(name));
        if (existing) {
            if (digest(existing) !== digest(bytes)) throw new Error('A different photo already exists at a destination path.');
            continue;
        }
        await save({ buffer: bytes, mimetype: legacyTypes[path.extname(name).toLowerCase()] }, name);
    }
}

module.exports = { hosted, fileName, issueUpload, readUpload, consumeUpload, save, remove, downloadUrl, withReportPhoto, importPhotos };
