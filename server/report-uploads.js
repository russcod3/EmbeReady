'use strict';

const multer = require('multer');
const sharp = require('sharp');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const limits = require('./security-config');
const cloudPhotos = require('./vercel-photos');
const directory = path.resolve(process.env.REPORT_UPLOAD_DIR || path.join(__dirname, '../public/uploads/user'));
const types = { 'image/jpeg': ['jpeg', '.jpg'], 'image/png': ['png', '.png'], 'image/webp': ['webp', '.webp'] };
let validating = 0;

function uploadParser({ followup = false } = {}) {
    const parser = multer({
        storage: multer.memoryStorage(),
        limits: {
            fileSize: followup ? Math.min(3 * 1024 * 1024, limits.uploadBytes) : limits.uploadBytes,
            files: 1, fields: followup ? 3 : 32, parts: followup ? 5 : 34,
            fieldSize: followup ? 3000 : 16384, fieldNameSize: 64, headerPairs: 50,
            fieldNestingDepth: 0, fieldArrayIndexLimit: 0
        },
        fileFilter(req, file, cb) {
            if (types[file.mimetype]) cb(null, true);
            else cb(Object.assign(new Error('Choose a JPG, PNG, or WebP photo.'), { status: 400 }));
        }
    }).single('photo');
    return (req, res, next) => parser(req, res, error => {
        if (!error) return next();
        return res.status(400).json({ success: false, errors: [
            error instanceof multer.MulterError ? 'Submit one photo within the upload limit and use the expected form fields.' : error.message
        ], error: 'The photo or form could not be accepted.' });
    });
}

async function validateImage(file) {
    if (!file) return;
    const bytes = file.buffer;
    const signature = bytes?.length >= 12 && (
        file.mimetype === 'image/jpeg' && bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ||
        file.mimetype === 'image/png' && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ||
        file.mimetype === 'image/webp' && bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP'
    );
    if (!signature) throw Object.assign(new Error('Choose a valid JPG, PNG, or WebP photo.'), { status: 400 });
    if (validating >= limits.imageConcurrency) {
        throw Object.assign(new Error('Photo validation is busy. Please try again shortly.'), { status: 503 });
    }
    validating++;
    try {
        const image = sharp(file.buffer, { limitInputPixels: limits.imagePixels, failOn: 'warning', sequentialRead: true });
        const metadata = await image.metadata();
        if (metadata.format !== types[file.mimetype]?.[0] || !metadata.width || !metadata.height ||
            metadata.width > limits.imageDimension || metadata.height > limits.imageDimension ||
            metadata.width * metadata.height > limits.imagePixels || (metadata.pages || 1) !== 1) {
            throw new Error('Unsupported image dimensions or format.');
        }
        // Full pixel decoding validates uploads while preserving original evidence.
        await image.timeout({ seconds: 10 }).raw().toBuffer();
    } catch (cause) {
        throw Object.assign(new Error('Choose a complete, valid JPG, PNG, or WebP image within the image dimension limit.'), { status: 400, cause });
    } finally { validating--; }
}

async function saveImage(file) {
    if (!file) return null;
    const filename = `report-${randomBytes(16).toString('hex')}${types[file.mimetype][1]}`;
    if (cloudPhotos.hosted) return cloudPhotos.save(file, filename);
    await fs.mkdir(directory, { recursive: true });
    const destination = path.join(directory, filename);
    try {
        await fs.writeFile(destination, file.buffer, { flag: 'wx', mode: 0o600 });
    } catch (error) {
        // Partial writes are removed; EEXIST identifies a file owned by an earlier write.
        if (error.code !== 'EEXIST') await fs.unlink(destination).catch(() => {});
        throw error;
    }
    return { filename, path: destination, url: `/uploads/user/${filename}` };
}

async function removeImage(file) {
    if (!file) return;
    try {
        if (file.pathname) await cloudPhotos.remove(file.url);
        else await fs.unlink(file.path);
    } catch (error) {
        if (error.code !== 'ENOENT') console.error('[upload cleanup]', error.code || error.name);
    }
}

module.exports = { directory, uploadParser, validateImage, saveImage, removeImage };
