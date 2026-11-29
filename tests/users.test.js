import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

test('E-mail/senha: bootstrap, CRUD, permissões e bloqueio de autoexclusão', async t => {
  const db = new PGlite({ extensions: { pgcrypto } });
  t.after(() => db.close());
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users (
      id uuid primary key, instance_id uuid, aud text, role text, email text unique,
      encrypted_password text, email_confirmed_at timestamptz,
      raw_app_meta_data jsonb, raw_user_meta_data jsonb default '{}',
      created_at timestamptz, updated_at timestamptz,
      confirmation_token text, recovery_token text, email_change_token_new text, email_change text
    );
    create table auth.identities (
      id uuid primary key, user_id uuid references auth.users on delete cascade,
      provider_id text, identity_data jsonb, provider text,
      last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz,
      unique(provider_id, provider)
    );
    create table auth.sessions (id uuid primary key, user_id uuid references auth.users on delete cascade);
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid$$;
    grant usage on schema auth, public to authenticated, anon;
    grant execute on function auth.uid() to authenticated, anon;
  `);
  const sql = name => readFile(new URL(`../supabase/${name}`, import.meta.url), 'utf8');
  const legacyId = '00000000-0000-0000-0000-000000000001';
  await db.query('insert into auth.users(id,email) values($1,$2)', [legacyId, 'legacy@example.com']);
  await db.exec(await sql('migrations/001_initial.sql'));
  const legacy = (await db.query('select * from public.profiles where id=$1', [legacyId])).rows[0];
  assert.equal(legacy.email, 'legacy@example.com');
  assert.equal((await db.query('select email from auth.users where id=$1', [legacyId])).rows[0].email, legacy.email);
  await db.exec(await sql('bootstrap_admin.sql'));
  const root = (await db.query("select * from public.profiles where email='admin@example.com'")).rows[0];
  assert.equal(root.app_role, 'superuser');
  assert.equal(root.display_name, 'Admin');
  assert.equal((await db.query("select encrypted_password = extensions.crypt('admin', encrypted_password) as valid from auth.users where id=$1", [root.id])).rows[0].valid, true);
  await db.exec(await sql('bootstrap_admin.sql'));
  assert.equal((await db.query("select * from public.profiles where app_role='superuser'")).rows.length, 1);
  async function login(id, role = 'authenticated') {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id || '']);
    await db.exec(`set role ${role}`);
  }
  const save = (id, email, password, role = 'administrator') => db.query(
    'select public.save_user($1,$2,$3,$4,$5) as id', [id, email, password, 'Nome', role]);
  await login(root.id);
  await assert.rejects(db.query('select public.delete_user($1)', [root.id]), /própria conta/);
  await assert.rejects(save(root.id, root.email, '', 'administrator'), /último super usuário/);
  await assert.rejects(save(null, 'Invalido@', 'password123'), /e-mail válido/);
  await assert.rejects(save(null, '', 'password123'), /e-mail válido/);
  await assert.rejects(save(null, null, 'password123'), /e-mail válido/);
  await assert.rejects(save(null, 'novo@example.com', 'curta'), /senha deve/);
  const admin = (await save(null, 'equipe@example.com', 'password123')).rows[0].id;
  const other = (await save(null, 'outro@example.com', 'password123', 'superuser')).rows[0].id;
  await assert.rejects(save(null, 'EQUIPE@example.com', 'password123'), /já cadastrado/);
  await save(admin, ' EquipeNova@example.com ', '', 'administrator');
  await db.exec('reset role');
  assert.equal((await db.query('select email from auth.users where id=$1', [admin])).rows[0].email, 'equipenova@example.com');
  assert.equal((await db.query('select email from public.profiles where id=$1', [admin])).rows[0].email, 'equipenova@example.com');
  assert.equal((await db.query('select identity_data->>\'email\' as email from auth.identities where user_id=$1', [admin])).rows[0].email, 'equipenova@example.com');
  assert.equal((await db.query("select encrypted_password = extensions.crypt('password123', encrypted_password) as valid from auth.users where id=$1", [admin])).rows[0].valid, true);
  await db.query('insert into auth.sessions values(gen_random_uuid(),$1)', [admin]);
  await login(root.id);
  await save(admin, 'equipenova@example.com', 'novasenha123');
  await db.exec('reset role');
  assert.equal((await db.query('select * from auth.sessions where user_id=$1', [admin])).rows.length, 0);
  assert.equal((await db.query("select encrypted_password = extensions.crypt('novasenha123', encrypted_password) as valid from auth.users where id=$1", [admin])).rows[0].valid, true);
  await login(admin);
  await assert.rejects(save(null, 'ataque@example.com', 'password123', 'superuser'), /Acesso negado/);
  await assert.rejects(save(admin, 'equipenova@example.com', '', 'superuser'), /Acesso negado/);
  await assert.rejects(db.query('select public.delete_user($1)', [other]), /Acesso negado/);
  await assert.rejects(db.query("select public.provision_login('Ataque','password123','')"), /permission denied/);
  await login('', 'anon');
  await assert.rejects(save(null, 'ataque@example.com', 'password123'), /permission denied/);
  await assert.rejects(db.query('select public.delete_user($1)', [other]), /permission denied/);
  await db.exec('reset role');
  await assert.rejects(db.query('insert into auth.users(id,email) values(gen_random_uuid(),$1)', ['signup@example.com']), /Cadastro público desabilitado/);
  await login(root.id);
  await save(other, 'outroeditado@example.com', '', 'administrator');
  await save(other, 'outroeditado@example.com', '', 'superuser');
  await db.query('insert into public.organizations(name) values($1)', ['Teste']);
  const org = (await db.query('select id from public.organizations')).rows[0].id;
  await db.query('insert into public.organization_members values($1,$2)', [org, admin]);
  await db.query('select public.delete_user($1)', [admin]);
  assert.equal((await db.query('select * from public.organization_members where user_id=$1', [admin])).rows.length, 0);
  await db.query('select public.delete_user($1)', [other]);
  assert.equal((await db.query('select * from public.profiles where id=$1', [other])).rows.length, 0);
  await db.exec('reset role');
  assert.equal((await db.query('select * from auth.identities where user_id=$1', [other])).rows.length, 0);
  await login(other);
  await assert.rejects(save(null, 'excluido@example.com', 'password123'), /Acesso negado/);
});
