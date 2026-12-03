// Native OpenFreeMap / MapLibre renderer shared by both map views.
export function createVectorMap(container, options = {}) {
    maplibregl.setWorkerUrl('/vendor/maplibre-gl/5.24.1/maplibre-gl-csp-worker.js');
    const map = new maplibregl.Map({container,
        style: 'https://tiles.openfreemap.org/styles/liberty',
        center: [options.center[1], options.center[0]],
        zoom: options.zoom - 1, minZoom: 2, maxZoom: 21,
        attributionControl: false, trackResize: true,
        dragRotate: false, pitchWithRotate: false, touchPitch: false,
        canvasContextAttributes: {preserveDrawingBuffer: true}});
    // Chromium device emulation can corrupt the composited WebGL surface even
    // when its rendered pixels are correct. Present complete frames in a 2D
    // surface; MapLibre still owns all rendering, gestures and coordinates.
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
    map.addControl(new maplibregl.AttributionControl({compact: true}), 'bottom-right');
    return map;
}
