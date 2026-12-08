'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { photoFile } = require('./photo-authenticity');
const cloudPhotos = require('./vercel-photos');

async function deleteHazard(db, id, { reason, reviewer, version }) {
    const hazard = db.prepare('SELECT * FROM hazards WHERE id = ?').get(id);
    if (!hazard) return null;
    const photo = db.hosted ? cloudPhotos.fileName(hazard.photo_url) : photoFile(hazard.photo_url);
    let archived;
    db.runTransaction(() => {
        // Fake-report removal hides the map pin while retaining submitted evidence.
        const fake = db.prepare(`SELECT 1 FROM reports r JOIN report_reviews v ON v.report_id=r.id
            WHERE r.hazard_id=? AND v.decision='dismissed'`).get(id);
        if (fake) throw Object.assign(new Error('Fake reports keep their photos and details in the Fake reports section.'), { code: 'FAKE_REPORT_RETAINED' });
        const report = db.prepare(`SELECT r.id,COALESCE(v.version,0) AS version,e.reviewer
            FROM reports r LEFT JOIN report_reviews v ON v.report_id=r.id
            LEFT JOIN report_review_history e ON e.report_id=r.id AND e.version=v.version
            WHERE r.hazard_id=? AND r.honeypot_triggered=0 ORDER BY r.id DESC LIMIT 1`).get(id);
        if (reason === 'fake_report' && !hazard.is_demo && report) {
            if (version !== undefined && version !== report.version) throw Object.assign(new Error('This report was reviewed elsewhere. Reopen it before marking it as fake.'), { code: 'REPORT_CHANGED' });
            const notes = 'The report is fake or misleading.';
            const saved = db.prepare(`INSERT INTO report_reviews(report_id,decision,evaluated_level,notes)
                VALUES(?,'dismissed',NULL,?) ON CONFLICT(report_id) DO UPDATE SET
                decision='dismissed',evaluated_level=NULL,notes=excluded.notes,updated_at=datetime('now'),version=report_reviews.version+1
                RETURNING decision,notes,version,updated_at AS reviewed_at`).get(report.id,notes);
            db.prepare(`INSERT INTO report_review_history(report_id,version,decision,evaluated_level,reason,notes,reviewer,reviewed_at)
                VALUES(?,?,'dismissed',NULL,NULL,?,?,?)`).run(report.id,saved.version,notes,reviewer,saved.reviewed_at);
            if (report.reviewer && report.reviewer !== reviewer) {
                db.prepare('INSERT INTO review_corrections(report_id,version,reason) VALUES(?,?,?)').run(report.id,saved.version,notes);
            }
            archived = {...saved,review_status:'fake',history:db.prepare('SELECT decision,notes,reviewer,reviewed_at FROM report_review_history WHERE report_id=? ORDER BY version DESC LIMIT 10').all(report.id)};
            return;
        }
        const references = db.prepare('SELECT ref_number FROM reports WHERE hazard_id = ?').all(id).map(row => row.ref_number);
        db.prepare('INSERT INTO hazard_deletions(hazard_id,ref_code,report_refs,reason,reviewer) VALUES(?,?,?,?,?)')
            .run(id, hazard.ref_code, JSON.stringify(references), reason, reviewer);
        // Legacy databases may have NO ACTION on reports.hazard_id.
        db.prepare('DELETE FROM reports WHERE hazard_id = ?').run(id);
        db.prepare('DELETE FROM fire_history WHERE hazard_id = ?').run(id);
        db.prepare('DELETE FROM assessment_jobs WHERE hazard_id = ?').run(id);
        db.prepare('DELETE FROM hazards WHERE id = ?').run(id);
    }, { immediate: true });
    if (archived) return { id, deleted:false, removed_from_map:true, photo_deleted:false, ...archived };
    let photoDeleted = false;
    if (photo && !db.prepare('SELECT 1 FROM hazards WHERE photo_url = ?').get(hazard.photo_url)) {
        try {
            if (db.hosted) photoDeleted = await cloudPhotos.remove(hazard.photo_url);
            else { fs.unlinkSync(photo); photoDeleted = true; }
        }
        catch (error) { console.warn('[admin] Report removed; photo cleanup failed for ' + path.basename(photo) + ': ' + error.code); }
    }
    return { id, deleted: true, photo_deleted: photoDeleted };
}
module.exports = { deleteHazard };
