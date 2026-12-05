'use strict';
// Prototype prioritisation index, not a calibrated probability or BFP rating.
const VERSION='evidence-v4';
const FACTORS=Object.freeze({
 ignition_sources:{max:20,label:'Ignition sources',evidence:'Observed or reported sparks, embers, heat, open flames, electrical damage or gas leaks.'},
 fuel_combustibles:{max:15,label:'Combustibles',evidence:'Materials that can burn, including dry vegetation. Active burning is not required for this factor.'},
 proximity_to_people:{max:15,label:'People exposed (estimate)',evidence:'Use reported estimates of people near the hazard. No people seen is limited to the observation and does not prove the area is unoccupied.'},
 truck_access:{max:10,label:'Responder access',evidence:'Reported or visible road width, slope and obstructions. Road appearance does not guarantee that emergency vehicles can pass.'}
});
const PLAN_FIELDS=['what_to_do','what_not_to_do','emergency_steps','evacuation_tips'];
const MAX_SCORE=Object.values(FACTORS).reduce((total,{max})=>total+max,0);
const MODERATE_SCORE=Math.ceil(MAX_SCORE*0.4);
const HIGH_SCORE=Math.ceil(MAX_SCORE*0.65);
const levelFor=n=>n<MODERATE_SCORE?'low':n<HIGH_SCORE?'moderate':'heavy';
const factorSchema=max=>({type:'object',properties:{score:{type:['integer','null'],minimum:0,maximum:max},max_score:{type:'integer',enum:[max]},reason:{type:'string'},evidence_refs:{type:'array',items:{type:'string'}}},required:['score','max_score','reason','evidence_refs']});
const RESPONSE_SCHEMA={type:'object',properties:{assessment:{type:'object',properties:{overall_score:{type:['integer','null'],minimum:0,maximum:MAX_SCORE},assessed_level:{type:['string','null']},confidence_level:{type:'string',enum:['low','medium','high']},reasoning_summary:{type:'string'},action_priority:{type:'string',enum:['immediate','prompt','routine']},missing_information:{type:'array',items:{type:'string'}},factors_json:{type:'object',properties:Object.fromEntries(Object.entries(FACTORS).map(([k,f])=>[k,factorSchema(f.max)])),required:Object.keys(FACTORS)}},required:['overall_score','assessed_level','confidence_level','reasoning_summary','action_priority','missing_information','factors_json']},plan:{type:'object',properties:{...Object.fromEntries(PLAN_FIELDS.map(k=>[k,{type:'array',items:{type:'string'},minItems:2,maxItems:5}])),local_context_notes:{type:'string'}},required:[...PLAN_FIELDS,'local_context_notes']}},required:['assessment','plan']};
// Factor judgments precede their arithmetic summary in the response schema.
const {factors_json:factorProperties,...summaryProperties}=RESPONSE_SCHEMA.properties.assessment.properties;
RESPONSE_SCHEMA.properties.assessment.properties={factors_json:factorProperties,...summaryProperties};
module.exports={VERSION,FACTORS,MAX_SCORE,MODERATE_SCORE,HIGH_SCORE,PLAN_FIELDS,RESPONSE_SCHEMA,levelFor};
