'use strict';

const cityHall = require('./contacts.json').find(contact => contact.jurisdiction === 'Citywide' && contact.facility_name === 'Batangas City Hall');

function syncCityHallContact(db) {
    db.exec('SAVEPOINT sync_city_hall_contact');
    try {
        const existing = db.prepare('SELECT id FROM emergency_contacts WHERE jurisdiction=? AND facility_name=?').get(cityHall.jurisdiction, cityHall.facility_name);
        if (existing) {
            db.prepare('UPDATE emergency_contacts SET agency_type=?,phone_display=?,phone_dialable=?,is_placeholder=0,sort_order=? WHERE jurisdiction=? AND facility_name=?')
                .run(cityHall.agency_type,cityHall.phone_display,cityHall.phone_dialable,cityHall.sort_order,cityHall.jurisdiction,cityHall.facility_name);
        } else {
            db.prepare('INSERT INTO emergency_contacts(jurisdiction,agency_type,facility_name,phone_display,phone_dialable,is_placeholder,sort_order) VALUES(?,?,?,?,?,0,?)')
                .run(cityHall.jurisdiction,cityHall.agency_type,cityHall.facility_name,cityHall.phone_display,cityHall.phone_dialable,cityHall.sort_order);
        }
        db.exec('RELEASE sync_city_hall_contact');
    } catch (error) {
        db.exec('ROLLBACK TO sync_city_hall_contact');
        db.exec('RELEASE sync_city_hall_contact');
        throw error;
    }
}

function barangayVerificationContact(db, barangay) {
    if (typeof barangay !== 'string' || !barangay.trim()) return null;
    return db.prepare(`SELECT jurisdiction,agency_type,facility_name,phone_display,phone_dialable,is_placeholder
        FROM emergency_contacts WHERE agency_type='Barangay' AND jurisdiction=?
        ORDER BY is_placeholder ASC,CASE WHEN trim(COALESCE(phone_dialable,''))='' THEN 1 ELSE 0 END,sort_order,id LIMIT 1`).get(barangay) || null;
}

module.exports = { syncCityHallContact, barangayVerificationContact };
