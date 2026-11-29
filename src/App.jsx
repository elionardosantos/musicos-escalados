import { useEffect, useRef, useState } from 'react';
import { result, supabase } from './supabase';
import Workspace from './Workspace';
import Administration from './Administration';
import Sidebar from './components/Sidebar';

export default function App() {
  const [session, setSession] = useState(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) { setSession(data.session); setReady(true); }
    });
    const { data } = supabase.auth.onAuthStateChange((_event, value) => {
      setSession(value); setReady(true);
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, []);
  if (!supabase) return <div className="auth-card"><h1>Musicos Escalados</h1><p>Configure o Supabase no arquivo <code>.env</code> e reinicie a aplicação. Consulte o README.</p></div>;
  if (!ready) return <p className="loading">Carregando sessão…</p>;
  if (!session) return <Auth />;
  return <Dashboard key={session.user.id} session={session} />;
}

function Auth() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('');
    const f = new FormData(event.currentTarget);
    const email = String(f.get('email') || '').trim().toLowerCase();
    const password = String(f.get('password') || '');
    try {
      await result(supabase.auth.signInWithPassword({ email, password }));
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <main className="auth-card"><span className="eyebrow">MÚSICA · EQUIPES · ORGANIZAÇÃO</span><h1>Musicos Escalados</h1><p className="muted">Sua equipe em harmonia, em cada evento.</p>
    <h2>Acessar sua conta</h2>
    <form onSubmit={submit} className="stack">
      <label>E-mail<input name="email" type="email" required autoComplete="username" maxLength={254} /></label>
      <label>Senha<input name="password" type="password" required autoComplete="current-password" /></label>
      {error && <p role="alert" className="error">{error}</p>}
      <button disabled={busy}>{busy ? 'Aguarde…' : 'Entrar'}</button>
    </form>
  </main>;
}

function Dashboard({ session }) {
  const [profile, setProfile] = useState(null);
  const [organizations, setOrganizations] = useState([]);
  const [orgId, setOrgId] = useState('');
  const [admin, setAdmin] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);
  async function load() {
    const token = ++generation.current;
    setError('');
    try {
      const [p, orgs] = await Promise.all([
        result(supabase.from('profiles').select('*').eq('id', session.user.id).single()),
        result(supabase.from('organizations').select('*').order('name')),
      ]);
      if (token !== generation.current) return;
      setProfile(p); setOrganizations(orgs);
      setOrgId(current => orgs.some(o => o.id === current) ? current : orgs[0]?.id || '');
      if (p.app_role !== 'superuser') setAdmin(false);
    } catch (e) { if (token === generation.current) setError(e.message); }
    finally { if (token === generation.current) setLoading(false); }
  }
  useEffect(() => {
    load();
    const reload = () => load();
    window.addEventListener('focus', reload);
    return () => { generation.current++; window.removeEventListener('focus', reload); };
  }, []);
  const selected = organizations.find(o => o.id === orgId);
  const isSuperuser = profile?.app_role === 'superuser';
  const account = <>
    <div className="sidebar-user"><strong>{profile?.display_name || profile?.email || session.user.email}</strong><small>{isSuperuser ? 'Super usuário' : 'Administrador'}</small></div>
    <button type="button" className="secondary" onClick={async () => { try { await result(supabase.auth.signOut()); } catch (e) { setError(e.message); setMenuOpen(false); } }}>Sair</button>
  </>;
  return <>
    <header><div className="header-brand"><button type="button" className="light menu-toggle" aria-label="Abrir menu" aria-expanded={menuOpen} aria-controls={menuOpen ? 'sections-menu' : undefined} onClick={() => setMenuOpen(true)}><span aria-hidden="true">☰</span></button><div><h1>Musicos Escalados</h1>{!loading && (organizations.length > 1 || isSuperuser ?
      <select className="header-organization" aria-label="Organização ou gerenciamento" value={admin && isSuperuser ? 'administration' : orgId} onChange={e => {
        const value = e.target.value;
        setMenuOpen(false);
        setAdmin(value === 'administration');
        if (value !== 'administration') setOrgId(value);
      }}>
        {!orgId && <option value="" disabled>Selecione uma organização</option>}
        {organizations.map(org => <option key={org.id} value={org.id}>{org.name}</option>)}
        {isSuperuser && <option value="administration">Organizações e acessos</option>}
      </select> : selected && <small>{selected.name}</small>)}</div></div></header>
    {menuOpen && (loading || (admin && isSuperuser) || !selected) && <Sidebar close={() => setMenuOpen(false)} account={account} />}
    <main>
      {error && <div className="error" role="alert">{error} <button className="secondary" onClick={load}>Tentar novamente</button></div>}
      {loading ? <p>Carregando organizações…</p> : <>
        {admin && isSuperuser ? <Administration currentUserId={session.user.id} organizations={organizations} reload={load} /> : selected ? <Workspace key={orgId} organization={selected} menuOpen={menuOpen} closeMenu={() => setMenuOpen(false)} account={account} /> : <section className="empty"><h2>{isSuperuser ? 'Crie sua primeira organização' : 'Aguardando liberação de acesso'}</h2><p>{isSuperuser ? 'Selecione “Organizações e acessos” na lista abaixo do nome do app para começar.' : 'Peça a um super usuário para vincular sua conta a uma ou mais organizações.'}</p></section>}
      </>}
    </main>
  </>;
}
