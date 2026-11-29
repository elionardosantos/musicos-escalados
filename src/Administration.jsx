import { useEffect, useState } from 'react';
import { result, supabase } from './supabase';

export default function Administration({ currentUserId, organizations, reload }) {
  const [users, setUsers] = useState([]);
  const [members, setMembers] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState(null);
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
    try { await action(); await load(); await reload(); setMessage('Alteração salva no Supabase.'); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <section><h2>Organizações e acessos</h2><p className="muted">Somente super usuários gerenciam organizações e permissões. Novas contas não recebem acesso automático.</p>
    {error && <p role="alert" className="error">{error}</p>}{message && <p role="status" className="success">{message}</p>}
    <fieldset disabled={busy} className="borderless">
      <h3>Nova organização</h3><form onSubmit={e => { e.preventDefault(); const form = e.currentTarget; const name = new FormData(form).get('name').trim(); run(async () => { if (!name) throw new Error('Informe um nome.'); await result(supabase.from('organizations').insert({ name })); form.reset(); }); }}><label>Nome<input name="name" required maxLength={120} /></label><button>Criar organização</button></form>
      <div className="table-scroll"><table><thead><tr><th>Organização</th><th>Ações</th></tr></thead><tbody>{organizations.map(org => <tr key={org.id}><td>{org.name}</td><td className="actions"><button className="secondary" onClick={() => { const name = window.prompt('Nome da organização:', org.name); if (name?.trim()) run(() => result(supabase.from('organizations').update({ name: name.trim() }).eq('id', org.id))); }}>Renomear</button><button className="danger" onClick={() => { if (window.prompt(`Esta ação exclui permanentemente TODOS os dados de ${org.name}. Digite o nome da organização para confirmar:`) === org.name) run(() => result(supabase.from('organizations').delete().eq('id', org.id))); }}>Excluir</button></td></tr>)}</tbody></table></div>
      <h3>Usuários e permissões</h3><p className="muted">Cadastre administradores ou super usuários. O e-mail é obrigatório e será usado no login. Super usuários têm acesso a todas as organizações.</p>
      <h4>{editing ? `Editar ${editing.email}` : 'Novo usuário'}</h4>
      <form key={editing?.id || 'new'} className="stack" onSubmit={e => {
        e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
        run(async () => {
          await result(supabase.rpc('save_user', { target_user: editing?.id || null, user_password: String(f.get('password') || ''), full_name: String(f.get('display_name') || '').trim(), user_email: String(f.get('email') || '').trim().toLowerCase(), new_role: f.get('app_role') }));
          form.reset(); setEditing(null);
        });
      }}>
        <label>Nome<input name="display_name" maxLength={120} defaultValue={editing?.display_name || ''} /></label>
        <label>E-mail<input name="email" type="email" required maxLength={254} defaultValue={editing?.email || ''} autoComplete="off" /></label>
        <label>{editing ? 'Nova senha (deixe vazia para manter)' : 'Senha'}<input name="password" type="password" required={!editing} minLength={8} maxLength={72} autoComplete="new-password" /></label>
        <label>Papel<select name="app_role" defaultValue={editing?.app_role || 'administrator'}><option value="administrator">Administrador</option><option value="superuser">Super usuário</option></select></label>
        <div className="row"><button>{editing ? 'Salvar usuário' : 'Criar usuário'}</button>{editing && <button type="button" className="secondary" onClick={() => setEditing(null)}>Cancelar</button>}</div>
      </form>
      {users.map(user => <article key={user.id} className="user-card"><div className="row between"><div><strong>{user.display_name || user.email}</strong><small>{user.email} · {user.app_role === 'superuser' ? 'Super usuário' : 'Administrador'}{user.id === currentUserId ? ' (você)' : ''}</small></div><div className="row"><button className="secondary" onClick={() => setEditing(user)}>Editar</button><button className="danger" disabled={user.id === currentUserId} title={user.id === currentUserId ? 'Você não pode excluir a própria conta.' : ''} onClick={() => { if (window.confirm(`Excluir permanentemente o usuário ${user.email}?`)) run(async () => { await result(supabase.rpc('delete_user', { target_user: user.id })); if (editing?.id === user.id) setEditing(null); }); }}>Excluir</button></div></div>
        <fieldset><legend>Organizações vinculadas</legend>{organizations.map(org => { const checked = members.some(m => m.user_id === user.id && m.organization_id === org.id); return <label className="check" key={org.id}><input type="checkbox" checked={checked} onChange={() => run(() => checked ? result(supabase.from('organization_members').delete().eq('user_id', user.id).eq('organization_id', org.id)) : result(supabase.from('organization_members').insert({ user_id: user.id, organization_id: org.id })))} />{org.name}</label>; })}{!organizations.length && <p>Crie uma organização primeiro.</p>}</fieldset>
      </article>)}
    </fieldset>
  </section>;
}
