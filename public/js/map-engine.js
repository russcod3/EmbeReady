import { createVectorMap } from './basemap.js';

export function popupShift(card, viewport, header, panel) {
    let left=viewport.left+8, right=viewport.right-8, top=viewport.top+8, bottom=viewport.bottom-8;
    if(header?.height) top=Math.max(top,header.bottom+12);
    if(panel?.width && panel.height) {
        if(panel.width < viewport.width*.6) left=Math.max(left,panel.right+12);
        else bottom=Math.min(bottom,panel.top-12);
    }
    const x=card.left<left ? left-card.left : card.right>right ? right-card.right : 0;
    const y=card.top<top ? top-card.top : card.bottom>bottom ? bottom-card.bottom : 0;
    return [x,y];
}

// App-facing map and pin operations, backed exclusively by MapLibre.
class CityMap {
    constructor(id, options) {
        this.native = createVectorMap(document.getElementById(id), options);
        this.layers = new Set();
        this.listeners = new Map();
        this.native.on('resize',()=>this.fitPopup());
    }
    fitPopup() {
        if(typeof requestAnimationFrame!=='function')return;
        requestAnimationFrame(()=>requestAnimationFrame(()=>{
            if(!this.activePopup?.isOpen())return;
            const card=this.activePopup.getElement().getBoundingClientRect();
            const viewport=this.getContainer().getBoundingClientRect();
            const header=document.querySelector('.map-header')?.getBoundingClientRect();
            const panel=document.querySelector('.explore-hud');
            const panelBox=panel && getComputedStyle(panel).visibility!=='hidden' ? panel.getBoundingClientRect() : null;
            const [x,y]=popupShift(card,viewport,header,panelBox);
            if(Math.abs(x)>1 || Math.abs(y)>1)this.native.panBy([-x,-y],{duration:200});
        }));
    }
    getContainer() { return this.native.getContainer(); }
    getCenter() { return this.native.getCenter(); }
    getZoom() { return this.native.getZoom() + 1; }
    on(name, fn) {
        const handler = event => fn({...event, latlng: event.lngLat});
        if (!this.listeners.has(name)) this.listeners.set(name, new Map());
        this.listeners.get(name).set(fn, handler);
        this.native.on(name, handler); return this;
    }
    off(name, fn) {
        const handler = this.listeners.get(name)?.get(fn);
        if (handler) this.native.off(name, handler);
        this.listeners.get(name)?.delete(fn); return this;
    }
    flyTo(coords, zoom, options = {}) {
        this.native.flyTo({center:[coords[1],coords[0]], zoom:zoom-1,
            duration:(options.duration || 1.2)*1000}); return this;
    }
    panTo(coords) { this.native.panTo([coords[1],coords[0]]); return this; }
    invalidateSize() { this.native.resize(); return this; }
    hasLayer(layer) { return this.layers.has(layer); }
    removeLayer(layer) { layer.remove(); this.layers.delete(layer); return this; }
    remove() { for (const layer of [...this.layers]) layer.remove(); this.native.remove(); }
}

class PinGroup {
    constructor() { this.pins = new Set(); this.map = null; }
    addLayer(pin) { this.pins.add(pin); if (this.map) pin.addTo(this.map); return this; }
    removeLayer(pin) { pin.remove(); this.pins.delete(pin); return this; }
    hasLayer(pin) { return this.pins.has(pin); }
    addTo(map) { this.map=map; map.layers.add(this); for(const pin of this.pins) pin.addTo(map); return this; }
    remove() { for(const pin of this.pins) pin.remove(); this.map?.layers.delete(this); this.map=null; }
}

class Pin {
    constructor(coords, options = {}) {
        this.events = new Map(); this.map=null;
        const icon=options.icon || {}, element=document.createElement('div');
        element.className=icon.className || '';
        element.innerHTML=icon.html || '';
        element.style.width=(icon.iconSize?.[0] || 28)+'px';
        element.style.height=(icon.iconSize?.[1] || 28)+'px';
        element.setAttribute('role','button'); element.setAttribute('tabindex','0');
        element.setAttribute('aria-label',options.alt || options.title || 'Report location');
        if(options.title) element.title=options.title;
        this.element=element;
        this.native=new maplibregl.Marker({element,anchor:'center',draggable:!!options.draggable})
            .setLngLat([coords[1],coords[0]]);
        this.native.on('dragend',()=>this.events.get('dragend')?.({target:this}));
        element.addEventListener('click',event=>{
            event.stopPropagation();this.closeTooltip();
            if(this.popup) {
                if(this.map?.activePopup && this.map.activePopup!==this.popup)this.map.activePopup.remove();
                this.native.togglePopup();
                if(this.map)this.map.activePopup=this.popup;
                this.map?.fitPopup();
            }
            this.events.get('click')?.({target:this});
        });
        element.addEventListener('keydown',event=>{
            if(event.key==='Enter' || event.key===' '){event.preventDefault();element.click();}
        });
        element.addEventListener('mouseenter',()=>this.openTooltip());
        element.addEventListener('mouseleave',()=>{if(!this.permanent) this.closeTooltip();});
        element.addEventListener('focus',()=>this.openTooltip());
        element.addEventListener('blur',()=>{if(!this.permanent) this.closeTooltip();});
    }
    addTo(map) { this.map=map; map.layers.add(this); this.native.addTo(map.native); if(this.permanent)this.openTooltip();return this; }
    remove() { this.closeTooltip();this.popup?.remove();this.native.remove();this.map?.layers.delete(this);this.map=null;return this; }
    on(name,fn) { this.events.set(name,fn);return this; }
    getLatLng() { return this.native.getLngLat(); }
    setLatLng(coords) { this.native.setLngLat([coords[1],coords[0]]);return this; }
    bindTooltip(html,options={}) {
        this.permanent=!!options.permanent;
        this.tooltip=new maplibregl.Popup({closeButton:false,closeOnClick:false,anchor:'bottom',offset:18,
            className:'er-map-tooltip',maxWidth:'260px'}).setHTML(html);
        return this;
    }
    openTooltip() { if(this.map && this.tooltip)this.tooltip.setLngLat(this.native.getLngLat()).addTo(this.map.native);return this; }
    closeTooltip() { this.tooltip?.remove();return this; }
    bindPopup(html,options={}) {
        this.popup=new maplibregl.Popup({offset:18,maxWidth:(options.maxWidth || 300)+'px',className:'infra-map-popup'}).setHTML(html);
        this.native.setPopup(this.popup);return this;
    }
}

function zoomControl(options={}) {
    let element;
    return {
        addTo(map) {
            element=document.createElement('div'); element.className='maplibregl-ctrl er-zoom-control';
            for(const [name,sign,delta] of [['in','+',.5],['out','−',-.5]]) {
                const button=document.createElement('a');button.href='#';button.className='er-zoom-'+name;
                button.textContent=sign;button.title='Zoom '+name;button.setAttribute('role','button');button.setAttribute('aria-label',button.title);
                button.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();map.native.zoomTo(map.native.getZoom()+delta,{duration:200});});
                element.append(button);
            }
            map.native.addControl({onAdd:()=>element,onRemove:()=>element.remove()},options.position==='topright'?'top-right':'bottom-left');
            return this;
        },
        getContainer:()=>element
    };
}
export const MapUI = {map:(id,options)=>new CityMap(id,options), icon:options=>options,
    marker:(coords,options)=>new Pin(coords,options),layerGroup:()=>new PinGroup(),control:{zoom:zoomControl}};
