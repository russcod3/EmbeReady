'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let Database;
try { Database = require('node:sqlite').DatabaseSync; }
catch { Database = require('better-sqlite3'); }
const { syncFireStations, listFireStations } = require('./fire-stations');
const { loadFrontend } = require('../test/frontend-helpers');

function database(t) {
    const db = new Database(':memory:');
    db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
    t.after(() => db.close());
    return db;
}

test('station sync preserves coordinates and installs the reviewed PDF contacts idempotently', t => {
    const db = database(t);
    db.prepare(`INSERT INTO emergency_contacts
        (jurisdiction, agency_type, facility_name, phone_display, phone_dialable)
        VALUES (?, ?, ?, ?, ?)`).run('Citywide', 'BFP', 'Existing BFP', '043 123 4567', '+63431234567');
    syncFireStations(db);
    const before = db.prepare('SELECT * FROM emergency_contacts ORDER BY id').all();
    syncFireStations(db);
    assert.deepEqual(db.prepare('SELECT * FROM emergency_contacts ORDER BY id').all(), before);
    const station = listFireStations(db).find(row => row.id === 'fire-06');
    assert.equal(listFireStations(db).length, 4);
    assert.equal(listFireStations(db).filter(row => /Alangilan/.test(row.name)).length, 1);
    assert.equal(listFireStations(db).some(row => /Bauan Fire|Ibaan Fire|North/.test(row.name)), false);
    assert.equal(station.type, 'Volunteer Fire Brigade');
    assert.deepEqual([station.lat, station.lng], [13.7564836, 121.0557153]);
    assert.equal(station.address, '31 B. Luna, Poblacion, Batangas City');
    assert.deepEqual(station.phoneNumbers.map(phone => phone.phone_dialable), ['+63437765911']);
    const contacts = before.filter(contact => contact.agency_type === 'Volunteer Fire Brigade');
    assert.equal(contacts.length, 1);
    assert.match(contacts[0].facility_name, /Landline$/);
    assert.equal(before.find(contact => contact.facility_name === 'Existing BFP').phone_dialable, '+63431234567');
});

function mapScene(fetchStations) {
    const groups = [];
    const MapUI = {
        layerGroup() {
            const group = { markers: [], addLayer(marker) { this.markers.push(marker); } };
            groups.push(group);
            return group;
        },
        icon(options) { return options; },
        marker(coords, options) {
            return { coords, options, bindPopup(html) { this.popup = html; }, bindTooltip() {} };
        }
    };
    const { exports: infrastructure } = loadFrontend('public/js/infrastructure.js', ['initInfrastructure', 'FIRE_STATIONS'], {
        MapUI, fetchFireStations: fetchStations, mapSymbolMarkup: () => '<svg></svg>',
        escapeHtml: text => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')
    });
    return { groups, infrastructure };
}

test('the map preserves station coordinates and renders the supplied PDF hotline', async t => {
    const db = database(t);
    syncFireStations(db);
    const scene = mapScene(async () => listFireStations(db));
    await scene.infrastructure.initInfrastructure({});
    const stations = scene.groups[2].markers;
    assert.equal(stations.length, 4);
    const brigade = stations.find(marker => marker.options.title.includes('Filipino Chinese'));
    assert.deepEqual(Array.from(brigade.coords), [13.7564836, 121.0557153]);
    assert.match(brigade.popup, /Volunteer Fire Brigade/);
    assert.match(brigade.popup, /Landline[\s\S]*tel:\+63437765911/);
    assert.match(brigade.popup, /\(043\) 776-5911/);
    assert.equal(scene.groups[1].markers.length, 6);
    await scene.infrastructure.initInfrastructure({});
    assert.equal(scene.groups[5].markers.length, 4);
});

test('retired stations and contacts are removed without touching unrelated contacts', t => {
    const db = database(t);
    syncFireStations(db);
    db.exec(`INSERT INTO fire_stations SELECT 'fire-03', 'Batangas Fire Station (North)',
        short_name, type, address, lat, lng, coverage, phone_numbers_json, location_source, contact_source
        FROM fire_stations WHERE id='fire-07'`);
    const insert = db.prepare(`INSERT INTO emergency_contacts
        (jurisdiction, agency_type, facility_name, phone_display) VALUES ('Citywide', 'BFP', ?, 'old')`);
    for (const name of ['Bauan Fire Station', 'Ibaan Fire Station', 'Batangas Fire Station (North)', 'Unrelated response desk']) insert.run(name);
    syncFireStations(db);
    assert.equal(db.prepare("SELECT id FROM fire_stations WHERE id='fire-03'").get(), undefined);
    const names = db.prepare('SELECT facility_name FROM emergency_contacts').all().map(row => row.facility_name);
    assert.equal(names.some(name => /Bauan Fire|Ibaan Fire|Station \(North\)/.test(name)), false);
    assert.ok(names.includes('Unrelated response desk'));
    const primary = db.prepare("SELECT phone_dialable FROM emergency_contacts WHERE agency_type='BFP' ORDER BY sort_order LIMIT 1").get();
    assert.equal(primary.phone_dialable, '+639156021984');
});

test('an older contacts response does not create invalid map pins before the server restarts', async () => {
    const scene = mapScene(async () => [{ id: 1, facility_name: 'Existing contact' }]);
    await scene.infrastructure.initInfrastructure({});
    assert.equal(scene.groups[2].markers.length, 4);
    assert.equal(scene.infrastructure.FIRE_STATIONS.length, 4);
});
