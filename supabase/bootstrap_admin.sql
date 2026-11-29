-- Execute no SQL Editor DEPOIS das migrations. Nunca é chamado pelo navegador.
-- Só cria o primeiro super usuário; não restaura a senha em execuções posteriores.
begin;
do $$
declare user_id uuid;
begin
  perform pg_advisory_xact_lock(984327);
  if not exists(select 1 from public.profiles where app_role = 'superuser') then
    -- Substitua pelo e-mail real do primeiro super usuário antes de executar.
    user_id := public.provision_login('admin@example.com', 'admin', 'Admin');
    update public.profiles set app_role = 'superuser' where id = user_id;
  end if;
end;
$$;
commit;
