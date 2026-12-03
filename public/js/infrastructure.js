import { MapUI } from './map-engine.js';
/**
 * public/js/infrastructure.js
 * ─────────────────────────────────────────────────────────────────────────────
 * EmbeReady — Infrastructure Layer Module
 * Map pins for hydrants, hospitals and fire stations.
 * Saved coordinates and source notes require independent local review.
 * Hydrants use the supplied working infrastructure dataset.
 */

import { escapeHtml } from './utils.js';
import { mapSymbolMarkup } from './map-symbols.js';
import { fetchFireStations } from './api.js';

// ── DATA: HOSPITALS ──────────────────────────────────────────────────────────
// Locations: Google Maps place listings, reviewed 2026-12-03. See public/data/map-locations.json.
export const HOSPITALS = [
    {
        "id": "hosp-01",
        "name": "Batangas Medical Center",
        "shortName": "BatMC",
        "type": "Government Tertiary Hospital",
        "address": "Bihi Road, Kumintang Ibaba, Batangas City",
        "lat": 13.7668617,
        "lng": 121.0663041,
        "phone": "(043) 740-8307",
        "level": "Level 3",
        "locationSource": "https://www.google.com/maps?cid=1371902078876764357",
        "locationVerifiedOn": "2026-12-03"
    },
    {
        "id": "hosp-03",
        "name": "St. Patrick's Hospital Medical Center",
        "shortName": "SPHMC",
        "type": "Private Tertiary Hospital",
        "address": "Lopez Jaena, Poblacion, Batangas City",
        "lat": 13.7561326,
        "lng": 121.0599581,
        "phone": "(043) 723-7089",
        "level": "Level 3",
        "locationSource": "https://www.google.com/maps?cid=16780684665726938917",
        "locationVerifiedOn": "2026-12-03"
    },
    {
        "id": "hosp-04",
        "name": "Batangas Healthcare Specialists Medical Center",
        "shortName": "BHSMC",
        "type": "Private Medical Center",
        "address": "Diversion Road, Alangilan, Batangas City",
        "lat": 13.7875843,
        "lng": 121.060307,
        "phone": "(043) 403-8642",
        "level": "Level 2",
        "locationSource": "https://www.google.com/maps?cid=16669539267158049533",
        "locationVerifiedOn": "2026-12-03"
    },
    {
        "id": "hosp-05",
        "name": "United Doctors of St. Camillus de Lellis Hospital and Medical Center",
        "shortName": "St. Camillus",
        "type": "Private Level 2 Hospital",
        "address": "Diversion Road, Bolbok, Batangas City",
        "lat": 13.7819306,
        "lng": 121.0559394,
        "phone": "(043) 740-3087",
        "level": "Level 2",
        "locationSource": "https://www.google.com/maps?cid=6658916562425254025",
        "locationVerifiedOn": "2026-12-03"
    },
    {
        "id": "hosp-06",
        "name": "Golden Gate Batangas Hospital Inc",
        "shortName": "Golden Gate",
        "type": "Private General Hospital",
        "address": "P. Prieto, Poblacion, Batangas City",
        "lat": 13.7576692,
        "lng": 121.0617348,
        "phone": "(043) 723-2508",
        "level": "Level 1",
        "locationSource": "https://www.google.com/maps?cid=8948331279217393926",
        "locationVerifiedOn": "2026-12-03"
    },
    {
        "id": "hosp-07",
        "name": "Jesus of Nazareth Hospital",
        "shortName": "JNH",
        "type": "Private Hospital",
        "address": "Gov. Antonio Carpio Rd, Batangas City",
        "lat": 13.7594205,
        "lng": 121.0769664,
        "phone": "(043) 723-4144",
        "level": "Level 1",
        "locationSource": "https://www.google.com/maps?cid=5850149719096786050",
        "locationVerifiedOn": "2026-12-03"
    }
];

// ── DATA: FIRE STATIONS ───────────────────────────────────────────────────────
// Sources: Nominatim OSM, Bing Maps search (screenshot provided by user),
//          BFP Batangas City official records, mapcarta.com
// Local fallback uses the same reviewed catalogue as the server.
export const FIRE_STATIONS = [
    {
        "id": "fire-01",
        "name": "Batangas City Central Fire Station",
        "shortName": "Central FS",
        "type": "BFP Main Station",
        "address": "Bauan-Batangas Provincial Rd, Batangas City",
        "lat": 13.7759897,
        "lng": 121.0445238,
        "coverage": "City-wide",
        "phoneNumbers": [
            {
                "label": "Mobile",
                "phone_display": "0915-602-1984",
                "phone_dialable": "+639156021984"
            }
        ],
        "locationSource": "https://www.google.com/maps?cid=1343809254778491998",
        "contactSource": "Lists.pdf supplied by the project owner",
        "locationVerifiedOn": "2026-12-03"
    },
    {
        "id": "fire-02",
        "name": "Poblacion Fire Substation",
        "shortName": "Poblacion Substation",
        "type": "BFP Substation",
        "address": "37 Rizal Ave, Batangas City",
        "lat": 13.7549796,
        "lng": 121.0514885,
        "coverage": "Poblacion area",
        "phoneNumbers": [
            {
                "label": "Landline",
                "phone_display": "(043) 301-7996",
                "phone_dialable": "+63433017996"
            }
        ],
        "locationSource": "https://www.google.com/maps?cid=1724116448538497",
        "contactSource": "Lists.pdf supplied by the project owner",
        "locationVerifiedOn": "2026-12-03"
    },
    {
        "id": "fire-06",
        "name": "Batangas Filipino Chinese Volunteer Fire Brigade, Inc.",
        "shortName": "Fil-Chinese Volunteer Fire Brigade",
        "type": "Volunteer Fire Brigade",
        "address": "31 B. Luna, Poblacion, Batangas City",
        "lat": 13.7564836,
        "lng": 121.0557153,
        "coverage": "Batangas City",
        "phoneNumbers": [
            {
                "label": "Landline",
                "phone_display": "(043) 776-5911",
                "phone_dialable": "+63437765911"
            }
        ],
        "locationSource": "https://www.google.com/maps?cid=16810395385607567207",
        "contactSource": "Lists.pdf supplied by the project owner",
        "locationVerifiedOn": "2026-12-03"
    },
    {
        "id": "fire-07",
        "name": "Alangilan Fire Substation",
        "shortName": "Alangilan FS",
        "type": "BFP Substation",
        "address": "National Highway, Alangilan, Batangas City",
        "lat": 13.7842744,
        "lng": 121.068725,
        "coverage": "Alangilan area",
        "phoneNumbers": [
            {
                "label": "Landline",
                "phone_display": "(043) 723-0124",
                "phone_dialable": "+63437230124"
            }
        ],
        "locationSource": "https://www.google.com/maps?cid=4883877931666401596",
        "contactSource": "Lists.pdf supplied by the project owner",
        "locationVerifiedOn": "2026-12-03"
    }
];

// ── DATA: FIRE HYDRANTS ───────────────────────────────────────────────────────
// Working infrastructure dataset: concentrated in the urban core, with two
// industrial-area hydrants. Status drives blue functional / gray nonfunctional pins.
export const FIRE_HYDRANTS = [
    // Poblacion core (downtown area)
    { id: 'hyd-01', lat: 13.7558, lng: 121.0568, area: 'Brgy. 1 (Poblacion)', status: 'operational' },
    { id: 'hyd-02', lat: 13.7572, lng: 121.0594, area: 'Brgy. 3 (Poblacion)', status: 'operational' },
    { id: 'hyd-03', lat: 13.7546, lng: 121.0578, area: 'Brgy. 7 (Poblacion)', status: 'operational' },
    { id: 'hyd-04', lat: 13.7584, lng: 121.0604, area: 'Brgy. 12 (Poblacion)', status: 'operational' },
    { id: 'hyd-05', lat: 13.7557, lng: 121.0618, area: 'Brgy. 18 (Poblacion)', status: 'operational' },
    { id: 'hyd-06', lat: 13.7562, lng: 121.0552, area: 'Poblacion Central', status: 'operational' },
    { id: 'hyd-07', lat: 13.7538, lng: 121.0588, area: 'Poblacion South', status: 'operational' },
    { id: 'hyd-08', lat: 13.7580, lng: 121.0579, area: 'Poblacion East', status: 'operational' },
    // Near Batangas Medical Center
    { id: 'hyd-09', lat: 13.7668, lng: 121.0660, area: 'Kumintang Ibaba (Hospital Zone)', status: 'operational' },
    { id: 'hyd-10', lat: 13.7675, lng: 121.0672, area: 'Kumintang Ibaba', status: 'operational' },
    // Kumintang Ibaba
    { id: 'hyd-11', lat: 13.7622, lng: 121.0512, area: 'Kumintang Ibaba', status: 'operational' },
    { id: 'hyd-12', lat: 13.7617, lng: 121.0498, area: 'Kumintang Ibaba West', status: 'nonfunctional' },
    // Kumintang Ilaya
    { id: 'hyd-13', lat: 13.7679, lng: 121.0542, area: 'Kumintang Ilaya', status: 'operational' },
    { id: 'hyd-14', lat: 13.7690, lng: 121.0555, area: 'Kumintang Ilaya', status: 'operational' },
    // Pallocan West / East
    { id: 'hyd-15', lat: 13.7513, lng: 121.0483, area: 'Pallocan West', status: 'operational' },
    { id: 'hyd-16', lat: 13.7508, lng: 121.0550, area: 'Pallocan East', status: 'operational' },
    // Santa Clara / Wawa (coastal)
    { id: 'hyd-17', lat: 13.7548, lng: 121.0442, area: 'Santa Clara', status: 'operational' },
    { id: 'hyd-18', lat: 13.7422, lng: 121.0533, area: 'Wawa', status: 'operational' },
    // Bolbok / Transit area
    { id: 'hyd-19', lat: 13.7728, lng: 121.0492, area: 'Bolbok', status: 'operational' },
    { id: 'hyd-20', lat: 13.7715, lng: 121.0480, area: 'Bolbok', status: 'nonfunctional' },
    // Alangilan (diversion road)
    { id: 'hyd-21', lat: 13.7838, lng: 121.0718, area: 'Alangilan', status: 'operational' },
    { id: 'hyd-22', lat: 13.7852, lng: 121.0730, area: 'Alangilan', status: 'operational' },
    // Calicanto
    { id: 'hyd-23', lat: 13.7655, lng: 121.0614, area: 'Calicanto', status: 'operational' },
    { id: 'hyd-24', lat: 13.7644, lng: 121.0600, area: 'Calicanto', status: 'nonfunctional' },
    // Poblacion fire-substation area
    { id: 'hyd-25', lat: 13.7552, lng: 121.0509, area: 'Near Poblacion Fire Substation', status: 'operational' },
    { id: 'hyd-26', lat: 13.7545, lng: 121.0520, area: 'Near Poblacion Fire Substation', status: 'operational' },
    // Tabangao (industrial zone)
    { id: 'hyd-27', lat: 13.7180, lng: 121.0660, area: 'Tabangao Industrial', status: 'operational' },
    { id: 'hyd-28', lat: 13.7158, lng: 121.0648, area: 'Tabangao Pipeline Area', status: 'nonfunctional' },
];

// ── LAYER STATE ───────────────────────────────────────────────────────────────
let _map = null;
let _hydrantLayer   = null;
let _hospitalLayer  = null;
let _fireStationLayer = null;

let _hydrantsVisible     = false;
let _hospitalsVisible    = false;
let _fireStationsVisible = false;

// ── Shared marker icons ──────────────────────────────────────────────────────
function hydrantPresentation(status) {
    const key = String(status || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (['nonfunctional', 'non_functional', 'not_functional', 'not_working', 'out_of_service', 'inoperable'].includes(key)) {
        return { className: 'infra-hydrant--nonfunctional', label: 'Nonfunctional', color: '#6b7280' };
    }
    if (['operational', 'functional'].includes(key)) {
        return { className: '', label: 'Operational', color: '#2674d9' };
    }
    return { className: '', label: key === 'needs_inspection' ? 'Needs inspection' : 'Status not recorded', color: '#f59e0b' };
}

function buildInfrastructureIcon(type, stateClass = '') {
    return MapUI.icon({
        className: 'infra-marker-wrapper',
        html: `<div class="infra-marker infra-${type} ${stateClass}">${mapSymbolMarkup(type)}</div>`,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
        popupAnchor: [0, -16]
    });
}

// ── POPUP CONTENT BUILDERS ────────────────────────────────────────────────────

function buildHydrantPopup(h) {
    const presentation = hydrantPresentation(h.status);
    const statusColor = presentation.color;
    const statusLabel = presentation.label;
    return `
        <div class="infra-popup infra-popup-hydrant">
            <div class="infra-popup-header">
                <span class="infra-popup-icon ${presentation.className}">${mapSymbolMarkup('hydrant')}</span>
                <div>
                    <div class="infra-popup-title">Fire Hydrant</div>
                    <div class="infra-popup-id">${h.id.toUpperCase()}</div>
                </div>
            </div>
            <div class="infra-popup-body">
                <div class="infra-popup-row">
                    <span class="infra-popup-label">Area</span>
                    <span class="infra-popup-value">${escapeHtml(h.area)}</span>
                </div>
                <div class="infra-popup-row">
                    <span class="infra-popup-label">Status</span>
                    <span class="infra-popup-value" style="color:${statusColor};font-weight:700;">${statusLabel}</span>
                </div>
                <div class="infra-popup-row">
                    <span class="infra-popup-label">Coords</span>
                    <span class="infra-popup-value" style="font-family:monospace;font-size:11px;">${h.lat.toFixed(5)}, ${h.lng.toFixed(5)}</span>
                </div>
            </div>
        </div>
    `;
}

function buildHospitalPopup(h) {
    return `
        <div class="infra-popup infra-popup-hospital">
            <div class="infra-popup-header">
                <span class="infra-popup-icon">${mapSymbolMarkup('hospital')}</span>
                <div>
                    <div class="infra-popup-title">${escapeHtml(h.name)}</div>
                    <div class="infra-popup-id">${escapeHtml(h.type)}</div>
                </div>
            </div>
            <div class="infra-popup-body">
                <div class="infra-popup-row">
                    <span class="infra-popup-label">Address</span>
                    <span class="infra-popup-value">${escapeHtml(h.address)}</span>
                </div>
                <div class="infra-popup-row">
                    <span class="infra-popup-label">Level</span>
                    <span class="infra-popup-value" style="color:#3b82f6;font-weight:700;">${escapeHtml(h.level)}</span>
                </div>
                <div class="infra-popup-row">
                    <span class="infra-popup-label">Phone</span>
                    <span class="infra-popup-value"><a href="tel:${h.phone}" style="color:#60a5fa;text-decoration:none;">${escapeHtml(h.phone)}</a></span>
                </div>
            </div>
        </div>
    `;
}

function buildFireStationPopup(fs) {
    const phones = fs.phoneNumbers || [{ label: 'Phone', phone_display: fs.phone,
        phone_dialable: String(fs.phone || '').replace(/[^0-9+]/g, '') }];
    return `
        <div class="infra-popup infra-popup-firestation">
            <div class="infra-popup-header">
                <span class="infra-popup-icon">${mapSymbolMarkup('firestation')}</span>
                <div>
                    <div class="infra-popup-title">${escapeHtml(fs.name)}</div>
                    <div class="infra-popup-id">${escapeHtml(fs.type)}</div>
                </div>
            </div>
            <div class="infra-popup-body">
                <div class="infra-popup-row">
                    <span class="infra-popup-label">Address</span>
                    <span class="infra-popup-value">${escapeHtml(fs.address)}</span>
                </div>
                <div class="infra-popup-row">
                    <span class="infra-popup-label">Coverage</span>
                    <span class="infra-popup-value" style="color:#f97316;font-weight:700;">${escapeHtml(fs.coverage)}</span>
                </div>
                ${phones.map(phone => `
                <div class="infra-popup-row">
                    <span class="infra-popup-label">${escapeHtml(phone.label)}</span>
                    <span class="infra-popup-value"><a href="tel:${escapeHtml(String(phone.phone_dialable || '').replace(/[^0-9+]/g, ''))}" style="color:#fb923c;text-decoration:none;">${escapeHtml(phone.phone_display)}</a></span>
                </div>`).join('')}
                <div class="infra-popup-row">
                    <span class="infra-popup-label">Emergency</span>
                    <span class="infra-popup-value" style="color:#ef4444;font-weight:700;"><a href="tel:911" style="color:#ef4444;text-decoration:none;">📞 911</a></span>
                </div>
            </div>
        </div>
    `;
}

// ── PUBLIC API ────────────────────────────────────────────────────────────────

/**
 * initInfrastructure(mapInstance)
 * Must be called after the MapLibre map is initialized.
 */
export async function initInfrastructure(mapInstance) {
    _map = mapInstance;

    // Create layer groups (hidden by default — not added to map yet)
    _hydrantLayer     = MapUI.layerGroup();
    _hospitalLayer    = MapUI.layerGroup();
    _fireStationLayer = MapUI.layerGroup();

    // Populate hydrant layer
    for (const h of FIRE_HYDRANTS) {
        const presentation = hydrantPresentation(h.status);
        const markerLabel = `Fire hydrant · ${presentation.label}`;
        const marker = MapUI.marker([h.lat, h.lng], { icon: buildInfrastructureIcon('hydrant', presentation.className), title: markerLabel, alt: markerLabel, zIndexOffset: 100 });
        marker.bindPopup(buildHydrantPopup(h), { maxWidth: 280, className: 'infra-map-popup' });
        marker.bindTooltip(`<span style="font-family:monospace;font-size:11px;">Hydrant · ${escapeHtml(h.area)} · ${presentation.label}</span>`, {
            direction: 'top', offset: [0, -16], opacity: 0.95
        });
        _hydrantLayer.addLayer(marker);
    }

    // Populate hospital layer
    for (const h of HOSPITALS) {
        const marker = MapUI.marker([h.lat, h.lng], { icon: buildInfrastructureIcon('hospital'), title: h.name, alt: h.name, zIndexOffset: 200 });
        marker.bindPopup(buildHospitalPopup(h), { maxWidth: 300, className: 'infra-map-popup' });
        marker.bindTooltip(`<span style="font-family:monospace;font-size:11px;">${h.shortName}</span>`, {
            direction: 'top', offset: [0, -16], opacity: 0.95
        });
        _hospitalLayer.addLayer(marker);
    }

    // Populate fire station layer
    for (const fs of FIRE_STATIONS) {
        addFireStationMarker(fs);
    }

    try {
        const additional = await fetchFireStations();
        for (const station of additional) {
            if (typeof station.id !== 'string' || !Number.isFinite(station.lat) ||
                !Number.isFinite(station.lng) || !Array.isArray(station.phoneNumbers)) continue;
            if (FIRE_STATIONS.some(existing => existing.id === station.id)) continue;
            FIRE_STATIONS.push(station);
            addFireStationMarker(station);
        }
    } catch (error) {
        console.warn('[Infrastructure] Could not load additional fire stations:', error.message);
    }
}

function addFireStationMarker(fs) {
    const marker = MapUI.marker([fs.lat, fs.lng], { icon: buildInfrastructureIcon('firestation'), title: fs.name, alt: fs.name, zIndexOffset: 300 });
    marker.bindPopup(buildFireStationPopup(fs), { maxWidth: 300, className: 'infra-map-popup' });
    marker.bindTooltip(`<span style="font-family:monospace;font-size:11px;">${escapeHtml(fs.shortName)}</span>`, {
        direction: 'top', offset: [0, -16], opacity: 0.95
    });
    _fireStationLayer.addLayer(marker);
}

/**
 * toggleHydrants()
 * Shows/hides fire hydrant layer. Returns new visibility state.
 */
export function toggleHydrants() {
    if (!_map || !_hydrantLayer) return false;
    if (_hydrantsVisible) {
        _map.removeLayer(_hydrantLayer);
        _hydrantsVisible = false;
    } else {
        _hydrantLayer.addTo(_map);
        _hydrantsVisible = true;
    }
    return _hydrantsVisible;
}

/**
 * toggleHospitals()
 * Shows/hides hospital layer. Returns new visibility state.
 */
export function toggleHospitals() {
    if (!_map || !_hospitalLayer) return false;
    if (_hospitalsVisible) {
        _map.removeLayer(_hospitalLayer);
        _hospitalsVisible = false;
    } else {
        _hospitalLayer.addTo(_map);
        _hospitalsVisible = true;
    }
    return _hospitalsVisible;
}

/**
 * toggleFireStations()
 * Shows/hides fire station layer. Returns new visibility state.
 */
export function toggleFireStations() {
    if (!_map || !_fireStationLayer) return false;
    if (_fireStationsVisible) {
        _map.removeLayer(_fireStationLayer);
        _fireStationsVisible = false;
    } else {
        _fireStationLayer.addTo(_map);
        _fireStationsVisible = true;
    }
    return _fireStationsVisible;
}

/**
 * getLayerVisibility()
 */
export function getLayerVisibility() {
    return {
        hydrants:     _hydrantsVisible,
        hospitals:    _hospitalsVisible,
        fireStations: _fireStationsVisible
    };
}


// Used by the All filter to clear every infrastructure overlay and its state.
export function hideInfrastructure() {
    if (_map) {
        for (const layer of [_hydrantLayer, _hospitalLayer, _fireStationLayer]) {
            if (layer && _map.hasLayer(layer)) _map.removeLayer(layer);
        }
    }
    _hydrantsVisible = _hospitalsVisible = _fireStationsVisible = false;
    document.querySelectorAll('.infra-toggle-btn').forEach(button => {
        button.classList.remove('infra-toggle-active');
        button.setAttribute('aria-pressed', 'false');
    });
}
