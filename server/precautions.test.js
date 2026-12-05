'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {authoredPlan,precautionsFor,FIELDS}=require('./precautions');
const ai=require('./ai');
test('every saved hazard and fire has separate authored precautions and emergency evacuation guidance without provider calls',()=>{
 const fixtures=require('./data/demo-assessments.json');
 for(const [ref,fixture] of Object.entries(fixtures)){
  const original=JSON.stringify(fixture.result),hazard={ref_code:ref,category:fixture.content_update?.category,status:ref==='HZ-0015'?'active':'potential'};
  const plan=precautionsFor(hazard,fixture.result.plan);
  assert.equal(plan.source,'authored');
  for(const key of FIELDS)assert.ok(plan[key].length>=2&&plan[key].length<=5,ref+':'+key);
  assert.match(plan.emergency_steps.join(' '),/leaving immediately/);
  assert.match(plan.evacuation_tips.join(' '),/closed door/);
  assert.equal(JSON.stringify(fixture.result),original);
 }
});
test('future schema requires the four lists and preserves validated local plans',()=>{
 const raw={...authoredPlan({category:'lpg_storage'}),source:'gemini'};
 const valid=ai.validatePlan(raw),plan=precautionsFor({category:'other'},valid);
 assert.deepEqual(plan.what_to_do,raw.what_to_do);
 assert.equal(plan.source,'ollama');
 const missing={...raw};delete missing.emergency_steps;assert.throws(()=>ai.validatePlan(missing));
});
test('gas and electrical guidance excludes risky resident intervention and unknown categories remain usable',()=>{
 assert.match(authoredPlan({category:'lpg_storage'}).what_not_to_do.join(' '),/electrical switches/);
 assert.match(authoredPlan({category:'faulty_wiring'}).what_not_to_do.join(' '),/water/);
 assert.equal(precautionsFor({category:null},null).source,'authored');
});

test('active and past fire incidents use response and recovery actions instead of prevention plans',()=>{
 const saved=authoredPlan({category:'dry_grass'}),original=JSON.stringify(saved);
 for(const category of ['dry_grass','informal_settlement','lpg_storage','other'])for(const status of ['active','contained','resolved']){
  const hazard={category,status,...(status!=='active'&&{active_started_at:'2026-12-04T00:00:00Z'})};
  const plan=precautionsFor(hazard,saved);
  assert.equal(plan.source,'authored');assert.equal(plan.what_to_do.length,5);assert.equal(plan.what_not_to_do.length,5);
  assert.match(plan.what_to_do.join(' '),/leave immediately/);
  assert.match(plan.what_to_do.join(' '),/After the fire subsides.*responders to declare the area safe/);
  assert.match(plan.what_to_do.join(' '),/inspected by qualified personnel/);
  assert.match(plan.what_not_to_do.join(' '),/Do not re-enter because flames are no longer visible/);
  assert.match(plan.what_not_to_do.join(' '),/turn utilities back on until qualified personnel confirm/);
  assert.doesNotMatch(plan.what_to_do.join(' '),/removal of dry vegetation|safe cooking arrangements|upright, secure storage/);
 }
 assert.equal(JSON.stringify(saved),original);
});
test('working hydrant dataset concentrates on urban and industrial areas and supports both statuses',()=>{
 const source=fs.readFileSync('public/js/infrastructure.js','utf8');
 const rows=vm.runInNewContext('('+source.match(/export const FIRE_HYDRANTS = (\[[\s\S]*?\n\]);/)[1]+')');
 assert.equal(rows.length,28);
 assert.equal(rows.filter(row=>row.status==='operational').length,24);
 assert.equal(rows.filter(row=>row.status==='nonfunctional').length,4);
 assert.equal(rows.some(row=>['hyd-29','hyd-30'].includes(row.id)),false);
 for(const row of rows){assert.ok(['operational','nonfunctional'].includes(row.status));assert.ok(Number.isFinite(row.lat)&&Number.isFinite(row.lng));}
});
