-- Execute uma vez no SQL Editor do Supabase, ou use supabase db push.
begin;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null default '',
  app_role text not null default 'administrator' check (app_role in ('superuser', 'administrator')),
  created_at timestamptz not null default now()
);
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 120),
  created_at timestamptz not null default now()
);
create table public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (organization_id, user_id)
);
create index on public.organization_members(user_id);
-- Documento por organização: mantém o formato do legado e permite importação sem perda.
-- Revisão otimista impede que dois administradores sobrescrevam alterações silenciosamente.
create table public.organization_data (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  data jsonb not null default '{"roles":[],"people":[],"events":[],"blocks":[]}',
  revision bigint not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  check (jsonb_typeof(data) = 'object'),
  check (jsonb_typeof(data->'roles') = 'array' and jsonb_typeof(data->'people') = 'array'
    and jsonb_typeof(data->'events') = 'array' and jsonb_typeof(data->'blocks') = 'array'),
  check (data ?& array['roles','people','events','blocks'])
);

create function public.is_superuser() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.profiles where id = auth.uid() and app_role = 'superuser');
$$;
create function public.can_access_organization(org_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_superuser() or exists (
    select 1 from public.organization_members where organization_id = org_id and user_id = auth.uid()
  );
$$;

create function public.handle_auth_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('app.provisioning_user', true) is distinct from 'on' then
    raise exception 'Cadastro público desabilitado. Solicite acesso a um super usuário.';
  end if;
  insert into public.profiles(id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'display_name',''));
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_auth_user();
-- Inclui usuários criados antes da migração, sem conceder organizações ou super acesso.
insert into public.profiles(id,email,display_name)
select id,coalesce(email,''),coalesce(raw_user_meta_data->>'display_name','') from auth.users
on conflict (id) do nothing;

create function public.initialize_organization() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.organization_data(organization_id) values(new.id);
  return new;
end;
$$;
create trigger on_organization_created after insert on public.organizations
for each row execute function public.initialize_organization();

alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.organization_data enable row level security;

create policy profiles_read on public.profiles for select to authenticated
using (id = auth.uid() or public.is_superuser());
create policy organizations_read on public.organizations for select to authenticated
using (public.can_access_organization(id));
create policy organizations_insert on public.organizations for insert to authenticated
with check (public.is_superuser());
create policy organizations_update on public.organizations for update to authenticated
using (public.is_superuser()) with check (public.is_superuser());
create policy organizations_delete on public.organizations for delete to authenticated
using (public.is_superuser());
create policy members_read on public.organization_members for select to authenticated
using (user_id = auth.uid() or public.is_superuser());
create policy members_insert on public.organization_members for insert to authenticated
with check (public.is_superuser());
create policy members_delete on public.organization_members for delete to authenticated
using (public.is_superuser());
create policy organization_data_read on public.organization_data for select to authenticated
using (public.can_access_organization(organization_id));
-- Escritas somente via RPC, com verificação de autorização e versão no servidor.
create function public.save_organization_data(org_id uuid, expected_revision bigint, new_data jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare next_revision bigint;
begin
  if auth.uid() is null or not public.can_access_organization(org_id) then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  if new_data is null or jsonb_typeof(new_data) <> 'object'
    or not (new_data ?& array['roles','people','events','blocks'])
    or jsonb_typeof(new_data->'roles') <> 'array' or jsonb_typeof(new_data->'people') <> 'array'
    or jsonb_typeof(new_data->'events') <> 'array' or jsonb_typeof(new_data->'blocks') <> 'array'
    or octet_length(new_data::text) > 10485760 then
    raise exception 'Dados inválidos ou maiores que 10 MB.';
  end if;
  update public.organization_data set data = new_data, revision = revision + 1,
    updated_at = now(), updated_by = auth.uid()
    where organization_id = org_id and revision = expected_revision
    returning revision into next_revision;
  if next_revision is null then
    raise exception 'Os dados foram alterados por outro administrador. Recarregue antes de tentar novamente.' using errcode = '40001';
  end if;
  return next_revision;
end;
$$;

create function public.set_user_role(target_user uuid, new_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- Serializa mudanças de papel e impede remover o último super usuário.
  perform pg_advisory_xact_lock(984327);
  if not public.is_superuser() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  if new_role not in ('administrator','superuser') or new_role is null then raise exception 'Papel inválido.'; end if;
  if new_role = 'administrator' and exists(select 1 from public.profiles where id=target_user and app_role='superuser')
    and (select count(*) from public.profiles where app_role='superuser') <= 1 then
    raise exception 'Não é possível remover o último super usuário.';
  end if;
  update public.profiles set app_role = new_role where id = target_user;
  if not found then raise exception 'Usuário não encontrado.'; end if;
end;
$$;

revoke all on public.profiles, public.organizations, public.organization_members, public.organization_data from anon, authenticated;
grant select on public.profiles, public.organization_data to authenticated;
grant select, insert, update, delete on public.organizations to authenticated;
grant select, insert, delete on public.organization_members to authenticated;
revoke all on function public.is_superuser(), public.can_access_organization(uuid),
  public.save_organization_data(uuid,bigint,jsonb), public.set_user_role(uuid,text),
  public.handle_auth_user(), public.initialize_organization() from public, anon;
grant execute on function public.is_superuser(), public.can_access_organization(uuid),
  public.save_organization_data(uuid,bigint,jsonb), public.set_user_role(uuid,text) to authenticated;

-- Helper restrito ao proprietário do banco; nunca disponível via API.
create function public.provision_login(user_email text, user_password text, full_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare user_id uuid := gen_random_uuid();
begin
  user_email := lower(trim(user_email));
  if user_email is null or length(user_email) > 254 or user_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Informe um e-mail válido.';
  end if;
  perform set_config('app.provisioning_user', 'on', true);
  insert into auth.users(instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', user_id, 'authenticated', 'authenticated',
    user_email, extensions.crypt(user_password, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}',
    jsonb_build_object('display_name', full_name), now(), now(), '', '', '', '');
  insert into auth.identities(id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), user_id, user_id::text,
    jsonb_build_object('sub', user_id::text, 'email', user_email, 'email_verified', true, 'phone_verified', false),
    'email', now(), now(), now());
  perform set_config('app.provisioning_user', 'off', true);
  return user_id;
end;
$$;
revoke all on function public.provision_login(text,text,text) from public, anon, authenticated;

create function public.save_user(target_user uuid, user_email text, user_password text,
  full_name text, new_role text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare user_id uuid := target_user;
begin
  perform pg_advisory_xact_lock(984327);
  if not public.is_superuser() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  user_email := lower(trim(user_email));
  if user_email is null or length(user_email) > 254 or user_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Informe um e-mail válido.';
  end if;
  if length(coalesce(full_name, '')) > 120 then raise exception 'Nome muito longo.'; end if;
  if new_role is null or new_role not in ('administrator','superuser') then raise exception 'Papel inválido.'; end if;
  if exists(select 1 from auth.users where lower(email) = user_email and (target_user is null or id <> target_user)) then
    raise exception 'E-mail já cadastrado.';
  end if;
  if (target_user is null or coalesce(user_password, '') <> '') and
    (user_password is null or length(user_password) < 8 or octet_length(user_password) > 72) then
    raise exception 'A senha deve ter pelo menos 8 caracteres e no máximo 72 bytes.';
  end if;
  if target_user is null then
    user_id := public.provision_login(user_email, user_password, coalesce(full_name, ''));
  else
    perform public.set_user_role(target_user, new_role);
    update auth.users set email = user_email,
      encrypted_password = case when coalesce(user_password, '') = '' then encrypted_password
        else extensions.crypt(user_password, extensions.gen_salt('bf')) end,
      raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('display_name', coalesce(full_name, '')),
      email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now()
    where id = user_id;
    update auth.identities set identity_data = identity_data || jsonb_build_object('email', user_email), updated_at = now()
    where auth.identities.user_id = target_user and provider = 'email';
    -- Revoga sessões anteriores ao redefinir a senha (JWTs já emitidos expiram normalmente).
    if coalesce(user_password, '') <> '' then
      delete from auth.sessions where auth.sessions.user_id = target_user;
    end if;
  end if;
  update public.profiles set display_name = coalesce(full_name, ''),
    email = user_email, app_role = new_role where id = user_id;
  return user_id;
end;
$$;

-- Mantém o e-mail de identificação sincronizado também em alterações pelo Auth.
create function public.sync_auth_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email is null or trim(new.email) = '' then raise exception 'E-mail obrigatório.'; end if;
  update public.profiles set email = lower(new.email) where id = new.id;
  return new;
end;
$$;
create trigger on_auth_email_changed after update of email on auth.users
for each row execute function public.sync_auth_email();
revoke all on function public.sync_auth_email() from public, anon, authenticated;

create function public.delete_user(target_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(984327);
  if not public.is_superuser() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  if target_user = auth.uid() then raise exception 'Você não pode excluir a própria conta.'; end if;
  delete from auth.users where id = target_user;
  if not found then raise exception 'Usuário não encontrado.'; end if;
end;
$$;
revoke all on function public.save_user(uuid,text,text,text,text), public.delete_user(uuid) from public, anon;
grant execute on function public.save_user(uuid,text,text,text,text), public.delete_user(uuid) to authenticated;
commit;
