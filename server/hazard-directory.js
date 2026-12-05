'use strict';

const db = require('./db');

function hazardDirectory(hazard) {
    const evacuationSite = hazard.evacuation_center_name?.trim() || null;
    const contacts = db.prepare(`
        SELECT * FROM emergency_contacts
        WHERE jurisdiction IN ('Citywide', ?)
        ORDER BY sort_order ASC
    `).all(hazard.barangay_name);
    return { evacuationSite, contacts };
}

function assessmentDirectory(hazard) {
    const { evacuationSite, contacts } = hazardDirectory(hazard);
    return {
        listed_evacuation_site: evacuationSite,
        shelter_availability: 'unknown',
        safe_route: 'unknown',
        contacts_listed: contacts.some(contact => !contact.is_placeholder && contact.phone_dialable?.trim())
    };
}

module.exports = { hazardDirectory, assessmentDirectory };
