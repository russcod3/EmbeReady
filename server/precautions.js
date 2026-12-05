'use strict';
// Authored precautions for existing reports; no provider calls or inferred site facts.
const VERSION='precautions-v1';
const FIELDS=['what_to_do','what_not_to_do','emergency_steps','evacuation_tips'];
const profiles={
 faulty_wiring:{do:['Keep people clear of damaged, exposed or sparking wiring.','Ask the owner to arrange inspection and repair by a qualified electrician.','Keep combustible storage clear of electrical equipment where this can be done without approaching the defect.'],dont:['Do not touch exposed wires or attempt electrical repairs yourself.','Do not use water on electrical equipment that may be energised.','Do not reuse affected circuits until a qualified electrician declares them safe.']},
 overloaded_outlets:{do:['Stop using an outlet or appliance showing heat, burning smells or repeated breaker trips; keep clear if there is smoke or sparking.','Arrange a qualified electrician to assess circuit loading and repair defects.','Use correctly rated equipment and keep cords out of escape routes.'],dont:['Do not daisy-chain power strips or overload outlets.','Do not bypass breakers or replace them with a higher rating to stop trips.','Do not touch hot, damaged or sparking plugs or sockets.']},
 lpg_storage:{do:['If you smell gas, leave the area and contact the supplier or responders from a safe place outside.','Have the supplier or a qualified technician inspect cylinders, regulators and connections.','For intact cylinders, arrange upright, secure storage in a suitable ventilated area away from ignition sources.'],dont:['Do not operate electrical switches, phones or appliances in an area with a suspected gas leak.','Do not smoke, use flames or test for leaks with a flame.','Do not move, repair or handle a leaking or fire-exposed cylinder.']},
 dry_grass:{do:['Ask the landowner to arrange safe removal of dry vegetation and accumulated waste when no fire is present.','Keep escape routes and responder access clear.','Report smoke or spreading fire from a safe location.'],dont:['Do not burn vegetation or waste to clear the area.','Do not discard cigarettes or hot ash into grass.','Do not enter burning vegetation or try to stop a spreading fire yourself.']},
 illegal_burning:{do:['Report unsafe burning to the barangay or fire responders from a safe location.','Use approved waste collection and disposal arrangements.','Keep people clear of smoke and provide responders with the location and visible conditions.'],dont:['Do not start or add fuel to an open burn.','Do not burn plastics, pressurised containers or flammable liquids.','Do not approach a spreading fire or enter smoke to retrieve belongings.']},
 blocked_exit:{do:['Ask the responsible owner to remove stored goods or obstructions from escape routes when safe.','Identify an alternative clear exit and an outside meeting point.','Arrange assistance for occupants who may need help leaving.'],dont:['Do not lock, chain or obstruct an occupied building’s required exits.','Do not store goods in stairways or access routes.','Do not enter smoke or force your way toward a fire to reach a blocked exit.']},
 informal_settlement:{do:['Agree clear pedestrian escape routes and keep access available for responders.','Arrange qualified inspection of electrical installations and safe cooking arrangements.','Plan how children, older adults and people with disabilities will receive assistance without delaying escape.'],dont:['Do not obstruct shared paths with storage or parked vehicles.','Do not leave cooking or open flames unattended.','Do not enter neighbouring burning structures or go back for belongings.']},
 flammable_storage:{do:['Ask the responsible operator to arrange appropriate labelled storage and separation from ignition sources.','Have trained personnel assess damaged containers, leaks and incompatible materials.','Keep exits and emergency access clear without handling suspect containers.'],dont:['Do not smoke or use flames near flammable storage.','Do not open, decant or move leaking, unknown or fire-exposed containers.','Do not enter a spill or smoke area to clean it up yourself.']},
 other:{do:['Keep a safe distance from the reported condition and report only what you can observe safely.','Ask the responsible owner and an appropriate qualified professional to inspect the concern.','Keep exits clear and agree an outside meeting point.'],dont:['Do not approach, touch or test an unknown hazard.','Do not attempt electrical, gas or chemical repairs yourself.','Do not block escape routes or responder access.']}
};
// https://www.redcross.org/get-help/how-to-prepare-for-emergencies/types-of-emergencies/fire/home-fire-recovery.html
// https://www.redcross.org/get-help/how-to-prepare-for-emergencies/types-of-emergencies/fire/checking-home-after-fire.html
const fireIncidentProfile={
 do:[
  'If fire or smoke threatens you, alert others and leave immediately by a clear route away from the fire and smoke.',
  'From a safe place outside, call fire responders and give the exact location and any people who may be trapped.',
  'Stay at a safe meeting point, account for others, and tell responders who is missing and their last known location.',
  'After the fire subsides, wait for responders to declare the area safe and follow their instructions before returning.',
  'Before using fire-damaged electrical or gas equipment again, have it inspected by qualified personnel.'
 ],
 dont:[
  'Do not enter smoke or flames, delay escape for belongings, or go back to search for people.',
  'Do not attempt to fight a spreading fire or approach fire-exposed fuel containers or damaged power lines.',
  'Do not block escape routes or access for emergency vehicles.',
  'Do not re-enter because flames are no longer visible; hidden heat, toxic fumes and structural damage may remain.',
  'Do not use fire-damaged electrical appliances or turn utilities back on until qualified personnel confirm they are safe.'
 ]
};
function authoredPlan(hazard){
 const isFireIncident=hazard.status==='active'||Boolean(hazard.active_started_at);
 const p=isFireIncident?fireIncidentProfile:profiles[hazard.category]||profiles.other;
 return {format_version:VERSION,source:'authored',what_to_do:[...p.do],what_not_to_do:[...p.dont],
 emergency_steps:[
  'If fire or smoke threatens you, alert others while leaving immediately by a clear route; do not delay escape to collect belongings.',
  'From a safe place outside, call fire responders and give the exact location, visible hazards and any people who may be trapped.',
  'Stay clear of flames, smoke, electrical equipment and fuel containers; leave firefighting to responders.',
  'At the outside meeting point, account for people and tell responders who is missing and their last known location; do not go back to search.',
  'Stay out until responders authorise return. Have damaged electrical or gas equipment inspected by qualified personnel before reuse.'
 ],evacuation_tips:[
  'Use the nearest clear exit away from fire and smoke; use a different planned exit if the first route is unsafe.',
  'Use stairs instead of lifts. Close doors behind you if you can do so without delaying escape.',
  'Assist people who need help only when it is safe; tell responders immediately if someone cannot get out.',
  'If you cannot escape, shelter behind a closed door and call responders with your exact location. Do not enter smoke to find another route.',
  'Meet outside away from the building, smoke, traffic and responder access. Use an evacuation centre only when local authorities direct you to a safe, available site.'
 ],local_context_notes:'General precautions tailored to the reported category; they do not confirm site conditions, safe routes or evacuation-centre availability. If fire is active, follow emergency instructions now; prevention work must wait until the area is declared safe.'};
}
function precautionsFor(hazard,plan){
 if(hazard.status==='active'||hazard.active_started_at)return authoredPlan(hazard);
 const read=key=>{try{return plan?.[key]||JSON.parse(plan?.[key+'_json']||'null');}catch{return null;}};
 if(FIELDS.every(key=>Array.isArray(read(key))&&read(key).length>=2))return {...plan,...Object.fromEntries(FIELDS.map(key=>[key,read(key)])),format_version:VERSION,source:plan.source||'historical'};
 // Legacy plans remain archived; the authored revision supplies the display copy.
 return {...plan,...authoredPlan(hazard)};
}
module.exports={VERSION,FIELDS,authoredPlan,precautionsFor};
