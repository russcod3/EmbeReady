import { createEmberPuppet } from './ember-puppet.js';

const ACKNOWLEDGEMENT_KEY = 'embeready-responsible-entry-v2';
let accepted = false;
let pendingEntry = null;
let dialog;
let acknowledgement;
let policyAcknowledgement;
let continueButton;

export function initResponsibleEntry() {
    dialog = document.getElementById('responsible-entry-dialog');
    acknowledgement = document.getElementById('responsible-entry-acknowledgement');
    policyAcknowledgement = document.getElementById('responsible-entry-policy-acknowledgement');
    continueButton = document.getElementById('responsible-entry-continue');
    try { accepted = sessionStorage.getItem(ACKNOWLEDGEMENT_KEY) === 'accepted'; } catch {}

    document.getElementById('responsible-entry-ember').append(createEmberPuppet('entry-peek-puppet'));
    const updateContinue = () => {
        continueButton.disabled = !(acknowledgement.checked && policyAcknowledgement.checked);
    };
    acknowledgement.addEventListener('change', updateContinue);
    policyAcknowledgement.addEventListener('change', updateContinue);
    document.getElementById('responsible-entry-form').addEventListener('submit', event => {
        event.preventDefault();
        if (!acknowledgement.checked || !policyAcknowledgement.checked) return;
        accepted = true;
        try { sessionStorage.setItem(ACKNOWLEDGEMENT_KEY, 'accepted'); } catch {}
        const enter = pendingEntry;
        pendingEntry = null;
        dialog.close();
        enter?.();
    });
    document.getElementById('responsible-entry-back').addEventListener('click', () => {
        pendingEntry = null;
        dialog.close();
    });
    dialog.addEventListener('cancel', () => { pendingEntry = null; });
    dialog.addEventListener('close', () => {
        if (!accepted && !dialog.open) pendingEntry = null;
    });
}

export function requestResponsibleEntry(enter) {
    if (accepted) { enter(); return; }
    pendingEntry = enter;
    if (!dialog.open) {
        acknowledgement.checked = false;
        policyAcknowledgement.checked = false;
        continueButton.disabled = true;
        dialog.showModal();
    }
}
