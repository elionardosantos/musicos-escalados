import { useState } from 'react';
import { dayNum, dayStr, frequencies, today, uid, validateRange } from '../domain';
import Modal from './Modal';

export default function RecordEditor({ collection, record, data, save, close, busy = false, saveError = '' }) {
  const [repeat, setRepeat] = useState(record.repeat || 'none');
  const [roles, setRoles] = useState(record.roles || []);
  const [parent, setParent] = useState(record.parent || '');
  const [children, setChildren] = useState(data.events.filter(e => record.id && e.parent === record.id && !e.series).map(e => ({ ...e, offset: dayNum(e.date) - dayNum(record.date) })));
  const [error, setError] = useState('');
  const root = data.events.find(e => e.id === parent);
  const effectiveRoles = root ? root.roles : roles;
  const isEvent = collection === 'events';
  const isBlock = collection === 'blocks';
  const recurrence = (isEvent && !parent) || isBlock;
  function changeChild(index, key, value) { setChildren(list => list.map((x, i) => i === index ? { ...x, [key]: value } : x)); }
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    const f = new FormData(event.currentTarget);
    const text = key => String(f.get(key) || '').trim();
    try {
      const item = { ...record, id: record.id || uid() };
      if (!isBlock) {
        item.name = text('name');
        if (!item.name) throw new Error('Informe o nome.');
      }
      if (collection === 'people') {
        item.roles = roles; item.dm = f.has('dm'); item.active = f.has('active');
        if (!roles.length) throw new Error('Selecione pelo menos uma função.');
      }
      if (isEvent) {
        Object.assign(item, { date: text('date'), start: text('start'), end: text('end'), roles: effectiveRoles, parent, assign: { ...(record.assign || {}) }, director: record.director || '' });
        validateRange(item.date, item.date);
        if (!item.start || !item.end || item.end <= item.start) throw new Error('O fim deve ser posterior ao início (no mesmo dia).');
        if (!effectiveRoles.length) throw new Error('Selecione pelo menos uma função.');
        for (const r of Object.keys(item.assign)) if (!effectiveRoles.includes(r)) delete item.assign[r];
        if (!Object.values(item.assign).includes(item.director)) item.director = '';
      }
      if (isBlock) {
        Object.assign(item, { person: text('person'), from: text('from'), to: text('to') });
        if (!data.people.some(p => p.id === item.person)) throw new Error('Selecione um músico.');
        validateRange(item.from, item.to);
      }
      if (recurrence) {
        Object.assign(item, { repeat, until: text('until'), days: f.getAll('days'), interval: Number(f.get('interval') || 1) });
        const base = item.date || item.from;
        if (item.until) validateRange(base, item.until);
        if (repeat === 'interval' && (!Number.isSafeInteger(item.interval) || item.interval < 1)) throw new Error('Informe um intervalo inteiro maior que zero.');
        if (repeat === 'custom' && !item.days.length) throw new Error('Selecione os dias da semana.');
      }
      if (isEvent && parent) {
        if (!root || root.parent || root.series || root.id === item.id || dayNum(item.date) - dayNum(root.date) < 0 || dayNum(item.date) - dayNum(root.date) > 6) throw new Error('O filho deve começar entre a data do principal e os seis dias seguintes.');
        if (!['none', 'weekly', undefined].includes(root.repeat)) throw new Error('O principal deve ter recorrência semanal ou não repetir.');
        item.repeat = root.repeat || 'none';
        item.until = root.until ? dayStr(dayNum(root.until) + dayNum(item.date) - dayNum(root.date)) : '';
        item.assign = { ...root.assign }; item.director = root.director || '';
      }
      if (children.length && !['none', 'weekly'].includes(repeat)) throw new Error('Grupos de eventos devem usar recorrência semanal ou não repetir.');
      const next = structuredClone(data);
      if (isEvent && record.id && !window.confirm('Salvar evento? As ocorrências futuras geradas e suas escalas serão recriadas. Exporte um backup antes se necessário.')) return;
      // Eventos passados materializados são mantidos para preservar os relatórios históricos.
      if (isEvent) {
        const affected = new Set([item.id, ...data.events.filter(e => e.parent === item.id && !e.series).map(e => e.id)]);
        next.events = next.events.filter(e => !(affected.has(e.series) && e.date >= today()));
      }
      const index = next[collection].findIndex(x => x.id === item.id);
      if (index < 0) next[collection].push(item); else next[collection][index] = item;
      if (isEvent && !parent) {
        const previous = new Set(data.events.filter(e => e.parent === item.id && !e.series).map(e => e.id));
        const kept = new Set(children.map(c => c.id));
        next.events = next.events.filter(e => !(previous.has(e.id) || (previous.has(e.series) && !kept.has(e.series))));
        for (const child of children) {
          const offset = Number(child.offset);
          if (!child.name.trim() || !Number.isInteger(offset) || offset < 0 || offset > 6 || !child.start || !child.end || child.end <= child.start) throw new Error('Confira nome, horários e intervalo (0 a 6 dias) dos filhos.');
          const copy = { ...child, parent: item.id, date: dayStr(dayNum(item.date) + offset), roles: [...item.roles], repeat: item.repeat || 'none', until: item.until ? dayStr(dayNum(item.until) + offset) : '', assign: { ...item.assign }, director: item.director, excluded: [] };
          delete copy.offset;
          next.events.push(copy);
        }
      }
      if (await save(next)) close();
    } catch (e) { setError(e.message); }
  }
  const titles = { roles: ['Nova função', 'Editar função'], people: ['Novo músico', 'Editar músico'], events: ['Novo evento', 'Editar evento'], blocks: ['Nova indisponibilidade', 'Editar indisponibilidade'] };
  return <Modal title={titles[collection][record.id ? 1 : 0]} className="record-modal" busy={busy} close={close}>
    <form onSubmit={submit}><fieldset disabled={busy} className="borderless record-fields">
      {!isBlock && <label>Nome<input name="name" defaultValue={record.name || ''} required maxLength={160} /></label>}
      {isEvent && <>
        <label>Data inicial<input name="date" type="date" defaultValue={record.date || today()} required /></label><label>Início<input name="start" type="time" defaultValue={record.start || '09:00'} required /></label><label>Fim<input name="end" type="time" defaultValue={record.end || '11:00'} required /></label>
        {!children.length && <label>Vincular a evento principal<select value={parent} onChange={e => setParent(e.target.value)}><option value="">Evento independente / principal</option>{data.events.filter(e => !e.series && !e.parent && e.id !== record.id).map(e => <option key={e.id} value={e.id}>{e.name} · {e.date}</option>)}</select></label>}
      </>}
      {(isEvent || collection === 'people') && <fieldset className="full"><legend>Funções {parent && '(herdadas do principal)'}</legend>{data.roles.map(r => <label key={r.id} className="check"><input type="checkbox" checked={effectiveRoles.includes(r.id)} disabled={!!parent} onChange={e => setRoles(list => e.target.checked ? [...list, r.id] : list.filter(id => id !== r.id))} />{r.name}</label>)}{!data.roles.length && <p>Cadastre funções antes de continuar.</p>}</fieldset>}
      {collection === 'people' && <label className="check"><input name="dm" type="checkbox" defaultChecked={record.dm || false} />Pode ser diretor musical</label>}
      {collection === 'people' && <label className="check"><input name="active" type="checkbox" defaultChecked={record.active !== false} />Músico ativo</label>}
      {isBlock && <>
        <label>Músico<select name="person" defaultValue={record.person || record.personId || ''} required><option value="">Selecione</option>{data.people.map(p => <option value={p.id} key={p.id}>{p.name}</option>)}</select></label><label>De<input name="from" type="date" defaultValue={record.from || record.date || today()} required /></label><label>Até<input name="to" type="date" defaultValue={record.to || record.from || today()} required /></label>
      </>}
      {recurrence && <>
        <label>Recorrência<select value={repeat} onChange={e => setRepeat(e.target.value)}>{Object.entries(frequencies).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        {repeat !== 'none' && <label>Repetir até (opcional)<input name="until" type="date" defaultValue={record.until || ''} /></label>}
        {repeat === 'interval' && <label>Intervalo em dias<input name="interval" type="number" min="1" step="1" defaultValue={record.interval || 1} required /></label>}
        {repeat === 'custom' && <fieldset className="full"><legend>Dias da semana</legend>{['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((day, i) => <label className="check" key={day}><input name="days" type="checkbox" value={i} defaultChecked={(record.days || []).map(String).includes(String(i))} />{day}</label>)}</fieldset>}
      </>}
      {isEvent && !parent && <div className="full"><h3>Eventos filhos — mesma equipe no ciclo</h3><p className="muted">Use recorrência semanal para repetir o grupo. Os filhos ocorrem de 0 a 6 dias após o principal.</p>{children.map((child, i) => <div className="child-row" key={child.id}><label>Nome<input value={child.name} onChange={e => changeChild(i, 'name', e.target.value)} required /></label><label>Dias após<input type="number" min="0" max="6" step="1" value={child.offset} onChange={e => changeChild(i, 'offset', e.target.value)} required /></label><label>Início<input type="time" value={child.start} onChange={e => changeChild(i, 'start', e.target.value)} required /></label><label>Fim<input type="time" value={child.end} onChange={e => changeChild(i, 'end', e.target.value)} required /></label><button type="button" className="danger" onClick={() => setChildren(list => list.filter((_, n) => i !== n))}>Remover</button></div>)}<button type="button" className="secondary" onClick={() => setChildren(list => [...list, { id: uid(), name: '', offset: 1, start: '19:00', end: '21:00' }])}>Adicionar filho</button></div>}
      {error && <p role="alert" className="error full">{error}</p>}
      {saveError && <p role="alert" className="error full">{saveError}<span> Nenhuma alteração foi confirmada. Em caso de conflito, recarregue os dados e repita a operação.</span></p>}
      <div className="row full"><button>{busy ? 'Salvando…' : 'Salvar'}</button><button type="button" className="secondary" onClick={close}>Cancelar</button></div>
    </fieldset></form>
  </Modal>;
}
