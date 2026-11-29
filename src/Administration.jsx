import { useEffect, useState } from 'react';
import { result, supabase } from './supabase';
import Modal from './components/Modal';

export default function Administration({ currentUserId, organizations, reload }) {
  const [users, setUsers] = useState([]);
  const [members, setMembers] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [modal, setModal] = useState(null);
  async function load() {
    const [u, m] = await Promise.all([
      result(supabase.from('profiles').select('*').order('email')),
      result(supabase.from('organization_members').select('*')),
    ]);
    setUsers(u); setMembers(m);
  }
  useEffect(() => { load().catch(e => setError(e.message)); }, []);
  async function run(action) {
    setBusy(true); setError(''); setMessage('');
    try { await action(); await load(); await reload(); setMessage('Alteração salva no Supabase.'); return true; }
    catch (e) { setError(e.message); return false; }
    finally { setBusy(false); }
  }
  function open(type, record = null) {
    setError(''); setMessage(''); setModal({ type, record });
  }
  function close() { if (!busy) { setModal(null); setError(''); } }
  async function saveOrganization(event) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name') || '').trim();
    if (await run(async () => {
      if (!name) throw new Error('Informe um nome.');
      await result(modal.record
        ? supabase.from('organizations').update({ name }).eq('id', modal.record.id)
        : supabase.from('organizations').insert({ name }));
    })) setModal(null);
  }
  async function saveUser(event) {
    event.preventDefault(); const f = new FormData(event.currentTarget);
    if (await run(() => result(supabase.rpc('save_user', {
      target_user: modal.record?.id || null,
      user_password: String(f.get('password') || ''),
      full_name: String(f.get('display_name') || '').trim(),
      user_email: String(f.get('email') || '').trim().toLowerCase(),
      new_role: f.get('app_role'),
    })))) setModal(null);
  }
  const titles = {
    organization: modal?.record ? 'Editar organização' : 'Nova organização',
    user: modal?.record ? 'Editar usuário' : 'Novo usuário',
    access: 'Editar acessos',
  };
  return <section><h2>Organizações e acessos</h2><p className="muted">Somente super usuários gerenciam organizações e permissões. Novas contas não recebem acesso automático.</p>
    {!modal && error && <p role="alert" className="error">{error}</p>}{!modal && message && <p role="status" className="success">{message}</p>}
    <fieldset disabled={busy} className="borderless">
      <div className="row between"><h3>Organizações</h3><button onClick={() => open('organization')}>Nova organização</button></div>
      <div className="table-scroll"><table><thead><tr><th>Organização</th><th>Ações</th></tr></thead><tbody>{organizations.map(org => <tr key={org.id}><td>{org.name}</td><td className="actions"><button className="secondary" onClick={() => open('organization', org)}>Editar</button><button className="danger" onClick={() => { if (window.prompt(`Esta ação exclui permanentemente TODOS os dados de ${org.name}. Digite o nome da organização para confirmar:`) === org.name) run(() => result(supabase.from('organizations').delete().eq('id', org.id))); }}>Excluir</button></td></tr>)}</tbody></table></div>
      {!organizations.length && <p className="muted">Nenhuma organização cadastrada.</p>}
      <div className="row between"><h3>Usuários e permissões</h3><button onClick={() => open('user')}>Novo usuário</button></div>
      <p className="muted">O e-mail é obrigatório e será usado no login. Super usuários têm acesso a todas as organizações.</p>
      {users.map(user => <article key={user.id} className="user-card"><div className="row between"><div><strong>{user.display_name || user.email}</strong><small>{user.email} · {user.app_role === 'superuser' ? 'Super usuário' : 'Administrador'}{user.id === currentUserId ? ' (você)' : ''}</small></div><div className="row">
        <button className="secondary" onClick={() => open('user', user)}>Editar usuário</button>
        <button className="secondary" onClick={() => open('access', user)}>Editar acessos</button>
        <button className="danger" disabled={user.id === currentUserId} title={user.id === currentUserId ? 'Você não pode excluir a própria conta.' : ''} onClick={() => { if (window.confirm(`Excluir permanentemente o usuário ${user.email}?`)) run(() => result(supabase.rpc('delete_user', { target_user: user.id }))); }}>Excluir</button>
      </div></div><p className="muted access-summary">{user.app_role === 'superuser' ? 'Acesso a todas as organizações.' : organizations.filter(org => members.some(m => m.user_id === user.id && m.organization_id === org.id)).map(org => org.name).join(', ') || 'Nenhuma organização vinculada.'}</p></article>)}
    </fieldset>
    {modal && <Modal title={titles[modal.type]} busy={busy} close={close}>
      {error && <p role="alert" className="error">{error}</p>}
      {modal.type === 'organization' && <form className="stack" onSubmit={saveOrganization}><fieldset disabled={busy} className="borderless stack">
        <label>Nome<input name="name" required maxLength={120} defaultValue={modal.record?.name || ''} autoFocus /></label>
        <div className="row"><button>{busy ? 'Salvando…' : modal.record ? 'Salvar organização' : 'Criar organização'}</button><button type="button" className="secondary" onClick={close}>Cancelar</button></div>
      </fieldset></form>}
      {modal.type === 'user' && <form className="stack" onSubmit={saveUser}><fieldset disabled={busy} className="borderless stack">
        <label>Nome<input name="display_name" maxLength={120} defaultValue={modal.record?.display_name || ''} autoFocus /></label>
        <label>E-mail<input name="email" type="email" required maxLength={254} defaultValue={modal.record?.email || ''} autoComplete="off" /></label>
        <label>{modal.record ? 'Nova senha (deixe vazia para manter)' : 'Senha'}<input name="password" type="password" required={!modal.record} minLength={8} maxLength={72} autoComplete="new-password" /></label>
        <label>Papel<select name="app_role" defaultValue={modal.record?.app_role || 'administrator'}><option value="administrator">Administrador</option><option value="superuser">Super usuário</option></select></label>
        <div className="row"><button>{busy ? 'Salvando…' : modal.record ? 'Salvar usuário' : 'Criar usuário'}</button><button type="button" className="secondary" onClick={close}>Cancelar</button></div>
      </fieldset></form>}
      {modal.type === 'access' && <>
        <p><strong>{modal.record.email}</strong></p>
        <p className="muted">Os vínculos são salvos ao marcar ou desmarcar uma organização.{modal.record.app_role === 'superuser' ? ' Este super usuário tem acesso global, independentemente dos vínculos.' : ''}</p>
        {message && <p role="status" className="success">{message}</p>}
        <fieldset disabled={busy}><legend>Organizações vinculadas</legend>{organizations.map(org => {
          const checked = members.some(m => m.user_id === modal.record.id && m.organization_id === org.id);
          return <label className="check" key={org.id}><input type="checkbox" checked={checked} onChange={() => run(() => checked
            ? result(supabase.from('organization_members').delete().eq('user_id', modal.record.id).eq('organization_id', org.id))
            : result(supabase.from('organization_members').insert({ user_id: modal.record.id, organization_id: org.id })))} />{org.name}</label>;
        })}{!organizations.length && <p>Crie uma organização primeiro.</p>}</fieldset>
        <button type="button" className="secondary" disabled={busy} onClick={close}>{busy ? 'Salvando…' : 'Concluir'}</button>
      </>}
    </Modal>}
  </section>;
}
