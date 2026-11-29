import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

test('PostgreSQL: migração, RLS, papéis, isolamento e concorrência', async t => {
  const db = new PGlite({ extensions: { pgcrypto } });
  t.after(() => db.close());
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid$$;
    grant usage on schema auth, public to authenticated, anon;
    grant execute on function auth.uid() to authenticated, anon;
  `);
  await db.exec(await readFile(new URL('../supabase/migrations/001_initial.sql', import.meta.url), 'utf8'));
  const root = '00000000-0000-0000-0000-000000000001';
  const admin = '00000000-0000-0000-0000-000000000002';
  const other = '00000000-0000-0000-0000-000000000003';
  const orgA = '10000000-0000-0000-0000-000000000001';
  const orgB = '10000000-0000-0000-0000-000000000002';
  // Fixtures provisionadas pelo proprietário do banco, não por cadastro público.
  await db.query("select set_config('app.provisioning_user','on',false)");
  for (const [id, email] of [[root, 'root@test.local'], [admin, 'admin@test.local'], [other, 'other@test.local']]) {
    await db.query('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)', [id, email, { app_role: 'superuser' }]);
  }
  await db.query("select set_config('app.provisioning_user','off',false)");
  assert.equal((await db.query('select app_role from public.profiles where id=$1', [admin])).rows[0].app_role, 'administrator', 'metadados de cadastro não promovem usuário');
  await db.query("update public.profiles set app_role='superuser' where id=$1", [root]);
  async function login(id) {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec('set role authenticated');
  }
  await login(root);
  await db.query('insert into public.organizations(id,name) values($1,$2),($3,$4)', [orgA, 'A', orgB, 'B']);
  await db.query('insert into public.organization_members values($1,$2)', [orgA, admin]);
  assert.equal((await db.query('select * from public.organization_data')).rows.length, 2);
  await assert.rejects(db.query("select public.set_user_role($1,'administrator')", [root]), /último super usuário/);
  await login(admin);
  assert.equal((await db.query('select * from public.organizations')).rows.length, 1);
  assert.equal((await db.query('select * from public.organization_data where organization_id=$1', [orgB])).rows.length, 0);
  assert.equal((await db.query('select * from public.profiles')).rows.length, 1);
  await assert.rejects(db.query("update public.profiles set app_role='superuser' where id=$1", [admin]), /permission denied/);
  await assert.rejects(db.query("select public.set_user_role($1,'superuser')", [admin]), /Acesso negado/);
  await assert.rejects(db.query("insert into public.organizations(name) values('Invasão')"), /row-level security/);
  await assert.rejects(db.query('insert into public.organization_members values($1,$2)', [orgB, admin]), /row-level security/);
  const data = { roles: [], people: [], events: [], blocks: [] };
  await assert.rejects(db.query('select public.save_organization_data($1,0,$2)', [orgB, data]), /Acesso negado/);
  assert.equal((await db.query('select public.save_organization_data($1,0,$2) as revision', [orgA, data])).rows[0].revision, 1);
  await assert.rejects(db.query('select public.save_organization_data($1,0,$2)', [orgA, data]), /outro administrador/);
  await assert.rejects(db.query('select public.save_organization_data($1,1,$2)', [orgA, {}]), /Dados inválidos/);
  await assert.rejects(db.query('update public.organization_data set data=$1 where organization_id=$2', [data, orgA]), /permission denied/);
  await login(other);
  assert.equal((await db.query('select * from public.organizations')).rows.length, 0);
  await assert.rejects(db.query('select public.save_organization_data($1,1,$2)', [orgA, data]), /Acesso negado/);
  await login(root);
  await db.query('insert into public.organization_members values($1,$2)', [orgB, admin]);
  await login(admin);
  assert.equal((await db.query('select * from public.organizations')).rows.length, 2, 'administrador pode pertencer a várias organizações');
  await login(root);
  await db.query('delete from public.organization_members where organization_id=$1 and user_id=$2', [orgA, admin]);
  await login(admin);
  assert.equal((await db.query('select * from public.organization_data where organization_id=$1', [orgA])).rows.length, 0);
  await assert.rejects(db.query('select public.save_organization_data($1,1,$2)', [orgA, data]), /Acesso negado/);
  await db.exec('reset role; set role anon');
  await assert.rejects(db.query('select * from public.organization_data'), /permission denied/);
  await assert.rejects(db.query('select public.save_organization_data($1,1,$2)', [orgA, data]), /permission denied/);
});
