-- ══════════════════════════════════════════════════════════════════════════════
-- EmbeReady — SQLite Schema
-- Encoding: UTF-8  |  Journal Mode: WAL (set in db.js)
-- All seed/demo records carry is_demo = 1 so they are clearly labeled in the UI.
-- ══════════════════════════════════════════════════════════════════════════════

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS hazard_deletions (
    id INTEGER PRIMARY KEY,
    hazard_id INTEGER NOT NULL,
    ref_code TEXT NOT NULL,
    report_refs TEXT NOT NULL,
    reason TEXT NOT NULL,
    reviewer TEXT NOT NULL,
    deleted_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ── Barangays ─────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS barangays (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    name                    TEXT    NOT NULL UNIQUE,        -- e.g. "Brgy. 7 (Poblacion)"
    classification          TEXT    NOT NULL DEFAULT 'urban',
                                -- urban | coastal | industrial | upland | transit
    center_lat              REAL    NOT NULL,
    center_lng              REAL    NOT NULL,
    evacuation_center_name  TEXT,
    created_at              TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- ── Hazards ───────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS hazards (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    ref_code            TEXT    NOT NULL UNIQUE,            -- e.g. HZ-0001
    title               TEXT    NOT NULL,
    barangay_id         INTEGER NOT NULL REFERENCES barangays(id),
    category            TEXT    NOT NULL,
                            -- faulty_wiring | lpg_storage | dry_grass | overloaded_outlets
                            -- blocked_exit | illegal_burning | informal_settlement
                            -- flammable_storage | other
    risk_level          TEXT    NOT NULL DEFAULT 'moderate',-- low | moderate | heavy
    status              TEXT    NOT NULL DEFAULT 'potential',
                            -- potential | active | contained | resolved
    lat                 REAL    NOT NULL,
    lng                 REAL    NOT NULL,
    address             TEXT,
    description         TEXT,
    photo_url           TEXT,                               -- relative path or null
    is_demo             INTEGER NOT NULL DEFAULT 0,         -- 1 = seeded demo data
    active_started_at   TEXT,                               -- ISO datetime if status=active
    created_at          TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at          TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- ── Risk Assessments ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS risk_assessments (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    hazard_id           INTEGER NOT NULL REFERENCES hazards(id) ON DELETE CASCADE,
    overall_score       INTEGER NOT NULL DEFAULT 0,         -- 0–100
    assessed_level      TEXT    NOT NULL DEFAULT 'low',     -- low | moderate | heavy
    -- factors_json: {ignition, fuel, proximity, structure, truck_access,
    --                fire_history, weather, human_behavior}
    -- Each factor: {score, max_score, reason}
    factors_json        TEXT    NOT NULL DEFAULT '{}',
    confidence_level    TEXT    NOT NULL DEFAULT 'medium',  -- low | medium | high
    reasoning_summary   TEXT,
    engine              TEXT    NOT NULL DEFAULT 'llm',        -- Gemini only
    model_version       TEXT,
    created_at          TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- ── Preparedness Plans ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS preparedness_plans (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    hazard_id               INTEGER NOT NULL REFERENCES hazards(id) ON DELETE CASCADE,
    before_steps_json       TEXT    NOT NULL DEFAULT '[]',
    during_steps_json       TEXT    NOT NULL DEFAULT '[]',
    after_steps_json        TEXT    NOT NULL DEFAULT '[]',
    evacuation_tips_json    TEXT    NOT NULL DEFAULT '[]',
    prohibited_actions_json TEXT    NOT NULL DEFAULT '[]',
    local_context_notes     TEXT,
    created_at              TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- ── Fire History ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS fire_history (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    hazard_id       INTEGER REFERENCES hazards(id) ON DELETE SET NULL,
    barangay_id     INTEGER REFERENCES barangays(id),
    incident_name   TEXT    NOT NULL,
    incident_year   INTEGER,
    severity        TEXT    DEFAULT 'moderate',             -- low | moderate | heavy
    damage_notes    TEXT,
    lat             REAL,
    lng             REAL,
    is_demo         INTEGER NOT NULL DEFAULT 1,
    created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- ── Reports (user-submitted) ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS reports (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    ref_number          TEXT    NOT NULL UNIQUE,            -- ER-YYYYMMDD-XXXX
    hazard_id           INTEGER REFERENCES hazards(id) ON DELETE SET NULL,     -- created on accept
    reporter_ip_hash    TEXT,                               -- SHA-256 of IP, not raw
    honeypot_triggered  INTEGER NOT NULL DEFAULT 0,
    reported_level      TEXT,                               -- reporter's own assessment
    selected_action     TEXT    DEFAULT 'none',             -- barangay | bfp | none
    action_logged_at    TEXT,
    created_at          TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- ── Emergency Contacts ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS emergency_contacts (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    jurisdiction    TEXT    NOT NULL,   -- "Citywide" or barangay name
    agency_type     TEXT    NOT NULL,   -- BFP | Barangay | Hospital | Police | National
    facility_name   TEXT    NOT NULL,
    phone_display   TEXT    NOT NULL,   -- shown in UI
    phone_dialable  TEXT,               -- tel: link value (digits + hyphens)
    is_placeholder  INTEGER NOT NULL DEFAULT 1,
    sort_order      INTEGER NOT NULL DEFAULT 100
);

-- ── Indexes ───────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_hazards_barangay   ON hazards(barangay_id);
CREATE INDEX IF NOT EXISTS idx_hazards_status     ON hazards(status);
CREATE INDEX IF NOT EXISTS idx_hazards_risk_level ON hazards(risk_level);

CREATE TABLE IF NOT EXISTS photo_authenticity_scans (
    hazard_id INTEGER PRIMARY KEY REFERENCES hazards(id) ON DELETE CASCADE,
    image_hash TEXT NOT NULL,
    model_revision TEXT NOT NULL,
    ai_score REAL NOT NULL CHECK(ai_score >= 0 AND ai_score <= 1),
    scanned_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_assessments_hazard ON risk_assessments(hazard_id);
CREATE INDEX IF NOT EXISTS idx_plans_hazard       ON preparedness_plans(hazard_id);
CREATE INDEX IF NOT EXISTS idx_history_hazard     ON fire_history(hazard_id);
CREATE INDEX IF NOT EXISTS idx_history_barangay   ON fire_history(barangay_id);
CREATE INDEX IF NOT EXISTS idx_contacts_jurisdiction ON emergency_contacts(jurisdiction);

-- Additional fire stations with their own location and separately dialable lines.
CREATE TABLE IF NOT EXISTS fire_stations (
    id                  TEXT PRIMARY KEY,
    name                TEXT NOT NULL,
    short_name          TEXT NOT NULL,
    type                TEXT NOT NULL,
    address             TEXT NOT NULL,
    lat                 REAL NOT NULL CHECK (lat BETWEEN -90 AND 90),
    lng                 REAL NOT NULL CHECK (lng BETWEEN -180 AND 180),
    coverage            TEXT NOT NULL,
    phone_numbers_json  TEXT NOT NULL CHECK (json_valid(phone_numbers_json)),
    location_source     TEXT,
    contact_source      TEXT
);

-- Evidence and versioned Gemini results. Legacy assessments remain archived.
CREATE TABLE IF NOT EXISTS hazard_observations (
    hazard_id INTEGER PRIMARY KEY REFERENCES hazards(id) ON DELETE CASCADE,
    data_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS assessment_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    hazard_id INTEGER NOT NULL REFERENCES hazards(id) ON DELETE CASCADE,
    input_hash TEXT NOT NULL,
    input_json TEXT NOT NULL,
    result_json TEXT NOT NULL,
    model_version TEXT NOT NULL,
    rubric_version TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_runs_hazard ON assessment_runs(hazard_id, id DESC);
CREATE TABLE IF NOT EXISTS assessment_jobs (
    hazard_id INTEGER PRIMARY KEY REFERENCES hazards(id) ON DELETE CASCADE,
    state TEXT NOT NULL,
    input_hash TEXT NOT NULL,
    run_id INTEGER REFERENCES assessment_runs(id),
    error_code TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Human review is stored separately from submitted evidence and Gemini results.
CREATE TABLE IF NOT EXISTS report_reviews (
    report_id       INTEGER PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,
    decision        TEXT NOT NULL CHECK (decision IN ('validated', 'needs_verification', 'dismissed')),
    evaluated_level TEXT CHECK (evaluated_level IN ('low', 'moderate', 'heavy')),
    notes           TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now')),
    version         INTEGER NOT NULL DEFAULT 1 CHECK (version > 0)
);

CREATE TABLE IF NOT EXISTS reviewer_accounts (
    username       TEXT PRIMARY KEY COLLATE NOCASE,
    password_hash  TEXT NOT NULL,
    enabled        INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS report_review_history (
    report_id       INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    version         INTEGER NOT NULL,
    decision        TEXT NOT NULL,
    evaluated_level TEXT,
    reason          TEXT CHECK (reason IN ('unclear_location', 'possible_duplicate', 'insufficient_evidence', 'other')),
    notes           TEXT NOT NULL,
    reviewer        TEXT NOT NULL,
    reviewed_at     TEXT NOT NULL,
    PRIMARY KEY (report_id, version)
);

-- Retain the last saved state of reviews that predate reviewer history.
INSERT OR IGNORE INTO report_review_history
    (report_id, version, decision, evaluated_level, notes, reviewer, reviewed_at)
SELECT report_id, version, decision, evaluated_level, notes, 'Legacy review', updated_at
FROM report_reviews;

CREATE INDEX IF NOT EXISTS idx_reports_hazard ON reports(hazard_id);
CREATE INDEX IF NOT EXISTS idx_hazards_location ON hazards(lat, lng);

CREATE TABLE IF NOT EXISTS review_demo_hazards (
    hazard_id INTEGER PRIMARY KEY REFERENCES hazards(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS report_followups (
    report_id    INTEGER PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,
    assignee     TEXT,
    due_on       TEXT,
    duplicate_of INTEGER REFERENCES reports(id) ON DELETE SET NULL,
    version      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_followups_duplicates ON report_followups(duplicate_of);

CREATE TABLE IF NOT EXISTS report_workflow_history (
    id          INTEGER PRIMARY KEY,
    report_id   INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    reviewer    TEXT NOT NULL,
    changes     TEXT NOT NULL,
    recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_workflow_history_report ON report_workflow_history(report_id, id DESC);

CREATE TABLE IF NOT EXISTS supervisor_accounts (
    username TEXT PRIMARY KEY COLLATE NOCASE REFERENCES reviewer_accounts(username) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS review_corrections (
    report_id INTEGER NOT NULL,
    version   INTEGER NOT NULL,
    reason    TEXT NOT NULL,
    PRIMARY KEY (report_id, version),
    FOREIGN KEY (report_id, version) REFERENCES report_review_history(report_id, version) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS report_pin_changes (
    id           INTEGER PRIMARY KEY,
    hazard_id    INTEGER NOT NULL REFERENCES hazards(id) ON DELETE CASCADE,
    reviewer     TEXT NOT NULL,
    previous_lat REAL NOT NULL,
    previous_lng REAL NOT NULL,
    lat          REAL NOT NULL,
    lng          REAL NOT NULL,
    reason       TEXT NOT NULL,
    changed_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_pin_changes_hazard ON report_pin_changes(hazard_id, id DESC);

CREATE TABLE IF NOT EXISTS reporter_followups (
    id           INTEGER PRIMARY KEY,
    report_id    INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    token_hash   TEXT NOT NULL UNIQUE,
    requested_by TEXT NOT NULL,
    question     TEXT NOT NULL,
    requested_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at   TEXT NOT NULL DEFAULT (datetime('now', '+7 days')),
    cancelled_at TEXT,
    replied_at   TEXT,
    reply        TEXT,
    reply_lat    REAL,
    reply_lng    REAL,
    photo_mime   TEXT,
    photo        BLOB,
    read_at      TEXT
);
CREATE INDEX IF NOT EXISTS idx_reporter_followups_report ON reporter_followups(report_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_reporter_followups_unread ON reporter_followups(report_id, replied_at)
    WHERE replied_at IS NOT NULL AND read_at IS NULL;

CREATE TABLE IF NOT EXISTS report_pin_location_details (
    change_id         INTEGER PRIMARY KEY REFERENCES report_pin_changes(id) ON DELETE CASCADE,
    previous_barangay TEXT,
    barangay          TEXT NOT NULL,
    previous_address  TEXT,
    address           TEXT
);

-- Private browser ownership is separate from public report references and payloads.
CREATE TABLE IF NOT EXISTS report_access (
    report_id INTEGER PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_report_access_owner ON report_access(token_hash, expires_at);

CREATE TABLE IF NOT EXISTS assessment_attempts (
    id INTEGER PRIMARY KEY,
    hazard_id INTEGER REFERENCES hazards(id) ON DELETE SET NULL,
    attempted_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assessment_attempts_hazard ON assessment_attempts(hazard_id, attempted_at);
CREATE TABLE IF NOT EXISTS ai_daily_usage (
    day TEXT PRIMARY KEY,
    requests INTEGER NOT NULL CHECK (requests >= 0)
);
