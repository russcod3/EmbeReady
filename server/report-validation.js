'use strict';
const FACTOR_CHOICES = require('./report-factor-options.json');
const CATEGORIES = new Set(['faulty_wiring','lpg_storage','dry_grass','overloaded_outlets','blocked_exit','illegal_burning','informal_settlement','flammable_storage','other']);

function isWithinBatangas(lat, lng) {
    return Number.isFinite(lat) && Number.isFinite(lng) &&
        lat >= 13.60 && lat <= 13.85 && lng >= 120.93 && lng <= 121.14;
}

function validateReport(body) {
    const live = body.report_type === 'live_fire' || body.category === 'live_fire' || body.status === 'active';
    const lat = body.lat === '' || body.lat == null ? NaN : Number(body.lat);
    const lng = body.lng === '' || body.lng == null ? NaN : Number(body.lng);
    const errors = [];
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) errors.push('Pin the location on the map.');
    else if (!isWithinBatangas(lat, lng)) errors.push('The pin must be within Batangas City.');
    if (!live && !CATEGORIES.has(body.category)) errors.push('Select a fire hazard category.');
    const title = live ? 'Live fire reported' : String(body.title || '').trim();
    if (!live && (title.length < 5 || title.length > 180)) errors.push('Use a hazard title between 5 and 180 characters.');
    if (body.status && !['active','potential'].includes(body.status)) errors.push('Invalid report status.');
    const reportedLevel = body.reported_level || body.risk_level;
    if (!live && !['low','moderate','heavy'].includes(reportedLevel)) errors.push('Choose the reported risk level.');
    const observations = {};
    if (!live) {
        for (const [key, {label, options}] of Object.entries(FACTOR_CHOICES)) {
            const value = body['observation_' + key];
            if (value === 'other' && key !== 'proximity_to_people') {
                const custom = body['observation_' + key + '_custom'];
                const text = typeof custom === 'string' ? custom.trim() : '';
                if (!text || text.length > 300) {
                    errors.push('Describe your observation for ' + label + ' in 1–300 characters.');
                } else {
                    observations[key] = { choice: 'other', text };
                }
            } else if (typeof value !== 'string' || !Object.hasOwn(options, value)) {
                errors.push('Choose an observation for ' + label + '.');
            } else {
                observations[key] = options[value];
            }
        }
    }
    const description = live ? '' : String(body.description || '').trim();
    if (description.length > 5000) errors.push('Keep the description under 5,000 characters.');
    const barangayId = Number(body.barangay_id);
    if (!['string','number'].includes(typeof body.barangay_id) || !Number.isSafeInteger(barangayId) || barangayId < 1) errors.push('Select a barangay from the list.');
    return { errors, report: { title, category:live ? 'other' : body.category, status:live ? 'active' : 'potential', risk_level:live ? 'heavy' : reportedLevel, observations, description, lat, lng, address:String(body.address || '').trim().slice(0,500), barangay_id:barangayId } };
}

// Only a proximity suggestion: barangay centres are not jurisdiction boundaries.
function nearestBarangay(barangays,lat,lng) {
    const distance = b => (Number(b.center_lat)-lat)**2 + ((Number(b.center_lng)-lng)*Math.cos(lat*Math.PI/180))**2;
    return barangays.reduce((nearest,b)=>!nearest || distance(b)<distance(nearest) ? b : nearest,null);
}
module.exports={isWithinBatangas,validateReport,nearestBarangay};
