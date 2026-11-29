import test from 'node:test';
import assert from 'node:assert/strict';
import { available, emptyData, generateSchedule, musicianScheduleStatus, warnings } from '../src/domain.js';

function fixture() {
  return { ...emptyData(),
    roles: [{ id: 'voice', name: 'Voz' }],
    people: [{ id: 'ana', name: 'Ana', roles: ['voice'], dm: true }],
    events: [{ id: 'main', date: '2026-12-06', start: '09:00', end: '11:00', roles: ['voice'], assign: {}, director: '' }],
  };
}

test('cadastros antigos são ativos por padrão; inativos são identificados e não escalados automaticamente', () => {
  const data = fixture();
  const person = data.people[0];
  const event = data.events[0];
  assert.equal(musicianScheduleStatus(data, person, event), '');
  person.active = false;
  assert.equal(musicianScheduleStatus(data, person, event), 'Inativo');
  assert.equal(available(data, person, event), false);
  assert.deepEqual(generateSchedule(data, ['main']).events[0].assign, {});
  event.assign.voice = person.id;
  assert.ok(warnings(data, event).includes('Ana: inativo'));
});

test('indisponibilidade em filho é sinalizada também no principal', () => {
  const data = fixture();
  data.events.push({ ...data.events[0], id: 'child', parent: 'main', date: '2026-12-08' });
  data.blocks.push({ id: 'block', person: 'ana', from: '2026-12-08', to: '2026-12-08' });
  for (const event of data.events) assert.equal(musicianScheduleStatus(data, data.people[0], event), 'Indisponível');
});

test('a própria atribuição não é conflito; outro evento simultâneo é', () => {
  const data = fixture();
  const event = data.events[0];
  event.assign.voice = 'ana';
  event.director = 'ana';
  assert.equal(musicianScheduleStatus(data, data.people[0], event), '');
  data.events.push({ ...event, id: 'other' });
  assert.equal(musicianScheduleStatus(data, data.people[0], event), 'Indisponível');
});

test('bloqueios recorrentes respeitam datas e horários', () => {
  const data = fixture();
  data.blocks.push({ id: 'block', person: 'ana', from: '2026-11-29', to: '2026-11-29', repeat: 'weekly', start: '10:00', end: '12:00' });
  assert.equal(musicianScheduleStatus(data, data.people[0], data.events[0]), 'Indisponível');
  data.blocks[0].start = '11:00';
  assert.equal(musicianScheduleStatus(data, data.people[0], data.events[0]), '');
});
