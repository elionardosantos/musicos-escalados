import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyData, expandEvents, groupWeeklySchedule } from '../src/domain.js';

test('cada principal inicia seu grupo, seguido pelos filhos em ordem cronológica', () => {
  const events = [
    { id: 'child-late', parent: 'root', date: '2026-12-08', start: '18:00' },
    { id: 'other', date: '2026-12-06', start: '10:00' },
    { id: 'child-early', parent: 'root', date: '2026-12-05', start: '09:00' },
    { id: 'root', date: '2026-12-06', start: '09:00' },
  ];
  const original = structuredClone(events);
  const groups = groupWeeklySchedule({ events }, events);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].start, '2026-12-06');
  assert.deepEqual(groups[0].events.map(e => e.id), ['root', 'child-early', 'child-late']);
  assert.deepEqual(groups[1].events.map(e => e.id), ['other']);
  assert.deepEqual(events, original);
});

test('recorrências preservam os ciclos mesmo com filhos em outra semana', () => {
  const data = { ...emptyData(), events: [
    { id: 'root', date: '2026-12-06', start: '09:00', repeat: 'weekly' },
    { id: 'child', parent: 'root', date: '2026-12-08', start: '18:00', repeat: 'weekly' },
  ] };
  const expanded = expandEvents(data, '2026-12-06', '2026-12-15');
  const groups = groupWeeklySchedule(expanded, expanded.events);
  assert.deepEqual(groups.map(g => g.start), ['2026-12-06', '2026-12-13']);
  assert.deepEqual(groups[1].events.map(e => e.id), ['root@2026-12-13', 'child@2026-12-15']);
});

test('período sem principal visível usa a data do primeiro filho e aceita lista vazia', () => {
  const events = [
    { id: 'root', date: '2026-12-06', start: '09:00' },
    { id: 'child', parent: 'root', date: '2026-12-08', start: '18:00' },
  ];
  assert.equal(groupWeeklySchedule({ events }, [events[1]])[0].start, '2026-12-08');
  assert.deepEqual(groupWeeklySchedule({ events }, []), []);
});
