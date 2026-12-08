'use strict';

require('dotenv').config();

const express    = require('express');
const path       = require('path');
const rateLimit  = require('express-rate-limit');

const hazardRoutes  = require('./routes/hazards');
const reportRoutes  = require('./routes/reports');
const contactRoutes = require('./routes/contacts');

require('./db');

const app  = express();
const PORT = parseInt(process.env.PORT || '3000', 10);

if (process.env.TRUST_PROXY) {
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
        "img-src 'self' data: blob: https://tiles.openfreemap.org https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://unpkg.com https://*.basemaps.cartocdn.com https://basemaps.cartocdn.com",
        "connect-src 'self' https://tiles.openfreemap.org https://nominatim.openstreetmap.org https://is-on-water.balbona.me",
        "worker-src 'self'",
        "frame-ancestors 'none'"
    ].join('; '));
    next();
});

app.get('/admin', (req, res) => {
    res.set('X-Robots-Tag', 'noindex');
    res.sendFile(path.join(__dirname, 'views', 'admin.html'));
});

app.get('/report-follow-up', (req, res) => {
    res.set({ 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' });
    res.sendFile(path.join(__dirname, 'views', 'report-follow-up.html'));
});

if (process.env.REPORT_UPLOAD_DIR) {
    const { photoFile } = require('./photo-authenticity');
    app.get('/uploads/user/:name', (req, res) => {
        const file = photoFile('/uploads/user/' + req.params.name);
        if (!file) return res.sendStatus(404);
        res.sendFile(file);
    });
}

app.use(express.static(path.join(__dirname, '..', 'public')));

app.use('/api/hazards',  hazardRoutes);
app.use('/api/reports',  reportRoutes);
app.use('/api/contacts', contactRoutes);
app.use('/api/assessments', require('./routes/assessments'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/report-follow-up', require('./reporter-followups').publicRouter);

app.get('/api/health', (req, res) => {
    res.json({
        status:    'ok',
        app:       'EmbeReady',
        city:      'Batangas City, Batangas, Philippines',
        timestamp: new Date().toISOString()
    });
});

app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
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

const ai = require('./ai');
module.exports = app.listen(PORT, () => {
    const provider = ai.configured() ? 'Qwen (local Ollama)' : 'disabled';
    console.log(`\n┌──────────────────────────────────────────────────────┐`);
    console.log(`│  EmbeReady — Batangas City Fire Hazard & Risk Map    │`);
    console.log(`│  Server running at http://localhost:${PORT}               │`);
    console.log(`│  AI Provider: ${provider.padEnd(37)}│`);
    console.log(`└──────────────────────────────────────────────────────┘\n`);
    if (ai.configured()) console.log(`[AI] Model: ${ai.modelName()}`);
});
