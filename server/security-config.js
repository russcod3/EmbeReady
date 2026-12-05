'use strict';

function positiveInteger(name, fallback, maximum = Number.MAX_SAFE_INTEGER) {
    const value = process.env[name] === undefined ? fallback : Number(process.env[name]);
    if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
        throw new Error(`${name} must be a positive integer no greater than ${maximum}.`);
    }
    return value;
}

module.exports = {
    tokenDays: positiveInteger('REPORT_TOKEN_TTL_DAYS', 30, 365),
    uploadBytes: positiveInteger('MAX_UPLOAD_MB', 5, 20) * 1024 * 1024,
    imagePixels: positiveInteger('MAX_IMAGE_PIXELS', 20000000, 50000000),
    imageDimension: positiveInteger('MAX_IMAGE_DIMENSION', 12000, 20000),
    imageConcurrency: positiveInteger('IMAGE_VALIDATION_CONCURRENCY', 2, 8),
    queueSize: positiveInteger('AI_MAX_QUEUE', 50, 1000),
    dailyRequests: positiveInteger('AI_DAILY_REQUEST_LIMIT', 200, 100000),
    retryCooldown: positiveInteger('AI_RETRY_COOLDOWN_SECONDS', 300, 86400),
    attemptsPerReport: positiveInteger('AI_MAX_ATTEMPTS_PER_REPORT', 3, 100),
    extraAttemptReportRef: process.env.AI_EXTRA_ATTEMPT_REPORT_REF?.trim() || null
};
