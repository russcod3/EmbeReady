# EmbeReady security implementation

## Update: admin-only assessments (4 December 2026)

This section supersedes the public AI retry and automatic assessment behavior described in the historical November implementation below. New assessments use local Qwen through Ollama.

- Public report submission saves without queueing a model request. Ownership cookies still protect report actions, but do not authorize assessments.
- `POST /api/assessments/:id/try` and public `/start` requests with `retry: true` return HTTP 403. Saved-result loading and status remain available without model calls.
- Authenticated admins use `POST /api/admin/assessments/:id/try`, or `/api/admin/assessments/batch` with 1–24 distinct numeric hazard IDs. Same-origin and JSON protections apply. Admin identity and accepted IDs are logged server-side.
- First attempts and retries require a saved `validated` human review of the latest genuine submission. Pending, needs-verification, training and dismissed reports cannot start model work, including through forced enqueue, supervisor retries or the local reassessment command. Verification alone never queues an assessment.
- Verification is rechecked before a queued attempt, before each provider request (including repairs), and before publishing a new result. Withdrawal while queued consumes no model attempt; an already-running request cannot be undone, but its result is not published after withdrawal.
- First attempts and retries obey report eligibility, cooldowns, attempt limits, the durable daily request budget and bounded single-worker queue. Saved completed results cannot be replaced by these actions. Rejected requests do not consume model attempts.
- The admin UI exposes assessment actions only for verified reports, explains verification requirements on pending reports, supports selection and batch assessment, disables repeated requests, and polls an open assessment panel without replacing verification notes. AI assessments never change moderation decisions. Existing supervisor-only bulk retries retain their role check.
- The service rejects model queueing without explicit trusted admin/operator authority. The local `npm run reassess` command remains an explicit server-operator action; web requests cannot invoke it.
- These changes do not modify existing report data or migrate the database schema.


Implemented on 30 November 2026. These changes protect photo uploads, report-action updates, and Gemini assessments while retaining anonymous reporting, the existing screens, and the report animation sequence. Emergency contacts and live-fire pin submission remain available without Gemini.

## Implemented protections

| Area | Protection | Main files |
| --- | --- | --- |
| Upload dependencies | Multer is pinned to 2.5.0. Sharp 0.35.6 is a direct, pinned dependency for image decoding. | `package.json`, `package-lock.json` |
| Upload handling | Bounded multipart parsing, matching image signatures and MIME types, complete pixel decoding, dimension limits, bounded decoding concurrency, and persistence only after validation. | `server/report-uploads.js`, `server/routes/reports.js`, `server/reporter-followups.js` |
| Report ownership | A private browser credential authorizes updates. The public reference number cannot authorize an update. | `server/report-access.js`, `server/schema.sql`, `public/js/api.js` |
| AI retries and usage | Public retries are limited to reports owned by the browser. Bulk retries require a supervisor or owner account. Cooldowns, lifetime attempt limits, a bounded queue, and a durable daily request ceiling apply. | `server/assessment-limits.js`, `server/assessment-service.js`, `server/routes/assessments.js`, `server/routes/admin.js`, `server/ai/index.js` |

The dependency tree also uses body-parser 1.20.9 and qs 6.16.2, which include the applicable parser fixes. A package override makes the existing Transformers photo scanner use the same patched Sharp 0.35.6 decoder instead of its older nested copy. The scanner's image decoding, RGB conversion, and resizing are covered by the security suite.

## Photo uploads

The main report form accepts one JPEG, PNG, or WebP image up to 5 MiB by default. The private follow-up form accepts one image up to 3 MiB, or the configured main limit when that is lower.

The parser accepts at most 32 text fields and 34 multipart parts for a main report, and 3 text fields and 5 parts for a private follow-up. Field names are limited to 64 characters. Main field values are limited to 16 KiB and follow-up field values to 3,000 bytes. Nested field names and array notation are rejected. Application validation continues to apply the tighter limits for titles, descriptions, observations, and replies.

Validation checks the declared MIME type against the image signature before invoking the decoder. Sharp then reads the image metadata and decodes all pixels with a 10-second processing timeout. A matching header alone cannot make a truncated or corrupt file valid. Images must contain one frame and stay within both the pixel-count and edge-length limits.

At most two image validations run at once by default. An additional validation receives HTTP 503 with `Retry-After: 5`. Malformed multipart requests, invalid images, excessive fields, and files over the upload limit receive HTTP 400.

Main report uploads remain in bounded memory until the honeypot, form, barangay, and image checks pass. Accepted files receive a random server-generated name. A failed database transaction removes the new file and rolls back the report and hazard rows. Honeypots and invalid forms never create a disk file. Private follow-up images remain in the database behind the existing private-link and admin access checks.

Accepted image bytes are preserved for review and the existing photo scanner. These changes do not strip EXIF/GPS metadata or move previously public report photos into private storage. Those require a separate media-privacy change.

## Private report ownership

The server creates a 256-bit random browser credential when a browser first submits a report. Subsequent submissions from that browser reuse a recognized, unexpired credential. An unknown caller-supplied cookie is replaced with a server-generated value.

Only its SHA-256 hash is stored in `report_access`, alongside each report ID and expiry. The raw credential is sent in an HttpOnly, SameSite Strict cookie and never returned in report JSON, placed in a URL, or stored in page JavaScript storage. API requests explicitly use same-origin credentials.

| Connection | Cookie | Properties |
| --- | --- | --- |
| Local HTTP | `embeready_reporter` | HttpOnly, SameSite Strict, Path `/api` |
| HTTPS | `__Host-embeready_reporter` | HttpOnly, SameSite Strict, Secure, Path `/`, no Domain attribute |

Each report's ownership grant lasts 30 days by default. Submitting a new report refreshes the browser cookie but does not extend older database grants. Clearing cookies, using another browser, expiry, or changing between HTTP and HTTPS does not grant access to earlier reports. Public report references remain usable for public lookup, without exposing the private credential.

`POST /api/reports/:ref/action` now requires the matching, unexpired browser credential, JSON content, and a valid action (`bfp`, `barangay`, or `none`). Missing, expired, or unrelated ownership receives HTTP 403. Cross-origin browser requests and `Origin: null` are rejected. Cross-site Fetch Metadata is also rejected. Clients without browser origin headers still need the private cookie and JSON content.

Existing reports created before this implementation retain their data. They do not acquire ownership grants automatically: knowing a reference number cannot reclaim ownership. Admin review and authorized bulk assessment retries remain available.

## Gemini retries and resource limits

### Public and administrative endpoints

| Endpoint | Behavior |
| --- | --- |
| `POST /api/assessments/start` with `{ "retry": false }` | Loads prepared/saved results without starting Gemini calls. |
| `POST /api/assessments/start` with `{ "retry": true }` | Requires a reporter cookie and considers only that browser's failed community reports with unexpired grants. |
| `GET /api/assessments/status` | Returns progress plus the caller's `retryable` count and `retry_after_seconds`. Responses use `Cache-Control: no-store`. |
| `POST /api/admin/assessments/retry` with `{}` | Requires an authenticated supervisor or owner. Returns HTTP 202 and an `accepted` job count. Ordinary reviewer accounts receive HTTP 403. |

The existing public Retry button stays in place. It is enabled when that browser owns an eligible failed report and is disabled otherwise, with an English or Tagalog explanation in its title. The page refreshes eligibility after a reported cooldown. Retrying cannot start jobs for another browser's reports.

Retries return HTTP 202 even when no job is eligible; this means the request was considered, not that a provider call was made. A request without any reporter credential receives HTTP 403. The public start endpoint remains limited to 20 requests per minute per IP, and the admin bulk endpoint to 5 per minute per IP.

### Durable controls

There are two running assessment workers. The pending queue holds at most 50 jobs by default. A report still saves successfully when the queue or provider budget is exhausted; its assessment remains unavailable with the appropriate error code. No fabricated assessment replaces a failed provider result.

The default cooldown is 300 seconds between started assessment jobs for a report. The default lifetime limit is three job attempts per report, including the initial assessment. These attempt records survive restarts. Queued work that is cleared before starting does not consume a report attempt.

Every actual Gemini HTTP request reserves one unit from `ai_daily_usage` immediately before the request. Provider retries and output-repair requests count individually; one assessment job can consume more than one unit. Failed network requests also consume their reservation. The default daily ceiling is 200 requests and resets at midnight UTC, which is 08:00 in the Philippines. An atomic database increment enforces the ceiling across workers and restarts.

Bulk admin retries and `npm run reassess` use the same queue, cooldown, attempt, and request limits. The `force` option does not bypass those limits. Prepared demo results, preserved historical Gemini results, and live-fire reports do not consume assessment requests through the public retry flow.

The daily ceiling limits request count, not a currency amount. Configure provider billing alerts separately. The queue and its two-worker concurrency are held in one Node process; multiple application instances need a shared worker queue for a global concurrency limit. Instances sharing the same SQLite database share the durable request counter.

### Assessment error codes

| Code | Meaning and recovery |
| --- | --- |
| `AI_RETRY_COOLDOWN` | Wait for the configured cooldown. |
| `AI_ATTEMPT_LIMIT` | The lifetime attempt allowance was reached. An operator must review the failure and adjust the configured allowance if another attempt is justified. |
| `AI_QUEUE_LIMIT` | The pending queue is full. Retry after capacity becomes available. |
| `AI_DAILY_LIMIT` | The UTC daily request ceiling was reached. Retry after the reset, or review and deliberately adjust the configured limit. |
| `AI_NOT_CONFIGURED` | Configure the provider on the server before retrying. |

Existing provider error codes and the shared-outage circuit breaker remain in use. A server restart marks work from the previous process unavailable for an explicit, authorized retry.

## Configuration

Copy the relevant settings from `.env.example` into the deployment environment. Defaults apply when a setting is absent. Numeric settings must be positive integers; invalid values stop startup rather than silently disabling a control.

| Setting | Default | Meaning |
| --- | --- | --- |
| `MAX_UPLOAD_MB` | `5` | Main upload size in MiB; permitted range 1–20. |
| `MAX_IMAGE_PIXELS` | `20000000` | Maximum decoded pixel count; permitted maximum 50 million. |
| `MAX_IMAGE_DIMENSION` | `12000` | Maximum width or height in pixels; permitted maximum 20,000. |
| `IMAGE_VALIDATION_CONCURRENCY` | `2` | Concurrent decoders per process; permitted maximum 8. |
| `REPORT_TOKEN_TTL_DAYS` | `30` | Lifetime of new report ownership grants; permitted maximum 365. |
| `AI_MAX_QUEUE` | `50` | Pending jobs per process, in addition to running workers; permitted maximum 1,000. |
| `AI_DAILY_REQUEST_LIMIT` | `200` | Provider HTTP attempts per UTC day; permitted maximum 100,000. |
| `AI_RETRY_COOLDOWN_SECONDS` | `300` | Minimum interval between started jobs for a report; permitted maximum 86,400. |
| `AI_MAX_ATTEMPTS_PER_REPORT` | `3` | Lifetime started jobs per report; permitted maximum 100. |
| `PUBLIC_ORIGIN` | Derived from the request | Optional canonical origin, such as `https://your-domain.example`, for origin verification. |

`REPORT_UPLOAD_DIR` sets the directory where EmbeReady saves and reads public report photos. Normal operation uses `public/uploads/user`. On a host with a persistent disk, set `DB_PATH` and `REPORT_UPLOAD_DIR` to paths on that disk. Copy existing public report photos to the configured directory so their saved URLs still resolve. Keep this directory dedicated to report photos.

## Installation and migration

1. Back up the application database and user uploads before deployment.
2. Use Node.js 20.9 or later; Node.js 24 is recommended. Install the lockfile with `npm ci --include=optional` so Sharp has its platform binaries.
3. Configure the desired limits and, for public deployment, the canonical `PUBLIC_ORIGIN`.
4. Restart the Node server. Schema initialization adds `report_access`, `assessment_attempts`, and `ai_daily_usage` with their indexes. Existing reports and assessments are retained.
5. Verify that a new report saves, its contact selection works in the submitting browser, and a different browser cannot update it.

A running server keeps its previously loaded JavaScript until restarted. Browser and backend code should be deployed together so Retry eligibility reflects the new API response.

For HTTPS behind a reverse proxy, configure `TRUST_PROXY` for the actual trusted ingress and verify that Express recognizes the original HTTPS connection. This is required for Secure cookies and the HTTPS cookie prefix. Keep the app's backend port inaccessible through untrusted paths. HTTPS, administrative MFA, production credential rotation, broader monitoring, and backup scheduling remain separate deployment tasks.

## Verification

Run:

```powershell
npm run test:security
npm test
```

The security suite uses a temporary database and upload directory, local HTTP servers, synthetic images, and mocked Gemini transport. It verifies accepted formats, byte preservation, corrupt images, MIME mismatches, image limits, multipart limits, malformed requests, honeypot rejection, rollback cleanup, private cookie properties, cross-browser authorization, origin checks, retry scope, cooldowns, lifetime attempt limits, queue bounds, supervisor authorization, and daily-budget persistence in a second Node process.

The full suite also checks report field sequencing, animations, live-fire behavior, existing Gemini results, admin review, private follow-ups, map filtering, translations, and photo viewing. It does not spend real Gemini quota or open the normal application database.

Results on 30 November 2026:

| Check | Result |
| --- | --- |
| Full regression suite | 93 tests passed, 0 failed. |
| Security cases within the full suite | 15 tests passed, including scanner compatibility and Retry eligibility. |
| `npm audit --omit=dev` | 0 reported production dependency vulnerabilities. This is the advisory database result on the verification date. |
| Browser smoke test | The existing sequential hazard form saved a synthetic report and opened the contacts panel. Retry was disabled for an unowned fixture, enabled for the submitting browser's eligible report, and disabled again after that report completed. The unowned fixture remained unavailable. |

The browser smoke test used a fresh temporary database and a mocked provider with a one-second test cooldown. Normal defaults remain those listed above.

## References

- [Multer security advisories](https://github.com/expressjs/multer/security/advisories)
- [OWASP file upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
- [Sharp constructor and input limits](https://sharp.pixelplumbing.com/api-constructor/)
- [OWASP resource consumption guidance](https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/)
