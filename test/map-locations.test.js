'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const places=require('../public/data/map-locations.json');
const stations=require('../server/data/fire-stations.json');
const {loadFrontend}=require('./frontend-helpers');
const {exports:infra}=loadFrontend('public/js/infrastructure.js',['HOSPITALS','FIRE_STATIONS']);
const {exports:search}=loadFrontend('public/js/search.js',['QUICK_JUMPS']);
test('hospital and station pins agree with their Google-reviewed search destinations',()=>{
 assert.equal(places.length,20);
 for(const place of places){
  assert.match(place.google_maps_url,/^https:\/\/www.google.com\/maps\?cid=\d+$/);
  if(place.hospital_id){const pin=infra.HOSPITALS.find(p=>p.id===place.hospital_id);assert.deepEqual([pin.lat,pin.lng],[place.lat,place.lng],place.name);}
  if(place.station_id)for(const data of [stations,infra.FIRE_STATIONS]){const pin=data.find(p=>p.id===place.station_id);assert.deepEqual([pin.lat,pin.lng],[place.lat,place.lng],place.name);assert.equal(pin.locationSource,place.google_maps_url);}
 }
});
test('terminal and port shortcuts use the reviewed facility coordinates',()=>{
 for(const [label,id] of [['Grand Terminal','grand-terminal'],['Port Terminal 3','port-terminal-3']]){
  const jump=search.QUICK_JUMPS.find(p=>p.label===label),place=places.find(p=>p.id===id);
  assert.deepEqual([jump.lat,jump.lng],[place.lat,place.lng]);
 }
});
test('City Hall and Plaza Mabini remain distinct destinations, and Central is not Poblacion substation',()=>{
 const byId=id=>places.find(p=>p.id===id);
 for(const [a,b] of [['city-hall','plaza-mabini'],['central-fire','poblacion-fire']])assert.notDeepEqual([byId(a).lat,byId(a).lng],[byId(b).lat,byId(b).lng]);
});
