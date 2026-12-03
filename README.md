# EmbeReady

A community fire-hazard map for Batangas City. Report a risk level first; Live fire goes directly to pinning and responder contacts. Non-live reports collect a category, observations and an optional photo.

The EmbeReady wordmark uses the locally bundled Righteous Regular font, restored to the previous mixed-case lettering, spacing, and responsive sizes. Its SIL Open Font License and source are in `public/fonts/righteous/`. Shared sizes and light/dark colors live in `public/css/brand.css` and apply to the welcome page, map, admin, and supporting pages. Interface text uses Poppins, and the report dialogs use Roboto. Both load through Google Fonts with system fallbacks.

The main map and report-location picker use MapLibre directly with OpenFreeMap's default Liberty style in both themes. Leaflet and the previous hybrid background renderer are no longer loaded. Hazard pins, hydrants, hospitals, fire stations, filtering, contact popups, search, and draggable report locations retain their saved coordinates and behavior. Pinned MapLibre assets and licenses are bundled in `public/vendor/`, with a same-origin CSP worker. OpenFreeMap needs no API key; the map requires WebGL support.

Existing mock reports load complete saved demo assessments and tailored precautions immediately, using the same factor-card interface as Gemini results. Opening the website does not send the mock database to Gemini. Successful Gemini assessments, including the original saved bamboo report, are preserved.

Only newly submitted non-live community reports invoke Gemini automatically. Failed community reports can be retried explicitly. No local scoring fallback invents a result for a real report when Gemini is unavailable.

The prepared demo results are authored fixtures in `server/data/demo-assessments.json`, with corresponding fictional observations in `server/data/mock-observations.json`. Hazard details show working assessment data without source badges; stored provenance remains available internally. Stored provenance, coordinates, IDs, reference codes, photos and incident statuses are preserved.

Map levels are independent switches backed by one Set. All is derived from the four levels; Clear filters restores every level and clears barangay/category selections. English and Tagalog interface controls, a first-visit tip and a reviewed FAQ explain these controls. The language choice and tip dismissal are saved locally; report and assessment narratives retain their original wording.

See [SETUP-CONTENT.md](SETUP-CONTENT.md) for configuration. Run `npm start` and open `http://localhost:3000`. Run `npm test` for isolated assessment, reporting, quota-preservation and pin-preservation checks.

See [SECURITY-IMPLEMENTATION.md](SECURITY-IMPLEMENTATION.md) for upload validation, private report ownership, authorized AI retries, resource limits, and deployment steps. Run `npm run test:security` for the isolated security checks. Node.js 20.9 or later is required; Node.js 24 is recommended.

Run `npm run test:ui` for the filter walkthrough, all 16 combinations, dropdown interactions, refresh races, tip persistence, translation keys and assessment display checks. This suite uses local fixtures, sends no HTTP/API requests and never opens the application database.

The top navigation places language and the persisted light/dark Eclipse theme control on the right, outside the filter card. A shared FAQ button stays fixed at the lower-right corner on both homepage and map and uses the report liquid reveal. Compact 38px level chips use a glow and separate corner remove buttons. Successful saved reports play the Figma-derived check/rings and a one-shot canvas ember burst; pending or failed saves never trigger it. Motion respects reduced-motion preferences. Figma assets are stored under `public/images/motion/`.

On Node 24, EmbeReady uses built-in SQLite. Run `npm ci --include=optional` so the local photo scanner has Sharp’s platform binaries. Older Node versions use the optional `better-sqlite3` fallback.

## Report review

Open `/admin` after starting the server. The sign-in card accepts a username and password and includes a password visibility control. Local administrator credentials are configured in the ignored `.env` file. `ADMIN_USERNAME` and `ADMIN_PASSWORD` control the account. The interface is English and includes the same light/dark theme and animated artwork as the public site.

**Reports** opens on **Needs review** and contains community submissions only. Example and pre-seeded hazards stay in **All hazards**. Both collections support search, filters, and grid/list views. Open a card to inspect the description, reported risk, location, photo, and review notes. Verify reports using residents, first-hand observation, or your own external sources. **Mark as verified** and **Mark as fake** ask for confirmation before saving. A successful decision closes the details, removes the report from **Needs review**, refreshes the counts, and shows a confirmation message. Verified reports receive a public Verified badge; fake reports are hidden from the public map. Reviewed reports remain available under **Verified**, **Fake**, and **All reports**.

The optional photo check runs locally with an Apache-licensed ONNX classifier. Install its pinned, checksum-verified model with `npm run setup:detector`. The installed model lives in ignored `data/models/`; no API key is needed and no report photo is uploaded to a detection service. Results are cached by photo hash and model revision. A score strictly above 50% displays a warning and a **Delete this report** action. A score is a review signal, not proof that a photo or report is authentic.

Deletion always requires a confirmation dialog and a reason. It removes the selected hazard, its reports and related evidence, and its uploaded photo when no other hazard uses it. A private deletion log retains the reference, reviewer, reason, and time. **All hazards** also lets an admin remove a hazard confirmed to no longer exist. Existing reports, saved Gemini assessments, and unrelated pins are preserved.

The map filter explanation reappears on every refresh. **Got it** hides it for the current page load. The separate first-visit tip still remembers its dismissal. Preparedness tabs have left/right overflow arrows on hover or keyboard focus; touch devices show the available arrows directly. Map zoom uses smaller increments and smoother marker hover transitions.

Run `npm test` for reporting, review, deletion, photo-cache, threshold, filter, and assessment checks. Integration tests use isolated databases and stub Gemini calls.


## Precautions and location review

Hazard details use Recommended precautions (What to do / What not to do) followed by a separate Emergency instructions section including evacuation. Existing reports use the authored category guidance in `server/precautions.js`; reading a report performs no provider request and preserves stored assessment scores, evidence, coordinates and original plans. Future Gemini requests require `what_to_do`, `what_not_to_do`, `emergency_steps` and `evacuation_tips`. Public hazard cards omit source and demo badges; stored provenance remains intact.

Infrastructure information popups have no glow or drop shadow. The working hydrant dataset contains 28 locations concentrated in the urban core and industrial area: 24 functional (blue), 4 nonfunctional (gray). The Sorosoro Ibaba and Dumantay rural entries were removed; remaining coordinates are retained. Unverified evacuation labels are excluded from exact-location search.


## Map location corrections — 3 December 2026

Twenty named places were checked directly in Google Maps. `public/data/map-locations.json` records each listing URL, location coordinates and review date; local landmark search reads this catalogue. Hospital pins, fire-station records and their browser fallback match the same catalogue. City Hall and Plaza Mabini are separate search destinations. The port shortcut now names Passenger Terminal 3 explicitly. Road coordinates identify a point on the road, not an entrance or its full geometry.

The Google listing feature coordinates (`!3d` / `!4d`) are used; the map viewport centre (`@`) is not a place coordinate. Phone numbers, service levels, operating status and evacuation suitability were not verified by this location review. Hydrants use the working infrastructure dataset described above. Unverified evacuation labels no longer return barangay-centre coordinates as shelter locations. Hazard report pins and assessment data are unchanged.


Hazard details have three independent native disclosures, closed initially: Recommended precautions, Emergency instructions (including evacuation), and Emergency contacts. Open disclosure state is retained across updates to the same report and language changes. Emergency contacts place 911 first, followed by three cards: Local authority; Fire stations & police (including volunteer brigades); Medical. Existing phone values, placeholder handling and manual call links are preserved. The report-submission contacts panel is unchanged.
