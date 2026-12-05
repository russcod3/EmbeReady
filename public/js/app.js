import { initTheme } from './theme.js';

import S from '../strings.js';
import { escapeHtml, escapeAttr } from './utils.js';
import { fetchHazards, fetchBarangays, startLivePolling, startAssessments, fetchAssessmentStatus } from './api.js';
import { search, QUICK_JUMPS, formatLabel } from './search.js';
import { initMap, renderHazards, flyTo, highlightLocation, resetView, invalidateSize, getMapInstance } from './map.js';
import { initDrawer, openDrawer, closeDrawer } from './drawer.js';
import { initReportForm, refreshMiniMap, openReportPanel, closeReportPanel } from './report.js';
import { initInfrastructure, toggleHydrants, toggleHospitals, toggleFireStations } from './infrastructure.js';
import { initMapSymbols } from './map-symbols.js';
import { createActiveLevels, isLevelActive, toggleLevel, resetLevels, filterHazards } from './hazard-filters.js';
import { initLanguageControls } from './language.js';
import { initFaq } from './faq.js';
import { initResponsibleEntry, requestResponsibleEntry } from './responsible-entry.js';

let _currentView = 'landing';
let _currentFilters = {
    category: '',
    barangay_id: ''
};
let _allHazards = [];
const _activeLevels = createActiveLevels();
let _hazardsLoaded = false;
let _hazardLoadVersion = 0;

document.addEventListener('DOMContentLoaded', () => {
    initApp();
});

async function initApp() {
    initLanguageControls();
    initResponsibleEntry();
    initTheme();
    initFaq();
    initMapSymbols();
    const map = initMap('map', (hazardId) => {
        openDrawer(hazardId);
    });
    initDrawer();

    initInfrastructure(map);

    initReportForm(async (newHazardId) => {
        showToast(S.map.reportSaved, 'success');
        closeReportPanel();
        resetLevels(_activeLevels);
        _currentFilters = { category:'',barangay_id:'' };
        document.getElementById('filter-barangay-select').value = '';
        document.getElementById('filter-category-select').value = '';
        renderFilteredHazards();
        await loadHazards();
        if (newHazardId) {
            openDrawer(newHazardId);
        }
    });

    setupNavigation();

    setupSearch();

    setupQuickJumps();

    await populateBarangayDropdown();

    setupFilters();

    startLivePolling((activeFires) => {
        updateLiveFireCounter(activeFires.length);
        // An asynchronous refresh renders with the current filter selection.
        loadHazards();
    });

    setupNetworkStatus();

    loadHazards();
    monitorAssessments(true);
    window.addEventListener('assessment:requested',()=>monitorAssessments());
    window.addEventListener('language:changed', () => {
        renderFilteredHazards();
        renderAssessmentProgress();
        updateLiveFireCounter(_allHazards.filter(hazard => hazard.status === 'active').length);
    });
}

let _assessmentMonitoring=false;
let _assessmentProgress = null;
let _assessmentRetryTimer;
function renderAssessmentProgress() {
    const text = document.getElementById('assessment-progress-text');
    if (!text) return;
    const progress = _assessmentProgress;
    text.textContent = !progress ? S.map.progressError
        : progress.queued + progress.processing ? S.map.assessing(progress.completed, progress.total)
        : progress.unavailable ? S.map.awaiting(progress.completed, progress.unavailable)
        : S.map.ready(progress.completed);
    const retry = document.getElementById('assessment-retry');
    if (retry) {
        retry.disabled = true;
        retry.hidden = true;
        retry.title = retry.disabled ? S.map.retryEligibility : S.map.retry;
    }
}
async function monitorAssessments(start=false) {
    if(_assessmentMonitoring)return;
    _assessmentMonitoring=true;
    clearTimeout(_assessmentRetryTimer);
    const box=document.getElementById('assessment-progress'),text=document.getElementById('assessment-progress-text'),button=document.getElementById('assessment-retry');
    try {
        let progress=start?await startAssessments():await fetchAssessmentStatus();
        do {
            box.hidden=!progress.total;
            box.dataset.state=progress.queued+progress.processing?'processing':progress.unavailable?'unavailable':'completed';
            _assessmentProgress=progress;renderAssessmentProgress();
            button.hidden=true;
            await loadHazards();
            if(!progress.queued&&!progress.processing){
                if(progress.retry_after_seconds>0)_assessmentRetryTimer=setTimeout(()=>monitorAssessments(),Math.min(progress.retry_after_seconds,3600)*1000);
                break;
            }
            await new Promise(resolve=>setTimeout(resolve,2500));
            progress=await fetchAssessmentStatus();
        } while(true);
    } catch(error) {
        _assessmentProgress=null;box.hidden=false;box.dataset.state='unavailable';renderAssessmentProgress();button.hidden=true;
    } finally {_assessmentMonitoring=false;}
}

function switchView(viewName) {
    _currentView = viewName;
    const landingView = document.getElementById('view-landing');
    const mapView     = document.getElementById('view-map');

    if (viewName === 'map') {
        landingView.classList.remove('is-active');
        mapView.classList.add('is-active');
        window.scrollTo(0, 0);
        invalidateSize();
    } else {
        closeDrawer();
        mapView.classList.remove('is-active');
        landingView.classList.add('is-active');
        window.scrollTo(0, 0);
    }
}

function setupNavigation() {
    const exploreBtn = document.getElementById('landing-explore-btn');
    if (exploreBtn) {
        exploreBtn.addEventListener('click', () => {
            enterMap(resetView);
        });
    }

    const mapWordmark = document.getElementById('map-wordmark');
    if (mapWordmark) {
        mapWordmark.addEventListener('click', () => {
            resetView();
        });
    }

    const liveCounter = document.getElementById('live-fire-counter');
    if (liveCounter) {
        liveCounter.addEventListener('click', () => {
            enterMap(() => {
                _activeLevels.add('live');
                renderFilteredHazards();
            });
        });
    }

    const fabBtn = document.getElementById('report-fab-btn');
    if (fabBtn) {
        fabBtn.addEventListener('click', () => {
            scrollToReport();
        });
    }

    const headerReportBtn = document.getElementById('map-report-btn');
    if (headerReportBtn) {
        headerReportBtn.addEventListener('click', () => {
            scrollToReport();
        });
    }

    const backToMapBtn = document.getElementById('back-to-map-btn');
    if (backToMapBtn) {
        backToMapBtn.addEventListener('click', closeReportPanel);
    }

    const hydrantBtn     = document.getElementById('toggle-hydrants-btn');
    const hospitalBtn    = document.getElementById('toggle-hospitals-btn');
    const fireStationBtn = document.getElementById('toggle-firestations-btn');

    if (hydrantBtn) {
        hydrantBtn.addEventListener('click', () => {
            const visible = toggleHydrants();
            hydrantBtn.classList.toggle('infra-toggle-active', visible);
            hydrantBtn.setAttribute('aria-pressed', visible);
            showToast(visible ? 'Fire Hydrants shown' : 'Fire Hydrants hidden', 'info');
        });
    }

    if (hospitalBtn) {
        hospitalBtn.addEventListener('click', () => {
            const visible = toggleHospitals();
            hospitalBtn.classList.toggle('infra-toggle-active', visible);
            hospitalBtn.setAttribute('aria-pressed', visible);
            showToast(visible ? 'Hospitals shown' : 'Hospitals hidden', 'info');
        });
    }

    if (fireStationBtn) {
        fireStationBtn.addEventListener('click', () => {
            const visible = toggleFireStations();
            fireStationBtn.classList.toggle('infra-toggle-active', visible);
            fireStationBtn.setAttribute('aria-pressed', visible);
            showToast(visible ? 'Fire Stations shown' : 'Fire Stations hidden', 'info');
        });
    }
}

function scrollToReport() {
    const reportSection = document.getElementById('report-section');
    if (reportSection) {
        closeDrawer();
        openReportPanel();
        setTimeout(() => refreshMiniMap(), 300);
        setTimeout(() => refreshMiniMap(), 600);
    }
}

function setupSearch() {
    setupSearchInput('landing-search-input', 'landing-search-form', 'landing-autocomplete');
    setupSearchInput('map-search-input', 'map-search-form', 'map-autocomplete');
}

function setupSearchInput(inputId, formId, dropdownId) {
    const input = document.getElementById(inputId);
    const form  = document.getElementById(formId);
    const drop  = document.getElementById(dropdownId);
    if (!input || !form || !drop) return;

    let debounceTimer = null;

    input.addEventListener('input', () => {
        clearTimeout(debounceTimer);
        const q = input.value.trim();
        if (q.length < 2) {
            drop.classList.remove('is-open');
            drop.innerHTML = '';
            return;
        }

        debounceTimer = setTimeout(async () => {
            const { results, offline } = await search(q);
            renderAutocompleteResults(results, drop, input, offline);
        }, 250);
    });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const q = input.value.trim();
        if (!q) return;

        drop.classList.remove('is-open');
        const { results } = await search(q);
        if (results.length > 0) {
            const first = results[0];
            executeSearchJump(first.lat, first.lng, first.label);
        } else {
            showToast(S.landing.noResultsMsg, 'warning');
        }
    });

    document.addEventListener('click', (e) => {
        if (!form.contains(e.target)) {
            drop.classList.remove('is-open');
        }
    });
}

function renderAutocompleteResults(results, dropEl, inputEl, isOffline) {
    if (!results || results.length === 0) {
        dropEl.classList.remove('is-open');
        dropEl.innerHTML = '';
        return;
    }

    dropEl.innerHTML = results.map(r => `
        <div class="autocomplete-item" data-lat="${r.lat}" data-lng="${r.lng}" data-label="${escapeAttr(r.label)}">
            <span class="item-type">${escapeHtml((r.type || 'PLACE').toUpperCase())}</span>
            <span>${escapeHtml(r.label)}</span>
        </div>
    `).join('');

    dropEl.classList.add('is-open');

    dropEl.querySelectorAll('.autocomplete-item').forEach(item => {
        item.addEventListener('click', () => {
            const lat = parseFloat(item.getAttribute('data-lat'));
            const lng = parseFloat(item.getAttribute('data-lng'));
            const label = item.getAttribute('data-label');
            inputEl.value = label;
            dropEl.classList.remove('is-open');
            executeSearchJump(lat, lng, label);
        });
    });
}

function enterMap(onEntered) {
    requestResponsibleEntry(() => {
        switchView('map');
        setTimeout(() => {
            invalidateSize();
            onEntered();
        }, 60);
    });
}

function executeSearchJump(lat, lng, label) {
    enterMap(() => {
        highlightLocation(lat, lng, label);
        showToast(`Jumped to ${label}`, 'info');
    });
}

function setupQuickJumps() {
    const container = document.getElementById('landing-quickjump-list');
    if (!container) return;

    container.innerHTML = QUICK_JUMPS.map(qj => `
        <button class="quickjump-chip" data-lat="${qj.lat}" data-lng="${qj.lng}" data-label="${escapeAttr(qj.label)}">
            ${escapeHtml(qj.label)}
        </button>
    `).join('');

    container.querySelectorAll('.quickjump-chip').forEach(btn => {
        btn.addEventListener('click', () => {
            const lat = parseFloat(btn.getAttribute('data-lat'));
            const lng = parseFloat(btn.getAttribute('data-lng'));
            const label = btn.getAttribute('data-label');
            executeSearchJump(lat, lng, label);
        });
    });
}

async function populateBarangayDropdown() {
    const bgySelect = document.getElementById('filter-barangay-select');
    if (!bgySelect) return;

    try {
        const barangays = await fetchBarangays();
        bgySelect.innerHTML = `<option value="" data-i18n="map.allBarangays">${escapeHtml(S.map.allBarangays)}</option>`;
        barangays.forEach(b => {
            const opt = document.createElement('option');
            opt.value = b.id;
            opt.textContent = b.name;
            bgySelect.appendChild(opt);
        });
    } catch (err) {
        console.warn('[App] Could not load barangays for filter dropdown:', err.message);
        // Barangay filtering remains at All if loading fails.
    }
}

function setupFilters() {
    const chips = document.querySelectorAll('.filter-bar .filter-chip');
    resetLevels(_activeLevels);
    chips.forEach(chip => {
        chip.addEventListener('click', () => {
            toggleLevel(_activeLevels, chip.dataset.filter);
            renderFilteredHazards();
            if (!_activeLevels.size) closeDrawer();
        });
    });

    document.querySelectorAll('[data-remove-level]').forEach(button => button.addEventListener('click', () => {
        _activeLevels.delete(button.dataset.removeLevel);
        renderFilteredHazards();
        if (!_activeLevels.size) closeDrawer();
    }));

    const bgySelect = document.getElementById('filter-barangay-select');
    if (bgySelect) {
        bgySelect.value = '';
        bgySelect.addEventListener('change', () => {
            _currentFilters.barangay_id = bgySelect.value;
            renderFilteredHazards();
        });
    }

    const catSelect = document.getElementById('filter-category-select');
    if (catSelect) {
        catSelect.value = '';
        catSelect.addEventListener('change', () => {
            _currentFilters.category = catSelect.value;
            renderFilteredHazards();
        });
    }

    const resetBtn = document.getElementById('filter-reset-btn');
    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            resetLevels(_activeLevels);
            _currentFilters = { category: '', barangay_id: '' };
            if (bgySelect) bgySelect.value = '';
            if (catSelect) catSelect.value = '';
            resetView();
            for (const id of ['landing-search-input', 'map-search-input']) {
                const input = document.getElementById(id);
                if (input) input.value = '';
            }
            for (const id of ['landing-autocomplete', 'map-autocomplete']) {
                const dropdown = document.getElementById(id);
                if (dropdown) {
                    dropdown.classList.remove('is-open');
                    dropdown.innerHTML = '';
                }
            }
            renderFilteredHazards();
        });
    }
    setupFilterTip();
    renderFilteredHazards();
}

function updateFilterChips() {
    const chips = document.querySelectorAll('.filter-bar .filter-chip');
    chips.forEach(c => {
        const selected = isLevelActive(_activeLevels, c.dataset.filter);
        c.classList.toggle('is-active', selected);
        c.setAttribute('aria-pressed', String(selected));
        if (c.dataset.filter === 'all') {
            c.title = selected ? S.map.hideAll : S.map.showAll;
        }
    });
    document.querySelectorAll('[data-remove-level]').forEach(button => {
        button.hidden = !_activeLevels.has(button.dataset.removeLevel);
        button.setAttribute('aria-label', (document.documentElement?.lang === 'tl' ? 'Itago: ' : 'Hide: ') + (S.map[button.dataset.removeLevel === 'high' ? 'heavy' : button.dataset.removeLevel === 'live' ? 'filterLive' : button.dataset.removeLevel] || button.dataset.removeLevel));
    });
}

function setupFilterTip() {
    const hint = document.getElementById('filter-hint');
    if (hint) {
        // Dismissal applies to this page load; refresh always restores the help.
        hint.hidden = false;
        document.getElementById('filter-hint-dismiss')?.addEventListener('click', () => {
            hint.hidden = true;
            document.querySelector('.level-switches')?.removeAttribute('aria-describedby');
        });
    }
}

function renderFilteredHazards() {
    updateFilterChips();
    const visible = filterHazards(_allHazards, _activeLevels, _currentFilters);
    renderHazards(visible);
    for (const id of ['hazard-empty-state', 'map-empty-state']) {
        const empty = document.getElementById(id);
        if (empty) empty.hidden = visible.length > 0 || (!_hazardsLoaded && _activeLevels.size > 0);
    }
}

async function loadHazards() {
    const version = ++_hazardLoadVersion;
    try {
        const hazards = await fetchHazards();
        if (version !== _hazardLoadVersion) return;
        _allHazards = hazards;
        _hazardsLoaded = true;
        renderFilteredHazards();
        updateLiveFireCounter(hazards.filter(hazard => hazard.status === 'active').length);
        window.dispatchEvent(new Event('hazards:updated'));
    } catch (err) {
        if (version !== _hazardLoadVersion) return;
        console.error('[App] Failed to load hazards:', err);
        showToast(S.errors.loadFailed, 'error');
    }
}

function updateLiveFireCounter(count) {
    const counterEl = document.getElementById('live-fire-counter');
    const textEl    = document.getElementById('live-counter-text');
    if (!counterEl || !textEl) return;

    if (count > 0) {
        textEl.textContent = S.map.liveCount(count);
        counterEl.classList.remove('is-hidden');
    } else {
        counterEl.classList.add('is-hidden');
    }
}

function setupNetworkStatus() {
    const badges = document.querySelectorAll('.offline-badge');
    const update = () => {
        const isOffline = !navigator.onLine;
        badges.forEach(b => {
            if (isOffline) b.classList.add('is-visible');
            else b.classList.remove('is-visible');
        });
        if (isOffline) {
            showToast('Operating in local offline mode.', 'warning');
        }
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    update();
}

export function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type === 'error' ? 'is-error' : (type === 'warning' ? 'is-warning' : '')}`;
    toast.textContent = message;

    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(8px)';
        toast.style.transition = 'all 0.3s ease';
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}

