'use strict';
const {test,before,after}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const express=require('express');
const testDir=fs.mkdtempSync(path.join(os.tmpdir(),'embeready-report-tests-'));process.env.DB_PATH=path.join(testDir,'reports.db');process.env.RATE_LIMIT_MAX='100';process.env.AI_PROVIDER='ollama';process.env.ADMIN_PASSWORD='test-8pw';
const db=require('./db'),ai=require('./ai'),service=require('./assessment-service');let server,base;
const result=()=>({assessment:{overall_score:75,assessed_level:'heavy',factors_json:'{}',confidence_level:'medium',reasoning_summary:'Test assessment.',engine:'llm',model_version:'gemini-test',score_range:{min:75,max:75},missing_information:[],action_priority:'prompt',evidence_coverage:100},plan:{...Object.fromEntries(['before_steps','during_steps','after_steps','evacuation_tips','prohibited_actions'].map(k=>[k+'_json','["Stay clear.","Contact responders."]'])),local_context_notes:'Test only.'}});
before(async()=>{db.prepare('INSERT INTO barangays(id,name,classification,center_lat,center_lng) VALUES(1,?,?,?,?)').run('Test barangay','urban',13.7565,121.0583);const app=express();app.use(express.json());app.use('/api/reports',require('./routes/reports'));app.use('/api/hazards',require('./routes/hazards'));app.use('/api/contacts',require('./routes/contacts'));app.use('/api/assessments',require('./routes/assessments'));app.use('/api/admin',require('./routes/admin'));app.use('/api/report-follow-up',require('./reporter-followups').publicRouter);server=await new Promise(resolve=>{const running=app.listen(0,'127.0.0.1',()=>resolve(running));});base=`http://127.0.0.1:${server.address().port}`;});
after(async()=>{await service.waitForIdle();await new Promise(resolve=>server.close(resolve));db.close();assert.equal(path.dirname(path.resolve(testDir)),path.resolve(os.tmpdir()));assert.ok(path.basename(testDir).startsWith('embeready-report-tests-'));fs.rmSync(testDir,{recursive:true,force:true});});
const post=async(body,route='/api/reports')=>{const r=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return{status:r.status,body:await r.json()};};
const get=async route=>(await(await fetch(base+route)).json()).data;
const verifyFixture=id=>db.prepare("INSERT INTO report_reviews(report_id,decision) SELECT id,'validated' FROM reports WHERE hazard_id=? ON CONFLICT(report_id) DO UPDATE SET decision='validated'").run(id);
const report=patch=>({observation_ignition_sources:'unknown',observation_fuel_combustibles:'unknown',observation_proximity_to_people:'unknown',observation_truck_access:'unknown',barangay_id:1,reported_level:'low',category:'faulty_wiring',title:'Sparking wires near a house',lat:13.756512345,lng:121.058312345,...patch});

test('the public station directory returns the saved volunteer-brigade pin and the PDF phone line', async () => {
    const stations = await get('/api/contacts/fire-stations');
    const brigade = stations.find(station => station.id === 'fire-06');
    assert.equal(brigade.name, 'Batangas Filipino Chinese Volunteer Fire Brigade, Inc.');
    assert.deepEqual([brigade.lat, brigade.lng], [13.7564836, 121.0557153]);
    assert.deepEqual(brigade.phoneNumbers.map(phone => phone.phone_dialable), ['+63437765911']);
    const contacts = await get('/api/contacts');
    assert.equal(contacts.filter(contact => contact.agency_type === 'Volunteer Fire Brigade').length, 1);
});
test('reviewed landmarks search to the same coordinates as the map catalogue',async()=>{
 for(const place of require('../public/data/map-locations.json')){
  const hits=await get('/api/hazards/meta/geocode?q='+encodeURIComponent(place.name));
  assert.ok(hits.some(hit=>hit.name===place.name&&hit.lat===place.lat&&hit.lng===place.lng),place.name);
 }
 const aliases=await get('/api/hazards/meta/geocode?q='+encodeURIComponent('Batangas Sports Coliseum'));
 assert.ok(aliases.some(hit=>hit.name==='Batangas City Sports Center / Coliseum'));
});

test('City Hall is included in all public contact routes and newly submitted report contacts',async()=>{
 const saved=await post({report_type:'live_fire',barangay_id:1,lat:13.7566,lng:121.0584});
 assert.equal(saved.status,201);
 const detail=await get('/api/hazards/'+saved.body.hazard_id);
 for(const contacts of [await get('/api/contacts'),await get('/api/contacts/'+encodeURIComponent('Test barangay')),detail.contacts,saved.body.contacts]){
  const city=contacts.find(contact=>contact.facility_name==='Batangas City Hall');
  assert.ok(city);assert.equal(city.phone_display,'(043) 723 1511');assert.equal(city.phone_dialable,'+63437231511');assert.equal(city.is_placeholder,0);
 }
});

test('a shelter label without facility coordinates is never geocoded to the barangay centre',async()=>{
 db.prepare('INSERT INTO barangays(id,name,classification,center_lat,center_lng,evacuation_center_name) VALUES(9901,?,?,?,?,?)').run('Location review barangay','urban',13.75,121.05,'Unverified Gymnasium');
 try {const hits=await get('/api/hazards/meta/geocode?q=Unverified%20Gymnasium');assert.equal(hits.length,0);}
 finally {db.prepare('DELETE FROM barangays WHERE id=9901').run();}
});

test('live fire saves from a pin and never invokes Gemini',async()=>{let calls=0;ai.assessReport=async()=>{calls++;return result();};const r=await post({report_type:'live_fire',barangay_id:1,lat:13.7566,lng:121.0584});assert.equal(r.status,201);assert.equal(r.body.ai_status,'not_requested');assert.equal(calls,0);const detail=await get('/api/hazards/'+r.body.hazard_id);assert.equal(detail.hazard.status,'active');assert.equal(detail.hazard.description,'');assert.equal(detail.hazard.photo_url,null);});
test('report waits for admin request before slow Qwen starts and keeps reporter severity distinct',async()=>{let resolve;ai.assessReport=()=>new Promise(r=>resolve=r);const r=await post(report());assert.equal(r.status,201);assert.equal(resolve,undefined);assert.equal(r.body.ai_status,'not_started');verifyFixture(r.body.hazard_id);service.enqueue(r.body.hazard_id,{admin:true});await new Promise(resolve=>setImmediate(resolve));let detail=await get('/api/hazards/'+r.body.hazard_id);assert.equal(detail.hazard.reported_level,'low');assert.equal(detail.hazard.risk_level,'low');assert.equal(detail.assessment,null);resolve(result());await service.waitForIdle();detail=await get('/api/hazards/'+r.body.hazard_id);assert.equal(detail.hazard.risk_level,'heavy');assert.equal(detail.hazard.reported_level,'low');assert.equal(detail.assessment.overall_score,75);assert.equal(detail.plan.before_steps.length,2);assert.equal(detail.hazard.lat,13.756512345);assert.equal(detail.hazard.lng,121.058312345);});
test('Gemini failure preserves the report without a generated score',async()=>{ai.assessReport=async()=>{throw new Error('Test unavailable');};const r=await post(report());verifyFixture(r.body.hazard_id);service.enqueue(r.body.hazard_id,{admin:true});await service.waitForIdle();const detail=await get('/api/hazards/'+r.body.hazard_id);assert.equal(detail.assessment,null);assert.equal(detail.plan.source,'authored');assert.equal(detail.plan.format_version,'precautions-v1');assert.ok(detail.plan.emergency_steps.length>=2);assert.equal(detail.hazard.risk_level,'low');assert.equal(detail.hazard.ai_status,'unavailable');});
test('legacy rule assessments remain archived and do not impersonate Gemini',async()=>{const h=db.prepare('SELECT id FROM hazards ORDER BY id DESC LIMIT 1').get();db.prepare('INSERT INTO risk_assessments(hazard_id,overall_score,assessed_level,engine,model_version) VALUES(?,90,?,?,?)').run(h.id,'heavy','rule_based','rules-v1.0');const detail=await get('/api/hazards/'+h.id);assert.equal(detail.assessment,null);assert.equal(detail.hazard.risk_level,'low');});
test('website loading shows saved demo cards without any Gemini calls and preserves every pin',async()=>{
 const insert=db.prepare('INSERT INTO hazards(ref_code,title,barangay_id,category,risk_level,status,lat,lng,is_demo) VALUES(?,?,1,?,?,?,?,?,1)');
 insert.run('HZ-0003','Mock housing','informal_settlement','heavy','potential',13.7546,121.0578);insert.run('HZ-0015','Mock live fire','other','heavy','active',13.753,121.045);
 const pins=db.prepare('SELECT id,lat,lng,photo_url,status FROM hazards ORDER BY id').all();let calls=0;ai.assessReport=async()=>{calls++;return result();};
 await post({},'/api/assessments/start');await service.waitForIdle();assert.equal(calls,0);
 const runs=db.prepare('SELECT COUNT(*) AS n FROM assessment_runs').get().n;await post({},'/api/assessments/start');assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assessment_runs').get().n,runs);
 assert.deepEqual(db.prepare('SELECT id,lat,lng,photo_url,status FROM hazards ORDER BY id').all(),pins);
 const hazard=db.prepare("SELECT id FROM hazards WHERE ref_code='HZ-0003'").get();const detail=await get('/api/hazards/'+hazard.id);assert.equal(detail.assessment.engine,'mock');assert.equal(detail.assessment.overall_score,87);assert.equal(Object.keys(detail.assessment.factors).length,10);assert.deepEqual(Object.values(detail.assessment.display_factors).map(f=>[f.score,f.max_score]),[[14,20],[15,15],[14,15],[10,10]]);assert.equal(detail.plan.before_steps.length,3);
 const live=db.prepare("SELECT id FROM hazards WHERE ref_code='HZ-0015'").get();
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assessment_runs WHERE hazard_id=?').get(live.id).n,0);
 assert.equal(service.detail(live.id).assessment,null);
 assert.equal((await get('/api/hazards/'+live.id)).hazard.ai_status,'not_requested');
});

test('stored scores on seeded and real live fires remain archived and never appear in the API',async()=>{
 const seeded=db.prepare("SELECT * FROM hazards WHERE ref_code='HZ-0015'").get();
 const real=(await post({report_type:'live_fire',barangay_id:1,lat:13.7566,lng:121.0584})).body.hazard_id;
 let calls=0;ai.assessReport=async()=>{calls++;return result();};
 for(const id of [seeded.id,real]){
  const original=db.prepare('SELECT * FROM hazards WHERE id=?').get(id);
  // Legacy seed images are not user-uploaded incident photos.
  if(original.is_demo)db.prepare('UPDATE hazards SET photo_url=? WHERE id=?').run('/uploads/seed/hazard-15.jpg',id);
  const before=await get('/api/hazards/'+id);
  const beforeTotals=service.status();
  const saved=JSON.stringify(require('./data/demo-assessments.json')['HZ-0015'].result);
  const runId=Number(db.prepare('INSERT INTO assessment_runs(hazard_id,input_hash,input_json,result_json,model_version,rubric_version) VALUES(?,?,?,?,?,?)').run(id,'archived-live-test','{}',saved,'prepared-demo-v1','evidence-v2').lastInsertRowid);
  db.prepare("INSERT INTO assessment_jobs(hazard_id,state,input_hash,run_id) VALUES(?,'completed',?,?)").run(id,'archived-live-test',runId);
  try{
   for(const status of ['active','contained','resolved']){
    db.prepare('UPDATE hazards SET status=?,active_started_at=? WHERE id=?').run(status,'2026-12-04T00:00:00Z',id);
    service.startAll();
    assert.deepEqual(service.status(),beforeTotals);
    assert.equal(service.detail(id).assessment,null);
    assert.equal(service.detail(id).plan,null);
    assert.equal(service.enqueue(id,{admin:true,force:true}).accepted,false);
    const detail=await get('/api/hazards/'+id);
    assert.equal(detail.assessment,null);assert.equal(detail.hazard.risk_level,null);assert.equal(detail.hazard.ai_status,'not_requested');
    assert.equal(detail.plan.source,'authored');assert.ok(detail.plan.emergency_steps.length>=2);
    assert.match(detail.plan.what_to_do.join(' '),/After the fire subsides/);
    assert.equal(detail.hazard.photo_url,null);
    assert.deepEqual(detail.contacts,before.contacts);assert.deepEqual(detail.history,before.history);
    assert.deepEqual([detail.hazard.lat,detail.hazard.lng],[original.lat,original.lng]);
    const listed=(await get('/api/hazards')).find(row=>row.id===id);
    assert.equal(listed.overall_score,null);assert.equal(listed.assessed_level,null);assert.equal(listed.risk_level,null);assert.equal(listed.ai_status,'not_requested');
    assert.equal(listed.photo_url,null);
    assert.ok(!(await get('/api/hazards?risk_level=heavy')).some(row=>row.id===id));
    assert.equal(db.prepare('SELECT result_json FROM assessment_runs WHERE id=?').get(runId).result_json,saved);
   }
  }finally{
   db.prepare('DELETE FROM assessment_jobs WHERE hazard_id=?').run(id);
   db.prepare('DELETE FROM assessment_runs WHERE id=?').run(runId);
   db.prepare('UPDATE hazards SET status=?,active_started_at=?,photo_url=? WHERE id=?').run(original.status,original.active_started_at,original.photo_url,id);
  }
 }
 assert.equal(calls,0);
});
test('real reports never consume fictional local history',()=>{db.prepare('INSERT INTO fire_history(barangay_id,incident_name,incident_year,is_demo) VALUES(1,?,2023,1)').run('Fictional incident');const real=db.prepare('SELECT id FROM hazards WHERE is_demo=0 LIMIT 1').get(),mock=db.prepare('SELECT id FROM hazards WHERE is_demo=1 LIMIT 1').get();assert.ok(!service.buildInput(real.id).context.evidence.some(e=>e.id.startsWith('history.')));assert.ok(service.buildInput(mock.id).context.evidence.some(e=>e.source==='mock'&&e.id.startsWith('history.')));});
test('changed community evidence can be assessed after cooldown without touching saved demo results',async()=>{
 const h=db.prepare("SELECT id FROM hazards WHERE is_demo=0 AND status<>'active' ORDER BY id LIMIT 1").get();
 let calls=0;ai.assessReport=async()=>{calls++;return result();};
 db.prepare('UPDATE hazard_observations SET data_json=? WHERE hazard_id=?').run(JSON.stringify({source:'mock',fields:{truck_access:'Updated obstruction'}}),h.id);
 db.prepare('UPDATE assessment_attempts SET attempted_at=attempted_at-86400000 WHERE hazard_id=?').run(h.id);
 service.enqueue(h.id,{admin:true});await service.waitForIdle();assert.equal(calls,1);
});
test('the assessment and precautions publish atomically',async()=>{ai.assessReport=async()=>result();db.exec("CREATE TRIGGER reject_result BEFORE INSERT ON assessment_runs BEGIN SELECT RAISE(ABORT,'test write failure'); END");try{const r=await post(report());verifyFixture(r.body.hazard_id);service.enqueue(r.body.hazard_id,{admin:true});await service.waitForIdle();const detail=await get('/api/hazards/'+r.body.hazard_id);assert.equal(detail.assessment,null);assert.equal(detail.plan.source,'authored');assert.equal(detail.plan.format_version,'precautions-v1');assert.ok(detail.plan.emergency_steps.length>=2);assert.equal(detail.hazard.ai_status,'unavailable');}finally{db.exec('DROP TRIGGER reject_result');}});
test('invalid reports never insert a pin',async()=>{const count=db.prepare('SELECT COUNT(*) AS n FROM hazards').get().n;assert.equal((await post({report_type:'live_fire'})).status,400);assert.equal((await post(report({reported_level:''}))).status,400);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hazards').get().n,count);});

test('a shared Gemini outage stops the batch instead of leaving queued pins spinning',async()=>{
 let calls=0;ai.assessReport=async()=>{calls++;const error=new Error('Test Gemini service outage');error.status=503;throw error;};
 const pins=db.prepare('SELECT id,lat,lng FROM hazards ORDER BY id').all();
 service.startAll({retry:true,admin:true});await service.waitForIdle();
 const state=service.status();assert.ok(calls<=2);assert.equal(state.queued,0);assert.equal(state.processing,0);assert.ok(state.unavailable>0);
 assert.deepEqual(db.prepare('SELECT id,lat,lng FROM hazards ORDER BY id').all(),pins);
});

test('prepared mock records never spend quota even when enqueue is called explicitly',async()=>{
 let calls=0;ai.assessReport=async()=>{calls++;return result();};const hazard=db.prepare("SELECT id FROM hazards WHERE ref_code='HZ-0003'").get();
 service.enqueue(hazard.id,{admin:true,force:true});await service.waitForIdle();assert.equal(calls,0);assert.equal(service.detail(hazard.id).assessment.engine,'mock');
});
test('successful historical Gemini assessment and precautions remain exactly preserved',async()=>{
 const hazard=db.prepare("INSERT INTO hazards(ref_code,title,barangay_id,category,risk_level,status,lat,lng) VALUES('PRESERVED-GEMINI','Saved bamboo report',1,'other','moderate','potential',13.75,121.05)").run();const id=Number(hazard.lastInsertRowid);
 const factors=JSON.stringify({ignition_sources:{score:20,max_score:50,reason:'Original reasoning A.'},fuel_combustibles:{score:20,max_score:50,reason:'Original reasoning B.'}});
 db.prepare("INSERT INTO risk_assessments(hazard_id,overall_score,assessed_level,factors_json,confidence_level,reasoning_summary,engine,model_version,created_at) VALUES(?,40,'moderate',?,'high','Original Gemini summary.','llm','gemini-2.5-flash-lite','2026-11-07 10:33:41')").run(id,factors);
 const steps='["Original safety step.","Original follow-up step."]';db.prepare("INSERT INTO preparedness_plans(hazard_id,before_steps_json,during_steps_json,after_steps_json,evacuation_tips_json,prohibited_actions_json,local_context_notes,created_at) VALUES(?,?,?,?,?,?,?,'2026-11-07 10:33:41')").run(id,steps,steps,steps,steps,steps,'[AI-generated guidance] Original context.');
 const original=db.prepare('SELECT * FROM risk_assessments WHERE hazard_id=?').get(id);let calls=0;ai.assessReport=async()=>{calls++;return result();};
 await post({},'/api/assessments/start');service.enqueue(id,{admin:true,force:true});await service.waitForIdle();const detail=await get('/api/hazards/'+id);
 assert.equal(calls,0);assert.equal(detail.assessment.overall_score,40);assert.equal(detail.assessment.factors_json,factors);assert.deepEqual(Object.values(detail.assessment.display_factors).map(f=>[f.score,f.max_score]),[[8,20],[6,15],[null,15],[null,10]]);assert.equal(detail.assessment.reasoning_summary,'Original Gemini summary.');assert.equal(detail.assessment.model_version,'gemini-2.5-flash-lite');assert.deepEqual(detail.plan.before_steps,JSON.parse(steps));assert.deepEqual(db.prepare('SELECT * FROM risk_assessments WHERE hazard_id=?').get(id),original);
});

test('admin review accepts an 8-character password, persists evaluations, and rejects stale updates', async () => {
    const root = '/api/admin';
    const queue = root + '/reports';
    const admin = (route, method = 'GET', cookie, body) => fetch(base + route, {
        method,
        headers: {
            ...(cookie ? { Cookie: cookie } : {}),
            ...(body ? { 'Content-Type': 'application/json' } : {})
        },
        body: body ? JSON.stringify(body) : undefined
    });

    assert.equal((await admin(queue)).status, 401);
    assert.equal((await admin(root + '/login', 'POST', null, { password: 'incorrect' })).status, 401);
    const login = await admin(root + '/login', 'POST', null, { password: process.env.ADMIN_PASSWORD });
    assert.equal(login.status, 200);
    const session = login.headers.get('set-cookie');
    assert.match(session, /HttpOnly/i);
    assert.match(session, /SameSite=Strict/i);
    const cookie = session.split(';')[0];

    const credentials = { username: 'reviewer-one', password: 'named-reviewer-test' };
    assert.equal((await admin(root + '/reviewers', 'POST', null, credentials)).status, 401);
    assert.equal((await admin(root + '/reviewers', 'POST', cookie, credentials)).status, 201);
    assert.equal((await admin(root + '/reviewers', 'POST', cookie, credentials)).status, 409);
    const namedLogin = await admin(root + '/login', 'POST', null, credentials);
    assert.equal(namedLogin.status, 200);
    const namedCookie = namedLogin.headers.get('set-cookie').split(';')[0];
    assert.equal((await admin(root + '/reviewers', 'GET', namedCookie)).status, 403);

    ai.assessReport = async () => result();
    const submitted = await post(report({ description: 'Visible sparks', observation_truck_access: 'limited' }));
    await service.waitForIdle();
    const { ref_number: ref, hazard_id: hazardId } = submitted.body;
    const route = queue + '/' + ref;
    const filtered = await (await admin(queue + '?decision=pending&q=' + ref, 'GET', cookie)).json();
    assert.equal(filtered.total, 1);
    assert.equal(filtered.data[0].ref_number, ref);
    const initial = (await (await admin(route, 'GET', cookie)).json()).data;
    assert.equal(initial.version, 0);
    assert.equal(initial.description, 'Visible sparks');
    assert.equal(initial.observations.truck_access, 'Road appears narrow, steep or partly blocked');
    assert.equal(initial.assessment, null);
    assert.equal('reporter_ip_hash' in initial, false);
    assert.ok(initial.nearby.some(item => item.incident_status === 'active' && item.distance < 100));
    assert.ok(initial.nearby.every(item => item.ref_number !== ref && item.distance <= 500));
    assert.deepEqual(initial.history, []);
    const beforeReview = await get('/api/hazards/' + hazardId);
    assert.equal(beforeReview.hazard.verification_status, 'unverified');

    const review = { decision: 'dismissed', evaluated_level: 'moderate', notes: 'Duplicate incident.', version: 0 };
    assert.equal((await admin(route, 'PUT', null, review)).status, 401);
    assert.equal((await admin(route, 'PUT', cookie, { ...review, notes: '' })).status, 400);
    assert.equal((await admin(route, 'PUT', cookie, { ...review, version: 1 })).status, 409);
    const saved = (await (await admin(route, 'PUT', cookie, review)).json()).data;
    assert.equal(saved.version, 1);
    assert.equal((await admin(route, 'PUT', cookie, review)).status, 409);
    const moderated = (await (await admin(route, 'GET', cookie)).json()).data;
    assert.equal(moderated.decision, 'dismissed');
    assert.equal(moderated.evaluated_level, 'moderate');
    assert.equal(moderated.notes, 'Duplicate incident.');
    const followUp = { ...review, decision: 'needs_verification', version: 1 };
    assert.equal((await admin(route, 'PUT', namedCookie, followUp)).status, 400);
    assert.equal((await admin(route, 'PUT', namedCookie, { ...followUp, reason: 'possible_duplicate' })).status, 403);
    assert.equal((await admin(root + '/reviewers/' + credentials.username, 'PUT', cookie, { role: 'supervisor' })).status, 200);
    assert.equal((await admin(route, 'PUT', namedCookie, { ...followUp, reason: 'possible_duplicate' })).status, 400);
    const followUpSaved = (await (await admin(route, 'PUT', namedCookie, {
        ...followUp, reason: 'possible_duplicate', correction_reason: 'Location differs from the original.'
    })).json()).data;
    assert.equal(followUpSaved.history[0].correction_reason, 'Location differs from the original.');
    assert.equal(followUpSaved.history[0].reviewer, credentials.username);
    assert.equal(followUpSaved.history[0].reason, 'possible_duplicate');
    assert.equal(followUpSaved.history[1].reviewer, 'Shared admin');
    const matching = (await (await admin(queue + '?reason=possible_duplicate', 'GET', cookie)).json()).data;
    assert.deepEqual(matching.map(row => row.ref_number), [ref]);
    const changed = (await (await admin(route, 'PUT', namedCookie, {
        ...review, decision: 'validated', version: 2
    })).json()).data;
    assert.equal(changed.version, 3);
    assert.equal(changed.decision, 'validated');
    assert.equal(changed.reason, null);
    assert.equal(changed.history.length, 3);
    assert.equal(service.detail(hazardId).ai_status,'not_started');
    assert.equal((await admin(root+'/assessments/'+hazardId+'/try','POST',namedCookie,{})).status,202);
    await service.waitForIdle();
    const publicHazard = await get('/api/hazards/' + hazardId);
    assert.equal(publicHazard.hazard.risk_level, 'heavy');
    assert.equal(publicHazard.hazard.status, 'potential');
    assert.equal('notes' in publicHazard.hazard, false);
    assert.equal('reviewer' in publicHazard.hazard, false);
    assert.equal(publicHazard.hazard.verification_status, 'verified');
    const publicList = await get('/api/hazards');
    assert.equal(publicList.find(row => row.id === hazardId).verification_status, 'verified');
    assert.ok(publicList.some(row => row.status === 'active' && row.verification_status === 'unverified'));
    assert.ok(publicList.filter(row => row.is_demo).every(row => row.verification_status === null));

    const accountRoute = root + '/reviewers/' + credentials.username;
    assert.equal((await admin(accountRoute, 'PUT', cookie, { enabled: false })).status, 200);
    assert.equal((await admin(route, 'GET', namedCookie)).status, 401);
    assert.equal((await admin(root + '/login', 'POST', null, credentials)).status, 401);
    assert.equal((await admin(accountRoute, 'PUT', cookie, { enabled: true })).status, 200);
    assert.equal((await admin(root + '/login', 'POST', null, credentials)).status, 200);

    assert.equal((await admin(root + '/logout', 'POST', cookie, {})).status, 200);
    assert.equal((await admin(route, 'GET', cookie)).status, 401);
});

test('workflow keeps follow-ups, duplicates, incident status and practice reports consistent', async () => {
    const adminRoot = '/api/admin';
    const send = (route, method = 'GET', body, cookie) => fetch(base + adminRoot + route, {
        method,
        headers: {
            ...(cookie ? { Cookie: cookie } : {}),
            ...(body ? { 'Content-Type': 'application/json' } : {})
        },
        body: body ? JSON.stringify(body) : undefined
    });
    const login = await send('/login', 'POST', { password: process.env.ADMIN_PASSWORD });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const adminGet = async route => (await (await send(route, 'GET', undefined, cookie)).json()).data;

    const first = (await post({ report_type: 'live_fire', barangay_id: 1, lat: 13.7566, lng: 121.0584 })).body;
    const second = (await post({ report_type: 'live_fire', barangay_id: 1, lat: 13.7567, lng: 121.0585 })).body;
    const original = first.ref_number;
    const duplicate = second.ref_number;
    const save = (ref, body) => send('/reports/' + ref + '/workflow', 'PUT', body, cookie);
    const fields = {
        workflow_version: 0, assignee: 'Shared admin', due_on: '2000-01-01',
        duplicate_ref: original, incident_status: 'contained'
    };

    assert.equal((await save(duplicate, { ...fields, due_on: '2026-02-30' })).status, 400);
    assert.equal((await save(duplicate, { ...fields, duplicate_ref: duplicate })).status, 400);
    assert.equal((await save(duplicate, { ...fields, assignee: 'missing-reviewer' })).status, 400);
    const saved = (await (await save(duplicate, fields)).json()).data;
    assert.equal(saved.workflow_version, 1);
    assert.equal(saved.incident_status, 'contained');
    assert.equal(saved.duplicate_ref, original);
    assert.equal(saved.workflow_history[0].reviewer, 'Shared admin');
    assert.equal(saved.workflow_history[0].changes.length, 4);
    assert.equal((await save(duplicate, fields)).status, 409);
    const unchanged = (await (await save(duplicate, { ...fields, workflow_version: 1 })).json()).data;
    assert.equal(unchanged.workflow_version, 1);
    assert.equal(unchanged.workflow_history.length, 1);
    assert.equal((await save(original, { ...fields, duplicate_ref: duplicate })).status, 400);
    assert.ok((await adminGet('/reports?followup=mine')).some(row => row.ref_number === duplicate));
    assert.ok((await adminGet('/reports?followup=overdue')).some(row => row.ref_number === duplicate));
    const publicDetail = await get('/api/hazards/' + second.hazard_id);
    assert.equal(publicDetail.hazard.status, 'contained');
    assert.equal(publicDetail.hazard.ai_status, 'not_requested');
    assert.equal('duplicate_ref' in publicDetail.hazard, false);
    assert.ok(!(await get('/api/hazards?active_only=1')).some(row => row.id === second.hazard_id));

    assert.equal((await save(duplicate, {
        ...fields, workflow_version: 1, previous_incident_status: 'active', incident_status: 'resolved'
    })).status, 409);
    const resolved = (await (await save(duplicate, {
        ...fields, workflow_version: 1, duplicate_ref: null, incident_status: 'resolved'
    })).json()).data;
    assert.equal(resolved.incident_status, 'resolved');
    assert.equal(resolved.duplicate_ref, null);
    assert.ok(!(await adminGet('/reports?followup=overdue')).some(row => row.ref_number === duplicate));

    assert.equal((await send('/demo', 'POST', {})).status, 401);
    let assessmentCalls = 0;
    ai.assessReport = async () => { assessmentCalls++; return result(); };
    assert.equal((await send('/demo', 'POST', {}, cookie)).status, 200);
    assert.equal((await send('/demo', 'POST', {}, cookie)).status, 200);
    const demo = await adminGet('/reports?source=demo');
    assert.equal(demo.length, 4);
    assert.equal(assessmentCalls, 0);
    assert.ok(demo.every(row => row.is_training === 1));
    const next = await (await send('/reports?source=demo&next_after=' + demo[0].ref_number, 'GET', undefined, cookie)).json();
    assert.equal(next.next_ref, demo[1].ref_number);
    const trainingDetail = await adminGet('/reports/DEMO-REVIEW-101');
    assert.ok(trainingDetail.nearby.some(row => row.ref_number === 'DEMO-REVIEW-102'));
    assert.ok(trainingDetail.nearby.every(row => row.is_training === 1));
    assert.equal((await save(duplicate, { ...fields, workflow_version: 2, duplicate_ref: demo[0].ref_number })).status, 400);
    const trainingHazard = db.prepare('SELECT id FROM hazards WHERE ref_code = ?').get(demo[0].ref_number);
    assert.equal((await fetch(base + '/api/hazards/' + trainingHazard.id)).status, 404);
    assert.equal((await fetch(base + '/api/reports/' + demo[0].ref_number)).status, 404);
    assert.ok(!(await get('/api/hazards')).some(row => row.ref_code.startsWith('DEMO-REVIEW-')));
    assert.ok(!(await adminGet('/reports')).some(row => row.is_training));
});

test('private reporter links, attention queue, pin audit and operations summary work together', async () => {
    const adminRoot = '/api/admin';
    const send = (route, method = 'GET', body, cookie) => fetch(base + adminRoot + route, {
        method,
        headers: {
            ...(cookie ? { Cookie: cookie } : {}),
            ...(body ? { 'Content-Type': 'application/json' } : {})
        },
        body: body ? JSON.stringify(body) : undefined
    });
    const login = await send('/login', 'POST', { password: process.env.ADMIN_PASSWORD });
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const adminGet = async route => (await (await send(route, 'GET', undefined, cookie)).json()).data;
    const originalPin = { lat: 13.7567, lng: 121.0583 };
    ai.assessReport = async () => result();
    const formerAddress = 'Original address';
    const submission = (await post(report({ ...originalPin, address: formerAddress }))).body;
    await service.waitForIdle();
    const route = '/reports/' + submission.ref_number;
    const newBarangay = 'Corrected barangay';
    const { lastInsertRowid } = db.prepare('INSERT INTO barangays (name, center_lat, center_lng) VALUES (?, ?, ?)')
        .run(newBarangay, 13.757, 121.0583);
    db.prepare(`
        INSERT INTO emergency_contacts (jurisdiction, agency_type, facility_name, phone_display)
        VALUES (?, 'Barangay', 'Corrected response desk', '0000')
    `).run(newBarangay);
    const pin = {
        ...originalPin, lat: 13.757, pin_revision: 0, barangay_id: Number(lastInsertRowid),
        address: 'West entrance', reason: 'Confirmed the building entrance.'
    };
    const lookup = await get('/api/reports/' + submission.ref_number);
    assert.equal(lookup.ref_number, submission.ref_number);
    assert.equal(lookup.hazard_id, submission.hazard_id);
    assert.equal('reporter_ip_hash' in lookup, false);
    assert.equal('honeypot_triggered' in lookup, false);
    assert.equal((await send(route + '/pin', 'PUT', pin)).status, 401);
    assert.equal((await send(route + '/pin', 'PUT', { ...pin, lat: 0 }, cookie)).status, 400);

    const question = { question: 'Which building entrance is nearest? <b>test</b>' };
    assert.equal((await send(route + '/reporter-requests', 'POST', question)).status, 401);
    const link = async () => (await (await send(route + '/reporter-requests', 'POST', question, cookie)).json()).path.split('#')[1];
    const token1 = await link();
    const token2 = await link();
    const respond = (token, body) => fetch(base + '/api/report-follow-up', {
        headers: { Authorization: 'Bearer ' + token }, method: body ? 'POST' : 'GET', body
    });
    assert.equal((await respond(token1)).status, 404);
    const probe = await respond(token2);
    assert.equal(probe.status, 200);
    const context = (await probe.json()).data;
    assert.equal(context.question, question.question);
    assert.equal('report_id' in context, false);

    const form = new FormData();
    form.set('reply', 'The entrance near the blue gate.');
    form.set('lat', String(pin.lat));
    assert.equal((await respond(token2, form)).status, 400);
    form.set('lng', String(pin.lng));
    form.set('photo', new Blob(['invalid'], { type: 'image/png' }), 'photo.png');
    assert.equal((await respond(token2, form)).status, 400);
    const photo = fs.readFileSync(path.join(__dirname, '../public/images/ember-icon.png'));
    form.set('photo', new Blob([photo], { type: 'image/png' }), 'photo.png');
    assert.equal((await respond(token2, form)).status, 201);
    assert.equal((await respond(token2, form)).status, 409);

    let queue = await adminGet('/reports?followup=attention');
    const attention = queue.find(row => row.ref_number === submission.ref_number);
    assert.equal(attention.attention_priority, 1);
    assert.ok(attention.unread_at);
    assert.ok((await adminGet('/operations')).needs_attention >= 1);
    assert.ok((await adminGet('/operations')).submitted >= 1);
    const detail = await adminGet(route);
    const entry = detail.reporter_requests[0];
    assert.equal(entry.reply_lat, pin.lat);
    assert.equal(entry.has_photo, 1);
    const photoRoute = route + '/reporter-requests/' + entry.id + '/photo';
    assert.equal((await send(photoRoute)).status, 401);
    const privatePhoto = await send(photoRoute, 'GET', undefined, cookie);
    assert.match(privatePhoto.headers.get('content-type'), /^image\/png/);
    assert.deepEqual(Buffer.from(await privatePhoto.arrayBuffer()), photo);

    const saved = (await (await send(route + '/pin', 'PUT', pin, cookie)).json()).data;
    assert.equal(saved.lat, pin.lat);
    assert.equal(saved.pin_history[0].previous_lat, originalPin.lat);
    assert.equal(saved.pin_history[0].reviewer, 'Shared admin');
    assert.equal(saved.pin_history[0].previous_address, formerAddress);
    assert.equal(saved.pin_history[0].barangay, newBarangay);
    assert.equal(saved.pin_history[0].address, pin.address);
    assert.equal((await send(route + '/pin', 'PUT', pin, cookie)).status, 409);
    const publicDetail = await get('/api/hazards/' + submission.hazard_id);
    assert.equal(publicDetail.hazard.lat, pin.lat);
    assert.equal(publicDetail.hazard.barangay_name, newBarangay);
    assert.equal(publicDetail.hazard.address, pin.address);
    assert.ok(publicDetail.contacts.some(contact => contact.facility_name === 'Corrected response desk'));
    assert.equal('reporter_requests' in publicDetail.hazard, false);
    assert.equal('pin_history' in publicDetail.hazard, false);
    assert.equal((await send(route + '/reporter-requests/' + entry.id, 'PUT', {}, cookie)).status, 200);
    queue = await adminGet('/reports?followup=attention');
    assert.ok(!queue.some(row => row.ref_number === submission.ref_number));

    const expired = await link();
    db.prepare("UPDATE reporter_followups SET expires_at = datetime('now', '-1 minute') WHERE report_id = (SELECT id FROM reports WHERE ref_number = ?) AND replied_at IS NULL").run(submission.ref_number);
    assert.equal((await respond(expired)).status, 404);
});

test('Needs attention uses the oldest due date and retains the cursor after a review', async () => {
    const headers = { 'Content-Type': 'application/json' };
    const send = (route, method = 'GET', body) => fetch(base + '/api/admin' + route, {
        method, headers, body: body ? JSON.stringify(body) : undefined
    });
    const login = await send('/login', 'POST', { password: process.env.ADMIN_PASSWORD });
    headers.Cookie = login.headers.get('set-cookie').split(';')[0];
    const search = '/reports?followup=attention&q=Oldest%20attention';
    const refs = [];
    for (const [index, due] of ['2000-03-10', '2000-01-10', '2000-02-10'].entries()) {
        const submitted = (await post(report({ title: 'Oldest attention report ' + index }))).body;
        refs.push(submitted.ref_number);
        const saved = await send('/reports/' + submitted.ref_number + '/workflow', 'PUT', {
            assignee: null, due_on: due, duplicate_ref: null, workflow_version: 0
        });
        assert.equal(saved.status, 200);
    }
    const list = await (await send(search)).json();
    assert.deepEqual(list.data.map(row => row.ref_number), [refs[1], refs[2], refs[0]]);
    assert.equal((await send('/reports/' + refs[1], 'PUT', {
        decision: 'validated', evaluated_level: null, notes: '', version: 0
    })).status, 200);
    const advanced = await (await send(search + '&next_after=' + refs[1] + '&next_priority=2&next_since=2000-01-10')).json();
    assert.equal(advanced.next_ref, refs[2]);
});

test('assessment input translates older dropdown codes and current labels into the same evidence',()=>{
 const row=db.prepare("SELECT id FROM hazards WHERE is_demo=0 AND status='potential' ORDER BY id LIMIT 1").get();
 const observations=db.prepare('SELECT data_json FROM hazard_observations WHERE hazard_id=?').get(row.id);
 const update=db.prepare('UPDATE hazard_observations SET data_json=? WHERE hazard_id=?');
 try{
  const input=fields=>{
   update.run(JSON.stringify({source:'community_report',fields}),row.id);
   return service.buildInput(row.id).context.evidence.filter(item=>item.reported_choice);
  };
  const older=input({ignition_sources:'active_signs',proximity_to_people:'six_to_twenty',truck_access:'unknown'});
  assert.deepEqual(older,input({ignition_sources:'Sparks, flames or glowing embers seen',proximity_to_people:'About 6–20 people nearby',truck_access:'Not sure / could not observe'}));
  assert.deepEqual(older.map(item=>item.reported_choice),['active_signs','six_to_twenty','unknown']);
  const [custom]=input({truck_access:{choice:'other',text:'A locked gate blocks the road.'}});
  assert.equal(custom.id,'site.truck_access');
  assert.equal(custom.reported_choice,'other');
  assert.equal(custom.text,'A locked gate blocks the road.');
 }finally{update.run(observations.data_json,row.id);}
});

test('listed evacuation sites are sent as guidance context and do not conflict with saved Qwen notes',async()=>{
 const setSite=db.prepare('UPDATE barangays SET evacuation_center_name=? WHERE id=1');
 const oldSite=db.prepare('SELECT evacuation_center_name FROM barangays WHERE id=1').get().evacuation_center_name;
 const oldAssess=ai.assessReport;
 const contact=db.prepare('INSERT INTO emergency_contacts (jurisdiction,agency_type,facility_name,phone_display,phone_dialable,is_placeholder) VALUES (?,?,?,?,?,?)');
 const contactIds=[
  contact.run('Test barangay','Barangay','Test contact','000-0000','0000000',0).lastInsertRowid,
  contact.run('Test barangay','Barangay','Sample contact','000-1111','0001111',1).lastInsertRowid
 ];
 const site='Test Barangay Covered Court',missing=['No verified evacuation site or contact number','Road width not confirmed'];
 const storedNote='No verified evacuation or contact details.';
 const {authoredPlan}=require('./precautions');
 try{
  setSite.run(site);
  let received;
  ai.assessReport=async context=>{
   received=context;
   const value=result();
   value.assessment.missing_information=missing;
   value.plan={...authoredPlan({category:'dry_grass'}),source:'ollama',local_context_notes:storedNote};
   return value;
  };
  const saved=await post(report({category:'dry_grass'}));
  assert.equal(saved.status,201);
  verifyFixture(saved.body.hazard_id);service.enqueue(saved.body.hazard_id,{admin:true});
  await service.waitForIdle();
  assert.deepEqual(received.guidance_context,{
   listed_evacuation_site:site,shelter_availability:'unknown',safe_route:'unknown',contacts_listed:true
  });
  assert.equal(received.evidence.some(item=>item.text===site),false);
  const detail=await get('/api/hazards/'+saved.body.hazard_id);
  assert.equal(detail.hazard.evacuation_center_name,site);
  assert.ok(detail.contacts.some(item=>item.facility_name==='Test contact'));
  assert.deepEqual(detail.assessment.missing_information,['Road width not confirmed']);
  assert.doesNotMatch(detail.plan.local_context_notes,/no verified evacuation/);
  const stored=service.detail(saved.body.hazard_id);
  assert.deepEqual(stored.assessment.missing_information,missing);
  assert.equal(stored.plan.local_context_notes,storedNote);
 }finally{
  ai.assessReport=oldAssess;
  setSite.run(oldSite);
  for(const id of contactIds)db.prepare('DELETE FROM emergency_contacts WHERE id=?').run(id);
 }
});
