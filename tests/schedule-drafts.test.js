import test from 'node:test';
import assert from 'node:assert/strict';
import { copyScheduleToGroup, emptyData, expandEvents, generateSchedule, setAssignment } from '../src/domain.js';
import { applyScheduleDrafts, scheduleSaveDrafts, stageScheduleDrafts } from '../src/scheduleDrafts.js';

function fixture() {
  const event = { id: 'main', date: '2026-12-06', start: '09:00', end: '11:00', roles: ['voice'], assign: {}, director: '' };
  return { ...emptyData(), people: [{ id: 'ana', name: 'Ana', roles: ['voice'], dm: true }], events: [
    event,
    { ...event, id: 'child', parent: 'main', date: '2026-12-08' },
    { ...event, id: 'other', date: '2026-12-13' },
  ] };
}

test('copiar principal usa o rascunho atual e só persiste a escala salva individualmente', () => {
  const saved = fixture();
  const original = structuredClone(saved);
  let preview = setAssignment(saved, 'main', 'voice', 'ana', false);
  preview = setAssignment(preview, 'main', 'director', 'ana', false);
  let drafts = stageScheduleDrafts(saved, preview, ['main'], {});
  const copied = copyScheduleToGroup(preview, 'main');
  drafts = stageScheduleDrafts(saved, copied, ['child'], drafts, true);
  assert.deepEqual(saved, original);
  assert.deepEqual(preview.events[1].assign, {});
  assert.deepEqual(copied.events[1].assign, { voice: 'ana' });
  assert.equal(copied.events[1].director, 'ana');
  assert.deepEqual(copied.events[2], saved.events[2]);
  assert.notEqual(copied.events[0].assign, copied.events[1].assign);
  const committed = applyScheduleDrafts(saved, scheduleSaveDrafts(drafts.child[0]));
  assert.deepEqual(committed.events[0], saved.events[0]);
  assert.equal(committed.events[1].assign.voice, 'ana');
  assert.equal(committed.events[1].director, 'ana');
  assert.ok(drafts.main);
});

test('copiar escala vazia substitui atribuições e diretor do destino sem alterar seus dados cadastrais', () => {
  const saved = fixture();
  saved.events[1].assign = { voice: 'ana' };
  saved.events[1].director = 'ana';
  const changed = copyScheduleToGroup(saved, 'main');
  assert.deepEqual(changed.events[1], { ...saved.events[1], assign: {}, director: '' });
  const drafts = stageScheduleDrafts(saved, changed, ['child'], {}, true);
  assert.ok(drafts.child);
  assert.equal(saved.events[1].director, 'ana');
  assert.deepEqual(copyScheduleToGroup(saved, 'child'), saved);
});

test('copiar ocorrência principal só afeta os filhos do mesmo ciclo', () => {
  const saved = fixture();
  saved.events[0].repeat = 'weekly';
  saved.events[1].repeat = 'weekly';
  const expanded = expandEvents(saved, '2026-12-06', '2026-12-22');
  const preview = setAssignment(expanded, 'main@2026-12-13', 'voice', 'ana', false);
  const copied = copyScheduleToGroup(preview, 'main@2026-12-13');
  assert.equal(copied.events.find(event => event.id === 'child@2026-12-15').assign.voice, 'ana');
  for (const event of copied.events.filter(event => !['main@2026-12-13', 'child@2026-12-15'].includes(event.id))) {
    assert.deepEqual(event, expanded.events.find(item => item.id === event.id));
  }
});

test('editar filha altera somente seu rascunho e não altera os dados salvos', () => {
  const saved = fixture();
  const original = structuredClone(saved);
  const changed = setAssignment(saved, 'child', 'voice', 'ana', false);
  const drafts = stageScheduleDrafts(saved, changed, ['child'], {});
  const preview = applyScheduleDrafts(saved, drafts);
  assert.equal(Object.keys(drafts).length, 1);
  assert.deepEqual(preview.events[0].assign, {});
  assert.equal(preview.events[1].assign.voice, 'ana');
  assert.deepEqual(saved, original);
});

test('salvar um evento não inclui rascunhos de outros eventos', () => {
  const saved = fixture();
  const first = setAssignment(saved, 'main', 'voice', 'ana');
  let drafts = stageScheduleDrafts(saved, first, ['main'], {});
  const second = setAssignment(applyScheduleDrafts(saved, drafts), 'other', 'voice', 'ana');
  drafts = stageScheduleDrafts(saved, second, ['other'], drafts);
  const key = 'main';
  const committed = applyScheduleDrafts(saved, { [key]: drafts[key] });
  assert.equal(committed.events[0].assign.voice, 'ana');
  assert.deepEqual(committed.events[2].assign, {});
  delete drafts[key];
  assert.equal(applyScheduleDrafts(committed, drafts).events[2].assign.voice, 'ana');
});

test('voltar às atribuições originais remove o rascunho', () => {
  const saved = fixture();
  const changed = setAssignment(saved, 'main', 'voice', 'ana');
  const drafts = stageScheduleDrafts(saved, changed, ['main'], {});
  const reverted = setAssignment(changed, 'main', 'voice', '');
  assert.deepEqual(stageScheduleDrafts(saved, reverted, ['main'], drafts), {});
});

test('auto preencher grupo gera rascunhos separados que precisam ser salvos individualmente', () => {
  const saved = fixture();
  const changed = generateSchedule(saved, ['main', 'child']);
  const drafts = stageScheduleDrafts(saved, changed, ['main', 'child'], {});
  assert.deepEqual(Object.keys(drafts), ['main', 'child']);
  const selected = scheduleSaveDrafts(changed.events[0]);
  const committed = applyScheduleDrafts(saved, selected);
  assert.deepEqual(Object.keys(selected), ['main']);
  assert.equal(committed.events[0].assign.voice, 'ana');
  assert.deepEqual(committed.events[1].assign, {});
  assert.equal(committed.events[1].director, '');
  assert.deepEqual(committed.events[2].assign, {});
  assert.deepEqual(saved.events[0].assign, {});
});

test('salvar principal preserva a filha e remove apenas o rascunho salvo', () => {
  const saved = fixture();
  let changed = setAssignment(saved, 'main', 'voice', 'ana', false);
  changed = setAssignment(changed, 'child', 'voice', 'ana', false);
  const drafts = stageScheduleDrafts(saved, changed, ['main', 'child'], {});
  const selected = scheduleSaveDrafts(changed.events[0]);
  const committed = applyScheduleDrafts(saved, selected);
  assert.deepEqual(committed.events[1].assign, {});
  for (const id of Object.keys(selected)) delete drafts[id];
  assert.equal(drafts.main, undefined);
  assert.ok(drafts.child);
  assert.deepEqual(stageScheduleDrafts(committed, committed, ['main'], drafts), drafts);
});

test('salvar filha aplica somente suas alterações', () => {
  const saved = fixture();
  const changed = setAssignment(saved, 'child', 'voice', 'ana', false);
  const selected = scheduleSaveDrafts(changed.events[1]);
  const committed = applyScheduleDrafts(saved, selected);
  assert.deepEqual(Object.keys(selected), ['child']);
  assert.deepEqual(committed.events[0].assign, {});
  assert.equal(committed.events[1].assign.voice, 'ana');
});

test('auto preencher só gera um rascunho, incluindo o diretor musical', () => {
  const saved = fixture();
  const changed = generateSchedule(saved, ['main']);
  const drafts = stageScheduleDrafts(saved, changed, ['main'], {});
  assert.deepEqual(saved.events[0].assign, {});
  assert.equal(saved.events[0].director, '');
  const preview = applyScheduleDrafts(saved, drafts);
  assert.equal(preview.events[0].director, 'ana');
  const cleared = structuredClone(preview);
  for (const event of cleared.events.slice(0, 2)) { event.assign = {}; event.director = ''; }
  assert.deepEqual(stageScheduleDrafts(saved, cleared, ['main'], drafts), {});
});

test('auto preencher somente uma escala respeita apenas sua disponibilidade e não altera as demais', () => {
  const saved = fixture();
  saved.blocks.push({ id: 'block', person: 'ana', from: '2026-12-08', to: '2026-12-08' });
  const changed = generateSchedule(saved, ['main'], false);
  assert.equal(changed.events[0].assign.voice, 'ana');
  assert.deepEqual(changed.events[1].assign, {});
  assert.deepEqual(changed.events[2].assign, {});
  assert.deepEqual(saved.events[0].assign, {});
});

test('limpar cria rascunho vazio sem persistir nem afetar outras escalas', () => {
  const saved = fixture();
  saved.events[0].assign = { voice: 'ana' };
  saved.events[0].director = 'ana';
  const cleared = structuredClone(saved);
  cleared.events[0].assign = {};
  cleared.events[0].director = '';
  const drafts = stageScheduleDrafts(saved, cleared, ['main'], {}, true);
  assert.ok(drafts.main);
  assert.equal(saved.events[0].assign.voice, 'ana');
  assert.equal(saved.events[0].director, 'ana');
  const committed = applyScheduleDrafts(saved, scheduleSaveDrafts(drafts.main[0]));
  assert.deepEqual(committed.events[0].assign, {});
  assert.equal(committed.events[0].director, '');
  assert.deepEqual(committed.events[1], saved.events[1]);
});

test('limpar uma escala já vazia também disponibiliza o botão Salvar', () => {
  const saved = fixture();
  assert.ok(stageScheduleDrafts(saved, saved, ['main'], {}, true).main);
});

test('rascunhos de ocorrências preservam dados cadastrais e podem materializar recorrências', () => {
  const saved = fixture();
  saved.events[0].repeat = 'weekly';
  const expanded = expandEvents(saved, '2026-12-06', '2026-12-20');
  const changed = setAssignment(expanded, 'main@2026-12-20', 'voice', 'ana');
  const drafts = stageScheduleDrafts(expanded, changed, ['main@2026-12-20'], {});
  saved.events[0].name = 'Nome atualizado';
  const committed = applyScheduleDrafts(saved, drafts);
  assert.equal(committed.events[0].name, 'Nome atualizado');
  assert.equal(committed.events.find(e => e.id === 'main@2026-12-20').assign.voice, 'ana');
  assert.equal(saved.events.length, 3);
});
