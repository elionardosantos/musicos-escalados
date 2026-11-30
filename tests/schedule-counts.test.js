import test from 'node:test';
import assert from 'node:assert/strict';
import { applyScheduleDrafts } from '../src/scheduleDrafts.js';
import { emptyData, expandEvents, scheduleCounts } from '../src/domain.js';

test('conta uma participação por evento, sem duplicar funções ou direção musical', () => {
  assert.deepEqual(scheduleCounts([
    { assign: { voice: 'ana', guitar: 'ana', bass: 'bia', drums: '' }, director: 'ana' },
    { assign: { voice: 'ana' }, director: 'bia' },
    {},
  ]), { ana: 2, bia: 2 });
  assert.deepEqual(scheduleCounts([]), {});
});

test('conta somente eventos do período, incluindo recorrências e alterações não salvas', () => {
  const data = { ...emptyData(), events: [
    { id: 'weekly', date: '2026-12-01', repeat: 'weekly', assign: { voice: 'ana' }, director: '' },
    { id: 'outside', date: '2027-01-01', assign: { voice: 'ana' } },
  ] };
  const expanded = expandEvents(data, '2026-12-01', '2026-12-08');
  const draft = applyScheduleDrafts(expanded, {
    'weekly@2026-12-08': [{ id: 'weekly@2026-12-08', assign: { voice: 'bia' }, director: '' }],
  });
  const inRange = source => source.events.filter(event => event.date >= '2026-12-01' && event.date <= '2026-12-08');
  assert.deepEqual(scheduleCounts(inRange(draft)), { ana: 1, bia: 1 });
  assert.deepEqual(scheduleCounts(inRange(expanded)), { ana: 1 });
});
