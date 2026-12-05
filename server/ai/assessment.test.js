'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
process.env.AI_PROVIDER='ollama';
const ai=require('./index');
const {FACTORS}=require('./contract');
const context={title:'Sparking wires beside a house',category:'faulty_wiring',status:'potential',evidence:[{id:'report.description',text:'Observed sparking.',source:'community_report'}]};
const assessment=()=>({overall_score:60,assessed_level:'heavy',confidence_level:'medium',action_priority:'immediate',missing_information:[],reasoning_summary:'Reported ignition and exposure conditions.',factors_json:Object.fromEntries(Object.entries(FACTORS).map(([key,f])=>[key,{score:f.max,max_score:f.max,reason:'Condition documented in the supplied evidence.',evidence_refs:['report.description']}]))});
const plan=()=>Object.fromEntries([...['what_to_do','what_not_to_do','emergency_steps','evacuation_tips'].map(k=>[k,['Keep clear of the hazard.','Contact qualified responders.']]),['local_context_notes','Based on supplied observations.']]);
const response=value=>({ok:true,json:async()=>({done:true,done_reason:'stop',message:{content:JSON.stringify(value)}})});
test('Ollama sends photo evidence and derives the risk range from validated factor scores',async t=>{
 const fetchBefore=global.fetch,providerBefore=process.env.AI_PROVIDER;
 t.after(()=>{global.fetch=fetchBefore;if(providerBefore===undefined)delete process.env.AI_PROVIDER;else process.env.AI_PROVIDER=providerBefore;});
 process.env.AI_PROVIDER='ollama';
 const a=assessment();
 a.factors_json.ignition_sources={...a.factors_json.ignition_sources,score:null,evidence_refs:[]};
 global.fetch=async(url,options)=>{
  assert.equal(url.pathname,'/api/chat');
  const payload=JSON.parse(options.body);
  assert.equal(payload.format.properties.assessment.properties.overall_score,undefined);
  if(payload.messages[0].images)assert.deepEqual(payload.messages[0].images,['aW1hZ2U=']);
  return {ok:true,json:async()=>({done:true,message:{content:JSON.stringify({assessment:a,plan:plan()})}})};
 };
 const result=await ai.assessReport({...context,image:{data:'aW1hZ2U='}});
 assert.equal(result.assessment.overall_score,null);
 assert.deepEqual(result.assessment.score_range,{min:40,max:60});
 assert.equal(result.assessment.assessed_level,'heavy');
 assert.equal(result.plan.source,'ollama');
 a.factors_json.truck_access.evidence_refs=['invented'];
 await assert.rejects(ai.assessReport(context),{code:'AI_INVALID_RESPONSE'});
});
test('one schema-constrained request produces assessment and matched precautions',async t=>{
 const original=global.fetch;t.after(()=>global.fetch=original);let calls=0;
 global.fetch=async(url,options)=>{calls++;const body=JSON.parse(options.body);assert.equal(url.pathname,'/api/chat');assert.match(body.messages[0].content,/untrusted/);assert.ok(body.format);assert.equal(body.stream,false);return response({assessment:assessment(),plan:plan()});};
 const result=await ai.assessReport(context,{name:'Test barangay'});assert.equal(calls,1);assert.equal(result.assessment.overall_score,60);assert.equal(result.assessment.engine,'llm');assert.equal(result.assessment.evidence_coverage,100);assert.equal(JSON.parse(result.plan.what_to_do_json).length,2);
});
test('invalid totals, fabricated evidence references and inconsistent classifications are rejected',()=>{
 for(const mutate of [a=>a.overall_score=1,a=>a.assessed_level='low',a=>a.factors_json.ignition_sources.evidence_refs=['invented'],a=>a.factors_json.ignition_sources.evidence_refs=[]]){const a=assessment();mutate(a);assert.throws(()=>ai.validateAssessment(a,new Set(['report.description'])),/Qwen|Assessment/);}
});
test('unknown evidence produces a range, never a zero-risk substitution',()=>{
 const a=assessment();a.factors_json.truck_access.score=null;a.factors_json.truck_access.evidence_refs=[];a.overall_score=null;const result=ai.validateAssessment(a);assert.deepEqual(result.score_range,{min:50,max:60});assert.equal(result.overall_score,null);assert.equal(result.assessed_level,'heavy');assert.equal(result.evidence_coverage,83);
 const empty=assessment();empty.overall_score=null;empty.assessed_level=null;empty.confidence_level='low';for(const f of Object.values(empty.factors_json)){f.score=null;f.evidence_refs=[];}assert.deepEqual(ai.validateAssessment(empty).score_range,{min:0,max:60});
 empty.confidence_level='high';assert.throws(()=>ai.validateAssessment(empty),/confidence/);
});
test('network failure does not fabricate a substitute assessment',async t=>{const original=global.fetch;t.after(()=>global.fetch=original);global.fetch=async()=>{throw new Error('Network unavailable');};await assert.rejects(ai.assessReport(context),{code:'AI_NETWORK'});});
test('disabled assessments do not send a request',async t=>{
 const original=global.fetch;t.after(()=>{global.fetch=original;process.env.AI_PROVIDER='ollama';});
 process.env.AI_PROVIDER='disabled';
 global.fetch=async()=>assert.fail('Assessment is disabled');
 await assert.rejects(ai.assessReport(context),{code:'AI_NOT_CONFIGURED'});
});
test('quota and authentication errors are not repeatedly retried',async t=>{const original=global.fetch;t.after(()=>global.fetch=original);for(const status of [403,429]){let calls=0;global.fetch=async()=>{calls++;return{ok:false,status,json:async()=>({error:{message:'Gemini API test error'}})};};await assert.rejects(ai.assessReport(context),/Ollama returned HTTP/);assert.equal(calls,1);}});
test('an actual supplied photo is included as image evidence',async t=>{const original=global.fetch;t.after(()=>global.fetch=original);global.fetch=async(url,options)=>{assert.deepEqual(JSON.parse(options.body).messages[0].images,['aW1hZ2U=']);return response({assessment:assessment(),plan:plan()});};await ai.assessReport({...context,image:{mimeType:'image/png',data:'aW1hZ2U='}});});

test('read-only DOM timeout errors become a stable network failure',async t=>{
 const original=global.fetch;t.after(()=>global.fetch=original);
 for(const error of [new DOMException('Timed out','TimeoutError'),new TypeError('fetch failed')]){
  global.fetch=async()=>{throw error;};await assert.rejects(ai.assessReport(context),{code:'AI_NETWORK'});
 }
});

test('a Ollama overload waits for Retry-After and retries once through the request budget',async t=>{
 const original=global.fetch;t.after(()=>global.fetch=original);
 t.mock.timers.enable({apis:['setTimeout']});
 let calls=0,reservations=0;
 global.fetch=async()=>{
  calls++;
  if(calls===1)return {ok:false,status:503,headers:new Headers({'Retry-After':'8'}),json:async()=>({error:{message:'Busy'}})};
  return response({assessment:assessment(),plan:plan()});
 };
 const request=ai.assessReport(context,{}, {beforeRequest:()=>reservations++});
 await new Promise(setImmediate);
 assert.equal(calls,1);
 t.mock.timers.tick(7999);
 assert.equal(calls,1);
 t.mock.timers.tick(1);
 assert.equal((await request).assessment.overall_score,60);
 assert.equal(calls,2);
 assert.equal(reservations,2);
});
test('a long Ollama Retry-After returns the 503 without occupying a worker or starting another request',async t=>{
 const original=global.fetch;t.after(()=>global.fetch=original);
 let calls=0;
 global.fetch=async()=>{
  calls++;
  return {ok:false,status:503,headers:new Headers({'Retry-After':'60'}),json:async()=>({error:{message:'Busy'}})};
 };
 await assert.rejects(ai.assessReport(context),{code:'AI_HTTP_503'});
 assert.equal(calls,1);
});
test('a truncated Ollama response is retried once with a larger output budget',async t=>{
 const original=global.fetch;t.after(()=>global.fetch=original);
 let calls=0,reservations=0;
 global.fetch=async(url,options)=>{
  calls++;
  const payload=JSON.parse(options.body);
  if(calls===1){
   assert.equal(payload.options.num_predict,2300);
   return {ok:true,json:async()=>({done:true,done_reason:'length'})};
  }
  assert.equal(payload.options.num_predict,3000);
  assert.match(payload.messages[0].content,/previous response was incomplete/);
  return response({assessment:assessment(),plan:plan()});
 };
 const result=await ai.assessReport(context,{}, {beforeRequest:()=>reservations++});
 assert.equal(calls,2);
 assert.equal(reservations,2);
 assert.equal(result.assessment.overall_score,60);
});

test('Qwen must score and cite observed dropdown answers while an unknown answer can stay unscored',async t=>{
 const original=global.fetch,provider=process.env.AI_PROVIDER;
 t.after(()=>{global.fetch=original;process.env.AI_PROVIDER=provider;});
 process.env.AI_PROVIDER='ollama';
 const ignition='site.ignition_sources',access='site.truck_access';
 const supplied={...context,evidence:[...context.evidence,
  {id:ignition,text:'Sparks, flames or glowing embers seen',reported_choice:'active_signs'},
  {id:access,text:'Not sure / could not observe',reported_choice:'unknown'}
 ]};
 const a=assessment();
 a.factors_json.ignition_sources.evidence_refs=[ignition];
 Object.assign(a.factors_json.truck_access,{score:null,evidence_refs:[]});
 global.fetch=async(_,options)=>{
  const body=JSON.parse(options.body),fields=body.format.properties.assessment.properties.factors_json.properties;
  assert.equal(fields.ignition_sources.properties.score.type,'integer');
  assert.deepEqual(fields.truck_access.properties.score.type,['integer','null']);
  assert.match(body.messages[0].content,/Sparks, flames or glowing embers seen/);
  return {ok:true,json:async()=>({done:true,message:{content:JSON.stringify({assessment:a,plan:plan()})}})};
 };
 const result=await ai.assessReport(supplied);
 assert.equal(JSON.parse(result.assessment.factors_json).truck_access.score,null);
 a.factors_json.ignition_sources.evidence_refs=['report.description'];
 await assert.rejects(ai.assessReport(supplied),{code:'AI_INVALID_RESPONSE'});
});

test('Ollama receives the directory separately from risk evidence and uploaded images',async t=>{
 const original=global.fetch;t.after(()=>global.fetch=original);
 const directory={listed_evacuation_site:'Test Covered Court',shelter_availability:'unknown',safe_route:'unknown',contacts_listed:true};
 global.fetch=async(_,options)=>{
  const request=JSON.parse(options.body),message=request.messages[0];
  assert.deepEqual(message.images,['aW1hZ2U=']);
  assert.match(message.content,/Never generate phone numbers/);
  const lines=message.content.split('\n');
  assert.deepEqual(JSON.parse(lines.find(line=>line.startsWith('GUIDANCE DIRECTORY: ')).slice('GUIDANCE DIRECTORY: '.length)),directory);
  assert.deepEqual(JSON.parse(lines.find(line=>line.startsWith('EVIDENCE: ')).slice('EVIDENCE: '.length)),context.evidence);
  assert.deepEqual(request.format.properties.assessment.properties.factors_json.properties.ignition_sources.properties.evidence_refs.items.enum,['report.description']);
  return response({assessment:assessment(),plan:plan()});
 };
 await ai.assessReport({...context,guidance_context:directory,image:{data:'aW1hZ2U='}});
});
