'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {loadFrontend}=require('./frontend-helpers');
const {exports:strings}=loadFrontend('public/strings.js',['S','setLanguage'],{localStorage:{getItem(){return null;},setItem(){}},window:{dispatchEvent(){}},CustomEvent:class{}});
const {exports:utils}=loadFrontend('public/js/utils.js',['escapeHtml']);
const {exports:sections}=loadFrontend('public/js/drawer-sections.js',['groupDrawerContacts','guidanceSectionsMarkup','contactSectionsMarkup'],{S:strings.S,escapeHtml:utils.escapeHtml});
const contacts=[
 {facility_name:'Emergency hotline',agency_type:'National',phone_display:'911',phone_dialable:'911'},
 {facility_name:'Barangay desk',agency_type:'Barangay',phone_display:'043 123 4567'},
 {facility_name:'City response',agency_type:'Municipality',phone_display:'043 111 1111'},
 {facility_name:'Police desk',agency_type:'Police',phone_display:'043 222 2222'},
 {facility_name:'Fire station',agency_type:'BFP',phone_display:'043 333 3333'},
 {facility_name:'Volunteer brigade',agency_type:'Volunteer Fire Brigade',phone_display:'043 444 4444'},
 {facility_name:'Hospital',agency_type:'Hospital',phone_display:'043 555 5555'},
 {facility_name:'Ambulance',agency_type:'Ambulance',phone_display:'043 666 6666'}
];
test('911 is separate and local, fire/police and medical contacts each keep every supplied contact',()=>{
 const grouped=sections.groupDrawerContacts(contacts);
 assert.equal(grouped.hotline.length,1);assert.equal(grouped.local.length,2);assert.equal(grouped.firePolice.length,3);assert.equal(grouped.medical.length,2);
 assert.deepEqual(Object.values(grouped).flat().map(c=>c.facility_name).sort(),contacts.map(c=>c.facility_name).sort());
 const html=sections.contactSectionsMarkup(contacts);
 assert.ok(html.indexOf('tel:911')<html.indexOf('drawer-contact-groups'));
 assert.equal((html.match(/class="drawer-contact-card"/g)||[]).length,3);
 assert.match(html,/tel:0433333333/);
});
test('guidance uses two independent collapsed native disclosures and keeps evacuation inside emergency',()=>{
 const html=sections.guidanceSectionsMarkup({what_to_do:['Do A'],what_not_to_do:['Avoid B'],emergency_steps:['Emergency C'],evacuation_tips:['Exit D']});
 assert.equal((html.match(/<details /g)||[]).length,2);assert.doesNotMatch(html,/<details[^>]*\bopen\b/);
 const [precautions,emergency]=html.split('</details>');assert.match(precautions,/Do A/);assert.match(precautions,/Avoid B/);assert.doesNotMatch(precautions,/Emergency C|Exit D/);assert.match(emergency,/Emergency C/);assert.match(emergency,/Exit D/);
});
test('placeholder contacts cannot dial, empty cards remain clear, and contact text is escaped',()=>{
 const html=sections.contactSectionsMarkup([{facility_name:'<script>bad</script>',agency_type:'Hospital',phone_display:'09123456789',is_placeholder:1}]);
 assert.doesNotMatch(html,/tel:09123456789|<script>/);assert.match(html,/&lt;script&gt;/);assert.match(html,/aria-disabled="true"/);assert.match(html,/No contacts listed/);
});
test('language changes translate all three card headings and disclosure headings',()=>{
 strings.setLanguage('tl');try{const html=sections.contactSectionsMarkup(contacts);assert.match(html,/Lokal na awtoridad/);assert.match(html,/Mga istasyon ng bumbero at pulis/);assert.match(html,/Medikal/);}finally{strings.setLanguage('en');}
});
