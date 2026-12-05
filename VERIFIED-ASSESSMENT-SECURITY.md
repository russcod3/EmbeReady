# Verified Report AI Assessment Security

**Project:** EmbeReady

**Implemented:** 4 December 2026

**Audience:** Administrators, developers, and maintainers

EmbeReady requires a saved human verification decision before an authenticated administrator can request a new AI assessment. Public submissions do not start Qwen. This prevents an unreviewed or fake submission from automatically consuming model resources.

The implemented workflow is:

```text
Resident submits a report
          |
          v
Report saved without an AI request
          |
          v
Administrator reviews and saves a Verified decision
          |
          v
Administrator explicitly requests an individual or batch assessment
          |
          v
Backend checks authorization, verification, and resource limits
          |
          v
Qwen assesses the report through local Ollama
          |
          v
Saved assessment becomes available on the public website
```

Saving a verification decision does not start AI work. Opening the admin page does not start AI work either. An administrator must explicitly choose an assessment action.

## Security purpose

Without a verification requirement, someone could submit invented hazards and cause Qwen to process them automatically. Moving automatic processing into the admin page would still consume resources when that page picked up the submissions.

EmbeReady separates three decisions: accepting a submission, verifying the reported hazard, and requesting an AI assessment. Successful submission or knowledge of a report reference does not authorize model use. The browser credential that protects a resident's report actions does not grant AI access.

## Assessment eligibility

| Report condition | Can an admin start an assessment? |
| --- | --- |
| Newly submitted or pending human review | No |
| Marked Needs verification | No |
| Saved as Verified | Yes, when the remaining eligibility and resource checks pass |
| Marked as fake or dismissed | No |
| Current or former live fire | No |
| Prepared example or training report | No |
| Already queued or processing | No additional request |
| Already has a completed saved assessment | No replacement through the individual or selected batch actions |

The UI label **Verified** corresponds to the stored review decision `validated`. The backend reads this decision from `report_reviews`; it does not accept a client-supplied `verified` flag as proof.

For a hazard with multiple submissions, the latest non-honeypot submission must have a saved `validated` decision. Verification of an earlier submission cannot authorize a newer unreviewed submission. A dismissed submission associated with the hazard also blocks new assessment work.

Existing saved assessments remain available according to the site's normal visibility rules. This feature does not delete historical results. Reports marked fake remain hidden from the public map under the existing moderation rules.

## Administrator workflow

1. Sign in to `/admin` and open a report under **Needs review**.
2. Check the submitted details using human observations or other appropriate sources. AI is not used to establish the initial verification decision.
3. Choose **Mark as verified** and confirm the decision.
4. Open the report under **Verified**, then choose **Run AI Assessment**. For an eligible failed result, choose **Run AI Assessment**.
5. To assess several verified reports, click blank space inside each eligible card or focus the card and press Space. A highlighted border and check mark show selection. The card’s **Run AI Assessment** button starts only that report and does not toggle selection. Alternatively, choose **Select verified on this page**, then **Run AI for selected**. A selected batch accepts at most 24 distinct hazard IDs.

Pending reports show **Verify before AI** in the list and explain the verification requirement in their details. They have no usable assessment action or batch selection control. The backend enforces the same restriction even if someone manually sends an HTTP request.

Signed-in named reviewers can use individual and selected batch actions in the admin portal. Retrying all eligible failed reports remains restricted to supervisor or owner accounts.

After a report is marked Verified or fake, **View details** shows its saved decision, notes, evidence and review history without editable verification notes, moderation buttons or a photo re-scan control. Pending reports retain their review controls. A verified report can still request its first eligible AI assessment from its details view. This presentation change does not remove the existing backend permissions and version checks for authorized review corrections.

Clicking blank space in a card with a completed assessment, or pressing Space or Enter while that card is focused, shows **Assessment already done. This report can't be selected.** The card briefly shakes and its border glows red. The selection remains unchanged and no assessment request is sent. Reduced-motion preferences suppress the shake while keeping the message and border feedback. Repeated clicks restart the feedback safely.

The open assessment panel updates progress without replacing verification notes. Public visitors can read a completed result without signing in or receiving permission to run AI. Before verification, public details show **Awaiting admin verification**; after verification, a report without a started job shows **Awaiting admin assessment**.

The **Admin AI assessments** batch panel appears only in the Reports **Verified** tab. Other tabs do not offer batch selection. Fake hazard cards display a red **Deleted** badge to indicate removal from the public map; their evidence and saved review history remain retained.

**All hazards** uses the public map visibility rule and excludes dismissed or fake hazards and training records. Its totals and pagination count only matching visible hazards. The Submitted reports, Needs review and Verified filters remain available, and the public visibility rule applies to every filter in that collection. The Fake filter is available only in Community reports. In Community reports, **Submitted reports** includes the submission archive and **Fake** retains removed reports and their evidence. Prepared hazards with saved assessments display **Assessment ready** without starting new model work.

## Backend enforcement

The assessment service applies the policy at several points:

| Enforcement point | Protection |
| --- | --- |
| Admin route | Requires an authenticated admin session, JSON input, and permitted request origin |
| Individual eligibility check | Requires a saved verification decision and rejects ineligible report types |
| Queue entry | Checks verification again, including for an internal forced enqueue |
| Worker start | Rechecks verification before reserving an assessment attempt |
| Each provider request | Rechecks verification before consuming daily allowance, including a response repair or retry request |
| Result publication | Rechecks verification inside the result transaction before publishing a new assessment |

Queue authority is an internal service option. It is not an authentication credential and is not taken from the request body. Web routes establish authority through the authenticated server session.

If verification is withdrawn while a report is queued, the worker rejects it without starting a model request or consuming an assessment attempt. If a model request is already running, its resource use cannot be undone. The backend blocks additional provider requests and does not publish its new result after verification has been withdrawn. The job records `AI_VERIFICATION_REQUIRED`.

## API behavior

The IDs in the assessment routes below are numeric **hazard IDs**, not public report reference strings.

| Endpoint | Behavior |
| --- | --- |
| `POST /api/reports` | Saves the public submission and returns contacts without queueing AI work |
| `POST /api/admin/assessments/:id/try` | Requests one eligible verified report; requires an authenticated admin session |
| `POST /api/admin/assessments/batch` | Accepts JSON containing `ids`, an array of 1–24 distinct positive integer hazard IDs; evaluates each report independently |
| `POST /api/admin/assessments/retry` | Retries eligible failed verified reports; requires a supervisor or owner account |
| `POST /api/assessments/:id/try` | Rejects public assessment requests with HTTP 403, including requests from the submitting browser |
| `POST /api/assessments/start` with `retry: true` | Rejects public retries with HTTP 403 |
| `POST /api/assessments/start` without a retry | Loads saved sample or historical results without calling the model |
| `GET /api/assessments/status` | Returns progress; grants no permission to request AI work |

An accepted individual request returns HTTP 202. This means the job was queued, not that assessment succeeded. A valid selected batch also returns HTTP 202 and includes an accepted count plus a result for each ID. A mixed batch can accept verified reports while rejecting pending or otherwise ineligible reports.

For the individual admin route, common responses include:

| Response | Meaning |
| --- | --- |
| HTTP 401 | No valid admin session |
| HTTP 409 with `AI_VERIFICATION_REQUIRED` | Human verification must be saved first |
| HTTP 409 with `AI_NOT_ELIGIBLE` | The report type or moderation state does not permit assessment |
| HTTP 409 with `AI_IN_FLIGHT` | Work is already queued or processing |
| HTTP 409 with `AI_ALREADY_ASSESSED` | A completed result already exists |
| HTTP 429 | A cooldown, attempt limit, daily budget, queue limit, or endpoint rate limit blocks the request |
| HTTP 503 with `AI_NOT_CONFIGURED` | Local assessment is unavailable or disabled |

## Resource controls

Verification is an additional requirement; it does not bypass the existing controls.

| Control | Current default |
| --- | --- |
| Concurrent model workers | 1 per application process |
| Pending jobs | 50, configured by `AI_MAX_QUEUE` |
| Daily provider requests | 200, configured by `AI_DAILY_REQUEST_LIMIT` |
| Retry cooldown | 300 seconds, configured by `AI_RETRY_COOLDOWN_SECONDS` |
| Assessment attempts per report | 3, configured by `AI_MAX_ATTEMPTS_PER_REPORT` |
| Individual admin requests | 20 per minute per IP |
| Selected batch requests | 5 per minute per IP, with at most 24 reports per request |

Daily allowance counts actual provider HTTP attempts, including failed calls and response repairs. The counter persists in the database and resets at midnight UTC, which is 08:00 in the Philippines. Queue size and worker concurrency apply to one application process.

`AI_EXTRA_ATTEMPT_REPORT_REF` can grant one additional manual attempt to one exact report reference. That exception still requires saved verification, an authorized admin request, and the remaining resource checks. It does not enable public access or exempt a report from the cooldown.

The local `npm run reassess` command remains a trusted server-operator action for failed assessments. It applies the same verification requirement and resource limits; it cannot assess pending reports simply because it runs from the terminal.

## Implementation files

| File | Responsibility |
| --- | --- |
| `server/assessment-service.js` | Saved verification checks, eligibility, queueing, worker checks, provider checks, and result publication |
| `server/routes/admin.js` | Authenticated individual and batch requests, supervisor retries, validation, and error responses |
| `server/admin-auth.js` | Admin session and role enforcement |
| `server/admin-dashboard.js` | Assessment eligibility and saved results returned to the admin UI |
| `server/routes/reports.js` | Submission without automatic AI work |
| `server/routes/assessments.js` | Public retry denial and saved-result loading |
| `server/assessment-limits.js` and `server/security-config.js` | Attempts, cooldowns, daily allowance, and configuration |
| `server/reassess.js` | Explicit local retry command |
| `public/js/admin.js` and `server/views/admin.html` | Verification prerequisites, individual actions, batch selection, and progress display |
| `public/js/drawer.js` and `public/strings.js` | Public waiting messages and saved assessment display |

Review decisions and their history use the existing database tables. This feature requires no schema migration. Accepted admin requests log the requesting reviewer and accepted hazard IDs to the server console; those log entries are separate from the persisted review history and assessment attempt records.

## Verification and maintenance

Implementation validation on 4 December 2026 recorded **179 passing tests and zero failures**. Relevant coverage includes:

- Public submission and forged admin fields cannot start Qwen.
- Pending and Needs verification reports cannot consume model resources through individual, selected batch, forced, supervisor, or local retry paths.
- Saving verification alone starts no assessment.
- Mixed batches assess only eligible verified reports.
- A newer unreviewed submission cannot reuse an earlier submission's verification.
- Withdrawal of verification stops queued work, blocks a repair request, and prevents publication of a late result.
- Completed results remain readable publicly, while duplicate requests and existing limits remain enforced.
- Admin progress updates preserve notes, and pending reports cannot use stale UI permissions.

Browser checks with isolated data and mocked Qwen responses covered verification, verified batch selection, and public display of completed results. They did not invoke the real model or alter the working database.

Run `npm run test:security` for focused security checks and `npm test` for the full regression suite. Restart the application and refresh `/admin` after deploying backend and frontend changes together.

## Security boundary

This feature controls who can request AI work and which reports qualify. Human verification can still be mistaken; the policy reduces unsolicited processing rather than proving every report is accurate. Administrators remain responsible for verification decisions, and the AI result remains guidance rather than an official fire inspection.

Admin account protection and protection of the local Ollama service remain necessary. A compromised admin account or server host is outside the protection provided by this verification requirement. See `SECURITY-IMPLEMENTATION.md` for the broader upload, ownership, authentication, and deployment controls.
