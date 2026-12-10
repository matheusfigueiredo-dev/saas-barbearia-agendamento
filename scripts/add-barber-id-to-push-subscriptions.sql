-- ============================================================================
-- Adiciona a coluna opcional `barber_id` em `public.push_subscriptions` para
-- separar explicitamente as inscrições de notificação push por barbeiro
-- (Lucas Dantas, Victor Emanuel, etc.).
--
-- Observação: as Netlify Functions (`push-register` e `booking-notify-push`)
-- já funcionam mesmo antes de executar este SQL (usando a coluna `label`),
-- mas aplicar este script deixa o schema mais limpo e indexado por barbeiro.
--
-- Como aplicar: Supabase Dashboard -> SQL Editor -> cole este arquivo -> Run.
-- O script é idempotente e pode ser executado mais de uma vez.
-- ============================================================================

begin;

alter table public.push_subscriptions
  add column if not exists barber_id uuid references public.barbers(id) on delete cascade;

create index if not exists idx_push_subscriptions_barber_id
  on public.push_subscriptions (barber_id);

-- Preenche `barber_id` para inscrições antigas do Lucas (salvas com label = 'barbeiro')
update public.push_subscriptions ps
set barber_id = b.id
from public.barbers b
where ps.barber_id is null
  and (ps.label is null or lower(trim(ps.label)) in ('', 'barbeiro', 'barber', 'default', 'admin') or lower(ps.label) like '%lucas%')
  and lower(b.display_name) like '%lucas%';

-- Preenche `barber_id` para inscrições do Victor (caso já existam salvas via label)
update public.push_subscriptions ps
set barber_id = b.id
from public.barbers b
where ps.barber_id is null
  and lower(coalesce(ps.label, '')) like '%victor%'
  and lower(b.display_name) like '%victor%';

commit;

-- Verificação:
-- select endpoint, label, barber_id, enabled, created_at
-- from public.push_subscriptions
-- order by created_at desc;
