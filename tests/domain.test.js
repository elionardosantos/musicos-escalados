import test from 'node:test';
import assert from 'node:assert/strict';
import { available, emptyData, expandEvents, generateSchedule, parseBackup, participation, removeRecord, repeats, setAssignment, validateRange, warnings } from '../src/domain.js';

const event = (values = {}) => ({ id: 'e', name: 'Culto', date: '2026-11-01', start: '09:00', end: '11:00', roles: ['v', 'g'], assign: {}, director: '', repeat: 'none', ...values });
const fixture = () => ({ ...emptyData(), roles: [{ id: 'v', name: 'Voz' }, { id: 'g', name: 'Guitarra' }], people: [{ id: 'a', name: 'Ana', roles: ['v', 'g'], dm: true }, { id: 'b', name: 'Bia', roles: ['v'], dm: false }], events: [event()] });

test('recorrências e intervalos inválidos', () => {
  assert.ok(repeats({ date: '2026-11-01', repeat: 'weekly' }, '2026-11-08'));
  assert.ok(!repeats({ date: '2026-11-01', repeat: 'weekly', until: '2026-11-07' }, '2026-11-08'));
  assert.ok(!repeats({ date: '2026-11-01', repeat: 'interval', interval: 0 }, '2026-11-08'));
  assert.ok(repeats({ date: '2026-11-01', repeat: 'custom', days: ['1'] }, '2026-11-02'));
  assert.throws(() => validateRange('2026-02-30', '2026-03-01'));
  assert.throws(() => validateRange('2026-11-02', '2026-11-01'));
});
test('expandir não duplica ocorrências nem perde edições manuais', () => {
  const data = fixture(); data.events[0].repeat = 'weekly';
  const expanded = expandEvents(data, '2026-11-01', '2026-11-30');
  assert.equal(expanded.events.length, 5);
  expanded.events[1].assign.v = 'b';
  const twice = expandEvents(expanded, '2026-11-01', '2026-11-30');
  assert.equal(twice.events.length, 5);
  assert.equal(twice.events[1].assign.v, 'b');
  assert.equal(data.events.length, 1);
});
test('matching preenche todas as funções sem duplicar músico e encontra diretor', () => {
  const data = fixture();
  const next = generateSchedule(data, ['e']);
  assert.deepEqual(next.events[0].assign, { v: 'b', g: 'a' });
  assert.equal(next.events[0].director, 'a');
  assert.equal(warnings(next, next.events[0]).length, 0);
  assert.deepEqual(data.events[0].assign, {});
});
test('indisponibilidade recorrente de vários dias é respeitada', () => {
  const data = fixture();
  data.blocks.push({ id: 'block', person: 'a', from: '2026-10-31', to: '2026-11-02', repeat: 'weekly' });
  assert.equal(available(data, data.people[0], event({ date: '2026-11-09' })), false);
  assert.equal(available(data, data.people[0], event({ date: '2026-11-10' })), true);
  const next = generateSchedule(data, ['e']);
  assert.ok(!Object.values(next.events[0].assign).includes('a'));
});
test('conflitos de horário impedem escala dupla', () => {
  const data = fixture();
  data.events.push(event({ id: 'other', assign: { v: 'a' } }));
  assert.equal(available(data, data.people[0], data.events[0]), false);
  assert.equal(available(data, data.people[0], event({ start: '11:00', end: '12:00' })), true);
});
test('grupos sincronizam equipe e respeitam indisponibilidade dos filhos', () => {
  const data = fixture();
  data.events.push(event({ id: 'child', parent: 'e', date: '2026-11-02' }));
  const manual = setAssignment(data, 'e', 'v', 'b');
  assert.equal(manual.events[1].assign.v, 'b');
  data.blocks.push({ id: 'block', person: 'a', from: '2026-11-02', to: '2026-11-02' });
  const next = generateSchedule(data, ['e']);
  assert.deepEqual(next.events[0].assign, next.events[1].assign);
  assert.ok(!Object.values(next.events[0].assign).includes('a'));
});
test('grupo com eventos simultâneos não recebe equipe conflitante', () => {
  const data = fixture(); data.events.push(event({ id: 'child', parent: 'e' }));
  const next = generateSchedule(data, ['e']);
  assert.deepEqual(next.events[0].assign, {});
});
test('exclusão de músico limpa vínculos e exclusão de principal remove grupo', () => {
  const data = fixture(); data.events[0].assign = { v: 'a' }; data.events[0].director = 'a';
  data.blocks.push({ id: 'block', person: 'a' });
  const next = removeRecord(data, 'people', 'a');
  assert.equal(next.blocks.length, 0); assert.deepEqual(next.events[0].assign, {}); assert.equal(next.events[0].director, '');
  data.events.push(event({ id: 'child', parent: 'e' }), event({ id: 'occurrence', series: 'e' }));
  assert.equal(removeRecord(data, 'events', 'e').events.length, 0);
});
test('backup aceita formato legado e rejeita estruturas inválidas', () => {
  assert.deepEqual(parseBackup(fixture()), fixture());
  assert.deepEqual(parseBackup({ version: 1, data: fixture() }), fixture());
  assert.throws(() => parseBackup({ events: [] }));
  const invalid = fixture(); invalid.people.push(invalid.people[0]); assert.throws(() => parseBackup(invalid));
});
test('relatório conta uma participação por evento encerrado', () => {
  const data = fixture(); data.events[0].assign = { v: 'a', g: 'a' }; data.events[0].director = 'a';
  data.events.push(event({ id: 'future', date: '2027-11-01', assign: { v: 'a' } }));
  assert.deepEqual(participation(data, '2026-11', '2027-11', new Date('2026-11-20')), { a: { '2026-11': 1 } });
});

test('relatório permite incluir escalas futuras respeitando o período e sem duplicar participações', () => {
  const data = fixture();
  data.events[0].assign = { v: 'a', g: 'a' };
  data.events[0].director = 'a';
  data.events.push(event({ id: 'future', date: '2027-11-01', assign: { v: 'a', g: 'a' }, director: 'a' }));
  const now = new Date('2026-11-20');
  assert.deepEqual(participation(data, '2026-11', '2027-11', now, true), { a: { '2026-11': 1, '2027-11': 1 } });
  assert.deepEqual(participation(data, '2026-11', '2026-11', now, true), { a: { '2026-11': 1 } });
  assert.deepEqual(participation(data, '2027-11', '2027-11', now, false), {});
});

test('auto preencher sempre escolhe o menos escalado, independentemente do sorteio', t => {
  const data = fixture();
  data.events[0].roles = ['v'];
  data.people.forEach(p => { p.dm = true; });
  data.events.push(event({ id: 'past', date: '2026-10-01', assign: { v: 'a' } }));
  data.events.push(event({ id: 'spacer', date: '2026-10-31' }));
  t.mock.method(Math, 'random', () => 0.99);
  assert.equal(generateSchedule(data, ['e'], true, '2026-11-01').events[0].assign.v, 'b');
  Math.random.mock.mockImplementation(() => 0);
  assert.equal(generateSchedule(data, ['e'], true, '2026-11-01').events[0].assign.v, 'b');
});

test('empates são sorteados em vez de resolvidos por nome ou ordem de cadastro', t => {
  const data = fixture();
  data.events[0].roles = ['v'];
  data.people.forEach(p => { p.dm = true; });
  t.mock.method(Math, 'random', () => 0.99);
  assert.equal(generateSchedule(data, ['e']).events[0].assign.v, 'a');
  Math.random.mock.mockImplementation(() => 0);
  assert.equal(generateSchedule(data, ['e']).events[0].assign.v, 'b');
});

test('contagem inclui o limite de 60 dias, hoje e escalas futuras sem limite final', () => {
  for (const date of ['2026-09-02', '2026-09-17', '2026-11-01', '2035-01-01']) {
    const data = fixture();
    data.events[0].roles = ['v'];
    data.people.forEach(p => { p.dm = true; });
    data.events.push(event({ id: 'history', date, assign: { v: 'a' } }));
    data.events.push(event({ id: 'before', date: '2026-10-31' }), event({ id: 'after', date: '2026-11-02' }));
    assert.equal(generateSchedule(data, ['e'], true, '2026-11-01').events[0].assign.v, 'b');
  }
});

test('escalas anteriores aos últimos 60 dias não influenciam a escolha', t => {
  const data = fixture();
  data.events[0].roles = ['v'];
  data.people.forEach(p => { p.dm = true; });
  data.events.push(event({ id: 'old', date: '2026-09-01', assign: { v: 'a' } }));
  data.events.push(event({ id: 'spacer', date: '2026-10-31' }));
  t.mock.method(Math, 'random', () => 0.99);
  assert.equal(generateSchedule(data, ['e'], true, '2026-11-01').events[0].assign.v, 'a');
  Math.random.mock.mockImplementation(() => 0);
  assert.equal(generateSchedule(data, ['e'], true, '2026-11-01').events[0].assign.v, 'b');
});

test('matching minimiza a soma das participações sem perder cobertura ou diretor', () => {
  const data = fixture();
  data.people = [
    { id: 'a', name: 'Ana', roles: ['v', 'g'], dm: true },
    { id: 'b', name: 'Bia', roles: ['v'], dm: true },
    { id: 'c', name: 'Clara', roles: ['g'], dm: true },
  ];
  for (let i = 0; i < 3; i++) data.events.push(event({ id: `past-${i}`, date: `2026-10-0${i + 1}`, assign: { v: i === 0 ? 'b' : 'c' } }));
  data.events.push(event({ id: 'spacer', date: '2026-10-31' }));
  const next = generateSchedule(data, ['e'], true, '2026-11-01');
  assert.deepEqual(next.events[0].assign, { v: 'b', g: 'a' });
  assert.ok(next.events[0].director);
});

test('preenchimento em lote atualiza contagem e conta cada músico uma vez por evento', () => {
  const data = fixture();
  data.people.forEach(p => { p.dm = true; });
  data.events = [
    event({ roles: ['v'] }),
    event({ id: 'second', date: '2026-11-08', roles: ['v'] }),
    event({ id: 'past', date: '2026-10-01', assign: { v: 'a', g: 'a' }, director: 'a' }),
    event({ id: 'past-b', date: '2026-10-02', assign: { v: 'b' } }),
  ];
  const next = generateSchedule(data, ['e', 'second'], false, '2026-11-01');
  assert.notEqual(next.events[0].assign.v, next.events[1].assign.v);
});
