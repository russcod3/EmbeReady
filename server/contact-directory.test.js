'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { syncCityHallContact, barangayVerificationContact } = require('./contact-directory');

function database(t) {
    const db = new DatabaseSync(':memory:');
    db.exec(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8'));
    t.after(() => db.close());
    return db;
}

test('City Hall installs the supplied hotline once and updates its old entry without changing other contacts', t => {
    const db = database(t);
    const insert = db.prepare('INSERT INTO emergency_contacts(jurisdiction,agency_type,facility_name,phone_display,phone_dialable,is_placeholder) VALUES(?,?,?,?,?,?)');
    insert.run('Citywide','Municipality','Separate city response office','0431111111','0431111111',0);
    const other = db.prepare("SELECT * FROM emergency_contacts WHERE facility_name='Separate city response office'").get();
    syncCityHallContact(db);
    const city = db.prepare("SELECT * FROM emergency_contacts WHERE facility_name='Batangas City Hall'").get();
    assert.equal(city.phone_display,'(043) 723 1511');
    assert.equal(city.phone_dialable,'+63437231511');
    assert.equal(city.agency_type,'Municipality');
    assert.equal(city.jurisdiction,'Citywide');
    assert.equal(city.is_placeholder,0);
    syncCityHallContact(db);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM emergency_contacts WHERE facility_name='Batangas City Hall'").get().n,1);
    db.prepare("UPDATE emergency_contacts SET phone_display='Old number',phone_dialable=NULL,is_placeholder=1 WHERE id=?").run(city.id);
    syncCityHallContact(db);
    assert.deepEqual(db.prepare('SELECT * FROM emergency_contacts WHERE id=?').get(city.id),city);
    assert.deepEqual(db.prepare('SELECT * FROM emergency_contacts WHERE id=?').get(other.id),other);
});

test('verification selects the report barangay operational hotline and never substitutes City Hall or another barangay', t => {
    const db = database(t);
    syncCityHallContact(db);
    const insert = db.prepare('INSERT INTO emergency_contacts(jurisdiction,agency_type,facility_name,phone_display,phone_dialable,is_placeholder) VALUES(?,?,?,?,?,?)');
    insert.run('Alangilan','Barangay','Sample desk','(043) 999 0000',null,1);
    insert.run('Alangilan','Barangay','Local barangay desk','(043) 123 4567','0431234567',0);
    insert.run('Wawa','Barangay','Different barangay','0435555555','0435555555',0);
    const contact = barangayVerificationContact(db,'Alangilan');
    assert.equal(contact.facility_name,'Local barangay desk');
    assert.equal(contact.jurisdiction,'Alangilan');
    assert.equal(contact.is_placeholder,0);
    assert.equal(barangayVerificationContact(db,'Unknown barangay'),null);
    assert.equal(barangayVerificationContact(db,null),null);
});
