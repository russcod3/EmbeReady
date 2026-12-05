import S from '../strings.js';
import { escapeHtml } from './utils.js';
import { fetchHazardDetail } from './api.js';
import { factorTotalLabel, riskCardsMarkup, initRiskCards } from './risk-cards.js';
import { assessmentRiskLabel, assessmentText, isPreparedAssessment } from './assessment-copy.js';
import { guidanceSectionsMarkup, contactSectionsMarkup } from './drawer-sections.js';
import { photoCaptionMarkup, photoPreviewUrl } from './hazard-photo-credits.js';
import { expandPhotoButton, openPhotoViewer } from './photo-viewer.js';

let _drawerEl = null;
let _closeBtn = null;
let _contentEl = null;
let _activeTimerInterval = null;
let _currentHazardId=null, _requestVersion=0, _cleanupCards=()=>{}, _assessmentKey="";
let _currentData = null;
let _refreshVersion = 0;
const resultKey=data=>`${data.hazard.status}:${data.hazard.verification_status}:${data.hazard.ai_status}:${data.assessment?.id||""}:${data.hazard.ai_error||""}:${data.assessment_request?.can_request}:${data.assessment_request?.code}:${data.assessment_request?.retry_after_seconds}`;

export function initDrawer() {
    _drawerEl = document.getElementById('hazard-drawer');
    if (!_drawerEl) return;

    _closeBtn = _drawerEl.querySelector('.drawer-close-btn');
    _contentEl = _drawerEl.querySelector('.drawer-inner');

    if (_closeBtn) {
        _closeBtn.addEventListener('click', closeDrawer);
    }

    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isDrawerOpen() && !document.querySelector('dialog[open]')) {
            closeDrawer();
        }
    });

    window.addEventListener('hazards:updated', () => { void refreshOpenHazard(); });
    window.addEventListener('language:changed', () => {
        if (!_currentData || !isDrawerOpen()) return;
        const scroll = _contentEl.scrollTop;
        const index = Number(_contentEl.querySelector('.factor-carousel')?.dataset.index || 0);
        renderHazardContent(_currentData, index);
        _contentEl.scrollTop = scroll;
    });
}

export function isDrawerOpen() {
    return _drawerEl && _drawerEl.classList.contains('is-open');
}

export function closeDrawer() {
    if (!_drawerEl) return;
    _requestVersion++;_currentHazardId=null;_currentData=null;_cleanupCards();
    _drawerEl.classList.remove('is-open');
    document.body.classList.remove('drawer-open');
    if (_activeTimerInterval) {
        clearInterval(_activeTimerInterval);
        _activeTimerInterval = null;
    }
}

async function refreshOpenHazard({ recheck = false } = {}) {
    if (!_currentHazardId || !isDrawerOpen()) return;
    const id = _currentHazardId, version = _requestVersion, refresh = ++_refreshVersion;
    const isCurrent = () => id === _currentHazardId && version === _requestVersion && refresh === _refreshVersion;
    try {
        const data = await fetchHazardDetail(id);
        if (!isCurrent() || (!recheck && resultKey(data) === _assessmentKey)) return;
        const scroll = _contentEl.scrollTop;
        const index = Number(_contentEl.querySelector('.factor-carousel')?.dataset.index || 0);
        renderHazardContent(data, index);
        _contentEl.scrollTop = scroll;
    } catch (error) {
        if (error.status === 404 && isCurrent()) closeDrawer();
    }
}

export async function openDrawer(hazardId) {
    if (!_drawerEl || !_contentEl) return;
    hazardId=Number(hazardId);

    if (_activeTimerInterval) {
        clearInterval(_activeTimerInterval);
        _activeTimerInterval = null;
    }

    const version=++_requestVersion;_currentHazardId=hazardId;_currentData=null;_cleanupCards();
    _contentEl.innerHTML = `
        <div style="padding: var(--space-8); text-align: center; color: var(--text-muted);">
            <div style="font-family: var(--font-display); font-size: var(--text-lg); text-transform: uppercase; margin-bottom: 8px;">
                ${S.drawer.loading}
            </div>
            <div style="font-family: var(--font-mono); font-size: var(--text-xs); color: var(--text-muted);">
                ${S.drawer.preparing}
            </div>
        </div>
    `;

    _drawerEl.classList.add('is-open');
    document.body.classList.add('drawer-open');

    try {
        const data = await fetchHazardDetail(hazardId);
        if(version!==_requestVersion)return;
        renderHazardContent(data);
    } catch (err) {
        if(version!==_requestVersion)return;
        _contentEl.innerHTML = `
            <div style="padding: var(--space-8); text-align: center; color: var(--risk-heavy-ink);">
                <div style="font-family: var(--font-display); font-size: var(--text-lg); margin-bottom: 8px;">
                    ${S.drawer.loadFailed}
                </div>
                <div style="font-size: var(--text-sm); color: var(--text-muted);">
                    ${escapeHtml(err.message || 'Server error')}
                </div>
            </div>
        `;
    }
}

function renderHazardContent({ hazard, assessment, assessment_request, plan, history, contacts }, cardIndex = 0) {
    const isLive = hazard.status === 'active';
    const wasLive = Boolean(hazard.active_started_at) || isLive;
    // Current and former live fires show emergency details without archived assessment scores.
    if (wasLive) assessment = null;
    const openSections = _currentData?.hazard.id === hazard.id
        ? [..._contentEl.querySelectorAll('details[data-drawer-section][open]')].map(section => section.dataset.drawerSection) : [];

    _currentData = { hazard, assessment, assessment_request, plan, history, contacts };
    _cleanupCards();
    _assessmentKey=resultKey(_currentData);
    if (_activeTimerInterval) {
        clearInterval(_activeTimerInterval);
        _activeTimerInterval = null;
    }

    const assessmentPending = ['queued', 'processing'].includes(hazard.ai_status);
    const assessmentEmptyTitle = wasLive ? S.drawer.liveReported : assessmentPending ? S.drawer.assessing : hazard.ai_status === 'not_started' ? (hazard.verification_status==='verified'?S.drawer.awaitingAdmin:S.drawer.awaitingVerification) : S.drawer.unavailable;
    const assessmentEmptyHelp = wasLive ? S.drawer.liveHelp : assessmentPending ? S.drawer.assessingHelp
        : hazard.ai_error === 'AI_HTTP_503' ? S.drawer.assessmentProviderBusy : S.drawer.retryHelp;
    const prepared = isPreparedAssessment(assessment);
    const confidenceLabel = {high:S.drawer.confidenceHigh,medium:S.drawer.confidenceMed,low:S.drawer.confidenceLow}[assessment?.confidence_level] || assessment?.confidence_level || '';
    const display = text => assessmentText(text, prepared);
    const scoreFactors = assessment?.display_factors || assessment?.factors;
    const displayFactors = scoreFactors && Object.fromEntries(Object.entries(scoreFactors).map(([key, factor]) => [key, { ...factor, reason: factor.reason ? display(factor.reason) : S.factors.more }]));

    const categoryLabel = hazard.category
        ? (S.categories[hazard.category] || hazard.category.replace(/_/g, ' '))
        : 'Uncategorized';

    // Seed artwork is not an uploaded incident photo.
    const photoSrc = wasLive && hazard.is_demo ? null : hazard.photo_url;

    let activeTimerHtml = '';
    if (isLive && hazard.active_started_at) {
        const started = new Date(hazard.active_started_at);
        const calcTime = () => {
            const diffMin = Math.max(0, Math.floor((Date.now() - started.getTime()) / 60000));
            if (diffMin < 60) return `${diffMin}m ago`;
            const hours = Math.floor(diffMin / 60);
            const remMin = diffMin % 60;
            return `${hours}h ${remMin}m ago`;
        };
        activeTimerHtml = `
            <div class="live-timer" id="drawer-live-timer">
                <span class="live-dot" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--risk-heavy);animation:pulse-dot 1s infinite;"></span>
                <span>Active since: ${calcTime()}</span>
            </div>
        `;
    }

    const factorTotal=factorTotalLabel(displayFactors);
    const factorsHtml=displayFactors?riskCardsMarkup(displayFactors):'';

    let historyHtml = '';
    if (history && history.length > 0) {
        historyHtml = `
            <div class="history-list">
                ${history.map(item => `
                    <div class="history-item">
                        <div class="history-item-title">${escapeHtml(display(item.incident_name))} (${item.incident_year || 'Historical'})</div>
                        <div class="history-item-meta">Severity: ${escapeHtml((item.severity || 'moderate').toUpperCase())}</div>
                        ${item.damage_notes ? `<div class="history-item-notes">${escapeHtml(display(item.damage_notes))}</div>` : ''}
                    </div>
                `).join('')}
            </div>
        `;
    } else {
        historyHtml = `<div class="history-empty-state"><span class="history-empty-icon" aria-hidden="true">×</span><span>${S.drawer.noHistory}</span></div>`;
    }

    const verification = S.drawer.verification?.[hazard.verification_status];
    _contentEl.innerHTML = `
        <!-- HEADER -->
        <div class="drawer-header">
            <div class="drawer-badges">
                ${!wasLive ? `<span class="badge badge-${hazard.risk_level || 'pending'}">${S.map[hazard.risk_level] || (assessment ? S.drawer.moreEvidence : S.drawer.unavailable)}</span>` : ''}
${!wasLive&&!assessment?.assessed_level&&hazard.reported_level?`<span class="badge badge-demo">${S.drawer.reporterSelected}</span>`:''}
                <span class="badge badge-${hazard.status}">${hazard.status === 'active' ? S.map.filterLive : S.statuses[hazard.status] || hazard.status}</span>

                ${verification ? `<span class="badge badge-${hazard.verification_status === 'verified' ? 'verified' : 'demo'}">${escapeHtml(verification)}</span>` : ''}
            </div>
            <h2 class="drawer-title">${escapeHtml(hazard.title)}</h2>
            <div class="drawer-ref">Ref: ${escapeHtml(hazard.ref_code)}</div>
            ${activeTimerHtml}
        </div>

        <!-- PHOTO SECTION -->
        <div class="hazard-photo-wrap">
            ${photoSrc ? `<img src="${escapeHtml(photoPreviewUrl(photoSrc))}" decoding="async"
                 class="hazard-photo"
                 alt="${escapeHtml(hazard.title)}"
 />` : ''}
            <div class="photo-placeholder" style="display:${photoSrc?'none':'flex'};">
                <span class="photo-placeholder-icon">📷</span>
                <div class="photo-placeholder-text${wasLive && !photoSrc ? ' no-photo-uploaded' : ''}">
                    ${wasLive && !photoSrc ? S.drawer.noPhotoUploaded : `${S.drawer.photoUnavailable}<br><span>${S.drawer.photoHint}</span>`}
                </div>
            </div>
            ${photoSrc ? expandPhotoButton(hazard.title) : ''}
        </div>

        ${photoSrc ? photoCaptionMarkup(photoSrc,hazard.ref_code) : ''}

        <!-- DETAILS / LOCATION -->
        <div class="drawer-section">
            <div class="drawer-section-label">${S.drawer.locationTitle}</div>
            <div class="drawer-meta-grid" style="margin-bottom:var(--space-3);">
                <div class="drawer-meta-item">
                    <span class="drawer-meta-key">${S.drawer.barangayLabel}</span>
                    <span class="drawer-meta-val">${escapeHtml(hazard.barangay_name)}</span>
                </div>
                <div class="drawer-meta-item">
                    <span class="drawer-meta-key">${S.drawer.classification}</span>
                    <span class="drawer-meta-val" style="text-transform:capitalize;">${escapeHtml(hazard.barangay_classification || 'Urban')}</span>
                </div>
                <div class="drawer-meta-item">
                    <span class="drawer-meta-key">${S.drawer.categoryLabel}</span>
                    <span class="drawer-meta-val">${escapeHtml(categoryLabel)}</span>
                </div>
                <div class="drawer-meta-item">
                    <span class="drawer-meta-key">${S.drawer.coordinates}</span>
                    <span class="drawer-meta-val" style="font-family:var(--font-mono);font-size:12px;">${parseFloat(hazard.lat || 0).toFixed(4)}°N, ${parseFloat(hazard.lng || 0).toFixed(4)}°E</span>
                </div>
            </div>
            ${hazard.address ? `
                <div style="font-size:var(--text-sm);color:var(--text-on-light);margin-bottom:var(--space-2);">
                    <strong>${S.drawer.addressLabel}:</strong> ${escapeHtml(hazard.address)}
                </div>
            ` : ''}
            ${hazard.description ? `
                <div class="drawer-description" style="font-size:var(--text-sm);color:var(--text-on-light-2);line-height:1.6;">
                    ${escapeHtml(display(hazard.description))}
                </div>
            ` : ''}
        </div>

        <!-- RISK ASSESSMENT -->
        ${!wasLive ? `<section class="risk-panel" aria-label="Risk assessment">
        ${assessment ? `
            <div class="risk-overview">
                <strong>${escapeHtml(assessmentRiskLabel(assessment))}</strong>
                ${confidenceLabel?`<span>${escapeHtml(confidenceLabel)}</span>`:''}
                ${factorTotal?`<span class="risk-factor-total">${escapeHtml(factorTotal)}</span>`:''}
            </div>
            ${factorsHtml}
            <p class="risk-summary">${escapeHtml(display(assessment.reasoning_summary))}</p>
            <p class="risk-disclaimer">${S.drawer.disclaimer} ${assessment.action_priority==='immediate'?S.drawer.immediate:''}</p>
            ${assessment.missing_information?.length?`<div class="risk-missing"><strong>${S.drawer.unknown}</strong><br>${assessment.missing_information.map(item => escapeHtml(display(item))).join(' · ')}</div>`:''}
        ` : `<div class="assessment-empty"><strong>${assessmentEmptyTitle}</strong><p>${assessmentEmptyHelp}</p></div>`}
        </section>` : ''}

        ${guidanceSectionsMarkup(plan, { isFireIncident: wasLive, evacuationSite: hazard.evacuation_center_name, formatText: display })}

        <!-- FIRE HISTORY -->
        <div class="drawer-section drawer-fire-history">
            <div class="drawer-section-label">${S.drawer.historyTitle}</div>
            ${historyHtml}
        </div>

        ${contactSectionsMarkup(contacts)}
    `;
    for (const key of openSections) {
        const section = _contentEl.querySelector(`details[data-drawer-section="${key}"]`);
        if (section) section.open = true;
    }

    const photo = _contentEl.querySelector('.hazard-photo');
    const expand = _contentEl.querySelector('.hazard-photo-expand');
    const fallback = () => { photo.style.display = 'none'; photo.nextElementSibling.style.display = 'flex'; if(expand) expand.hidden=true; };
    if (photo) {
        const open = () => openPhotoViewer({src:photoSrc,title:hazard.title,reference:hazard.ref_code,trigger:expand});
        photo.addEventListener('click',open);
        expand?.addEventListener('click',open);
        photo.addEventListener('error', fallback);
        if (photo.complete && !photo.naturalWidth) fallback();
    }

    _contentEl.querySelectorAll('.is-placeholder').forEach(link => { link.setAttribute('aria-disabled', 'true'); link.addEventListener('click', e => e.preventDefault()); });
    const riskPanel = _contentEl.querySelector('.risk-panel');
    if (riskPanel) _contentEl.querySelector('.drawer-header').after(riskPanel);
    if(displayFactors)_cleanupCards=initRiskCards(_contentEl,displayFactors,cardIndex);

    if (isLive && hazard.active_started_at) {
        _activeTimerInterval = setInterval(() => {
            const timerEl = document.getElementById('drawer-live-timer');
            if (!timerEl) return;
            const started = new Date(hazard.active_started_at);
            const diffMin = Math.max(0, Math.floor((Date.now() - started.getTime()) / 60000));
            let text = `${diffMin}m ago`;
            if (diffMin >= 60) {
                const hours = Math.floor(diffMin / 60);
                const remMin = diffMin % 60;
                text = `${hours}h ${remMin}m ago`;
            }
            timerEl.innerHTML = `
                <span class="live-dot" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--risk-heavy);animation:pulse-dot 1s infinite;"></span>
                <span>Active since: ${text}</span>
            `;
        }, 30000);
    }
}

