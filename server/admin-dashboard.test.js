'use strict';
const test=require('node:test');
const {before,after}=test;
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const express=require('express');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'embeready-admin-tests-'));
process.env.DB_PATH=path.join(directory,'admin.db');
process.env.ADMIN_USERNAME='admin';process.env.ADMIN_PASSWORD='admin1234';process.env.GEMINI_API_KEY='';
const db=require('./db');
const detector=require('./photo-authenticity');
let server,base,cookie,counter=0;
const files=[];
function fixture({demo=false,photo=null}={}) {
    const n=++counter;
    const id=Number(db.prepare(`INSERT INTO hazards(ref_code,title,barangay_id,category,risk_level,status,lat,lng,description,photo_url,is_demo) VALUES(?,?,1,'faulty_wiring','moderate','potential',13.75,121.05,?,?,?)`).run('QA-HZ-'+n,'Local review fixture '+n,'Submitted conditions for isolated testing.',photo,Number(demo)).lastInsertRowid);
    if(!demo)db.prepare('INSERT INTO reports(ref_number,hazard_id,reported_level) VALUES(?,?,?)').run('QA-REPORT-'+n,id,'moderate');
    return {id,ref:'QA-REPORT-'+n,code:'QA-HZ-'+n};
}
async function call(route,method='GET',body,authenticated=true) {
    const response=await fetch(base+route,{method,headers:{...(authenticated&&cookie?{Cookie:cookie}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:response.status,body:await response.json(),response};
}
before(async()=>{
    db.prepare("INSERT INTO barangays(id,name,center_lat,center_lng) VALUES(1,'Test barangay',13.75,121.05)").run();
    const app=express();app.use(express.json());app.use('/api/admin',require('./routes/admin'));app.use('/api/hazards',require('./routes/hazards'));
    server=await new Promise(resolve=>{const running=app.listen(0,'127.0.0.1',()=>resolve(running));});
    base='http://127.0.0.1:'+server.address().port;
});
after(async()=>{
    await new Promise(resolve=>server.close(resolve));db.close();
    for(const file of files)if(fs.existsSync(file))fs.unlinkSync(file);
    const target=path.resolve(directory),root=path.resolve(os.tmpdir())+path.sep;
    assert.ok(target.startsWith(root)&&path.basename(target).startsWith('embeready-admin-tests-'));
    fs.rmSync(target,{recursive:true,force:true});
});
test('admin username and password authenticate with an HTTP-only session',async()=>{
    assert.equal((await call('/api/admin/dashboard','GET',undefined,false)).status,401);
    assert.equal((await call('/api/admin/login','POST',{username:'wrong',password:'admin1234'},false)).status,401);
    assert.equal((await call('/api/admin/login','POST',{username:'admin',password:'wrong'},false)).status,401);
    const login=await call('/api/admin/login','POST',{username:'admin',password:'admin1234'},false);
    assert.equal(login.status,200);assert.equal(login.body.reviewer.username,'admin');assert.equal(login.body.reviewer.owner,true);
    const header=login.response.headers.get('set-cookie');assert.match(header,/HttpOnly/);assert.match(header,/SameSite=Strict/);cookie=header.split(';')[0];
    assert.equal((await call('/api/admin/session')).body.reviewer.username,'admin');
});
test('the primary dashboard contains submitted reports and excludes example hazards',async()=>{
    const example=fixture({demo:true}),submitted=fixture();
    const inbox=await call('/api/admin/dashboard');assert.equal(inbox.status,200);
    assert.ok(inbox.body.data.some(row=>row.id===submitted.id&&row.description&&row.reported_level==='moderate'));
    assert.ok(!inbox.body.data.some(row=>row.id===example.id));assert.equal(inbox.body.counts.all,1);
    const all=await call('/api/admin/hazards');assert.ok(all.body.data.some(row=>row.id===example.id));assert.equal(all.body.total,2);
    const examples=await call('/api/admin/hazards?status=pending');assert.ok(!examples.body.data.some(row=>row.is_demo));
});
test('pending reports expose their local barangay contact and can be verified without calling',async()=>{
    const item=fixture();
    const barangay=db.prepare('SELECT name FROM barangays WHERE id=1').get().name;
    const contactId=Number(db.prepare('INSERT INTO emergency_contacts(jurisdiction,agency_type,facility_name,phone_display,phone_dialable,is_placeholder) VALUES(?,?,?,?,?,0)').run(barangay,'Barangay','Local verification desk','(043) 123 4567','0431234567').lastInsertRowid);
    try{
        assert.equal((await call('/api/admin/hazards/'+item.id,'GET',undefined,false)).status,401);
        for(const route of ['/api/admin/hazards/'+item.id,'/api/admin/reports/'+item.ref]){
            const detail=await call(route);
            assert.equal(detail.body.data.barangay_contact.jurisdiction,barangay);
            assert.equal(detail.body.data.barangay_contact.facility_name,'Local verification desk');
            assert.equal(detail.body.data.barangay_contact.phone_dialable,'0431234567');
        }
        const decision=await call('/api/admin/reports/'+item.ref,'PUT',{decision:'validated',evaluated_level:null,notes:'Confirmed through observations.',version:0,reason:null});
        assert.equal(decision.status,200);
        assert.equal((await call('/api/admin/hazards/'+item.id)).body.data.review_status,'verified');
    }finally{db.prepare('DELETE FROM emergency_contacts WHERE id=?').run(contactId);}
});
test('verification reaches the public map and marking a report fake hides its public details',async()=>{
    const item=fixture();
    const saved=await call('/api/admin/reports/'+item.ref,'PUT',{decision:'validated',evaluated_level:null,notes:'Confirmed with residents.',version:0,reason:null});
    assert.equal(saved.status,200);
    assert.equal((await call('/api/hazards/'+item.id)).body.data.hazard.verification_status,'verified');
    const stale=await call('/api/admin/reports/'+item.ref,'PUT',{decision:'dismissed',evaluated_level:null,notes:'Confirmed false.',version:0,reason:null});assert.equal(stale.status,409);
    assert.equal((await call('/api/admin/reports/'+item.ref,'PUT',{decision:'dismissed',evaluated_level:null,notes:'Residents confirmed this report is false.',version:1,reason:null})).status,200);
    assert.ok(!(await call('/api/hazards')).body.data.some(row=>row.id===item.id));
    assert.equal((await call('/api/hazards/'+item.id)).status,404);
    assert.ok((await call('/api/admin/dashboard?status=fake')).body.data.some(row=>row.id===item.id));
});
test('fake-report removal keeps its photo and full details in Fake reports and prevents permanent deletion',async()=>{
    const name='qa-retained-fake-'+randomUUID()+'.png',file=path.resolve(__dirname,'../public/uploads/user',name);
    fs.mkdirSync(path.dirname(file),{recursive:true});files.push(file);
    fs.copyFileSync(path.resolve(__dirname,'../public/images/ember-icon.png'),file);
    const bytes=fs.readFileSync(file),photo='/uploads/user/'+name,item=fixture({photo});
    const saved=await call('/api/admin/reports/'+item.ref,'PUT',{decision:'dismissed',evaluated_level:null,notes:'Residents confirmed this report is false.',version:0,reason:null});
    assert.equal(saved.status,200);
    assert.equal((await call('/api/hazards/'+item.id)).status,404);
    assert.ok(!(await call('/api/hazards')).body.data.some(row=>row.id===item.id));
    const fake=(await call('/api/admin/dashboard?status=fake')).body.data.find(row=>row.id===item.id);
    assert.equal(fake.photo_url,photo);assert.equal(fake.has_photo,true);assert.ok(fake.description);
    const detail=(await call('/api/admin/hazards/'+item.id)).body.data;
    assert.equal(detail.review_status,'fake');assert.equal(detail.lat,13.75);assert.equal(detail.lng,121.05);
    assert.equal(detail.notes,'Residents confirmed this report is false.');assert.equal(detail.photo_url,photo);
    for(const reason of ['fake_report','no_longer_exists','requested_removal']) {
        const deleted=await call('/api/admin/hazards/'+item.id,'DELETE',{confirm:true,ref_code:item.code,reason});
        assert.equal(deleted.status,409);assert.match(deleted.body.error,/keep their photos and details/);
    }
    assert.deepEqual(fs.readFileSync(file),bytes);
    assert.ok(db.prepare('SELECT 1 FROM reports WHERE ref_number=?').get(item.ref));
    assert.equal(db.prepare('SELECT 1 FROM hazard_deletions WHERE hazard_id=?').get(item.id),undefined);
});

test('reviewed reports leave Needs review, update counts, and remain in their saved status filters',async()=>{
    const pending=fixture();
    const before=(await call('/api/admin/dashboard?status=pending')).body;
    assert.ok(before.data.some(row=>row.id===pending.id));
    for(const [decision,status] of [['validated','verified'],['dismissed','fake']]) {
        const item=fixture();
        const initial=(await call('/api/admin/dashboard?status=pending')).body;
        const saved=await call('/api/admin/reports/'+item.ref,'PUT',{decision,evaluated_level:null,notes:'Confirmed with local evidence.',version:0,reason:null});
        assert.equal(saved.status,200);
        const queue=(await call('/api/admin/dashboard?status=pending')).body;
        assert.ok(!queue.data.some(row=>row.id===item.id));
        assert.ok(queue.data.some(row=>row.id===pending.id),'unrelated pending reports remain');
        assert.equal(queue.counts.pending,initial.counts.pending-1);
        assert.equal(queue.counts[status],initial.counts[status]+1);
        assert.equal(queue.counts.all,initial.counts.all);
        assert.ok((await call('/api/admin/dashboard?status='+status)).body.data.some(row=>row.id===item.id&&row.review_status===status));
        assert.ok((await call('/api/admin/dashboard?status=all')).body.data.some(row=>row.id===item.id));
    }
});

test('photo scores use a strict above-50-percent threshold and reject invalid values',()=>{
    assert.equal(detector.signal(.5).flagged,false);assert.equal(detector.signal(.50001).flagged,true);assert.equal(detector.signal(.49).flagged,false);
    for(const value of [NaN,Infinity,-.1,1.1,'0.8'])assert.throws(()=>detector.signal(value));
    assert.equal(detector.photoFile('/uploads/user/../../favicon.svg'),null);
});
test('scans are cached by photo hash and model revision and do not call Gemini',async()=>{
    const name='qa-local-scan-'+randomUUID()+'.png',file=path.resolve(__dirname,'../public/uploads/user',name);fs.mkdirSync(path.dirname(file),{recursive:true});files.push(file);
    fs.copyFileSync(path.resolve(__dirname,'../public/images/ember-icon.png'),file);
    const item=fixture({photo:'/uploads/user/'+name});let calls=0;
    const infer=async()=>{calls++;return {ai_score:.84};};
    const first=await detector.scan(db,item.id,infer);assert.equal(first.flagged,true);assert.equal(first.cached,false);
    const second=await detector.scan(db,item.id,infer);assert.equal(second.cached,true);assert.equal(calls,1);
    assert.equal((await call('/api/admin/hazards/'+item.id)).body.data.photo_scan.ai_score,.84);
    fs.appendFileSync(file,'changed photo bytes');await detector.scan(db,item.id,infer);assert.equal(calls,2);
    const noPhoto=fixture();assert.equal((await call('/api/admin/hazards/'+noPhoto.id+'/photo-scan','POST',{})).status,400);
});
test('a report deleted during a scan cannot be recreated by the result',async()=>{
    const name='qa-scan-race-'+randomUUID()+'.png',file=path.resolve(__dirname,'../public/uploads/user',name);files.push(file);fs.copyFileSync(path.resolve(__dirname,'../public/images/ember-icon.png'),file);
    const item=fixture({photo:'/uploads/user/'+name});
    await assert.rejects(detector.scan(db,item.id,async()=>{db.prepare('DELETE FROM reports WHERE hazard_id=?').run(item.id);db.prepare('DELETE FROM hazards WHERE id=?').run(item.id);return {ai_score:.7};}),error=>error.code==='PHOTO_CHANGED');
    assert.equal(db.prepare('SELECT 1 FROM photo_authenticity_scans WHERE hazard_id=?').get(item.id),undefined);
});
test('deletion requires confirmation and removes only the chosen report, pin, scan and photo',async()=>{
    const name='qa-delete-'+randomUUID()+'.png',file=path.resolve(__dirname,'../public/uploads/user',name);files.push(file);fs.copyFileSync(path.resolve(__dirname,'../public/images/ember-icon.png'),file);
    const item=fixture({photo:'/uploads/user/'+name}),unrelated=fixture();
    await detector.scan(db,item.id,async()=>({ai_score:.9}));
    db.prepare("INSERT INTO hazard_observations(hazard_id,data_json) VALUES(?,'{}')").run(item.id);
    db.prepare("INSERT INTO preparedness_plans(hazard_id) VALUES(?)").run(item.id);
    const run=db.prepare("INSERT INTO assessment_runs(hazard_id,input_hash,input_json,result_json,model_version,rubric_version) VALUES(?,'test','{}','{}','test','test')").run(item.id);
    db.prepare("INSERT INTO assessment_jobs(hazard_id,state,input_hash,run_id) VALUES(?,'completed','test',?)").run(item.id,run.lastInsertRowid);
    const root='/api/admin/hazards/'+item.id;
    assert.equal((await call(root,'DELETE',{ref_code:item.code,reason:'no_longer_exists'})).status,400);
    assert.equal((await call(root,'DELETE',{confirm:true,ref_code:'different',reason:'no_longer_exists'})).status,409);
    assert.ok(db.prepare('SELECT 1 FROM hazards WHERE id=?').get(item.id));
    const result=await call(root,'DELETE',{confirm:true,ref_code:item.code,reason:'no_longer_exists'});
    assert.equal(result.status,200);assert.equal(result.body.data.photo_deleted,true);assert.equal(fs.existsSync(file),false);
    for(const table of ['hazards','reports','hazard_observations','preparedness_plans','assessment_runs','assessment_jobs','photo_authenticity_scans']){
        const key=table==='hazards'?'id':'hazard_id';assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${key}=?`).get(item.id).n,0,table);
    }
    assert.ok(db.prepare('SELECT 1 FROM hazards WHERE id=?').get(unrelated.id));
    assert.equal(db.prepare('SELECT reviewer FROM hazard_deletions WHERE hazard_id=?').get(item.id).reviewer,'admin');
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
});

test('instant fake-report removal archives submitted and verified reports with their photos and review history',async()=>{
    const name='qa-instant-fake-'+randomUUID()+'.png',file=path.resolve(__dirname,'../public/uploads/user',name);
    files.push(file);fs.copyFileSync(path.resolve(__dirname,'../public/images/ember-icon.png'),file);
    const bytes=fs.readFileSync(file),photo='/uploads/user/'+name;
    for(const verified of [false,true]){
        const item=fixture({photo}),root='/api/admin/hazards/'+item.id;
        if(verified){
            assert.equal((await call('/api/admin/reports/'+item.ref,'PUT',{decision:'validated',evaluated_level:null,notes:'Original verification notes.',version:0,reason:null})).status,200);
            db.prepare("UPDATE report_review_history SET reviewer='another-reviewer' WHERE report_id=(SELECT id FROM reports WHERE ref_number=?)").run(item.ref);
        }
        await detector.scan(db,item.id,async()=>({ai_score:.7}));
        const before=(await call('/api/admin/dashboard')).body.counts,version=verified?1:0;
        assert.equal((await call(root,'DELETE',{confirm:true,ref_code:item.code,reason:'fake_report',version:'0'})).status,400);
        if(verified){
            assert.equal((await call(root,'DELETE',{confirm:true,ref_code:item.code,reason:'fake_report',version:0})).status,409);
            assert.equal((await call(root)).body.data.review_status,'verified');
        }
        const response=await call(root,'DELETE',{confirm:true,ref_code:item.code,reason:'fake_report',version});
        assert.equal(response.status,200);assert.equal(response.body.data.deleted,false);
        assert.equal(response.body.data.removed_from_map,true);assert.equal(response.body.data.photo_deleted,false);
        assert.equal(response.body.data.review_status,'fake');assert.equal(response.body.data.version,version+1);
        assert.deepEqual(fs.readFileSync(file),bytes);
        assert.equal((await call('/api/hazards/'+item.id)).status,404);
        assert.ok(!(await call('/api/hazards')).body.data.some(row=>row.id===item.id));
        assert.ok(!(await call('/api/admin/hazards')).body.data.some(row=>row.id===item.id));
        const fake=(await call('/api/admin/dashboard?status=fake')).body.data.find(row=>row.id===item.id);
        assert.ok(fake);assert.equal(fake.photo_url,photo);assert.equal(fake.has_photo,true);assert.ok(fake.description);
        assert.ok((await call('/api/admin/dashboard?status=all')).body.data.some(row=>row.id===item.id));
        const after=(await call('/api/admin/dashboard')).body.counts;
        assert.equal(after.all,before.all);assert.equal(after.fake,before.fake+1);
        assert.equal(after[verified?'verified':'pending'],before[verified?'verified':'pending']-1);
        const detail=(await call(root)).body.data;
        assert.equal(detail.history.length,version+1);assert.equal(detail.history[0].reviewer,'admin');
        assert.equal(detail.history[0].decision,'dismissed');assert.equal(detail.photo_scan.ai_score,.7);
        if(verified){
            assert.equal(detail.history[1].notes,'Original verification notes.');
            assert.equal(detail.history[1].reviewer,'another-reviewer');
            assert.ok(db.prepare('SELECT 1 FROM review_corrections WHERE report_id=(SELECT id FROM reports WHERE ref_number=?) AND version=2').get(item.ref));
        }
        assert.equal((await call(root,'DELETE',{confirm:true,ref_code:item.code,reason:'fake_report',version:version+1})).status,409);
        assert.equal((await call(root)).body.data.history.length,version+1);
        assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
    }
});

test('overview is authenticated, validates periods and includes real zero-count bins',async()=>{
    assert.equal((await call('/api/admin/overview','GET',undefined,false)).status,401);
    assert.equal((await call('/api/admin/overview?period=yearly')).status,400);
    assert.equal((await call('/api/admin/overview?period[]=daily')).status,400);
    for(const period of ['daily','weekly','monthly']){
        const response=await call('/api/admin/overview?period='+period);
        assert.equal(response.status,200);assert.equal(response.body.data.period,period);
        assert.equal(response.body.data.time_zone,'Asia/Manila');
        assert.equal(response.body.data.total,response.body.data.points.reduce((sum,p)=>sum+p.count,0));
        assert.ok(response.body.data.points.length>0);
    }
});

test('analytics respects Manila midnight, excludes future/example/training reports, and reads real upload records',()=>{
    const {readOverview,reportWindow}=require('./admin-overview');
    const now=new Date('2025-01-01T18:30:00Z'); // Jan 2, 02:30 in Manila.
    const add=(time,options={})=>{const item=fixture(options);db.prepare('UPDATE reports SET created_at=? WHERE hazard_id=?').run(time,item.id);return item;};
    add('2025-01-01 15:59:00');
    const included=add('2025-01-01 16:00:00',{photo:'/uploads/user/overview-ok.jpg'});
    add('2025-01-01 17:00:00');
    add('2025-01-01 19:00:00');
    const training=add('2025-01-01 17:10:00');
    db.prepare('INSERT INTO review_demo_hazards(hazard_id) VALUES(?)').run(training.id);
    const example=fixture({demo:true});
    db.prepare("INSERT INTO reports(ref_number,hazard_id,reported_level,created_at) VALUES(? ,?,'moderate','2025-01-01 17:20:00')").run('EXAMPLE-OVERVIEW',example.id);
    const daily=readOverview(db,'daily',{now,photoAvailable:url=>url.endsWith('overview-ok.jpg')});
    assert.equal(daily.total,3);assert.equal(daily.points.length,90);
    assert.deepEqual(daily.points.slice(-2),[{key:'2025-01-01',count:1},{key:'2025-01-02',count:2}]);
    assert.equal(daily.recent_uploads.length,1);assert.equal(daily.recent_uploads[0].id,included.id);
    assert.equal(readOverview(db,'weekly',{now}).total,3);
    assert.equal(reportWindow('monthly',now).points.length,4);
    assert.deepEqual(readOverview(db,'monthly',{now}).points.at(-1),{key:'2025-01',count:3});
    assert.deepEqual(reportWindow('weekly',new Date('2025-01-01T16:01:00Z')).points.at(-1),{key:'2024-12-28',end_key:'2025-01-02',count:0});
    assert.throws(()=>reportWindow('yearly',now),RangeError);
    assert.equal(readOverview(db,'daily',{now:new Date('2020-01-01T00:00:00Z')}).total,0);
});

test('analytics uses the same 90 Manila dates for daily, seven-day and calendar-month totals',()=>{
    const {readOverview}=require('./admin-overview');
    const now=new Date('2024-03-04T01:00:00Z');
    for(const time of ['2023-12-05T15:59:59Z','2023-12-05T16:00:00Z',
        '2024-01-31T15:59:59Z','2024-01-31T16:00:00Z',
        '2024-02-27T15:59:59Z','2024-02-27T16:00:00Z','2024-02-28T16:00:00Z',
        '2024-02-29T16:00:00Z','2024-03-03T15:59:59Z','2024-03-03T16:00:00Z',
        now.toISOString(),'2024-03-04T01:00:01Z']){
        const item=fixture();db.prepare('UPDATE reports SET created_at=? WHERE hazard_id=?').run(time,item.id);
    }
    const daily=readOverview(db,'daily',{now}),weekly=readOverview(db,'weekly',{now}),monthly=readOverview(db,'monthly',{now});
    assert.equal(daily.points.length,90);
    assert.deepEqual(daily.points[0],{key:'2023-12-06',count:1});
    assert.equal(daily.points.find(p=>p.key==='2024-02-29').count,1);
    assert.deepEqual(daily.points.slice(-2),[{key:'2024-03-03',count:1},{key:'2024-03-04',count:2}]);
    for(let i=1;i<daily.points.length;i++)assert.equal(Date.parse(daily.points[i].key)-Date.parse(daily.points[i-1].key),86400000);
    assert.equal(weekly.points.length,13);assert.equal(weekly.points[0].count,1);
    assert.deepEqual(weekly.points.slice(-2),[{key:'2024-02-21',end_key:'2024-02-27',count:1},{key:'2024-02-28',end_key:'2024-03-04',count:6}]);
    for(let i=0;i<weekly.points.length;i++){
        const point=weekly.points[i];
        assert.equal((Date.parse(point.end_key)-Date.parse(point.key))/86400000,i===weekly.points.length-1?5:6);
        if(i)assert.equal((Date.parse(point.key)-Date.parse(weekly.points[i-1].key))/86400000,7);
    }
    assert.deepEqual(monthly.points,[{key:'2023-12',count:1},{key:'2024-01',count:1},{key:'2024-02',count:4},{key:'2024-03',count:4}]);
    for(const data of [daily,weekly,monthly]){
        assert.equal(data.start,'2023-12-05T16:00:00.000Z');assert.equal(data.total,10);
        assert.equal(data.total,data.points.reduce((sum,p)=>sum+p.count,0));assert.equal(data.end,now.toISOString());
    }
    assert.ok(daily.points.some(p=>p.count===0));assert.ok(weekly.points.some(p=>p.count===0));
});

test('All hazards matches public visibility across pages while Submitted reports retains fake evidence',async()=>{
    for(let n=0;n<26;n++)fixture({demo:n%3===0});
    const fake=fixture(),olderFake=fixture();
    for(const item of [fake,olderFake])assert.equal((await call('/api/admin/reports/'+item.ref,'PUT',{decision:'dismissed',evaluated_level:null,notes:'Confirmed fake in isolated test.',version:0,reason:null})).status,200);
    // An older fake decision still hides a hazard after a newer unreviewed submission.
    db.prepare("INSERT INTO reports(ref_number,hazard_id,reported_level) VALUES(? ,?,'moderate')").run(olderFake.ref+'-LATEST',olderFake.id);
    const training=fixture();db.prepare('INSERT INTO review_demo_hazards(hazard_id) VALUES(?)').run(training.id);
    const publicIds=(await call('/api/hazards')).body.data.map(row=>row.id).sort((a,b)=>a-b);
    const first=await call('/api/admin/hazards');assert.equal(first.status,200);assert.equal(first.body.total,publicIds.length);
    const rows=[...first.body.data];
    for(let page=2;page<=first.body.pages;page++)rows.push(...(await call('/api/admin/hazards?page='+page)).body.data);
    assert.deepEqual(rows.map(row=>row.id).sort((a,b)=>a-b),publicIds);
    assert.ok(!rows.some(row=>[fake.id,olderFake.id,training.id].includes(row.id)));
    assert.equal((await call('/api/admin/hazards?status=fake')).body.total,0);
    for(const source of ['all','community','examples']){
        const filtered=await call('/api/admin/hazards?source='+source+'&q='+fake.code);
        assert.equal(filtered.body.total,0);
    }
    const archive=(await call('/api/admin/dashboard?status=fake')).body.data;
    assert.ok(archive.some(row=>row.id===fake.id));
    assert.equal((await call('/api/admin/hazards/'+fake.id)).body.data.review_status,'fake');
    assert.ok(db.prepare('SELECT 1 FROM report_reviews WHERE decision=? AND report_id=(SELECT id FROM reports WHERE ref_number=?)').get('dismissed',fake.ref));
});

test('prepared saved assessments expose completion without enabling model requests or consuming allowance',async()=>{
    const item=fixture({demo:true});
    const result={assessment:{overall_score:30,assessed_level:'moderate',reasoning_summary:'Prepared fixture.',factors_json:'{}'},plan:null};
    const run=db.prepare("INSERT INTO assessment_runs(hazard_id,input_hash,input_json,result_json,model_version,rubric_version) VALUES(?,'prepared-fixture','{}',?,'prepared-fixture','saved')").run(item.id,JSON.stringify(result));
    db.prepare("INSERT INTO assessment_jobs(hazard_id,state,input_hash,run_id) VALUES(?,'completed','prepared-fixture',?)").run(item.id,run.lastInsertRowid);
    const allowance=db.prepare('SELECT COALESCE(SUM(requests),0) AS n FROM ai_daily_usage').get().n;
    const row=(await call('/api/admin/hazards?source=examples&q='+item.code)).body.data.find(row=>row.id===item.id);
    assert.equal(row.assessment_request.state,'completed');assert.equal(row.assessment_request.can_request,false);
    assert.equal((await call('/api/admin/hazards/'+item.id)).body.data.assessment.reasoning_summary,'Prepared fixture.');
    assert.equal(db.prepare('SELECT COALESCE(SUM(requests),0) AS n FROM ai_daily_usage').get().n,allowance);
});
