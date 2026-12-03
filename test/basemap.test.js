const test=require('node:test');
const assert=require('node:assert/strict');
const {loadFrontend}=require('./frontend-helpers');
function scene(){
 const pins=[],maps=[];
 function element(){return {style:{},children:[],attributes:{},draws:[],getContext(){return {drawImage:(...args)=>this.draws.push(args)};},classList:{add(){},remove(){}},
  setAttribute(k,v){this.attributes[k]=v;},addEventListener(k,v){(this.events ||= {})[k]=v;},
  append(...nodes){this.children.push(...nodes);},remove(){this.events?.remove?.();this.removed=true;},
  querySelector(selector){return this.children.find(e=>e.className===selector.slice(1));},
  click(){this.events?.click?.({stopPropagation(){},preventDefault(){}});}};}
 const document={getElementById:()=>element(),createElement:()=>element()};
 const maplibregl={setWorkerUrl(url){this.worker=url;},AttributionControl:class {},
  Map:class {
   constructor(options){this.options=options;this.events={};this.zoom=options.zoom;this.canvas=element();this.canvas.width=2400;this.canvas.height=1600;maps.push(this);
    this.touchZoomRotate={disableRotation(){}};this.scrollZoom={disable:()=>this.wheelDisabled=true};}
   addControl(control){control.onAdd?.(this);return this;}
   getContainer(){return this.options.container;} getCanvas(){return this.canvas;} getZoom(){return this.zoom;}
   on(k,fn){this.events[k]=fn;} off(k){delete this.events[k];}
   resize(){this.resized=true;} flyTo(options){this.flight=options;} panTo(coords){this.panned=coords;}
   zoomTo(zoom){this.zoom=zoom;} remove(){this.events?.remove?.();this.removed=true;}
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
