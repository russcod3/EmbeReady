# EmbeReady setup and saved content

## Current configuration — 5 December 2026

Assessments use a local Ollama service with the installed model named by `OLLAMA_MODEL`. The defaults in `.env.example` are `AI_PROVIDER=ollama`, `OLLAMA_BASE_URL=http://127.0.0.1:11434`, `OLLAMA_MODEL=qwen3-vl:4b-instruct` and `OLLAMA_TIMEOUT_MS=240000`. `AI_PROVIDER=disabled` pauses new model work. Restart the application after changing its environment configuration. Gemini credentials are not used by the current provider.

Public submissions save without starting an assessment. An authenticated administrator first saves a Verified decision, then requests an individual assessment or selects up to 24 eligible verified reports. Verification alone starts no model work. Public retry endpoints reject requests. The trusted local `npm run reassess` command applies the same verification and resource checks.

The current `evidence-v4` rubric has four factors: ignition sources (20), combustibles (15), people exposed (15) and responder access (10), for a maximum of 60. Unknown factors remain null and produce a score range. Model results cite supplied evidence; the application calculates the total and risk band. Historical runs remain archived, while display factors use the current four-factor view.

`AI_DAILY_REQUEST_LIMIT`, `AI_MAX_QUEUE`, `AI_RETRY_COOLDOWN_SECONDS` and `AI_MAX_ATTEMPTS_PER_REPORT` control resource use. The queue has one active worker. See [VERIFIED-ASSESSMENT-SECURITY.md](VERIFIED-ASSESSMENT-SECURITY.md) for eligibility, authorization and verification checks.

Run `npm test` for the regression suite. Integration tests use temporary databases and mocked model responses. The sections below record the earlier Gemini setup and saved-content history.

## Historical setup

## Assessment lifecycle

Website startup loads saved assessments. It does not evaluate the mock database through Gemini. `server/install-saved-assessments.js` installs prepared mock results only for explicitly listed existing references and restores successful historical Gemini results. Existing successful Gemini results take precedence over any prepared demo fixture.

The current dataset includes 35 prepared mock assessments and the preserved original Gemini assessment for `ER-20261107-BE6BDA` (40/100, Moderate). The newer community report remains on the real-Gemini path. The original historical Gemini row, factor values, reasoning, confidence and matching precautions are preserved; it is displayed with its original model and earlier rubric.

Newly submitted non-live community reports are saved immediately and queued for actual Gemini assessment. Live fire bypasses Gemini. Loading or refreshing the map does not retry failed reports automatically. The Retry control and `npm run reassess` explicitly retry failed community reports; they do not spend quota regenerating prepared demos or successful saved results.

## Gemini configuration

Keep the existing `.env` and configure `GEMINI_API_KEY`, `GEMINI_MODEL` and optional `GEMINI_TIMEOUT_MS` (120 seconds by default). Restart your manually run server after changing these values or server code. The key remains server-side and must not be committed.

Gemini 3 models use the stateless Interactions API with revision 2026-05-20, low thinking level and schema-constrained JSON. Deprecated sampling parameters are omitted. `GEMINI_API_MODE=generate_content` supports older integrations explicitly. Returned provider statuses are preserved, and a shared authentication, quota or connectivity failure stops queued requests rather than repeatedly consuming quota.

## Prepared mock records

`server/data/demo-assessments.json` contains complete authored mock outputs, observation profiles and limited content corrections keyed by existing reference codes. It stores explicit factor scores and scenario-specific precautions, not a runtime rule engine. No Gemini request is made to prepare or load those records.

Prepared results have a DEMO DATA badge and a Pre-seeded assessment label in the same layout used for real Gemini results. Repeated mock prefixes and boilerplate are omitted from the displayed prose; their original provenance remains stored. Genuine Gemini results retain Gemini attribution. New community reports never receive these fixtures based on their category. Mock references are explicitly enumerated so future reports cannot silently inherit fabricated assessments.

The installer is idempotent. Unchanged fixtures reuse the existing saved run. It can update descriptions, titles, category and mock severity where explicitly authored, but never changes coordinates, IDs, reference codes, barangay, addresses, photo paths or incident status. Historical rule-based rows remain archived rather than being relabelled as Gemini output.

`hazard_observations` stores input records; `assessment_runs` stores immutable paired assessments and precautions; `assessment_jobs` points to the active saved result. A server restart marks unfinished community requests as needing an explicit retry instead of leaving stale progress indicators.

## Scoring and evidence

The `evidence-v2` prototype allocates 100 points: ignition 20, fuel 15, exposure 15, spread 10, exits 10, responder access 10, history 5, environment 5, practices 5, safeguards 5. Low is 0-39, Moderate 40-64, High 65-100. This is a prioritisation index, not a fire probability or official BFP classification. The preserved historical Gemini result retains its original eight-factor rubric.

New Gemini assessments must cite supplied evidence IDs. Unknown factors remain null. Their contribution bounds produce a range rather than an invented precise total. A band is shown only when both bounds fit that band. Confidence and action urgency remain separate. Results with invalid references, arithmetic or classifications are rejected; a correction request can repair invalid output using the original evidence. Assessment and matching precautions publish together.

Mock history and synthetic environmental conditions are identified as fictional. Genuine community reports use reported observations and eligible non-demo history. Actual uploaded files are included as image evidence only when they exist; placeholder filenames never become photographs.

## Photos, contacts and interface

All 34 current hazard records have image files. The latest replacement uses 27 unchanged matches from the user-supplied `drive-download-20261126T124542Z-1-001.zip`, plus three localized imagegen edits of its shop/eatery images for HZ-0002, HZ-0009 and HZ-0013. The earlier warehouse and mitigated-pipeline composites remain. The original bamboo upload and user-provided HZ-0027 image are preserved. Some supplied images are reused for related scenarios. Source locations and conditions remain unverified; captions distinguish unchanged supplied images, localized AI edits and earlier composites. Sources and reuse notes are at `/photo-credits.html`.

The public detail photo has a visible expand icon. Clicking the image or button opens the shared viewer, also used by admin photo actions. It supports zoom buttons, wheel/trackpad zoom, double-click zoom, touch pinch, bounded dragging, Fit, keyboard zoom/arrows and Escape. Closing returns focus to the original control. English and Tagalog viewer controls follow the selected language. Portrait images display without cropping the hazard objects. Live fire details continue to hide their photo section.

`server/data/hazard-photo-manifest.json` records the current image paths, prompts, sources and file hashes. `node server/install-illustrative-photos.js` links those files to matching reference codes and only replaces an existing photo when its path is explicitly listed in that entry's reviewed `replaces` list. It preserves unrelated uploads and never reseeds hazards or requests assessments. Scenario images are under `public/uploads/seed/`, so they do not enter Gemini's community-photo evidence path. `data/photo-work/build-catalog.py` rebuilds browser metadata and the credits page from the installed manifest. The latest database backup, original manifest, source mapping, replacement log and verification report are under `data/photo-work/user-zip-20261126/`. Earlier image files remain available for rollback. Source reuse limitations are retained in the credits.

The barangay directory in `server/contacts.json` covers all 105 barangays with 53 user-supplied hotlines and 52 realistic mock landlines replacing the original `N/A` entries. Bucal and the Labac spellings match the existing barangay records. Mock numbers use the `(043) XXX XXXX` display format, remain flagged with `is_placeholder: true`, and have no dialable value. The report panel displays and copies their saved numbers with a demo marker; the detail drawer displays them without a call link. Supplied numbers take priority over mocks for the same barangay. Update contacts there, then run `node server/sync-contacts.js` to import them without reseeding reports. The sync also removes legacy duplicate placeholders for numbered barangay halls. Alert opens contacts for manual calling; it does not send an emergency message or dispatch responders. Barangay inference uses proximity to centres, not boundary verification.

Additional fire stations are configured in `server/data/fire-stations.json`. Startup and contact sync save their locations and separate landline/mobile entries to SQLite. The map loads those station records from `/api/contacts/fire-stations`, so their pin and phone links use the saved database values. Restart the server after changing the station catalogue.

The supplied Lists.pdf replaces the six hospital contact numbers and the fire-service contacts. Bauan, Ibaan and North fire stations and their contacts are retired. Central, Poblacion, the volunteer brigade and all hospitals retain their existing coordinates. One Alangilan Fire Substation is at the screenshot's OSM node 4898844931 (13.78404, 121.06872). LNG PH Fire & Rescue is included in contacts; no pin is invented because an exact location was not supplied. Run `node server/sync-contacts.js` to update an existing database without reseeding hazards or assessments.

`python data/photo-work/build-previews.py` builds 960px WebP display copies under `public/uploads/seed/previews/` and the preblurred admin backdrop. Cards and detail panels load the small display copies; the shared zoom viewer keeps the original images. Decorative welcome rendering yields between frames, pauses briefly during typing, and stops on hidden pages. Admin cards skip offscreen rendering, and theme animations reuse their track list while running.

The report starts with Live fire, High, Moderate or Low. Non-live reports then collect category and observations. Hazard details use the Riff 28 card-shuffle treatment, with each factor score and explanation, arrow/dot navigation, keyboard controls and swipes. Motion respects reduced-motion settings. The redundant right-side legend is removed.

## Checks and local backups

Run `npm test`. Tests use a temporary database and mocked Gemini responses; they do not spend API credits or insert pins in the main database. They cover zero Gemini calls on page load, preservation of genuine saved Gemini results, prepared mock scores, new-report processing, failures and exact coordinate preservation.

The original database/pin snapshot is under `data/backups/assessment-refactor-20261109/`; the later 37-pin snapshot is under `data/backups/new-key-20261109/`. These local recovery files and UI screenshots under `data/qa/` are excluded from Git.
# Deploying on Vercel

Vercel runs Express in Singapore and serves the frontend from `public`. Local `npm start` continues to use SQLite and the local upload directory. Hosting on Vercel requires connected Neon Postgres and private Vercel Blob storage.

1. For the first preview, use an empty Neon preview branch and set `EMBEREADY_BLOB_PREFIX` to a preview-specific name. Set `ADMIN_PASSWORD` in Vercel and supply a separate preview password. Keep Neon and Blob secrets in their server-side environment settings.
2. Make a consistent SQLite backup and a copy of its report uploads. For a shareable preview, use sample data. Set `EMBEREADY_IMPORT_DATABASE_URL` to the intended empty Postgres database. With `BLOB_READ_WRITE_TOKEN` and the matching `EMBEREADY_BLOB_PREFIX` in the same environment, run the import.

   ```powershell
   npm run migrate:vercel -- "<path to SQLite backup>" "<path to copied report photos>"
   ```

   The import opens SQLite read-only, preserves existing IDs and report history, and refuses to replace application records already in the destination. A failed database import rolls back. If the import already uploaded a photo, a retry verifies its bytes before reusing it. Deploys do not run the import automatically.
3. Verify `/api/health`, hazard pins, admin login, reporting with a photo, and private follow-up in Preview. Redeploy the same Preview branch and check the test report and photo again. Use the same preview database and Blob prefix for that check.
4. When the preview passes, back up the latest source state before importing to the intended production database. Set a distinct production Blob prefix. Use the production database and prefix together when promoting the app.

Saved assessments are available on Vercel. New Ollama assessments still run through the local Node server. Running them from Vercel needs an Ollama service and a way to keep queued work running across function instances.
