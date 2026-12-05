// Previews reduce transfer and decode work; full-size originals stay in the viewer.
export function photoPreviewUrl(url) {
    return /^\/uploads\/seed\/[a-zA-Z0-9._-]+$/.test(url || '')
        ? url.replace('/seed/', '/seed/previews/') + '.webp' : url;
}

// Source metadata is retained separately; these views show no credit controls.
export function photoCaptionMarkup() {
    return '';
}
