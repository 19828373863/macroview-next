-- MacroView Next · Supabase Multi-User Auth & Cloud Sync Schema (RLS Enforced)
-- Paste into Supabase Dashboard -> SQL Editor -> Run once (idempotent).

create table if not exists public.user_states (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  favorites jsonb not null default '[]'::jsonb,
  academy_progress jsonb not null default '{}'::jsonb,
  studio_presets jsonb not null default '[]'::jsonb,
  theme text not null default 'light' check (theme in ('light', 'dark')),
  updated_at timestamptz not null default now()
);

comment on table public.user_states is 'Per-user MacroView Next synced preferences, favorites, academy quiz progress, and Chart Studio presets.';

create or replace function public.mv_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  return new;
end;
$$;

drop trigger if exists trg_user_states_updated_at on public.user_states;
create trigger trg_user_states_updated_at
  before update on public.user_states
  for each row
  execute function public.mv_touch_updated_at();

alter table public.user_states enable row level security;

grant usage on schema public to anon, authenticated;
grant select on public.user_states to anon;
grant select, insert, update, delete on public.user_states to authenticated;

drop policy if exists "user_states_select_own" on public.user_states;
create policy "user_states_select_own"
  on public.user_states
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "user_states_insert_own" on public.user_states;
create policy "user_states_insert_own"
  on public.user_states
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "user_states_update_own" on public.user_states;
create policy "user_states_update_own"
  on public.user_states
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "user_states_delete_own" on public.user_states;
create policy "user_states_delete_own"
  on public.user_states
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);
