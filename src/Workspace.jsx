import { useEffect, useRef, useState } from 'react';
import { result, supabase } from './supabase';
import { dayNum, dayStr, emptyData, expandEvents, generateSchedule, groupEvents, groupWeeklySchedule, groupKey, parseBackup, participation, removeRecord, setAssignment, today, validateRange, warnings } from './domain';
import RecordEditor from './components/RecordEditor';

const tabs = ['Escala', 'Funções', 'Músicos', 'Eventos', 'Indisponibilidades', 'Relatórios', 'WhatsApp', 'Backup'];
const collections = { Funções: 'roles', Músicos: 'people', Eventos: 'events', Indisponibilidades: 'blocks' };
export default function Workspace({ organization }) {
  const [data, setData] = useState(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [tab, setTab] = useState('Escala');
  const [editing, setEditing] = useState(null);
  const [start, setStart] = useState(today());
  const [end, setEnd] = useState(dayStr(dayNum(today()) + 60));
  const locked = useRef(false);
  const mounted = useRef(false);
  const request = useRef(0);
  async function load() {
    const token = ++request.current;
    setBusy(true); setError(''); setStatus('');
    try {
      const row = await result(supabase.from('organization_data').select('*').eq('organization_id', organization.id).single());
      if (!mounted.current || token !== request.current) return;
      setData(parseBackup(row.data)); setRevision(row.revision); setEditing(null);
    } catch (e) { if (mounted.current && token === request.current) setError(e.message); }
    finally { if (mounted.current && token === request.current) setBusy(false); }
  }
  useEffect(() => { mounted.current = true; load(); return () => { mounted.current = false; request.current++; }; }, []);
  async function save(next) {
    if (locked.current || busy) return false;
    locked.current = true; setBusy(true); setError(''); setStatus('');
    try {
      const rev = await result(supabase.rpc('save_organization_data', { org_id: organization.id, expected_revision: revision, new_data: next }));
      if (mounted.current) { setData(next); setRevision(rev); setStatus('Salvo no Supabase.'); }
      return true;
    } catch (e) { if (mounted.current) setError(e.message); return false; }
    finally { locked.current = false; if (mounted.current) setBusy(false); }
  }
  let expanded = data || emptyData();
  let rangeError = '';
  try {
    validateRange(start, end);
    expanded = expandEvents(expanded, start, end);
    expanded = expandEvents(expanded, dayStr(dayNum(start) - 7), start);
    expanded = expandEvents(expanded, end, dayStr(dayNum(end) + 7));
  }
  catch (e) { rangeError = e.message; }
  const events = expanded.events.filter(e => e.date >= start && e.date <= end).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const weeks = groupWeeklySchedule(expanded, events);
  const formatDate = date => date.split('-').reverse().join('/');
  const collection = collections[tab];
  const recordGroups = collection === 'events'
    ? groupWeeklySchedule(data || emptyData(), (data?.events || []).filter(event => !event.series))
    : [{ key: 'records', events: data?.[collection] || [] }];
  const name = (key, id) => expanded[key].find(x => x.id === id)?.name || '—';
  async function remove(id) {
    if (window.confirm('Excluir este cadastro e seus vínculos? Eventos principais incluem filhos e recorrências.')) await save(removeRecord(data, collection, id));
  }
  async function clear(ids) {
    if (!window.confirm('Limpar as atribuições dos eventos selecionados e dos eventos vinculados ao mesmo ciclo?')) return;
    const next = structuredClone(expanded);
    const keys = new Set(next.events.filter(e => ids.includes(e.id)).map(e => groupKey(next, e)));
    for (const e of next.events) if (keys.has(groupKey(next, e))) { e.assign = {}; e.director = ''; }
    await save(next);
  }
  async function generate(ids) {
    if (window.confirm('Gerar escala? As atribuições atuais dos eventos selecionados e vinculados serão substituídas.')) await save(generateSchedule(expanded, ids));
  }
  async function duplicate(event) {
    const date = window.prompt('Data inicial da cópia (AAAA-MM-DD):', event.date);
    if (!date) return;
    try {
      validateRange(date, date);
      const next = structuredClone(data);
      const children = next.events.filter(e => e.parent === event.id && !e.series);
      const rootId = crypto.randomUUID();
      const delta = dayNum(date) - dayNum(event.date);
      for (const original of [event, ...children]) {
        const copy = { ...structuredClone(original), id: original.id === event.id ? rootId : crypto.randomUUID(), parent: original.id === event.id ? '' : rootId, date: dayStr(dayNum(original.date) + delta), assign: {}, director: '', excluded: [] };
        if (copy.until) copy.until = dayStr(dayNum(copy.until) + delta);
        delete copy.series;
        next.events.push(copy);
      }
      await save(next);
    } catch (e) { setError(e.message); }
  }
  const range = <div className="row range"><label>Data inicial<input type="date" value={start} onChange={e => setStart(e.target.value)} required /></label><label>Data final<input type="date" value={end} onChange={e => setEnd(e.target.value)} required /></label></div>;
  return <>
    <nav aria-label="Seções">{tabs.map(t => <button key={t} className={t === tab ? 'active' : 'secondary'} onClick={() => { setTab(t); setEditing(null); }}>{t}</button>)}</nav>
    {(busy || status) && <div className="row sync-bar"><span role="status">{busy ? 'Sincronizando…' : status}</span></div>}
    {error && <div role="alert" className="error">{error}<p>Nenhuma alteração local foi confirmada. Em caso de conflito, recarregue os dados e repita a operação.</p></div>}
    {!data ? <section><p>{busy ? 'Carregando dados…' : 'Não foi possível carregar esta organização.'}</p></section> : <fieldset disabled={busy} className="borderless">
      {['Escala', 'WhatsApp'].includes(tab) && <section className="schedule-toolbar"><div className="row between"><h2>{tab === 'Escala' ? 'Escala por período' : 'Compartilhar escala'}</h2>{range}</div>{rangeError && <p role="alert" className="error">{rangeError}</p>}
        {tab === 'Escala' && !rangeError && <div className="row between schedule-summary"><div className="stats"><div><strong>{events.length}</strong>Eventos</div><div><strong>{data.people.length}</strong>Músicos</div><div><strong>{events.filter(e => warnings(expanded, e).length).length}</strong>Com pendências</div></div><div className="row"><button onClick={() => generate(events.map(e => e.id))}>Gerar escala do período</button><button className="secondary" onClick={() => window.print()}>Imprimir / PDF</button><button className="danger" onClick={() => clear(events.map(e => e.id))}>Limpar período</button></div></div>}
      </section>}
      {tab === 'Escala' && !rangeError && <>
        {weeks.map(week => <section className="schedule-week" key={week.key} aria-labelledby={`week-${week.key}`}>
          <div className="week-heading row between"><h3 id={`week-${week.key}`}>Grupo semanal {formatDate(week.start)}</h3><span className="muted">{week.events.length} {week.events.length === 1 ? 'evento' : 'eventos'}</span></div>
          <div className="schedule-grid">{week.events.map(event => {
          const issues = warnings(expanded, event);
          const directors = data.people.filter(p => p.dm && Object.values(event.assign || {}).includes(p.id));
          return <article key={event.id} className="event-card"><div className="event-head"><h3>{event.name}</h3><p>{event.date.split('-').reverse().join('/')} · {event.start}–{event.end}</p>{groupEvents(expanded, event).length > 1 && <small>Equipe compartilhada · ciclo {groupKey(expanded, event).split('@').pop().split('-').reverse().join('/')}</small>}</div>
            <div className="event-body">{event.roles.map(roleId => <label key={roleId}>{name('roles', roleId)}<select value={event.assign?.[roleId] || ''} onChange={e => save(setAssignment(expanded, event.id, roleId, e.target.value))}><option value="">Sem músico</option>{data.people.filter(p => p.roles.includes(roleId)).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>)}<label>Diretor musical<select value={event.director || ''} onChange={e => save(setAssignment(expanded, event.id, 'director', e.target.value))}><option value="">Selecione</option>{directors.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <p className={issues.length ? 'warning' : 'success'}>{issues.length ? issues.join(' · ') : 'Equipe completa, sem conflitos'}</p><div className="row"><button className="secondary" onClick={() => generate([event.id])}>Auto preencher</button><button className="danger" onClick={() => clear([event.id])}>Limpar</button></div>
            </div></article>;
        })}</div></section>)}{!events.length && <section className="empty">Nenhum evento neste período. Cadastre funções, músicos e eventos para começar.</section>}
      </>}
      {collection && <section><div className="row between"><h2>{tab}</h2><button onClick={() => setEditing({})}>Novo cadastro</button></div>
        {editing && <RecordEditor key={collection + (editing.id || 'new')} collection={collection} record={editing} data={data} save={save} close={() => setEditing(null)} />}
        <div className="table-scroll"><table><thead><tr><th>Cadastro</th><th>Detalhes</th><th>Ações</th></tr></thead>{recordGroups.map(group => <tbody key={group.key} className={collection === 'events' ? 'event-record-group' : undefined}>
          {collection === 'events' && <tr className="event-group-heading"><th colSpan={3} scope="rowgroup">Grupo semanal {formatDate(group.start)}<span className="muted">{group.events.length} {group.events.length === 1 ? 'evento' : 'eventos'}</span></th></tr>}
          {group.events.map(x => <tr key={x.id} className={collection === 'events' && x.parent ? 'event-child-row' : undefined}>
          <td>{collection === 'blocks' ? name('people', x.person || x.personId) : `${x.parent ? '↳ ' : ''}${x.name}`}</td>
          <td>{collection === 'people' && <>{x.roles.map(r => name('roles', r)).join(', ')}{x.dm && ' · Diretor musical'}</>}{collection === 'events' && <>{x.date} · {x.start}–{x.end}{x.repeat && x.repeat !== 'none' && ' · Recorrente'}</>}{collection === 'blocks' && <>{x.from || x.date} até {x.to || x.from || x.date}{x.repeat && x.repeat !== 'none' && ' · Recorrente'}</>}</td>
          <td className="actions"><button className="secondary" onClick={() => setEditing(x)}>Editar</button>{collection === 'events' && <button className="secondary" onClick={() => duplicate(x)}>Duplicar</button>}<button className="danger" onClick={() => remove(x.id)}>Excluir</button></td>
        </tr>)}</tbody>)}</table></div>{!data[collection].length && <p className="muted">Nenhum cadastro ainda.</p>}
      </section>}
      {tab === 'Relatórios' && <Reports data={data} />}
      {tab === 'WhatsApp' && !rangeError && <Share events={events} name={name} organization={organization} />}
      {tab === 'Backup' && <Backup data={data} organization={organization} save={save} />}
    </fieldset>}
  </>;
}

function Reports({ data }) {
  const date = new Date();
  const previous = new Date(date.getFullYear(), date.getMonth() - 3, 1);
  const [start, setStart] = useState(`${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, '0')}`);
  const [end, setEnd] = useState(today().slice(0, 7));
  const months = [];
  let error = '';
  try {
    validateRange(`${start}-01`, `${end}-01`);
    let month = start;
    while (month <= end) {
      months.push(month);
      const [y, m] = month.split('-').map(Number);
      month = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
    }
  } catch (e) { error = e.message; }
  const totals = participation(data, start, end);
  return <section><h2>Participações por músico</h2><div className="row range"><label>Mês inicial<input type="month" value={start} onChange={e => setStart(e.target.value)} /></label><label>Mês final<input type="month" value={end} onChange={e => setEnd(e.target.value)} /></label><button className="secondary" onClick={() => window.print()}>Imprimir / PDF</button></div>{error ? <p className="error">{error}</p> : <div className="table-scroll"><table><thead><tr><th>Músico</th>{months.map(m => <th key={m}>{m}{m === today().slice(0, 7) && <small>Em andamento</small>}</th>)}<th>Total</th></tr></thead><tbody>{[...data.people].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map(p => <tr key={p.id}><td>{p.name}</td>{months.map(m => <td key={m}>{totals[p.id]?.[m] || 0}</td>)}<td>{months.reduce((sum, m) => sum + (totals[p.id]?.[m] || 0), 0)}</td></tr>)}</tbody></table></div>}<p className="muted">Uma participação por músico por evento já encerrado. Eventos futuros não são contabilizados.</p></section>;
}

function Share({ events, name, organization }) {
  const [status, setStatus] = useState('');
  const text = `*${organization.name} — Escala musical*\n\n` + events.map(e => `*${e.name}*\n${e.date.split('-').reverse().join('/')} · ${e.start}–${e.end}\n${e.roles.map(r => `${name('roles', r)}: ${name('people', e.assign?.[r])}`).join('\n')}\nDiretor musical: ${name('people', e.director)}`).join('\n\n');
  return <section><textarea readOnly value={text} rows={18} aria-label="Texto da escala" /><div className="row"><button onClick={async () => { try { await navigator.clipboard.writeText(text); setStatus('Texto copiado.'); } catch { setStatus('Selecione o texto acima e copie manualmente.'); } }}>Copiar texto</button><a className="button secondary" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Abrir WhatsApp</a></div><p role="status">{status}</p></section>;
}

function Backup({ data, organization, save }) {
  const [error, setError] = useState('');
  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, organization: organization.name, exportedAt: new Date().toISOString(), data }, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `escala-${organization.id}.json`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function upload(event) {
    const file = event.target.files[0]; event.target.value = ''; setError('');
    if (!file) return;
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error('O arquivo deve ter no máximo 10 MB.');
      const next = parseBackup(JSON.parse(await file.text()));
      if (window.confirm(`Substituir TODOS os dados de ${organization.name} pelo backup? As outras organizações não serão afetadas.`)) await save(next);
    } catch (e) { setError(e.message); }
  }
  return <section><h2>Backup da organização</h2><p>Os dados já são salvos no Supabase. Você também pode exportar uma cópia ou importar o JSON da versão HTML anterior.</p><p className="warning">A importação substitui somente os dados da organização selecionada. Usuários e permissões não são importados.</p><div className="row"><button onClick={download}>Exportar JSON</button><label className="file-label">Importar JSON<input type="file" accept=".json,application/json" onChange={upload} /></label></div>{error && <p role="alert" className="error">{error}</p>}</section>;
}
