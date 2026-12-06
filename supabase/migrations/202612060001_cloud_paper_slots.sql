-- Plusieurs comptes PAPER GOLD M15 par utilisateur : 20k (« main », compte existant), 40k et 80k.
-- Rétrocompatible : le compte existant devient le slot « main » sans aucune modification de son état.
-- PAPER uniquement, LIVE OFF.

alter table public.cloud_paper_accounts add column if not exists slot text not null default 'main';
alter table public.cloud_paper_accounts drop constraint if exists cloud_paper_accounts_slot_check;
alter table public.cloud_paper_accounts add constraint cloud_paper_accounts_slot_check check (slot in ('main', '40k', '80k'));
alter table public.cloud_paper_accounts drop constraint cloud_paper_accounts_pkey;
alter table public.cloud_paper_accounts add constraint cloud_paper_accounts_pkey primary key (user_id, slot);

alter table public.cloud_paper_events add column if not exists slot text not null default 'main';
alter table public.cloud_paper_events drop constraint if exists cloud_paper_events_slot_check;
alter table public.cloud_paper_events add constraint cloud_paper_events_slot_check check (slot in ('main', '40k', '80k'));
alter table public.cloud_paper_events drop constraint cloud_paper_events_pkey;
alter table public.cloud_paper_events add constraint cloud_paper_events_pkey primary key (user_id, slot, event_id);
create index if not exists cloud_paper_events_slot_time_idx on public.cloud_paper_events (user_id, slot, occurred_at desc);

create or replace function public.cloud_paper_commit_cycle_slot(
  p_user_id uuid, p_slot text, p_expected_revision bigint, p_state jsonb, p_events jsonb, p_updated_at timestamptz
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_revision bigint;
  event jsonb;
begin
  select revision into current_revision
  from public.cloud_paper_accounts
  where user_id = p_user_id and slot = p_slot
  for update;

  if not found or current_revision <> p_expected_revision then
    return false;
  end if;

  update public.cloud_paper_accounts
  set state = p_state,
      running = coalesce((p_state ->> 'running')::boolean, false),
      revision = revision + 1,
      updated_at = p_updated_at
  where user_id = p_user_id and slot = p_slot;

  if jsonb_typeof(p_events) <> 'array' then
    raise exception 'Cloud PAPER events must be an array';
  end if;

  for event in select value from jsonb_array_elements(p_events)
  loop
    insert into public.cloud_paper_events (user_id, slot, event_id, event_type, occurred_at, payload)
    values (p_user_id, p_slot, event ->> 'event_id', event ->> 'event_type', (event ->> 'occurred_at')::timestamptz, event -> 'payload')
    on conflict (user_id, slot, event_id) do nothing;
  end loop;

  return true;
end;
$$;


-- Ancienne fonction : limitée au slot « main » (compatibilité pendant le déploiement).
create or replace function public.cloud_paper_commit_cycle(
  p_user_id uuid, p_expected_revision bigint, p_state jsonb, p_events jsonb, p_updated_at timestamptz
) returns boolean
language sql
security definer
set search_path = ''
as $$
  select public.cloud_paper_commit_cycle_slot(p_user_id, 'main', p_expected_revision, p_state, p_events, p_updated_at);
$$;

revoke all on function public.cloud_paper_commit_cycle_slot(uuid, text, bigint, jsonb, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.cloud_paper_commit_cycle_slot(uuid, text, bigint, jsonb, jsonb, timestamptz) to service_role;
revoke all on function public.cloud_paper_commit_cycle(uuid, bigint, jsonb, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.cloud_paper_commit_cycle(uuid, bigint, jsonb, jsonb, timestamptz) to service_role;
