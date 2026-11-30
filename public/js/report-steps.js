export const OBSERVATION_STEPS = ['structure', 'people', 'exits', 'access', 'safeguards'];
const HAZARD_STEPS = ['category', 'title', 'address', 'description', 'photo', 'observations'];

// One owner for field order, unlocked answers and the currently edited field.
// Collapsing a field changes presentation; its answer stays in the form.
export function createReportSteps() {
    let active = 'risk', live = false, includeObservations = null, folded = false;
    const hazard = {unlocked:new Set(),completed:new Set()};
    const emergency = {unlocked:new Set(),completed:new Set()};
    const progress = () => live ? emergency : hazard;
    const path = () => live ? ['location'] : [...HAZARD_STEPS,
        ...(includeObservations ? OBSERVATION_STEPS : []), 'location', 'barangay', 'review'];
    return {
        get active() { return active; },
        get live() { return live; },
        get folded() { return folded; },
        get includeObservations() { return includeObservations; },
        get path() { return path(); },
        available(step) { return progress().unlocked.has(step) && path().includes(step); },
        completed(step) { return progress().completed.has(step); },
        chooseRisk(isLive) {
            live = isLive;
            active = live ? 'location' : 'category';
            folded = false;
            progress().unlocked.add(active);
        },
        observations(include) { includeObservations = include; },
        fold() { folded = true; },
        advance() {
            const order = path(), index = order.indexOf(active);
            if (index < 0 || index === order.length - 1) return false;
            progress().completed.add(active);
            active = order[index + 1]; folded = false; progress().unlocked.add(active);
            return true;
        },
        visit(step) {
            if (!this.available(step)) return false;
            active = step; folded = false; return true;
        },
        reset() {
            active = 'risk'; live = false; includeObservations = null; folded = false;
            for(const saved of [hazard,emergency]){saved.unlocked.clear();saved.completed.clear();}
        }
    };
}
