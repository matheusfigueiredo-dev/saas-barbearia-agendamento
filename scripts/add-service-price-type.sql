-- ============================================================================
-- Adiciona suporte a tipo de preço nos serviços do catálogo:
--   'fixed' = Preço fixo (padrão)
--   'from'  = A partir de
--
-- Como aplicar: Supabase Dashboard -> SQL Editor -> cole este arquivo -> Run.
-- O script é idempotente e pode ser executado mais de uma vez.
-- ============================================================================

begin;

alter table public.services_catalog
  add column if not exists price_type text not null default 'fixed';

update public.services_catalog
set price_type = 'fixed'
where price_type is null
   or price_type not in ('fixed', 'from');

do $$
begin
  if not exists (
    select 1
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'services_catalog'
      and c.conname = 'services_catalog_price_type_check'
  ) then
    alter table public.services_catalog
      add constraint services_catalog_price_type_check
      check (price_type in ('fixed', 'from'));
  end if;
end $$;

commit;

-- Verificação:
-- select id, title, price, price_type from public.services_catalog order by title;
