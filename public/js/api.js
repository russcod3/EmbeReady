const BASE = '';

async function apiFetch(path, options = {}) {
    const res = await fetch(`${BASE}${path}`, {
        credentials: 'same-origin',
        headers: { 'Accept': 'application/json', ...(options.headers || {}) },
        ...options
    });
    if (!res.ok) {
        const body = await res.json().catch(() => ({ error: res.statusText }));
        const err  = new Error(body.error || `HTTP ${res.status}`);
        err.status  = res.status;
        err.details = body.errors || null;
        err.code = body.code;
        err.data = body.data;
        throw err;
    }
    return res.json();
}

/** @param {Object} filters - { status, risk_level, category, barangay_id, active_only } */
export async function fetchHazards(filters = {}) {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) {
        if (v !== undefined && v !== '') params.set(k, v);
    }
    const qs = params.toString();
    const data = await apiFetch(`/api/hazards${qs ? '?' + qs : ''}`);
    return data.data;
}

export async function fetchHazardDetail(id) {
    const data = await apiFetch(`/api/hazards/${id}`);
    return data.data;
}

export async function startAssessments() {
    return (await apiFetch('/api/assessments/start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({retry:false})})).data;
}
export async function fetchAssessmentStatus() {
    return (await apiFetch('/api/assessments/status')).data;
}

export async function fetchActiveHazards() {
    return fetchHazards({ active_only: '1' });
}

export async function fetchBarangays() {
    const data = await apiFetch('/api/hazards/meta/barangays');
    return data.data;
}

export async function localGeocode(query) {
    const data = await apiFetch(`/api/hazards/meta/geocode?q=${encodeURIComponent(query)}`);
    return data.data;
}

export async function fetchFireStations() {
    return (await apiFetch('/api/contacts/fire-stations')).data;
}

export async function fetchContacts(barangay = '') {
    const path = barangay
        ? `/api/contacts/${encodeURIComponent(barangay)}`
        : '/api/contacts';
    const data = await apiFetch(path);
    return data.data;
}

/** @param {FormData} formData */
export async function submitReport(formData) {
    const photo = formData.get('photo');
    if (photo instanceof File && photo.size > 4 * 1024 * 1024) {
        const upload = await apiFetch('/api/reports/photo-upload', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: photo.type, size: photo.size })
        });
        if (upload.direct) {
            const response = await fetch(upload.putUrl, {
                method: 'PUT', credentials: 'omit', headers: { 'Content-Type': photo.type }, body: photo
            });
            if (!response.ok) throw new Error('The photo could not be uploaded. Please try again.');
            formData.delete('photo');
            formData.set('photo_ticket', upload.ticket);
        }
    }
    const data = await apiFetch('/api/reports', {
        method: 'POST',
        body:   formData
        // The browser supplies the multipart Content-Type and boundary.
    });
    return data;
}

/* Accepted actions: 'bfp', 'barangay', 'none'. */
export async function logReportAction(refNumber, action) {
    return apiFetch(`/api/reports/${refNumber}/action`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ action })
    });
}

const NOMINATIM_URL  = 'https://nominatim.openstreetmap.org/search';
const NOMINATIM_PARAMS = {
    format:       'json',
    countrycodes: 'ph',
    bounded:      '1',
    // Batangas City bounding box: south,west,north,east
    viewbox:      '120.93,13.60,121.14,13.85',
    limit:        '8',
    addressdetails: '1'
};

const MAX_NOMINATIM_CACHE = 50;
const _nominatimCache = new Map();

export async function nominatimSearch(query) {
    const qKey = query.trim().toLowerCase();
    if (_nominatimCache.has(qKey)) {
        const cached = _nominatimCache.get(qKey);
        _nominatimCache.delete(qKey);
        _nominatimCache.set(qKey, cached);
        return cached;
    }

    const params = new URLSearchParams({
        ...NOMINATIM_PARAMS,
        q: `${query}, Batangas City, Philippines`
    });
    const res = await fetch(`${NOMINATIM_URL}?${params.toString()}`, {
        headers: { 'Accept-Language': 'en', 'User-Agent': 'EmbeReady/1.0' },
        signal: AbortSignal.timeout(3000)
    });
    if (!res.ok) throw new Error(`Nominatim ${res.status}`);
    const results = await res.json();

    const BOUNDS = { south: 13.60, north: 13.85, west: 120.93, east: 121.14 };
    const filtered = results.filter(r => {
        const lat = parseFloat(r.lat);
        const lon = parseFloat(r.lon);
        return lat >= BOUNDS.south && lat <= BOUNDS.north &&
               lon >= BOUNDS.west  && lon <= BOUNDS.east;
    });

    if (_nominatimCache.size >= MAX_NOMINATIM_CACHE) {
        const oldestKey = _nominatimCache.keys().next().value;
        _nominatimCache.delete(oldestKey);
    }
    _nominatimCache.set(qKey, filtered);
    return filtered;
}

let _pollTimer = null;
let _pollCallback = null;

export function startLivePolling(callback, intervalMs = 30000) {
    _pollCallback = callback;
    if (_pollTimer) clearInterval(_pollTimer);
    _pollTimer = setInterval(async () => {
        try {
            const active = await fetchActiveHazards();
            _pollCallback(active);
        } catch (err) {
            console.warn('[API] Live poll failed:', err.message);
        }
    }, intervalMs);
}

export function stopLivePolling() {
    if (_pollTimer) clearInterval(_pollTimer);
    _pollTimer = null;
}
