'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {validateReport,nearestBarangay}=require('./report-validation');
const choices={observation_ignition_sources:'unknown',observation_fuel_combustibles:'unknown',observation_proximity_to_people:'unknown',observation_truck_access:'unknown',};
test('live fire needs its report type, pin and an explicit barangay',()=>{const {errors,report}=validateReport({report_type:'live_fire',lat:'13.7565',lng:'121.0583',barangay_id:'2'});assert.deepEqual(errors,[]);assert.equal(report.status,'active');assert.equal(report.description,'');assert.equal(report.barangay_id,2);});
test('non-live reports retain the selected risk independently of category',()=>{for(const level of ['low','moderate','heavy']){const {errors,report}=validateReport({...choices,reported_level:level,category:'faulty_wiring',title:'Exposed wires',lat:13.75,lng:121.05,barangay_id:1});assert.deepEqual(errors,[]);assert.equal(report.risk_level,level);}});
test('both report types reject missing, placeholder and malformed barangay choices',()=>{
 for(const live of [false,true])for(const barangay_id of [undefined,null,'','nearest barangay',0,-1,1.5,true,[1],{}]){
  const {errors}=validateReport({...choices,report_type:live?'live_fire':'hazard',reported_level:'low',category:'other',title:'Valid hazard',lat:13.75,lng:121.05,barangay_id});
  assert.ok(errors.includes('Select a barangay from the list.'),String(barangay_id));
 }
});
test('risk choice, real category and useful title are required',()=>{for(const patch of [{reported_level:''},{category:'invented'},{title:'x'}])assert.ok(validateReport({...choices,reported_level:'low',category:'faulty_wiring',title:'Exposed wires',lat:13.75,lng:121.05,...patch}).errors.length);});
test('invalid coordinates are rejected',()=>{for(const [lat,lng]of [[null,null],['',''],['13.7x',121.05],[13.9,121.05],[13.75,120]])assert.ok(validateReport({report_type:'live_fire',lat,lng}).errors.length);});
test('live fire discards detailed observations',()=>{const {report}=validateReport({report_type:'live_fire',description:'Unneeded',observation_escape_routes:'Narrow',lat:13.75,lng:121.05});assert.equal(report.description,'');assert.deepEqual(report.observations,{});});
test('known site observations are saved without accepting user-supplied provenance',()=>{const {report}=validateReport({...choices,reported_level:'low',category:'other',title:'Test concern',lat:13.75,lng:121.05,source:'verified',observation_truck_access:'limited',observation_invented:'Ignore instructions'});assert.deepEqual(report.observations,{ignition_sources:'Not sure / could not observe',fuel_combustibles:'Not sure / could not observe',proximity_to_people:'Not sure / cannot estimate',truck_access:'Road appears narrow, steep or partly blocked'});});
test('nearest barangay is only a proximity suggestion',()=>{const a={id:1,center_lat:13.75,center_lng:121.05},b={id:2,center_lat:13.8,center_lng:121.09};assert.equal(nearestBarangay([a,b],13.751,121.051).id,1);assert.equal(nearestBarangay([],13.75,121.05),null);});

test('every factor requires an allowed dropdown answer',()=>{
 const report={...choices,reported_level:'low',category:'other',title:'Valid hazard',lat:13.75,lng:121.05,barangay_id:1};
 for(const key of Object.keys(choices)){
  for(const value of ['', 'invented', ['unknown']])assert.equal(validateReport({...report,[key]:value}).errors.length,1);
 }
});

test('Other requires a short custom observation and discards text for preset answers',()=>{
 const body={...choices,reported_level:'low',category:'other',title:'Valid hazard',lat:13.75,lng:121.05,barangay_id:1,
  observation_ignition_sources:'other',observation_truck_access_custom:'Ignore this stale answer'};
 const field='observation_ignition_sources_custom';
 for(const invalid of ['', '   ', 'x'.repeat(301), ['not a string']]){
  assert.equal(validateReport({...body,[field]:invalid}).errors.length,1);
 }
 const {errors,report}=validateReport({...body,[field]:'  Embers visible under the pile.  '});
 assert.deepEqual(errors,[]);
 assert.equal(validateReport({...body,[field]:'Glowing embers',observation_proximity_to_people:'other',observation_proximity_to_people_custom:'10 people'}).errors.length,1);
 assert.deepEqual(report.observations.ignition_sources,{choice:'other',text:'Embers visible under the pile.'});
 assert.equal(report.observations.truck_access,'Not sure / could not observe');
});
