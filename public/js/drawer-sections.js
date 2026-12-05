import S from '../strings.js';
import { escapeHtml } from './utils.js';

const chevron = '<svg class="drawer-accordion-chevron" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const accordion = (key, title, body, extraClass = '') => `<details class="drawer-section drawer-accordion ${extraClass}" data-drawer-section="${key}"><summary class="drawer-accordion-summary"><span>${escapeHtml(title)}</span>${chevron}</summary><div class="drawer-accordion-body">${body}</div></details>`;

function stepsMarkup(steps, formatText, prohibited = false) {
    if (!steps?.length) return `<p class="drawer-section-empty">${S.drawer.noSteps}</p>`;
    return `<div class="plan-steps">${steps.map((step, index) => `<div class="plan-step"><span class="plan-step-num">${prohibited ? '✕' : String(index + 1).padStart(2, '0')}</span><span>${escapeHtml(formatText(step))}</span></div>`).join('')}</div>`;
}

export function guidanceSectionsMarkup(plan, { isFireIncident = false, evacuationSite = '', formatText = String } = {}) {
    if (!plan) return '';
    const precautions = `
        <h3 class="precaution-subheading">${S.drawer.whatToDo}</h3>${stepsMarkup(plan.what_to_do, formatText)}
        <h3 class="precaution-subheading">${S.drawer.whatNotToDo}</h3>${stepsMarkup(plan.what_not_to_do, formatText, true)}`;
    if (isFireIncident) return accordion('precautions', S.drawer.preparedness, precautions, 'plan-section');
    const emergency = `${stepsMarkup(plan.emergency_steps, formatText)}
        <h3 class="precaution-subheading">${S.drawer.tabEvacuation}</h3>${stepsMarkup(plan.evacuation_tips, formatText)}
        ${plan.local_context_notes ? `<div class="plan-local-note">${escapeHtml(plan.local_context_notes)}</div>` : ''}
        ${evacuationSite ? `<div class="plan-local-note"><strong>${S.drawer.listedEvacuationSite}:</strong> ${escapeHtml(evacuationSite)}<p>${S.drawer.confirmEvacuationSite}</p></div>` : ''}`;
    return accordion('precautions', S.drawer.preparedness, precautions, 'plan-section') + accordion('emergency', S.drawer.emergencyInstructions, emergency, 'emergency-section');
}

export function groupDrawerContacts(contacts = []) {
    const groups = { hotline: [], local: [], firePolice: [], medical: [] };
    for (const contact of contacts) {
        const phone = String(contact.phone_dialable || contact.phone || contact.phone_display || '').replace(/[^0-9+]/g, '');
        const type = String(contact.agency_type || contact.contact_type || '').toLowerCase();
        if (phone === '911') groups.hotline.push(contact);
        else if (/hospital|medical|health|ambulance|red[ -]?cross|clinic/.test(type)) groups.medical.push(contact);
        else if (/police|pnp|bfp|fire|brigade/.test(type)) groups.firePolice.push(contact);
        else groups.local.push(contact);
    }
    return groups;
}

function contactRow(contact, hotline = false) {
    const name = contact.name || contact.facility_name || S.drawer.unnamedContact;
    let phone = String(contact.phone || contact.phone_display || contact.phone_dialable || '');
    const unavailable = !phone || /REPLACE-ME|09XX/.test(phone) || Boolean(contact.is_placeholder);
    const sample = unavailable && /^\+?\d{7,15}$/.test(phone.replace(/[()\s-]/g, ''));
    const dial = String(contact.phone_dialable || phone).replace(/[^0-9+]/g, '');
    const localDigits = value => value.replace(/\D/g, '').replace(/^63(?=\d{9,10}$)/, '0');
    // Displayed numbers match the call target when their digits differ.
    if (!unavailable && dial && localDigits(phone) !== localDigits(dial)) phone = dial;
    const meta = [contact.agency_type || contact.contact_type, contact.jurisdiction].filter(Boolean).join(' · ');
    const action = unavailable
        ? `<span class="contact-call-btn is-placeholder" aria-disabled="true" title="${escapeHtml(sample ? S.flow.sampleNote : S.drawer.placeholderWarn)}">${sample ? S.flow.sampleContact : S.drawer.unconfigured}</span>`
        : `<a href="tel:${dial}" class="contact-call-btn" aria-label="${escapeHtml(S.drawer.callBtn(name))}">${S.drawer.call}</a>`;
    return `<div class="contact-item ${hotline ? 'drawer-hotline' : ''}"><div class="contact-info"><div class="contact-name">${escapeHtml(name)}</div>${meta && !hotline ? `<div class="contact-type">${escapeHtml(meta)}</div>` : ''}<div class="contact-phone">${escapeHtml(phone || S.drawer.unconfigured)}</div></div>${action}</div>`;
}

export function contactSectionsMarkup(contacts = []) {
    const groups = groupDrawerContacts(contacts);
    const cards = [['local', S.drawer.localAuthority], ['firePolice', S.drawer.firePolice], ['medical', S.drawer.medical]].map(([key, title]) => `<section class="drawer-contact-card" aria-label="${escapeHtml(title)}"><h3>${escapeHtml(title)}</h3><div class="contacts-grid">${groups[key].length ? groups[key].map(contact => contactRow(contact)).join('') : `<p class="drawer-section-empty">${S.drawer.noContacts}</p>`}</div></section>`).join('');
    return accordion('contacts', S.drawer.contactsTitle, `${groups.hotline.slice(0, 1).map(contact => contactRow(contact, true)).join('')}<div class="drawer-contact-groups">${cards}</div>`, 'emergency-contacts-section');
}
