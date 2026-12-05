import S from '../strings.js';
import { escapeHtml } from './utils.js';

export function assessmentActionMessage(action) {
    if (action?.code === 'AI_RETRY_COOLDOWN') {
        const seconds = Math.ceil(action.retry_after_seconds);
        if (seconds > 0) {
            const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
            return S.drawer.assessmentRetryIn(time);
        }
        return S.drawer.assessmentChecking;
    }
    const messages={
        AI_NOT_OWNER:S.drawer.assessmentNotOwner,
        AI_NOT_CONFIGURED:S.drawer.assessmentUnavailable,
        AI_ATTEMPT_LIMIT:S.drawer.assessmentAttemptLimit,
        AI_DAILY_LIMIT:S.drawer.assessmentDailyLimit,AI_QUEUE_LIMIT:S.drawer.assessmentQueueFull
    };
    return messages[action?.code]||'';
}

export function assessmentActionMarkup(action,busy=false) {
    if(!action?.eligible)return '';
    const pending=busy||['queued','processing'].includes(action.state);
    const coolingDown = action.code === 'AI_RETRY_COOLDOWN';
    return `<div class="assessment-action"><button type="button" class="assessment-try-button" data-try-assessment
        ${busy||!action.can_request?'disabled':''} aria-busy="${pending}">${escapeHtml(pending?S.drawer.assessmentStarting:S.drawer.tryAssessment)}</button>
        <p class="assessment-action-status" ${coolingDown ? 'role="timer" data-assessment-countdown' : 'role="status"'}>${escapeHtml(assessmentActionMessage(action))}</p></div>`;
}
