// Counter-scaling preserves text, input and map proportions while the surface transforms animate.
const active = new WeakMap();
const defaultDuration = 380;
const easing = 'cubic-bezier(.16,1,.3,1)';
const anchors = '.report-dialog-header,#report-intro,#form-errors,#report-risk-label,#report-risk-dropdown,#report-live-note,[data-report-step],.report-submit-area';
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
// Matching easing for the surface and its inverse avoids per-frame layout work.
const progress = Array.from({length:33}, (_, index) => {
    const offset = index / 32;
    let low = 0, high = 1;
    for (let n = 0; n < 16; n++) {
        const t = (low + high) / 2;
        const x = 3 * (1-t) ** 2 * t * .16 + 3 * (1-t) * t ** 2 * .3 + t ** 3;
        if (x < offset) low = t; else high = t;
    }
    const t = index === 0 ? 0 : index === 32 ? 1 : (low + high) / 2;
    return {offset, value:1 - (1-t) ** 3};
});

export function cancelReportMotion(dialog) {
    const animations = active.get(dialog);
    active.delete(dialog);
    delete dialog.dataset.layoutMotion;
    animations?.forEach(animation => animation.cancel());
}

export function afterReportMotion(dialog, callback) {
    const animations = active.get(dialog);
    if (!animations?.length) { callback(); return; }
    Promise.all(animations.map(animation => animation.finished)).then(callback, () => {});
}

function track(dialog, animations) {
    active.set(dialog, animations);
    Promise.all(animations.map(animation => animation.finished)).then(() => {
        if (active.get(dialog) === animations) {
            active.delete(dialog);
            delete dialog.dataset.layoutMotion;
            animations.forEach(animation => animation.cancel());
        }
    }, () => {});
}

function snapshot(dialog) {
    const rect = dialog.getBoundingClientRect();
    const items = new Map();
    for (const node of dialog.querySelectorAll(anchors)) {
        const bounds = node.getBoundingClientRect();
        if (!bounds.height || node.closest('[hidden]')) continue;
        items.set(node, {height:bounds.height, y:bounds.top - rect.top,
            children:[...node.children].map(child => ({node:child, y:child.getBoundingClientRect().top - bounds.top}))});
    }
    return {rect, items};
}

export function changeReportLayout(dialog, change, {duration=defaultDuration} = {}) {
    if (!dialog.open || reduced() || !dialog.animate) {
        cancelReportMotion(dialog); change(); return;
    }
    const before = snapshot(dialog);
    cancelReportMotion(dialog);
    change();
    const after = snapshot(dialog);
    if (!before.rect.height || !after.rect.height) return;
    // Inverse-scaled children can extend beyond the scrollport mid-animation.
    // Overflow clipping lasts until the transition settles or is cancelled.
    dialog.dataset.layoutMotion = 'true';
    const animations = [];
    const animate = (node, frames, options = {}) => {
        animations.push(node.animate(frames, {duration, easing:'linear', ...options}));
    };
    const surface = (node, scale, y, children) => {
        if (Math.abs(scale - 1) < .001 && Math.abs(y) < .5) return;
        animate(node, progress.map(({offset,value}) => ({offset, transformOrigin:'0 0',
            transform:`translateY(${y * (1-value)}px) scaleY(${scale + (1-scale) * value})`})));
        if (Math.abs(scale - 1) < .001) return;
        for (const child of children) animate(child.node, progress.map(({offset,value}) => {
            const inverse = 1 / (scale + (1-scale) * value);
            return {offset, transformOrigin:'0 0', transform:`translateY(${child.y * (inverse-1)}px) scaleY(${inverse})`};
        }));
    };
    surface(dialog, before.rect.height / after.rect.height, before.rect.top - after.rect.top,
        [{node:dialog.querySelector('.report-section-inner'), y:0}]);
    for (const [node, next] of after.items) {
        const previous = before.items.get(node);
        if (!previous) {
            animate(node, [{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'none'}], {easing});
            continue;
        }
        let parent = node.parentElement;
        while (parent !== dialog && !after.items.has(parent)) parent = parent.parentElement;
        const parentDelta = before.items.has(parent) ? before.items.get(parent).y - after.items.get(parent).y : 0;
        surface(node, previous.height / next.height, previous.y - next.y - parentDelta, next.children);
    }
    const menu = dialog.querySelector('#report-risk-options');
    if (menu && dialog.querySelector('#report-risk-trigger').getAttribute('aria-expanded') === 'true') {
        [...menu.children].forEach((option,index) => animate(option,
            [{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none'}],
            {duration:240, delay:index * 22, easing, fill:'backwards'}));
    }
    track(dialog, animations);
}

export function enterReportDialog(dialog) {
    cancelReportMotion(dialog);
    if (reduced() || !dialog.animate) return;
    track(dialog, [dialog.animate([{opacity:0,transform:'translateY(12px) scale(.98)'},
        {opacity:1,transform:'none'}], {duration:320,easing})]);
}

export function exitReportDialog(dialog, finish) {
    cancelReportMotion(dialog);
    if (reduced() || !dialog.animate) { finish(); return; }
    const animation = dialog.animate([{opacity:1,transform:'none'},
        {opacity:0,transform:'translateY(8px) scale(.985)'}], {duration:180,easing:'ease-in',fill:'forwards'});
    track(dialog, [animation]);
    animation.finished.then(finish, () => {});
}
