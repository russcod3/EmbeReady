'use strict';

require('dotenv').config();

if (process.env.VERCEL === '1') process.env.EMBEREADY_STORAGE = 'vercel';

const express    = require('express');
const path       = require('path');

const hazardRoutes  = require('./server/routes/hazards');
const reportRoutes  = require('./server/routes/reports');
const contactRoutes = require('./server/routes/contacts');

const db = require('./server/db');
const cloudPhotos = require('./server/vercel-photos');

const app  = express();

if (process.env.TRUST_PROXY || process.env.VERCEL === '1') {
    app.set('trust proxy', parseInt(process.env.TRUST_PROXY, 10) || 1);
}

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Content-Security-Policy', [
        "default-src 'self'",
        "script-src 'self' https://unpkg.com",
        "style-src 'self' 'unsafe-inline' https://unpkg.com https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com",
        "img-src 'self' data: blob: https://tiles.openfreemap.org https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://unpkg.com https://*.basemaps.cartocdn.com https://basemaps.cartocdn.com https://*.private.blob.vercel-storage.com",
        "connect-src 'self' https://tiles.openfreemap.org https://nominatim.openstreetmap.org https://is-on-water.balbona.me https://blob.vercel-storage.com",
        "worker-src 'self'",
        "frame-ancestors 'none'"
    ].join('; '));
    next();
});

app.get('/admin', (req, res) => {
    res.set('X-Robots-Tag', 'noindex');
    res.sendFile(path.join(__dirname, 'server', 'views', 'admin.html'));
});

app.get('/report-follow-up', (req, res) => {
    res.set({ 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' });
    res.sendFile(path.join(__dirname, 'server', 'views', 'report-follow-up.html'));
});

if (db.hosted) {
    app.get('/uploads/user/:name', async (req, res, next) => {
        try {
            const url = '/uploads/user/' + req.params.name;
            const name = cloudPhotos.fileName(url);
            res.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' });
            if (!name || !db.prepare('SELECT 1 FROM hazards WHERE photo_url=?').get(url)) return res.sendStatus(404);
            res.redirect(302, await cloudPhotos.downloadUrl(name));
        } catch (error) { next(error); }
    });
} else if (process.env.REPORT_UPLOAD_DIR) {
    const { photoFile } = require('./server/photo-authenticity');
    app.get('/uploads/user/:name', (req, res) => {
        const file = photoFile('/uploads/user/' + req.params.name);
        if (!file) return res.sendStatus(404);
        res.sendFile(file);
    });
}

app.use(express.static(path.join(__dirname, 'public')));

app.use('/api/hazards',  hazardRoutes);
app.use('/api/reports',  reportRoutes);
app.use('/api/contacts', contactRoutes);
app.use('/api/assessments', require('./server/routes/assessments'));
app.use('/api/admin', require('./server/routes/admin'));
app.use('/api/report-follow-up', require('./server/reporter-followups').publicRouter);

app.get('/api/health', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (db.hosted) {
        try {
            if (!db.prepare('SELECT singleton FROM embeready_import').get()) return res.status(503).json({ status: 'unavailable' });
        } catch {
            return res.status(503).json({ status: 'unavailable' });
        }
    }
    res.json({
        status:    'ok',
        app:       'EmbeReady',
        city:      'Batangas City, Batangas, Philippines',
        timestamp: new Date().toISOString()
    });
});

app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((err, req, res, next) => {
    if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
            success: false,
            error: `File too large. Maximum size is ${process.env.MAX_UPLOAD_MB || 5} MB.`
        });
    }
    if (err.message && err.message.includes('Invalid file type')) {
        return res.status(400).json({ success: false, error: err.message });
    }
    console.error('[Server Error]', err);
    res.status(500).json({ success: false, error: 'Internal server error.' });
});

module.exports = app;
