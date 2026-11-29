export function scheduleSaveDrafts(event) {
  return { [event.id]: [structuredClone(event)] };
}

const assignments = event => JSON.stringify([
  Object.entries(event.assign || {}).filter(([, person]) => person).sort(([a], [b]) => a.localeCompare(b)),
  event.director || '',
]);

export function stageScheduleDrafts(saved, changed, ids, drafts, force = false) {
  const next = { ...drafts };
  for (const event of changed.events.filter(event => ids.includes(event.id))) {
    const dirty = assignments(event) !== assignments(saved.events.find(item => item.id === event.id) || {});
    if (dirty || force) next[event.id] = [structuredClone(event)];
    else delete next[event.id];
  }
  return next;
}

export function applyScheduleDrafts(saved, drafts) {
  const next = structuredClone(saved);
  for (const events of Object.values(drafts)) for (const event of events) {
    const existing = next.events.find(item => item.id === event.id);
    if (existing) {
      existing.assign = structuredClone(event.assign || {});
      existing.director = event.director || '';
    } else if (event.series && next.events.some(item => item.id === event.series)) {
      next.events.push(structuredClone(event));
    }
  }
  return next;
}
