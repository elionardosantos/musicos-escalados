import { useEffect, useRef, useState } from 'react';
import { result, supabase } from './supabase';
import { copyScheduleToGroup, dayNum, dayStr, emptyData, expandEvents, generateSchedule, groupEvents, groupWeeklySchedule, groupKey, musicianScheduleStatus, parseBackup, participation, removeRecord, scheduleCounts, setAssignment, today, uid, validateRange, warnings } from './domain';
import RecordEditor from './components/RecordEditor';
import Modal from './components/Modal';
import RowActions from './components/RowActions';
import Sidebar from './components/Sidebar';
import { applyScheduleDrafts, scheduleSaveDrafts, stageScheduleDrafts } from './scheduleDrafts';

const tabs = ['Escala', 'Funções', 'Músicos', 'Eventos', 'Indisponibilidades', 'Relatórios', 'WhatsApp', 'Backup'];
const collections = { Funções: 'roles', Músicos: 'people', Eventos: 'events', Indisponibilidades: 'blocks' };
export default function Workspace({ organization, menuOpen, closeMenu, account }) {
  const [data, setData] = useState(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [tab, setTab] = useState('Escala');
  const [editing, setEditing] = useState(null);
  const [duplicating, setDuplicating] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [clearingEvent, setClearingEvent] = useState(null);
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
      setData(parseBackup(row.data)); setRevision(row.revision); setEditing(null); setDrafts({});
    } catch (e) { if (mounted.current && token === request.current) setError(e.message); }
    finally { if (mounted.current && token === request.current) setBusy(false); }
  }
  useEffect(() => { mounted.current = true; load(); return () => { mounted.current = false; request.current++; }; }, []);
  const hasDrafts = Object.keys(drafts).length > 0;
  useEffect(() => {
    if (!hasDrafts) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasDrafts]);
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
  const savedExpanded = expanded;
  if (tab === 'Escala' && hasDrafts) expanded = applyScheduleDrafts(savedExpanded, drafts);
  function stage(changed, ids, force = false) {
    setDrafts(current => stageScheduleDrafts(savedExpanded, changed, ids, current, force));
    setStatus('');
  }
  async function saveSchedule(event) {
    if (!drafts[event.id]) return;
    const selected = scheduleSaveDrafts(event);
    if (await save(applyScheduleDrafts(savedExpanded, selected))) {
      setDrafts(current => {
        const next = { ...current };
        for (const id of Object.keys(selected)) delete next[id];
        return next;
      });
    }
  }
  function requestGenerate(event) {
    const ids = [event.id];
    stage(generateSchedule(expanded, ids, false), ids);
  }
  function copyToGroup(event) {
    const ids = groupEvents(expanded, event).filter(member => member.id !== event.id).map(member => member.id);
    stage(copyScheduleToGroup(expanded, event.id), ids, true);
    setStatus('Escala copiada para o grupo. Clique em Salvar em cada escala para confirmar.');
  }
  function discardDrafts() {
    if (hasDrafts && !window.confirm('Existem escalas não salvas. Descartar as alterações e continuar?')) return false;
    setDrafts({});
    return true;
  }
  const events = expanded.events.filter(e => e.date >= start && e.date <= end).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  const counts = scheduleCounts(events);
  const weeks = groupWeeklySchedule(expanded, events);
  const hasMusicians = event => event.roles.some(roleId => expanded.people.some(person => person.id === event.assign?.[roleId]));
  const formatDate = date => date.split('-').reverse().join('/');
  const collection = collections[tab];
  const recordGroups = collection === 'events'
    ? groupWeeklySchedule(data || emptyData(), (data?.events || []).filter(event => !event.series))
    : [{ key: 'records', events: collection === 'people' ? [...(data?.people || [])].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')) : data?.[collection] || [] }];
  const name = (key, id) => expanded[key].find(x => x.id === id)?.name || '—';
  async function remove(id) {
    if (window.confirm('Excluir este cadastro e seus vínculos? Eventos principais incluem filhos e recorrências.')) await save(removeRecord(data, collection, id));
  }
  function clear(ids) {
    const next = structuredClone(expanded);
    for (const e of next.events) if (ids.includes(e.id)) { e.assign = {}; e.director = ''; }
    stage(next, ids, true);
    setClearingEvent(null);
  }
  async function duplicate(submitEvent) {
    submitEvent.preventDefault();
    if (busy) return;
    const event = duplicating;
    const date = String(new FormData(submitEvent.currentTarget).get('date') || '');
    try {
      validateRange(date, date);
      const next = structuredClone(data);
      const children = next.events.filter(e => e.parent === event.id && !e.series);
      const rootId = uid();
      const delta = dayNum(date) - dayNum(event.date);
      for (const original of [event, ...children]) {
        const copy = { ...structuredClone(original), id: original.id === event.id ? rootId : uid(), parent: original.id === event.id ? '' : rootId, date: dayStr(dayNum(original.date) + delta), assign: {}, director: '', excluded: [] };
        if (copy.until) copy.until = dayStr(dayNum(copy.until) + delta);
        delete copy.series;
        next.events.push(copy);
      }
      if (await save(next)) setDuplicating(null);
    } catch (e) { setError(e.message); }
  }
  const range = <div className="row range"><label>Data inicial<input type="date" value={start} onChange={e => { if (discardDrafts()) setStart(e.target.value); }} required /></label><label>Data final<input type="date" value={end} onChange={e => { if (discardDrafts()) setEnd(e.target.value); }} required /></label></div>;
  return <>
    {menuOpen && <Sidebar tabs={tabs} activeTab={tab} busy={busy} close={closeMenu} account={account} select={next => {
      if (next !== tab) {
        if (!discardDrafts()) return;
        setTab(next); setEditing(null);
      }
      closeMenu();
    }} />}
    {(busy || status) && <div className="row sync-bar"><span role="status">{busy ? 'Sincronizando…' : status}</span></div>}
    {error && !editing && !duplicating && <div role="alert" className="error">{error}<p>Nenhuma alteração local foi confirmada. Em caso de conflito, recarregue os dados e repita a operação.</p></div>}
    {!data ? <section><p>{busy ? 'Carregando dados…' : 'Não foi possível carregar esta organização.'}</p></section> : <fieldset disabled={busy} className="borderless">
      {['Escala', 'WhatsApp'].includes(tab) && <section className="schedule-toolbar"><h2>{tab === 'Escala' ? 'Escala por período' : 'Compartilhar escala'}</h2>
        <div className="row between schedule-filters">{range}{tab === 'Escala' && !rangeError && <button className="secondary" onClick={() => window.print()}>Imprimir/PDF</button>}</div>{rangeError && <p role="alert" className="error">{rangeError}</p>}
      </section>}
      {tab === 'Escala' && !rangeError && <>
        {weeks.map(week => <section className={`schedule-week${week.events.some(hasMusicians) ? '' : ' print-hidden'}`} key={week.key} aria-labelledby={`week-${week.key}`}>
          <div className="week-heading row between"><h3 id={`week-${week.key}`}>Grupo semanal {formatDate(week.start)}</h3><span className="muted">{week.events.length} {week.events.length === 1 ? 'evento' : 'eventos'}</span></div>
          <div className="schedule-grid">{week.events.map(event => {
           const issues = warnings(expanded, event);
           const base = expanded.events.find(item => item.id === (event.series || event.id)) || event;
           const canCopyToGroup = !base.parent && groupEvents(expanded, event).length > 1;
           const musicianLabel = person => {
             const status = musicianScheduleStatus(expanded, person, event);
             const count = counts[person.id] || 0;
             const label = `(${count}) ${person.name}`;
             return status ? `${label} (${status.toLocaleLowerCase('pt-BR')})` : label;
          };
           return <article key={event.id} className={`event-card${hasMusicians(event) ? '' : ' print-hidden'}`}><div className="event-head"><h3>{event.name}</h3><p>{event.date.split('-').reverse().join('/')} · {event.start}–{event.end}</p>{groupEvents(expanded, event).length > 1 && <small>Equipe compartilhada · ciclo {groupKey(expanded, event).split('@').pop().split('-').reverse().join('/')}</small>}</div>
            <div className="event-body"><div className="dm-heading" title="Diretor musical">DM</div>{event.roles.map(roleId => {
              const assigned = data.people.find(person => person.id === event.assign?.[roleId]);
              const isDirector = !!assigned && event.director === assigned.id && event.roles.find(id => event.assign?.[id] === assigned.id) === roleId;
               return <div key={roleId} className="assignment-dm-row"><label>{name('roles', roleId)}<select value={event.assign?.[roleId] || ''} onChange={e => stage(setAssignment(expanded, event.id, roleId, e.target.value, false), [event.id])}><option value="">Sem músico</option>{data.people.filter(p => p.roles.includes(roleId)).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')).map(p => <option key={p.id} value={p.id}>{musicianLabel(p)}</option>)}</select><span className="print-assignment">{assigned ? musicianLabel(assigned) : 'Sem músico'}</span></label><div className="dm-choice">{assigned?.dm ? <><input type="radio" name={`director-${event.id}`} aria-label={`${assigned.name} como diretor musical de ${event.name} (${name('roles', roleId)})`} checked={isDirector} onChange={() => stage(setAssignment(expanded, event.id, 'director', assigned.id, false), [event.id])} /><span className="dm-print-choice">{isDirector ? '●' : '—'}</span></> : <span className="muted">—</span>}</div></div>;
            })}
              <p className={issues.length ? 'warning' : 'success'}>{issues.length ? issues.join(' · ') : 'Equipe completa, sem conflitos'}</p><div className="row">{drafts[event.id] && <button onClick={() => saveSchedule(event)}>Salvar</button>}{canCopyToGroup && <button className="secondary" onClick={() => copyToGroup(event)}>Copiar para o grupo</button>}<button className="secondary" onClick={() => requestGenerate(event)}>Auto preencher</button><button className="danger" onClick={() => setClearingEvent(event)}>Limpar</button></div>
            </div></article>;
        })}</div></section>)}{!events.length && <section className="empty">Nenhum evento neste período. Cadastre funções, músicos e eventos para começar.</section>}
      </>}
      {collection && <section><div className="row between"><h2>{tab}</h2><button onClick={() => { setError(''); setEditing({}); }}>Novo cadastro</button></div>
        <div className="table-scroll"><table><thead><tr><th>Cadastro</th><th>Detalhes</th><th>Ações</th></tr></thead>{recordGroups.map(group => <tbody key={group.key} className={collection === 'events' ? 'event-record-group' : undefined}>
          {collection === 'events' && <tr className="event-group-heading"><th colSpan={3} scope="rowgroup">Grupo semanal {formatDate(group.start)}<span className="muted">{group.events.length} {group.events.length === 1 ? 'evento' : 'eventos'}</span></th></tr>}
          {group.events.map(x => <tr key={x.id} className={collection === 'events' && x.parent ? 'event-child-row' : undefined}>
          <td>{collection === 'blocks' ? name('people', x.person || x.personId) : `${x.parent ? '↳ ' : ''}${x.name}`}</td>
          <td>{collection === 'people' && <>{x.roles.map(r => name('roles', r)).join(', ')}{x.dm && ' · Diretor musical'}</>}{collection === 'events' && <>{x.date} · {x.start}–{x.end}{x.repeat && x.repeat !== 'none' && ' · Recorrente'}</>}{collection === 'blocks' && <>{x.from || x.date} até {x.to || x.from || x.date}{x.repeat && x.repeat !== 'none' && ' · Recorrente'}</>}</td>
          <td className="record-actions"><RowActions label={collection === 'blocks' ? name('people', x.person || x.personId) : x.name} disabled={busy} actions={[
            { label: 'Editar', run: () => { setError(''); setEditing(x); } },
            ...(collection === 'events' ? [{ label: 'Duplicar', run: () => { setError(''); setDuplicating(x); } }] : []),
            { label: 'Excluir', danger: true, run: () => remove(x.id) },
          ]} /></td>
        </tr>)}</tbody>)}</table></div>{!data[collection].length && <p className="muted">Nenhum cadastro ainda.</p>}
      </section>}
      {tab === 'Relatórios' && <Reports data={data} />}
      {tab === 'WhatsApp' && !rangeError && <Share groups={weeks} name={name} organization={organization} />}
      {tab === 'Backup' && <Backup data={data} organization={organization} save={save} />}
    </fieldset>}
    {editing && collection && data && <RecordEditor key={collection + (editing.id || 'new')} collection={collection} record={editing} data={data} save={save} busy={busy} saveError={error} close={() => { if (!busy) { setEditing(null); setError(''); } }} />}
    {duplicating && <Modal title="Duplicar evento" busy={busy} close={() => { if (!busy) { setDuplicating(null); setError(''); } }}>
      <p>Duplicar <strong>{duplicating.name}</strong> e seus eventos filhos, sem as escalas.</p>
      <form className="stack" onSubmit={duplicate}><fieldset disabled={busy} className="borderless stack">
        <label>Data inicial da cópia<input name="date" type="date" defaultValue={duplicating.date} required /></label>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="row"><button>{busy ? 'Salvando…' : 'Duplicar evento'}</button><button type="button" className="secondary" onClick={() => { setDuplicating(null); setError(''); }}>Cancelar</button></div>
      </fieldset></form>
    </Modal>}
    {clearingEvent && <Modal title="Limpar escala" busy={busy} close={() => setClearingEvent(null)}>
      <p>Deseja limpar a escala de <strong>{clearingEvent.name}</strong>?</p>
      <p className="muted">Somente esta escala será limpa. A alteração só será salva quando você clicar em Salvar.</p>
      <div className="row"><button className="secondary" disabled={busy} onClick={() => setClearingEvent(null)}>Cancelar</button><button className="danger" disabled={busy} onClick={() => clear([clearingEvent.id])}>Limpar escala</button></div>
    </Modal>}
  </>;
}

function Reports({ data }) {
  const date = new Date();
  const previous = new Date(date.getFullYear(), date.getMonth() - 3, 1);
  const [start, setStart] = useState(`${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, '0')}`);
  const [end, setEnd] = useState(today().slice(0, 7));
  const [includeFuture, setIncludeFuture] = useState(true);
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
  const totals = participation(data, start, end, new Date(), includeFuture);
  const totalFor = person => months.reduce((sum, month) => sum + (totals[person.id]?.[month] || 0), 0);
  const sortedPeople = [...data.people].sort((a, b) => totalFor(b) - totalFor(a) || a.name.localeCompare(b.name, 'pt-BR'));
  return <section><h2>Participações por músico</h2><div className="row range"><label>Mês inicial<input type="month" value={start} onChange={e => setStart(e.target.value)} /></label><label>Mês final<input type="month" value={end} onChange={e => setEnd(e.target.value)} /></label><label>Incluir escalas futuras<select value={includeFuture ? 'sim' : 'nao'} onChange={e => setIncludeFuture(e.target.value === 'sim')}><option value="nao">Não</option><option value="sim">Sim</option></select></label><button className="secondary" style={{ marginLeft: 'auto' }} onClick={() => window.print()}>Imprimir / PDF</button></div>{error ? <p className="error">{error}</p> : <div className="table-scroll"><table><thead><tr><th>Músico/Mês</th>{months.map(m => <th key={m}>{m.slice(5, 7)}</th>)}<th>Total</th></tr></thead><tbody>{sortedPeople.map(p => <tr key={p.id}><td>{p.name}</td>{months.map(m => <td key={m}>{totals[p.id]?.[m] || 0}</td>)}<td>{totalFor(p)}</td></tr>)}</tbody></table></div>}<p className="muted">{includeFuture ? 'Uma participação por músico por evento no período selecionado, incluindo escalas futuras.' : 'Uma participação por músico por evento já encerrado. Eventos futuros não são contabilizados.'}</p></section>;
}

function Share({ groups, name, organization }) {
  if (!groups.length) return <section className="empty">Nenhum evento neste período para compartilhar.</section>;
  return <>{groups.map(group => <ShareGroup key={group.key} group={group} name={name} organization={organization} />)}</>;
}

function ShareGroup({ group, name, organization }) {
  const [status, setStatus] = useState('');
  const title = `Grupo semanal ${group.start.split('-').reverse().join('/')}`;
  const text = `*${organization.name} — Escala musical*\n*${title}*\n\n` + group.events.map(e => `*${e.name}*\n${e.date.split('-').reverse().join('/')} · ${e.start}–${e.end}\n${e.roles.map(r => `${name('roles', r)}: ${name('people', e.assign?.[r])}`).join('\n')}\nDiretor musical: ${name('people', e.director)}`).join('\n\n');
  return <section className="schedule-week share-group" aria-labelledby={`share-${group.key}`}>
    <div className="week-heading row between"><h3 id={`share-${group.key}`}>{title}</h3><span className="muted">{group.events.length} {group.events.length === 1 ? 'evento' : 'eventos'}</span></div>
    <textarea readOnly value={text} rows={Math.min(18, text.split('\n').length)} aria-label={`Texto do ${title}`} />
    <div className="row"><button onClick={async () => { try { await navigator.clipboard.writeText(text); setStatus('Texto do grupo copiado.'); } catch { setStatus('Selecione o texto acima e copie manualmente.'); } }}>Copiar texto</button></div>
    {status && <p role="status">{status}</p>}
  </section>;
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
