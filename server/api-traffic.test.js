'use strict';

const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {performance}=require('node:perf_hooks');
const express=require('express');
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'embeready-api-traffic-'));
Object.assign(process.env,{
    DB_PATH:path.join(directory,'traffic.db'),REPORT_UPLOAD_DIR:path.join(directory,'uploads'),
    AI_PROVIDER:'disabled',
    ADMIN_USERNAME:'admin',ADMIN_PASSWORD:'isolated-traffic-password',
    RATE_LIMIT_MAX:'5',RATE_LIMIT_WINDOW_MS:'900000'
});
delete process.env.PUBLIC_ORIGIN;
const db=require('./db'),ai=require('./ai'),assessments=require('./assessment-service');
let server,base,cookie,externalRequests=0,providerCalls=0;
const nativeFetch=global.fetch;
ai.assessReport=async()=>{providerCalls++;throw new Error('Gemini is disabled in API traffic tests.');};
// The test harness rejects non-local HTTP requests.
global.fetch=(input,options)=>{
    const url=typeof input==='string'?input:input.url;
    if(!base||!url.startsWith(base+'/')){externalRequests++;throw new Error('External network requests are disabled.');}
    return nativeFetch(input,options);
};
async function call(route,{method='GET',body,authenticated=false}={}) {
    const start=performance.now();
    const response=await fetch(base+route,{method,headers:{
        ...(body===undefined?{}:{'Content-Type':'application/json'}),
        ...(authenticated?{Cookie:cookie}:{})
    },body:body===undefined?undefined:JSON.stringify(body)});
    assert.match(response.headers.get('content-type'),/application\/json/);
    return {status:response.status,headers:response.headers,body:await response.json(),ms:performance.now()-start};
}
before(async()=>{
    db.prepare("INSERT INTO barangays(id,name,classification,center_lat,center_lng) VALUES(1,'API test barangay','urban',13.75,121.05)").run();
    const hazard=db.prepare("INSERT INTO hazards(ref_code,title,barangay_id,category,risk_level,status,lat,lng,description,is_demo) VALUES('API-SEED','API traffic fixture',1,'faulty_wiring','low','potential',13.75,121.05,'Local test evidence.',0)").run();
    db.prepare("INSERT INTO reports(ref_number,hazard_id,reported_level) VALUES('API-SEED',?,'low')").run(hazard.lastInsertRowid);
    const app=express();app.use(express.json({limit:'1mb'}));
    for(const [route,module]of [['reports','reports'],['hazards','hazards'],['contacts','contacts'],['assessments','assessments'],['admin','admin']])app.use('/api/'+route,require('./routes/'+module));
    app.use((error,req,res,next)=>res.status(error.status||500).json({success:false,error:'Local API test request failed.'}));
    server=await new Promise(resolve=>{const running=app.listen(0,'127.0.0.1',()=>resolve(running));});
    base='http://127.0.0.1:'+server.address().port;
});
after(async()=>{
    await assessments.waitForIdle();
    if(server)await new Promise(resolve=>server.close(resolve));
    db.close();global.fetch=nativeFetch;
    assert.equal(path.dirname(path.resolve(directory)),path.resolve(os.tmpdir()));
    assert.ok(path.basename(directory).startsWith('embeready-api-traffic-'));
    fs.rmSync(directory,{recursive:true,force:true});
    assert.equal(providerCalls,0);assert.equal(externalRequests,0);
});

const publicReads=['/api/hazards','/api/hazards/meta/barangays','/api/contacts','/api/contacts/fire-stations','/api/assessments/status'];
test('public JSON endpoints return valid responses without requesting Gemini',async()=>{
    for(const route of publicReads){const response=await call(route);assert.equal(response.status,200,route);assert.equal(response.body.success,true,route);assert.ok(response.body.data);}
    const missing=await call('/api/hazards/999999');assert.equal(missing.status,404);assert.equal(missing.body.success,false);
    assert.equal(ai.configured(),false);assert.equal(providerCalls,0);
});

test('admin JSON endpoints enforce authentication and return validation errors',async()=>{
    assert.equal((await call('/api/admin/dashboard')).status,401);
    const login=await call('/api/admin/login',{method:'POST',body:{username:'admin',password:'isolated-traffic-password'}});
    assert.equal(login.status,200);cookie=login.headers.get('set-cookie').split(';')[0];
    const dashboard=await call('/api/admin/dashboard?status=pending',{authenticated:true});
    assert.equal(dashboard.status,200);assert.equal(dashboard.body.data.length,1);assert.equal(dashboard.body.counts.pending,1);
    assert.equal((await call('/api/admin/dashboard?status=invalid',{authenticated:true})).status,400);
    assert.equal((await call('/api/admin/overview?period=weekly',{authenticated:true})).status,200);
});

test('100 read requests at concurrency 20 return valid JSON with no failed requests',{timeout:15000},async t=>{
    const times=[],start=performance.now();
    for(let batch=0;batch<5;batch++) {
        const results=await Promise.all(Array.from({length:20},(_,i)=>call(publicReads[(batch*20+i)%publicReads.length])));
        for(const result of results){assert.equal(result.status,200);assert.equal(result.body.success,true);times.push(result.ms);}
    }
    const elapsed=performance.now()-start;times.sort((a,b)=>a-b);
    t.diagnostic(JSON.stringify({requests:times.length,concurrency:20,errors:0,elapsed_ms:Math.round(elapsed),requests_per_second:Math.round(100000/elapsed),p50_ms:Math.round(times[49]),p95_ms:Math.round(times[94]),max_ms:Math.round(times.at(-1)),gemini_requests:providerCalls,external_requests:externalRequests}));
});

test('a submission burst saves five reports and rejects excess requests with JSON 429 responses',async()=>{
    const before=db.prepare('SELECT COUNT(*) AS n FROM reports').get().n;
    const responses=await Promise.all(Array.from({length:7},(_,i)=>call('/api/reports',{method:'POST',body:{
        observation_ignition_sources:'unknown',observation_fuel_combustibles:'unknown',observation_proximity_to_people:'unknown',observation_truck_access:'unknown',title:'Local traffic report '+i,category:'faulty_wiring',reported_level:'low',lat:13.75,lng:121.05,barangay_id:1
    }})));
    const accepted=responses.filter(result=>result.status===201),limited=responses.filter(result=>result.status===429);
    assert.equal(accepted.length,5);assert.equal(limited.length,2);
    for(const result of accepted){assert.equal(result.body.success,true);assert.equal(result.body.ai_status,'not_started');assert.equal(result.body.ai_result,null);}
    for(const result of limited){assert.equal(result.body.success,false);assert.ok(result.body.errors.length);assert.ok(result.headers.get('retry-after'));}
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM reports').get().n,before+5);
    await assessments.waitForIdle();assert.equal(providerCalls,0);assert.equal(externalRequests,0);
});

test('read traffic and submissions do not consume any Gemini request allowance',()=>{
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assessment_attempts').get().n,0);
    assert.equal(db.prepare('SELECT COALESCE(SUM(requests),0) AS n FROM ai_daily_usage').get().n,0);
    assert.equal(providerCalls,0);assert.equal(externalRequests,0);
});
