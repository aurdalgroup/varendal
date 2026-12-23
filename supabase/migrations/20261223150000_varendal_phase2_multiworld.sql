-- =============================================================================
-- Varendal Phase 2 Schema — Multi-World Directory, Coordinated Content Reloads
-- & Multi-Floor Character Persistence
-- Target Project: hrrkqjxfjiqzbywvcows (Supabase Postgres 17)
-- =============================================================================

-- 1. Multi-World Directory (1 World now, effortless scaling to World 2, 3, ...!)
create table if not exists public.game_worlds (
  id text primary key,
  name text not null,
  region text not null default 'EU',
  http_url text not null,
  ws_url text not null,
  players_online integer not null default 0 check (players_online >= 0),
  max_players integer not null default 500 check (max_players >= 1),
  status text not null default 'online'
    check (status in ('online', 'draining', 'maintenance', 'offline')),
  content_version bigint not null default 1,
  app_version text not null default '0.1.0',
  sort_order integer not null default 1,
  last_heartbeat_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Persist character vertical map layer (Floor -1, 0, +1) across restarts & world hops
alter table public.characters
  add column if not exists floor integer not null default 0;

-- 3. Indexes
create index if not exists idx_game_worlds_sort_status
  on public.game_worlds (sort_order, status);

create index if not exists idx_characters_active_world_id
  on public.characters (active_world_id)
  where active_world_id is not null;

-- 4. Updated-at trigger
drop trigger if exists trg_game_worlds_updated_at on public.game_worlds;
create trigger trg_game_worlds_updated_at before update on public.game_worlds
  for each row execute function public.set_updated_at();

-- 5. Row Level Security (public read-only for World Picker; backend writes via secret key)
alter table public.game_worlds enable row level security;

drop policy if exists "game_worlds_public_read" on public.game_worlds;
create policy "game_worlds_public_read" on public.game_worlds
  for select to anon, authenticated using (true);

-- 6. Explicit Data API grants
grant select, insert, update, delete on table public.game_worlds to service_role;
grant select on table public.game_worlds to anon, authenticated;

-- 7. Seed cross-world content reload coordination nonce in game_settings
insert into public.game_settings (key, value)
values ('content_reload_nonce', jsonb_build_object('nonce', 1, 'updatedAt', now()))
on conflict (key) do nothing;

notify pgrst, 'reload schema';
