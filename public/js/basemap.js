// Liberty road shields also match ferries and roads with missing or non-numeric ref_length values.
export function guardRoadShieldFilters(map) {
    const numericLength = ['==', ['typeof', ['get', 'ref_length']], 'number'];
    const numericLengthKey = JSON.stringify(numericLength);
    for (const id of ['highway-shield-non-us', 'highway-shield-us-interstate', 'road_shield_us']) {
        if (!map.getLayer(id)) continue;
        const filter = map.getFilter(id);
        if (!Array.isArray(filter) || filter[0] !== 'all') continue;
        if (!filter.some(part => JSON.stringify(part) === '["<=",["get","ref_length"],6]')) continue;
        if (filter.some(part => JSON.stringify(part) === numericLengthKey)) continue;
        map.setFilter(id, ['all', numericLength, ...filter.slice(1)]);
    }
}

function manageCompactAttribution(map, container) {
    const credits = container.querySelector('.maplibregl-ctrl-attrib');
    if (!credits) return;
    const expand = () => {
        if (!credits.classList.contains('maplibregl-compact')) return;
        credits.classList.add('maplibregl-compact-show');
        credits.open = true;
    };
    const collapse = () => {
        if (!credits.classList.contains('maplibregl-compact')) return;
        credits.classList.remove('maplibregl-compact-show');
        credits.open = false;
    };
    credits.addEventListener('pointerenter', event => {
        if (event.pointerType === 'mouse' && !container.classList.contains('is-map-moving')) expand();
    });
    credits.addEventListener('pointerleave', event => {
        if (event.pointerType === 'mouse' && !credits.querySelector(':focus-visible')) collapse();
    });
    credits.addEventListener('focusout', event => {
        if (!credits.contains(event.relatedTarget)) collapse();
    });
    container.addEventListener('pointerdown', event => {
        if (!credits.contains(event.target)) collapse();
    });
    map.on('movestart', event => { if (event.originalEvent) collapse(); });
    map.on('move', event => { if (event.originalEvent) collapse(); });
}

export function createVectorMap(container, options = {}) {
    maplibregl.setWorkerUrl('/vendor/maplibre-gl/5.24.1/maplibre-gl-csp-worker.js');
    const map = new maplibregl.Map({container,
        style: 'https://tiles.openfreemap.org/styles/liberty',
        center: [options.center[1], options.center[0]],
        zoom: options.zoom - 1, minZoom: 2, maxZoom: 21,
        attributionControl: false, trackResize: true,
        dragRotate: false, pitchWithRotate: false, touchPitch: false,
        canvasContextAttributes: {preserveDrawingBuffer: true}});
    map.on('style.load', () => guardRoadShieldFilters(map));
    // Chromium device emulation can corrupt WebGL compositing; a 2D surface presents completed MapLibre frames.
    const frame = document.createElement('canvas');
    frame.className = 'er-map-frame';
    frame.setAttribute('aria-hidden', 'true');
    frame.hidden = true;
    const context = frame.getContext('2d', {alpha: false});
    if (context) {
        container.append(frame);
        const presentFrame = () => {
            const source = map.getCanvas();
            if (!source.width || !source.height) return;
            if (frame.width !== source.width || frame.height !== source.height) {
                frame.width = source.width; frame.height = source.height;
            }
            context.globalCompositeOperation = 'copy';
            context.drawImage(source, 0, 0);
            source.style.opacity = '0';
            frame.hidden = false;
        };
        map.on('render', presentFrame);
        map.on('remove', () => {map.off('render', presentFrame); frame.remove();});
    }
    map.touchZoomRotate.disableRotation();
    if (options.scrollWheelZoom === false) map.scrollZoom.disable();
    map.addControl(new maplibregl.AttributionControl({compact: options.compactAttribution ?? true}), 'bottom-right');
    if (options.compactAttribution !== false) manageCompactAttribution(map, container);
    return map;
}
