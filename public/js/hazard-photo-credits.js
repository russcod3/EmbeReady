import { escapeHtml } from './utils.js';
import { illustrativePhotos } from './hazard-photo-data.js';

// Previews reduce transfer and decode work; full-size originals stay in the viewer.
export function photoPreviewUrl(url) {
    return /^\/uploads\/seed\/[a-zA-Z0-9._-]+$/.test(url || '')
        ? url.replace('/seed/', '/seed/previews/') + '.webp' : url;
}

export function photoCaptionMarkup(url, reference) {
    const photo = illustrativePhotos[url];
    if (!photo) return '';
    const creditReference = photo.references?.includes(reference) ? reference : photo.reference;
    return `<p class="hazard-photo-credit"><a href="/photo-credits.html#${encodeURIComponent(creditReference)}" target="_blank" rel="noopener">Source and credits ↗</a></p>`;
}
