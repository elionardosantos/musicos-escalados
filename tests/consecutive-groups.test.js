import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyData, expandEvents, generateSchedule } from '../src/domain.js';

const event = (id, date, assign = {}, extra = {}) => ({ id, date, start: '09:00', end: '11:00', roles: ['voice'], assign, director: '', ...extra });
const fixture = () => ({ ...emptyData(), people: ['ana', 'bia', 'clara'].map(id => ({ id, name: id, roles: ['voice'], dm: true })), events: [
  event('previous', '2026-12-06', { voice: 'ana' }),
  event('target', '2026-12-13'),
  event('following', '2026-12-20', { voice: 'bia' }),
] });

test('auto preencher exclui músicos dos grupos anterior e seguinte sem alterar dados salvos', () => {
  const data = fixture();
  const original = structuredClone(data);
  const next = generateSchedule(data, ['target'], false);
  assert.equal(next.events[1].assign.voice, 'clara');
  assert.equal(next.events[1].director, 'clara');
  assert.deepEqual(next.events[0], data.events[0]);
  assert.deepEqual(next.events[2], data.events[2]);
  assert.deepEqual(data, original);
});

test('sem substituto elegível, a função fica vazia em vez de repetir músico', () => {
  const data = fixture();
  data.people = data.people.slice(0, 2);
  const next = generateSchedule(data, ['target'], false);
  assert.deepEqual(next.events[1].assign, {});
  assert.equal(next.events[1].director, '');
});

test('restrição inclui músicos e diretor dos filhos do grupo vizinho', () => {
  const data = fixture();
  data.events[0].assign = {};
  data.events[2].assign = {};
  data.events.push(event('child', '2026-12-08', { voice: 'ana' }, { parent: 'previous', director: 'bia' }));
  assert.equal(generateSchedule(data, ['target'], false).events[1].assign.voice, 'clara');
});

test('músico pode repetir dentro do mesmo grupo sem alterar as outras escalas', () => {
  const data = fixture();
  data.events[0].assign = {};
  data.events[2].assign = {};
  data.people = data.people.slice(0, 1);
  data.events.push(event('child', '2026-12-15', { voice: 'ana' }, { parent: 'target' }));
  const next = generateSchedule(data, ['target'], false);
  assert.equal(next.events[1].assign.voice, 'ana');
  assert.deepEqual(next.events[3], data.events[3]);
});

test('lote segue a cronologia, alterna grupos consecutivos e permite voltar após um intervalo', () => {
  const data = fixture();
  data.people = data.people.slice(0, 2);
  // IDs em ordem inversa à cronologia não devem mudar a ordem do preenchimento.
  data.events = [event('a', '2026-12-20'), event('z', '2026-12-06'), event('m', '2026-12-13')];
  const next = generateSchedule(data, ['a', 'm', 'z'], false);
  const first = next.events[1].assign.voice;
  const second = next.events[2].assign.voice;
  const third = next.events[0].assign.voice;
  assert.ok(first && second && third);
  assert.notEqual(first, second);
  assert.notEqual(second, third);
  assert.equal(first, third);
});

test('ocorrências recorrentes são grupos distintos e também impedem repetição consecutiva', () => {
  const data = fixture();
  data.events = [event('weekly', '2026-12-06', { voice: 'ana' }, { repeat: 'weekly' })];
  const expanded = expandEvents(data, '2026-12-06', '2026-12-20');
  const next = generateSchedule(expanded, ['weekly@2026-12-13'], false);
  assert.notEqual(next.events.find(e => e.id === 'weekly@2026-12-13').assign.voice, 'ana');
});
