'use strict';
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const db=require('./db');
const ai=require('./ai');
const {VERSION,FACTORS}=require('./ai/contract');
const FACTOR_CHOICES=require('./report-factor-options.json');
const installSaved=require('./install-saved-assessments');
const security=require('./security-config');
const limits=require('./assessment-limits');
const {assessmentDirectory}=require('./hazard-directory');
const pending=[];
const inFlight=new Set();
let working=0;
const concurrency=1;

// The latest genuine submission owns the saved verification decision.
function isVerifiedForAssessment(id){
 return Boolean(db.prepare(`SELECT 1 FROM hazards h
  JOIN reports r ON r.id=(SELECT MAX(latest.id) FROM reports latest WHERE latest.hazard_id=h.id AND latest.honeypot_triggered=0)
  JOIN report_reviews review ON review.report_id=r.id AND review.decision='validated'
  WHERE h.id=? AND h.is_demo=0 AND h.status<>'active' AND h.active_started_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM review_demo_hazards d WHERE d.hazard_id=h.id)
  AND NOT EXISTS (SELECT 1 FROM reports flagged JOIN report_reviews v ON v.report_id=flagged.id
   WHERE flagged.hazard_id=h.id AND v.decision='dismissed')`).get(id));
}
function requireVerifiedAssessment(id){
 if(!isVerifiedForAssessment(id))throw Object.assign(new Error('Verify this report before requesting an AI assessment.'),{code:'AI_VERIFICATION_REQUIRED'});
}

function buildInput(id) {
 const hazard=db.prepare('SELECT h.*,b.name AS barangay_name,b.evacuation_center_name FROM hazards h JOIN barangays b ON b.id=h.barangay_id WHERE h.id=?').get(id);
 if(!hazard)throw new Error('Unknown hazard');
 let observations={};
 try{observations=JSON.parse(db.prepare('SELECT data_json FROM hazard_observations WHERE hazard_id=?').get(id)?.data_json||'{}');}catch{}
 const source=hazard.is_demo?'mock':'community_report';
 const evidence=[{id:'report.title',source,text:hazard.title}];
 if(hazard.description)evidence.push({id:'report.description',source,text:hazard.description});
 for(const key of Object.keys(FACTORS)){
  const stored=observations.fields?.[key];
  if(stored?.choice==='other'&&typeof stored.text==='string'&&stored.text.trim()){
   evidence.push({id:'site.'+key,source:observations.source||source,observed_at:observations.observed_at||null,
    text:stored.text,reported_choice:'other'});
   continue;
  }
  if(typeof stored!=='string'||!stored.trim())continue;
  const options=FACTOR_CHOICES[key].options;
  const choice=Object.hasOwn(options,stored)?stored:Object.keys(options).find(code=>options[code]===stored);
  evidence.push({id:'site.'+key,source:observations.source||source,observed_at:observations.observed_at||null,
   text:choice?options[choice]:stored,...(choice&&{reported_choice:choice})});
 }
 const history=db.prepare('SELECT * FROM fire_history WHERE (hazard_id=? OR barangay_id=?) AND is_demo=? ORDER BY incident_year DESC,id DESC LIMIT 20').all(id,hazard.barangay_id,hazard.is_demo?1:0);
 for(const item of history)evidence.push({id:'history.'+item.id,source:item.is_demo?'mock':'recorded_history',relationship:item.hazard_id===id?'same_site':'same_barangay',year:item.incident_year,severity:item.severity,text:item.incident_name+'. '+(item.damage_notes||'')});
 const context={title:hazard.title,category:hazard.category,status:hazard.status,
  scenario:hazard.is_demo?'fictional_demo':'community_report',evidence,guidance_context:assessmentDirectory(hazard)};
 // Only actual uploaded files become visual evidence; placeholder URLs are never images.
 let imageHash=null;
 if(hazard.photo_url?.startsWith('/uploads/user/')){
  const root=path.resolve(__dirname,'../public/uploads/user');
  const file=path.resolve(__dirname,'../public','.'+hazard.photo_url);
  if(file.startsWith(root+path.sep)&&fs.existsSync(file)&&fs.statSync(file).size<=5*1024*1024){
   const bytes=fs.readFileSync(file),ext=path.extname(file).toLowerCase(),mime={'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp'}[ext];
   if(mime){context.image={mimeType:mime,data:bytes.toString('base64')};imageHash=crypto.createHash('sha256').update(bytes).digest('hex');context.evidence.push({id:'report.photo',source:'community_photo',text:'The attached image is available for visual assessment. Hidden conditions remain unknown.'});}
  }
 }
 const snapshot={...context,image:undefined,image_hash:imageHash,barangay:hazard.barangay_name,lat:hazard.lat,lng:hazard.lng,rubric:VERSION,model:ai.modelName(),api:ai.transportName()};
 const hash=crypto.createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
 return{hazard,context,barangay:{name:hazard.barangay_name},snapshot,hash};
}
function saveResult(input,result){
 if(!db.prepare('SELECT 1 FROM hazards WHERE id=?').get(input.hazard.id))return;
 // Both assessment and precautions are published as one immutable result.
 db.runTransaction(()=>{
  requireVerifiedAssessment(input.hazard.id);
  const run=db.prepare('INSERT INTO assessment_runs (hazard_id,input_hash,input_json,result_json,model_version,rubric_version) VALUES (?,?,?,?,?,?)').run(input.hazard.id,input.hash,JSON.stringify(input.snapshot),JSON.stringify(result),ai.modelName(),VERSION);
  db.prepare("UPDATE assessment_jobs SET state='completed',run_id=?,error_code=NULL,updated_at=datetime('now') WHERE hazard_id=? AND input_hash=?").run(run.lastInsertRowid,input.hazard.id,input.hash);
 });
}
async function processOne(input){
 try{
  requireVerifiedAssessment(input.hazard.id);
  limits.reserveAttempt(input.hazard.id,{retry:input.retry,manualRetry:input.manualRetry});
  db.prepare("UPDATE assessment_jobs SET state='processing',updated_at=datetime('now') WHERE hazard_id=?").run(input.hazard.id);
  saveResult(input,await ai.assessReport(input.context,input.barangay,{beforeRequest:()=>{
   requireVerifiedAssessment(input.hazard.id);
   limits.reserveProviderRequest();
  },reportRef:input.hazard.ref_code}));
 }
 catch(error){
  const code=error.code||('AI_HTTP_'+(error.status||'ERROR'));
  db.prepare("UPDATE assessment_jobs SET state='unavailable',run_id=NULL,error_code=?,updated_at=datetime('now') WHERE hazard_id=?").run(code,input.hazard.id);
  console.warn('[assessment]',input.hazard.ref_code,code,error.message);
  // Shared authentication, model or quota failures pause the batch to avoid repeated requests.
  if([400,401,403,404,429,500,502,503,504].includes(error.status)||['AI_NOT_CONFIGURED','AI_NETWORK','AI_DAILY_LIMIT'].includes(code)){
   for(const queued of pending.splice(0)){db.prepare("UPDATE assessment_jobs SET state='unavailable',error_code=?,updated_at=datetime('now') WHERE hazard_id=?").run(code,queued.hazard.id);inFlight.delete(queued.hazard.id);}
  }
 }
}
function drain(){
 while(working<concurrency&&pending.length){const input=pending.shift();working++;processOne(input).finally(()=>{working--;inFlight.delete(input.hazard.id);drain();});}
}
function enqueue(id,{admin=false,force=false,priority=true,manualRetry=false}={}){
 if(!admin)return {accepted:false,code:'AI_ADMIN_REQUIRED'};
 id=Number(id);if(inFlight.has(id))return {accepted:false,code:'AI_IN_FLIGHT'};
 if(!isVerifiedForAssessment(id))return {accepted:false,code:'AI_VERIFICATION_REQUIRED'};
 const input=buildInput(id);
 if(installSaved.isPreparedMock(input.hazard.ref_code)){installSaved(db,{activeHazardIds:inFlight});return;}
 const preserved=db.prepare("SELECT r.input_json FROM assessment_jobs j JOIN assessment_runs r ON r.id=j.run_id WHERE j.hazard_id=? AND j.state='completed'").get(id);
 if(preserved&&JSON.parse(preserved.input_json).origin==='legacy_gemini')return;
 if((input.hazard.status==='active'||input.hazard.active_started_at)&&!input.hazard.is_demo)return;
 const existing=db.prepare('SELECT * FROM assessment_jobs WHERE hazard_id=?').get(id);
 if(!force&&existing?.input_hash===input.hash&&existing.state==='completed')return;
 input.retry=Boolean(existing);
 input.manualRetry=manualRetry;
 const reason=limits.blocked(id,{retry:input.retry,manualRetry}) || (pending.length>=security.queueSize?{code:'AI_QUEUE_LIMIT'}:null);
 // Published results survive blocked retries.
 if(reason&&existing?.state==='completed')return {accepted:false,...reason};
 const state=ai.configured()&&!reason?'queued':'unavailable';
 const code=!ai.configured()?'AI_NOT_CONFIGURED':reason?.code||null;
 db.prepare("INSERT INTO assessment_jobs(hazard_id,state,input_hash,error_code) VALUES(?,?,?,?) ON CONFLICT(hazard_id) DO UPDATE SET state=excluded.state,input_hash=excluded.input_hash,run_id=NULL,error_code=excluded.error_code,updated_at=datetime('now')").run(id,state,input.hash,code);
 if(state==='queued'){inFlight.add(id);if(priority)pending.unshift(input);else pending.push(input);queueMicrotask(drain);}
 return {accepted:state==='queued',code};
}
function startAll({retry=false,admin=false}={}){
 installSaved(db,{activeHazardIds:inFlight});
 // Page loading reads saved results. Only explicit retries can invoke Qwen here.
 if(retry&&admin){
  retryFailed({admin:true});
 }
 return status();
}
function failedReports(){
 return db.prepare(`SELECT h.id FROM hazards h JOIN assessment_jobs j ON j.hazard_id=h.id
  WHERE h.is_demo=0 AND h.status<>'active' AND h.active_started_at IS NULL AND j.state='unavailable'
  AND EXISTS (SELECT 1 FROM reports r WHERE r.hazard_id=h.id AND r.honeypot_triggered=0)
  AND NOT EXISTS (SELECT 1 FROM review_demo_hazards d WHERE d.hazard_id=h.id)
  AND NOT EXISTS (SELECT 1 FROM reports flagged JOIN report_reviews v ON v.report_id=flagged.id
   WHERE flagged.hazard_id=h.id AND v.decision='dismissed')
  ORDER BY h.id LIMIT 1000`).all();
}
function retryFailed({admin=false}={}){
 if(!admin)return {accepted:0};
 let accepted=0;
 for(const {id}of failedReports()){
  if(!isVerifiedForAssessment(id))continue;
  if(pending.length>=security.queueSize)break;
  if(limits.blocked(id,{retry:true}))continue;
  if(enqueue(id,{admin:true,force:true,priority:false})?.accepted)accepted++;
 }
 return {accepted};
}
function individualStatus(id,{admin=false}={}){
 if(!admin)return {eligible:false,can_request:false,code:'AI_ADMIN_REQUIRED',retry_after_seconds:0};
 const hazard=db.prepare(`SELECT h.status,h.active_started_at,h.is_demo,j.state FROM hazards h
  LEFT JOIN assessment_jobs j ON j.hazard_id=h.id WHERE h.id=?`).get(id);
 const result={eligible:false,can_request:false,state:hazard?.state||'not_started',code:'AI_NOT_ELIGIBLE',retry_after_seconds:0};
 if(!hazard)return {...result,code:'AI_NOT_FOUND'};
 if(hazard.is_demo||hazard.status==='active'||hazard.active_started_at)return result;
 if(hazard.state==='completed')return {...result,code:'AI_ALREADY_ASSESSED'};
 const report=db.prepare(`SELECT r.id FROM reports r WHERE r.hazard_id=? AND r.honeypot_triggered=0
  AND NOT EXISTS (SELECT 1 FROM review_demo_hazards d WHERE d.hazard_id=r.hazard_id)
  AND NOT EXISTS (SELECT 1 FROM reports flagged JOIN report_reviews v ON v.report_id=flagged.id
   WHERE flagged.hazard_id=r.hazard_id AND v.decision='dismissed') LIMIT 1`).get(id);
 if(!report)return result;
 if(!isVerifiedForAssessment(id))return {...result,code:'AI_VERIFICATION_REQUIRED'};
 result.eligible=true;
 if(inFlight.has(Number(id))||['queued','processing'].includes(hazard.state))return {...result,code:'AI_IN_FLIGHT'};
 if(!ai.configured())return {...result,code:'AI_NOT_CONFIGURED'};
 const reason=limits.blocked(id,{retry:true,manualRetry:true})||(pending.length>=security.queueSize?{code:'AI_QUEUE_LIMIT'}:null);
 return {...result,can_request:!reason,code:reason?.code||null,retry_after_seconds:reason?.retryAfter||0};
}
function requestIndividual(id,{admin=false}={}){
 const allowed=individualStatus(id,{admin});
 if(!allowed.can_request)return {...allowed,accepted:false};
 const queued=enqueue(id,{admin:true,manualRetry:true});
 const current=individualStatus(id,{admin:true});
 return {...current,accepted:Boolean(queued?.accepted),code:queued?.accepted?null:queued?.code||current.code};
}
function status(){
 const totals={queued:0,processing:0,completed:0,unavailable:0,total:0};
 const rows=db.prepare("SELECT j.state,COUNT(*) AS n FROM assessment_jobs j JOIN hazards h ON h.id=j.hazard_id WHERE h.status<>'active' AND h.active_started_at IS NULL GROUP BY j.state").all();
 for(const row of rows){totals[row.state]=row.n;totals.total+=row.n;}
 const errors=db.prepare("SELECT DISTINCT j.error_code FROM assessment_jobs j JOIN hazards h ON h.id=j.hazard_id WHERE h.status<>'active' AND h.active_started_at IS NULL AND j.state='unavailable'").all().map(x=>x.error_code);
 return{...totals,errors,configured:ai.configured(),
  retryable:0,retry_after_seconds:0};
}
// Historical runs remain intact; their visible factors use the current rubric.
function projectFactors(factors){
 if(!Object.keys(FACTORS).some(key=>factors?.[key]))return {};
 return Object.fromEntries(Object.entries(FACTORS).map(([key,{max}])=>{
  const factor=factors[key];
  const score=Number.isFinite(factor?.score)&&Number.isFinite(factor.max_score)&&factor.max_score>0
   ?Math.round(Math.max(0,Math.min(1,factor.score/factor.max_score))*max):null;
  return [key,{...factor,score,max_score:max}];
 }));
}
function detail(id){
 const row=db.prepare('SELECT h.status,h.active_started_at,j.state,j.error_code,r.id AS run_id,r.result_json,r.created_at FROM hazards h LEFT JOIN assessment_jobs j ON j.hazard_id=h.id LEFT JOIN assessment_runs r ON r.id=j.run_id WHERE h.id=?').get(id);
 if(row&&(row.status==='active'||row.active_started_at))return{assessment:null,plan:null,ai_status:'not_requested',ai_error:null};
 if(!row||row.state!=='completed'||!row.result_json)return{assessment:null,plan:null,ai_status:row?.state||'not_started',ai_error:row?.error_code||null};
 const result=JSON.parse(row.result_json),assessment={...result.assessment,id:row.run_id,created_at:row.created_at};
 assessment.factors=JSON.parse(assessment.factors_json);
 assessment.display_factors=projectFactors(assessment.factors);
 const plan=result.plan?{...result.plan}:null;if(plan)for(const key of ['before_steps','during_steps','after_steps','evacuation_tips','prohibited_actions'])if(plan[key+'_json'])plan[key]=JSON.parse(plan[key+'_json']);
 return{assessment,plan,ai_status:'completed',ai_error:null};
}
const waitForIdle=async()=>{while(working||pending.length)await new Promise(resolve=>setTimeout(resolve,10));};
module.exports={buildInput,enqueue,startAll,retryFailed,individualStatus,requestIndividual,status,detail,waitForIdle};
