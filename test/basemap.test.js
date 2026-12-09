const test=require('node:test');
const assert=require('node:assert/strict');
const {loadFrontend}=require('./frontend-helpers');

function roadShieldScene() {
 const networks=[
  ['highway-shield-non-us',['us-highway','us-interstate','us-state'],false,true],
  ['highway-shield-us-interstate',['us-interstate'],true,false],
  ['road_shield_us',['us-highway','us-state'],true,false]
 ];
 const layers=networks.map(([id,network,yes,no])=>({id,filter:['all',
  ['<=',['get','ref_length'],6],
  ['match',['geometry-type'],['LineString','MultiLineString'],true,false],
  ['match',['get','network'],network,yes,no]]}));
 const updates=[];
 return {layers,updates,getLayer:id=>layers.find(layer=>layer.id===id),
  getFilter(id){return this.getLayer(id).filter;},
  setFilter(id,filter){this.getLayer(id).filter=filter;updates.push(id);}};
}

// The pinned renderer's expression evaluator runs without a browser or tile requests.
function expressionEvaluator() {
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
 const source=fs.readFileSync(path.join(__dirname,'../public/vendor/maplibre-gl/5.24.1/maplibre-gl-csp-worker.js'),'utf8');
 const marker='return w(self)&&(self.worker=new oy(self)),oy}();';
 assert.ok(source.includes(marker),'update the diagnostic export when upgrading MapLibre');
 const warnings=[];
 const context={self:{},console:{warn:message=>warnings.push(message)},TextDecoder,TextEncoder,URL,AbortController,performance,setTimeout,clearTimeout};
 vm.runInNewContext(source.replace(marker,'return {createExpression:en}}();'),context,{timeout:10000});
 const compile=filter=>{
  const result=context.maplibregl.createExpression(filter,{type:'boolean',default:false});
  assert.equal(result.result,'success');return result.value;
 };
 return {compile,warnings};
}

test('road-shield filters reject the missing ferry reference without renderer warnings and preserve valid road shields',()=>{
 const {exports:{guardRoadShieldFilters}}=loadFrontend('public/js/basemap.js',['guardRoadShieldFilters']);
 const map=roadShieldScene(),original=structuredClone(map.layers),evaluator=expressionEvaluator();
 const ferry={type:2,properties:{name:'Batangas - Calapan',class:'ferry'}};
 assert.equal(evaluator.compile(original[0].filter).evaluate({zoom:13},ferry),false);
 assert.ok(evaluator.warnings.includes('Expected value to be of type number, but found null instead.'));
 evaluator.warnings.length=0;
 guardRoadShieldFilters(map);
 assert.equal(map.updates.length,3);
 for(const [index,layer] of map.layers.entries()){
  const guarded=evaluator.compile(layer.filter),before=evaluator.compile(original[index].filter);
  assert.equal(guarded.evaluate({zoom:13},ferry),false);
  for(const length of [null,'3',false,{},[]]){
   assert.equal(guarded.evaluateWithoutErrorHandling({zoom:13},{type:2,properties:{ref_length:length}}),false);
  }
  for(const length of [0,1,3,6,7])for(const network of ['us-interstate','us-highway','us-state','ph-road'])for(const type of [1,2]){
   const feature={type,properties:{ref_length:length,ref:'436',network}};
   assert.equal(guarded.evaluateWithoutErrorHandling({zoom:13},feature),before.evaluateWithoutErrorHandling({zoom:13},feature),`${layer.id}: ${length}, ${network}, ${type}`);
  }
 }
 assert.equal(evaluator.warnings.length,0);
 guardRoadShieldFilters(map);
 assert.equal(map.updates.length,3,'a repeated style event must not add duplicate guards');
});

test('road-shield hardening leaves unrelated and changed upstream filters intact',()=>{
 const {exports:{guardRoadShieldFilters}}=loadFrontend('public/js/basemap.js',['guardRoadShieldFilters']);
 const map=roadShieldScene();
 map.layers[0].filter=['has','ref'];
 map.layers[1].filter=['all',['<=',['get','ref_length'],8]];
 map.layers[2].id='unrelated-road-label';
 const before=structuredClone(map.layers);
 guardRoadShieldFilters(map);
 assert.deepEqual(map.layers,before);assert.equal(map.updates.length,0);
});

function scene(){
 const pins=[],maps=[];
 function element(){const classes=new Set();return {style:{},children:[],attributes:{},draws:[],getContext(){return {drawImage:(...args)=>this.draws.push(args)};},classList:{add:name=>classes.add(name),remove:name=>classes.delete(name),contains:name=>classes.has(name)},
  setAttribute(k,v){this.attributes[k]=v;},addEventListener(k,v){(this.events ||= {})[k]=v;},
  append(...nodes){this.children.push(...nodes);},remove(){this.events?.remove?.();this.removed=true;},
  querySelector(selector){return this.children.find(e=>e.className===selector.slice(1));},
  click(){this.events?.click?.({stopPropagation(){},preventDefault(){}});}};}
 const document={getElementById:()=>element(),createElement:()=>element()};
 const maplibregl={setWorkerUrl(url){this.worker=url;},AttributionControl:class {constructor(options){this.options=options;}},
  Map:class {
   constructor(options){this.options=options;this.events={};this.controls=[];this.zoom=options.zoom;this.canvas=element();this.canvas.width=2400;this.canvas.height=1600;maps.push(this);
    this.touchZoomRotate={disableRotation(){}};this.scrollZoom={disable:()=>this.wheelDisabled=true};}
   addControl(control){this.controls.push(control);control.onAdd?.(this);return this;}
   getContainer(){return this.options.container;} getCanvas(){return this.canvas;} getZoom(){return this.zoom;}
   on(k,fn){this.events[k]=fn;} off(k){delete this.events[k];}
   resize(){this.resized=true;} flyTo(options){this.flight=options;} panTo(coords){this.panned=coords;}
   zoomTo(zoom,options){this.zoom=zoom;this.zoomOptions=options;} remove(){this.events?.remove?.();this.removed=true;}
  },
  Marker:class {
   constructor(options){this.options=options;this.events={};pins.push(this);}
   setLngLat(coords){this.coords=coords;return this;} getLngLat(){return {lng:this.coords[0],lat:this.coords[1]};}
   on(k,fn){this.events[k]=fn;return this;} addTo(map){this.map=map;this.visible=true;return this;}
   remove(){this.visible=false;} setPopup(popup){this.popup=popup;return this;}
   togglePopup(){this.popup.visible=!this.popup.visible;return this;}
  },
  Popup:class {constructor(options){this.options=options;}setHTML(html){this.html=html;return this;}
   setLngLat(coords){this.coords=coords;return this;}addTo(){this.visible=true;return this;}remove(){this.visible=false;}}
 };
 const {exports:base}=loadFrontend('public/js/basemap.js',['createVectorMap'],{maplibregl,document});
 const {exports:{MapUI}}=loadFrontend('public/js/map-engine.js',['MapUI'],{document,maplibregl,...base});
 return {MapUI,pins,maps,document,maplibregl};
}
test('the complete map uses native OpenFreeMap with the original city extent and a local worker',()=>{
 const f=scene();f.MapUI.map('map',{center:[13.7565,121.0583],zoom:14});
 const options=f.maps[0].options;
 assert.equal(options.style,'https://tiles.openfreemap.org/styles/liberty');
 assert.deepEqual(Array.from(options.center),[121.0583,13.7565]);assert.equal(options.zoom,13);
 assert.equal(options.trackResize,true);assert.match(f.maplibregl.worker,/csp-worker/);
});
test('pin groups preserve every coordinate through repeated hide/show toggles',()=>{
 const f=scene(),map=f.MapUI.map('map',{center:[13.7,121],zoom:14}),group=f.MapUI.layerGroup();
 for(const coords of [[13.75668,121.05587],[13.7668,121.066],[13.8115,121.0895]])group.addLayer(f.MapUI.marker(coords,{title:'Infrastructure'}));
 group.addTo(map);assert.equal(f.pins.filter(p=>p.visible).length,3);
 const original=f.pins.map(p=>Array.from(p.coords));map.removeLayer(group);assert.equal(f.pins.filter(p=>p.visible).length,0);
 group.addTo(map);assert.equal(f.pins.length,3);assert.deepEqual(f.pins.map(p=>Array.from(p.coords)),original);
});
test('hazard selection and accessible marker labels remain attached to the same pin',()=>{
 const f=scene(),map=f.MapUI.map('map',{center:[13.7,121],zoom:14});let selected;
 const pin=f.MapUI.marker([13.78,121.06],{title:'Hazard A',alt:'Hazard A'}).on('click',()=>selected=42).addTo(map);
 f.pins[0].options.element.click();assert.equal(selected,42);
 assert.equal(f.pins[0].options.element.attributes['aria-label'],'Hazard A');
 assert.deepEqual(pin.getLatLng(),{lng:121.06,lat:13.78});
});
test('the report picker adapts native click and drag coordinates without swapping latitude and longitude',()=>{
 const f=scene(),map=f.MapUI.map('report-minimap',{center:[13.7,121],zoom:14,scrollWheelZoom:false});let clicked,dragged;
 map.on('click',event=>clicked=event.latlng);f.maps[0].events.click({lngLat:{lng:121.067,lat:13.755}});
 assert.deepEqual(clicked,{lng:121.067,lat:13.755});assert.equal(f.maps[0].wheelDisabled,true);
 const pin=f.MapUI.marker([13.755,121.067],{draggable:true}).on('dragend',event=>dragged=event.target.getLatLng()).addTo(map);
 pin.setLatLng( [13.76,121.08]);f.pins[0].events.dragend();assert.deepEqual(dragged,{lng:121.08,lat:13.76});
});
test('infrastructure popups preserve their contact HTML and close with the layer',()=>{
 const f=scene(),map=f.MapUI.map('map',{center:[13.7,121],zoom:14});
 const pin=f.MapUI.marker([13.75668,121.05587],{}).bindPopup('<a href="tel:+63437765911">(043) 776-5911</a>').addTo(map);
 assert.match(f.pins[0].popup.html,/tel:\+63437765911/);
 f.pins[0].options.element.click();assert.equal(f.pins[0].popup.visible,true,'selecting an infrastructure pin opens its info card');
 f.pins[0].options.element.click();assert.equal(f.pins[0].popup.visible,false);
 map.removeLayer(pin);assert.equal(f.pins[0].visible,false);
});
test('city reset and detail navigation retain the previous geographic zoom scale',()=>{
 const f=scene(),map=f.MapUI.map('map',{center:[13.7,121],zoom:14});map.flyTo([13.78,121.06],16,{duration:1.2});
 assert.deepEqual(Array.from(f.maps[0].flight.center),[121.06,13.78]);assert.equal(f.maps[0].flight.zoom,15);assert.equal(f.maps[0].flight.duration,1200);
 map.invalidateSize();assert.equal(f.maps[0].resized,true);map.remove();assert.equal(f.maps[0].removed,true);
});

test('hazard refreshes preserve coordinates, reuse unchanged pins and remove only filtered reports',()=>{
 const f=scene();const {exports:api}=loadFrontend('public/js/map.js',['initMap','renderHazards'],{
  MapUI:f.MapUI,document:f.document,window:{},setTimeout,clearTimeout,getLanguage:()=> 'en',mapSymbolMarkup:()=>'<svg></svg>',
  S:{map:{filterLive:'Live',moderate:'Moderate'},statuses:{},drawer:{verification:{verified:'Verified'}}}});
 api.initMap('map',()=>{});
 const rows=[{id:10,lat:13.78,lng:121.06,title:'A',risk_level:'moderate'},
 {id:11,lat:13.751,lng:121.055,title:'B',risk_level:'moderate'},
 {id:12,lat:13.77,lng:121.08,title:'C',risk_level:'moderate',status:'active'}];
 api.renderHazards(rows);assert.equal(f.pins.length,3);
 const coordinates=f.pins.map(pin=>Array.from(pin.coords));
 api.renderHazards(rows);assert.equal(f.pins.length,3,'polling must not duplicate pins');
 api.renderHazards(rows.slice(1));assert.equal(f.pins.filter(pin=>pin.visible).length,2);
 assert.deepEqual(f.pins.map(pin=>Array.from(pin.coords)),coordinates);
 api.renderHazards(rows);assert.equal(f.pins.filter(pin=>pin.visible).length,3);
});

for (const setup of ['initMap','initReportMiniMap']) test(`${setup} zoom controls stay opaque for opening animations and fade for mouse and touch movement`,()=>{
 const f=scene(),elements=[],create=f.document.createElement;
 f.document.createElement=()=>{
  const node=create(),classes=new Set();
  node.classList={add:name=>classes.add(name),remove:name=>classes.delete(name),contains:name=>classes.has(name)};
  elements.push(node);return node;
 };
 const {exports:api}=loadFrontend('public/js/map.js',[setup],{
  MapUI:f.MapUI,document:f.document,window:{},setTimeout,clearTimeout,S:{flow:{zoomIn:'Zoom in',zoomOut:'Zoom out'}}});
 api[setup]();
 const control=elements.find(node=>node.className==='maplibregl-ctrl er-zoom-control'),events=f.maps[0].events;
 const container=f.maps[0].options.container;
 events.movestart({});events.move({});
 assert.equal(control.classList.contains('is-map-moving'),false);
 assert.equal(container.classList.contains('is-map-moving'),false);
 events.movestart({originalEvent:{type:'mousedown'}});
 assert.equal(control.classList.contains('is-map-moving'),true);
 assert.equal(container.classList.contains('is-map-moving'),true,'the attribution control shares the movement state');
 events.moveend({});
 assert.equal(control.classList.contains('is-map-moving'),false);
 assert.equal(container.classList.contains('is-map-moving'),false);
 events.move({originalEvent:{type:'wheel'}});
 assert.equal(control.classList.contains('is-map-moving'),true);
 assert.equal(container.classList.contains('is-map-moving'),true);
 events.moveend({});events.movestart({});
 assert.equal(control.classList.contains('is-map-moving'),false);
 assert.equal(container.classList.contains('is-map-moving'),false);
 events.movestart({originalEvent:{type:'touchmove'}});
 assert.equal(control.classList.contains('is-map-moving'),true);
 assert.equal(container.classList.contains('is-map-moving'),true);
 events.moveend({});
 assert.equal(control.classList.contains('is-map-moving'),false);
 assert.equal(container.classList.contains('is-map-moving'),false);
});

test('compact credits collapse on pointer leave, map interaction and focus exit without trapping touch or keyboard use',()=>{
 const f=scene(),container=f.document.createElement(),credits=f.document.createElement();
 credits.classList.add('maplibregl-compact');
 let keyboardFocus=false;
 const inside={};
 credits.querySelector=selector=>selector===':focus-visible' && keyboardFocus ? inside : null;
 credits.contains=node=>node===inside;
 container.querySelector=()=>credits;
 const {exports:{manageCompactAttribution}}=loadFrontend('public/js/basemap.js',['manageCompactAttribution'],{});
 const events={};
 manageCompactAttribution({on:(name,handler)=>events[name]=handler},container);
 const expanded=()=>credits.classList.contains('maplibregl-compact-show');
 credits.events.pointerenter({pointerType:'mouse'});
 assert.equal(expanded(),true);assert.equal(credits.open,true);
 credits.events.pointerleave({pointerType:'mouse'});
 assert.equal(expanded(),false);assert.equal(credits.open,false);
 credits.events.pointerenter({pointerType:'touch'});
 assert.equal(expanded(),false,'touch entry must leave the native tap toggle in charge');
 credits.events.pointerenter({pointerType:'mouse'});keyboardFocus=true;
 credits.events.pointerleave({pointerType:'mouse'});
 assert.equal(expanded(),true,'credit links remain available while keyboard-focused');
 credits.events.focusout({relatedTarget:inside});assert.equal(expanded(),true);
 credits.events.focusout({relatedTarget:null});assert.equal(expanded(),false);
 keyboardFocus=false;
 for(const name of ['movestart','move']){
  credits.events.pointerenter({pointerType:'mouse'});
  events[name]({});assert.equal(expanded(),true,'programmatic movement does not close focused information');
  events[name]({originalEvent:{type:'touchmove'}});assert.equal(expanded(),false);
 }
 credits.events.pointerenter({pointerType:'mouse'});
 container.events.pointerdown({target:inside});assert.equal(expanded(),true);
 container.events.pointerdown({target:{}});assert.equal(expanded(),false);
 container.classList.add('is-map-moving');
 credits.events.pointerenter({pointerType:'mouse'});assert.equal(expanded(),false);
});

test('report zoom uses the main map increments and feedback without selecting a location',()=>{
 const f=scene(),elements=[],create=f.document.createElement,timers=[];
 let reducedMotion=false;
 f.document.createElement=()=>{
  const node=create(),classes=new Set();
  node.classList={add:name=>classes.add(name),remove:name=>classes.delete(name),contains:name=>classes.has(name)};
  elements.push(node);return node;
 };
 const {exports:api}=loadFrontend('public/js/map.js',['initReportMiniMap'],{
  MapUI:f.MapUI,document:f.document,window:{matchMedia:()=>({matches:reducedMotion})},setTimeout:callback=>{timers.push(callback);return timers.length;},clearTimeout(){},
  S:{flow:{zoomIn:'Palakihin ang mapa',zoomOut:'Paliitin ang mapa'}}});
 let changes=0;
 const picker=api.initReportMiniMap('report-minimap',()=>changes++);
 const native=f.maps[0],control=elements.find(node=>node.className==='maplibregl-ctrl er-zoom-control');
 const zoomIn=control.querySelector('.er-zoom-in'),zoomOut=control.querySelector('.er-zoom-out');
 const notice=control.querySelector('.map-zoom-level');
 assert.equal(zoomIn.attributes['aria-label'],'Palakihin ang mapa');
 assert.equal(zoomOut.attributes['aria-label'],'Paliitin ang mapa');
 assert.equal(notice.attributes['aria-live'],'polite');
 zoomIn.click();native.events.zoomend({});
 assert.equal(native.zoom,13.5);
 assert.equal(native.zoomOptions.duration,200);
 assert.equal(notice.textContent,'Zoom 14.5');
 assert.equal(notice.classList.contains('is-visible'),true);
 timers.pop()();assert.equal(notice.classList.contains('is-visible'),false);
 zoomOut.click();native.events.zoomend({});
 assert.equal(native.zoom,13);
 picker.centerOn(13.7841,121.0722);
 assert.deepEqual(Array.from(native.flight.center),[121.0722,13.7841]);
 assert.equal(native.flight.zoom,15);
 assert.equal(native.flight.duration,1200);
 reducedMotion=true;
 picker.centerOn(13.7142,121.0645);
 assert.equal(native.flight.duration,0);
 assert.equal(changes,0,'zoom controls must never confirm or move the report pin');
 assert.equal(f.pins[0].visible,undefined);
 assert.equal(native.wheelDisabled,true,'scrolling the form must not zoom the picker');
 assert.equal(native.controls.find(control=>control instanceof f.maplibregl.AttributionControl).options.compact,false);
});

test('main map attribution keeps its compact button while the report map uses text credits',()=>{
 const f=scene();
 f.MapUI.map('map',{center:[13.7,121],zoom:14});
 f.MapUI.map('report-minimap',{center:[13.7,121],zoom:14,compactAttribution:false});
 const attribution=map=>map.controls.find(control=>control instanceof f.maplibregl.AttributionControl);
 assert.equal(attribution(f.maps[0]).options.compact,true);
 assert.equal(attribution(f.maps[1]).options.compact,false);
});

test('complete rendered frames survive idle display and resize without another map or animation loop',()=>{
 const f=scene(),map=f.MapUI.map('map',{center:[13.7,121],zoom:14}),native=f.maps[0];
 const frame=native.options.container.children.find(e=>e.className==='er-map-frame');
 assert.equal(frame.hidden,true);native.events.render();
 assert.equal(frame.hidden,false);assert.equal(native.canvas.style.opacity,'0');
 assert.equal(frame.width,2400);assert.equal(frame.height,1600);assert.equal(frame.draws.length,1);
 native.canvas.width=780;native.canvas.height=1688;native.events.render();
 assert.equal(frame.width,780);assert.equal(frame.height,1688);assert.equal(frame.draws.length,2);
 assert.equal(native.repaint,undefined,'idle display must not require a continuous render loop');
 map.remove();assert.equal(frame.removed,true);assert.equal(native.events.render,undefined);
});

test('info cards are moved clear of tablet panels and mobile headers',()=>{
 const {exports:{popupShift}}=loadFrontend('public/js/map-engine.js',['popupShift'],{});
 const tablet=popupShift({left:206,right:506,top:307,bottom:528},
  {left:0,right:768,top:72,bottom:1024,width:768},{height:72,bottom:72},
  {width:300,height:900,right:312,top:92});
 assert.deepEqual(Array.from(tablet),[118,0]);
 const phone=popupShift({left:17,right:317,top:181,bottom:402},
  {left:0,right:390,top:0,bottom:844,width:390},{height:118,bottom:130},
  {width:390,height:238,right:390,top:606});
 assert.deepEqual(Array.from(phone),[0,0]);
});
