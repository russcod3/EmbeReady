'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { loadFrontend, element } = require('./frontend-helpers');

test('public progress never offers retries even if a stale response advertises eligibility', () => {
    const nodes = { 'assessment-progress-text': element(), 'assessment-retry': element() };
    const { exports: page, context } = loadFrontend('public/js/app.js', ['renderAssessmentProgress'], {
        document: { addEventListener() {}, getElementById: id => nodes[id] || null },
        window: { addEventListener() {} },
        createActiveLevels: () => new Set(),
        S: { map: { retry: 'Retry', retryEligibility: 'Only eligible reports from this browser.',
            awaiting: () => 'Awaiting assessment', ready: () => 'Ready' } }
    });
    for (const [retryable, expected] of [[0, true], [1, true], [0, true]]) {
        vm.runInContext(`_assessmentProgress={completed:0,queued:0,processing:0,unavailable:2,retryable:${retryable}}`, context);
        page.renderAssessmentProgress();
        assert.equal(nodes['assessment-retry'].disabled, expected);
        assert.equal(nodes['assessment-retry'].hidden,true);
        assert.equal(nodes['assessment-retry'].title, expected ? 'Only eligible reports from this browser.' : 'Retry');
        assert.equal(nodes['assessment-progress-text'].textContent, 'Awaiting assessment');
    }
});
