export const emptyData = () => ({ roles: [], people: [], events: [], blocks: [] });
export const uid = () => crypto.randomUUID();
export const dayNum = date => Date.parse(`${date}T00:00:00Z`) / 86400000;
export const dayStr = number => new Date(number * 86400000).toISOString().slice(0, 10);
export function groupWeeklySchedule(data, events) {
  const groups = new Map();
  const chronological = (a, b) => (a.date + a.start).localeCompare(b.date + b.start);
  const isChild = event => Boolean((data.events.find(e => e.id === (event.series || event.id)) || event).parent);
  for (const event of events) {
    const key = groupKey(data, event);
    if (!groups.has(key)) groups.set(key, { key, events: [] });
    groups.get(key).events.push(event);
  }
  return [...groups.values()].map(group => {
    group.events.sort((a, b) => Number(isChild(a)) - Number(isChild(b)) || chronological(a, b));
    return { ...group, start: group.events[0].date };
  }).sort((a, b) => chronological(a.events[0], b.events[0]) || a.key.localeCompare(b.key));
}
export const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
export const frequencies = { none: 'Não repetir', daily: 'Diária', weekly: 'Semanal', biweekly: 'Quinzenal', monthly: 'Mensal', custom: 'Dias da semana', interval: 'A cada X dias' };

export function repeats(item, date, base = item.date) {
  const diff = dayNum(date) - dayNum(base);
  if (diff < 0 || (item.until && date > item.until)) return false;
  switch (item.repeat || 'none') {
    case 'none': return diff === 0;
    case 'daily': return true;
    case 'weekly': return diff % 7 === 0;
    case 'biweekly': return diff % 14 === 0;
    case 'monthly': return date.slice(8) === base.slice(8);
    case 'interval': return Number.isSafeInteger(Number(item.interval)) && Number(item.interval) > 0 && diff % Number(item.interval) === 0;
    case 'custom': return (item.days || []).map(String).includes(String(new Date(`${date}T00:00:00Z`).getUTCDay()));
    default: return false;
  }
}

export function validateRange(start, end) {
  const valid = d => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(dayNum(d)) && dayStr(dayNum(d)) === d;
  if (!valid(start) || !valid(end) || start > end) throw new Error('Informe um período válido.');
  if (dayNum(end) - dayNum(start) > 731) throw new Error('Selecione um período de até dois anos.');
}

// Instâncias têm identidade determinística; edições manuais são preservadas entre expansões.
export function expandEvents(data, start, end) {
  validateRange(start, end);
  const next = structuredClone(data);
  const roots = next.events.filter(e => !e.series);
  for (const template of roots) {
    if (!template.repeat || template.repeat === 'none') continue;
    for (let n = dayNum(start); n <= dayNum(end); n++) {
      const date = dayStr(n);
      if (date === template.date || !repeats(template, date) || (template.excluded || []).includes(date)) continue;
      if (next.events.some(e => e.series === template.id && e.date === date)) continue;
      next.events.push({ ...structuredClone(template), id: `${template.id}@${date}`, date, series: template.id, assign: {}, director: '' });
    }
  }
  return next;
}

export function groupKey(data, event) {
  const base = data.events.find(e => e.id === (event.series || event.id)) || event;
  if (base.parent) {
    const root = data.events.find(e => e.id === base.parent);
    if (root) return `${root.id}@${dayStr(dayNum(event.date) - dayNum(base.date) + dayNum(root.date))}`;
  }
  return `${base.id}@${event.date}`;
}
export const groupEvents = (data, event) => data.events.filter(e => groupKey(data, e) === groupKey(data, event));
export function copyScheduleToGroup(data, eventId) {
  const next = structuredClone(data);
  const event = next.events.find(item => item.id === eventId);
  if (!event || (next.events.find(item => item.id === (event.series || event.id)) || event).parent) return next;
  for (const member of groupEvents(next, event)) {
    if (member.id === event.id) continue;
    member.assign = structuredClone(event.assign || {});
    member.director = event.director || '';
  }
  return next;
}
export const overlaps = (a, b) => a.date === b.date && a.start < b.end && b.start < a.end;

export function available(data, person, event, ignored = new Set([event.id])) {
  if (person.active === false) return false;
  // Compatível com os campos usados pelos backups antigos.
  if (data.blocks.some(b => {
    if ((b.person || b.personId) !== person.id) return false;
    const base = b.date || b.from;
    const span = Math.max(0, dayNum(b.to || base) - dayNum(base));
    let matches = false;
    if (!b.repeat || b.repeat === 'none') matches = event.date >= base && event.date <= (b.to || base);
    else for (let n = Math.max(dayNum(base), dayNum(event.date) - span); n <= dayNum(event.date); n++) {
      if (repeats(b, dayStr(n), base)) { matches = true; break; }
    }
    return matches && (!b.start || !b.end || (b.start < event.end && event.start < b.end));
  })) return false;
  return !data.events.some(other => !ignored.has(other.id) && overlaps(event, other)
    && (other.director === person.id || Object.values(other.assign || {}).includes(person.id)));
}

export function musicianScheduleStatus(data, person, event) {
  if (person.active === false) return 'Inativo';
  const members = groupEvents(data, event);
  return members.every(member => available(data, person, member)) ? '' : 'Indisponível';
}

export function warnings(data, event) {
  const messages = [];
  const assigned = Object.values(event.assign || {}).filter(Boolean);
  for (const roleId of event.roles) {
    const person = data.people.find(p => p.id === event.assign?.[roleId]);
    const name = data.roles.find(r => r.id === roleId)?.name || 'Função removida';
    if (!person) messages.push(`${name}: sem músico`);
    else {
      if (!person.roles.includes(roleId)) messages.push(`${person.name}: função incompatível`);
      if (person.active === false) messages.push(`${person.name}: inativo`);
      else if (!available(data, person, event)) messages.push(`${person.name}: indisponibilidade ou conflito`);
    }
  }
  if (new Set(assigned).size < assigned.length) messages.push('Músico em mais de uma função');
  if (!event.director || !assigned.includes(event.director) || !data.people.find(p => p.id === event.director)?.dm) messages.push('Diretor musical não definido');
  return [...new Set(messages)];
}

export function setAssignment(data, eventId, roleId, personId, synchronize = true) {
  const next = structuredClone(data);
  const event = next.events.find(e => e.id === eventId);
  for (const member of synchronize ? groupEvents(next, event) : [event]) {
    member.assign = { ...(member.assign || {}) };
    if (roleId === 'director') member.director = personId;
    else member.assign[roleId] = personId;
    if (!Object.values(member.assign).includes(member.director)) member.director = '';
  }
  return next;
}

export function generateSchedule(data, selectedIds, synchronize = true) {
  const next = structuredClone(data);
  const keys = new Set(next.events.filter(e => selectedIds.includes(e.id)).map(e => groupKey(next, e)));
  const targets = next.events.filter(e => synchronize ? keys.has(groupKey(next, e)) : selectedIds.includes(e.id));
  for (const e of targets) { e.assign = {}; e.director = ''; }
  const counts = Object.fromEntries(next.people.map(p => [p.id, 0]));
  for (const e of next.events) for (const id of new Set(Object.values(e.assign || {}).filter(Boolean))) counts[id] = (counts[id] || 0) + 1;
  for (const key of [...keys].sort()) {
    const members = targets.filter(e => groupKey(next, e) === key);
    const event = members[0];
    const ignored = new Set(members.map(e => e.id));
    if (members.some((a, i) => members.slice(i + 1).some(b => overlaps(a, b)))) continue;
    const candidates = next.people.filter(p => members.every(e => available(next, p, e, ignored)))
      .sort((a, b) => counts[a.id] - counts[b.id] || a.name.localeCompare(b.name, 'pt-BR'));
    // Matching bipartido com remanejamento: não deixa vagas por uma escolha gulosa.
    // Testa cada diretor como semente e prioriza diretor, cobertura e equilíbrio.
    const seeds = [null, ...candidates.filter(p => p.dm).flatMap(p => event.roles.filter(r => p.roles.includes(r)).map(r => ({ p, r })))];
    let best;
    for (const seed of seeds) {
      const match = seed ? { [seed.r]: seed.p.id } : {};
      function place(roleId, seen) {
        for (const p of candidates) {
          if (p.id === seed?.p.id || !p.roles.includes(roleId) || seen.has(p.id)) continue;
          seen.add(p.id);
          const previousRole = Object.keys(match).find(r => match[r] === p.id);
          if (!previousRole || place(previousRole, seen)) { match[roleId] = p.id; return true; }
        }
        return false;
      }
      for (const roleId of event.roles) if (roleId !== seed?.r) place(roleId, new Set());
      const ids = Object.values(match);
      const director = candidates.find(p => p.dm && ids.includes(p.id))?.id || '';
      const score = [director ? 1 : 0, ids.length, -ids.reduce((sum, id) => sum + counts[id], 0)];
      if (!best || score[0] > best.score[0] || (score[0] === best.score[0] && (score[1] > best.score[1] || (score[1] === best.score[1] && score[2] > best.score[2])))) best = { match, director, score };
    }
    for (const id of Object.values(best.match)) counts[id] += members.length;
    for (const member of members) { member.assign = { ...best.match }; member.director = best.director; }
  }
  return next;
}

export function removeRecord(data, collection, id) {
  const next = structuredClone(data);
  if (collection === 'events') {
    const ids = new Set([id, ...next.events.filter(e => e.parent === id && !e.series).map(e => e.id)]);
    next.events = next.events.filter(e => !ids.has(e.id) && !ids.has(e.series));
  } else {
    next[collection] = next[collection].filter(x => x.id !== id);
    if (collection === 'people') {
      next.blocks = next.blocks.filter(b => (b.person || b.personId) !== id);
      for (const e of next.events) {
        for (const role of Object.keys(e.assign || {})) if (e.assign[role] === id) delete e.assign[role];
        if (e.director === id) e.director = '';
      }
    }
    if (collection === 'roles') {
      for (const p of next.people) p.roles = p.roles.filter(r => r !== id);
      for (const e of next.events) { e.roles = e.roles.filter(r => r !== id); delete e.assign?.[id]; }
    }
  }
  return next;
}

export function parseBackup(input) {
  const data = input.data || input;
  for (const key of ['roles', 'people', 'events', 'blocks']) if (!Array.isArray(data[key])) throw new Error('Backup inválido: faltam cadastros obrigatórios.');
  const next = structuredClone(data);
  for (const key of ['roles', 'people', 'events', 'blocks']) {
    const ids = new Set();
    for (const item of next[key]) {
      if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id)) throw new Error(`Backup inválido: identificadores em ${key}.`);
      ids.add(item.id);
      if (key !== 'blocks' && (typeof item.name !== 'string' || !item.name.trim())) throw new Error('Backup inválido: nome ausente.');
    }
  }
  for (const p of next.people) {
    if (!Array.isArray(p.roles)) throw new Error('Backup inválido: funções do músico.');
  }
  for (const e of next.events) {
    if (!Array.isArray(e.roles) || !e.date || !e.start || !e.end || e.end <= e.start) throw new Error('Backup inválido: evento.');
    validateRange(e.date, e.date);
    e.assign ||= {};
    e.director ||= '';
  }
  return next;
}

export function participation(data, startMonth, endMonth, now = new Date(), includeFuture = false) {
  const totals = {};
  for (const e of data.events) {
    const month = e.date.slice(0, 7);
    if (month < startMonth || month > endMonth || (!includeFuture && new Date(`${e.date}T${e.end}`) > now)) continue;
    for (const id of new Set([...Object.values(e.assign || {}), e.director].filter(Boolean))) {
      totals[id] ||= {};
      totals[id][month] = (totals[id][month] || 0) + 1;
    }
  }
  return totals;
}
