-- =============================================================================
-- Varendal Phase 1 Schema — Game Configuration Store + Authoritative Player State
-- Target Project: hrrkqjxfjiqzbywvcows (Supabase Postgres 17)
--
-- Security & Performance Standards:
-- - RLS enabled on EVERY table in public schema
-- - Public read-only access to game_* config tables (anon + authenticated)
-- - Strict owner-only reads on player tables using (select auth.uid())
-- - All writes executed server-side via World Server / Admin API (sb_secret_...)
-- - Foreign keys indexed; trigger functions pinned with set search_path = ''
-- =============================================================================

create extension if not exists pgcrypto;

-- Shared updated_at trigger helper (immutable search_path for Security Advisor)
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- =============================================================================
-- 1. GAME CONFIGURATION TABLES (Managed via Varendal Admin Panel)
-- =============================================================================

create table if not exists public.game_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.game_xp_levels (
  level integer primary key check (level >= 1 and level <= 200),
  total_xp bigint not null check (total_xp >= 0),
  xp_to_next bigint not null check (xp_to_next >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.game_monsters (
  id text primary key,
  name text not null,
  level integer not null default 1 check (level >= 1),
  max_hp integer not null default 100 check (max_hp >= 1),
  damage integer not null default 0 check (damage >= 0),
  speed_tiles_per_sec double precision not null default 2.5 check (speed_tiles_per_sec >= 0),
  aggro_behavior text not null default 'neutral'
    check (aggro_behavior in ('neutral', 'aggressive', 'timid', 'dummy')),
  aggro_range_tiles double precision not null default 0 check (aggro_range_tiles >= 0),
  leash_range_tiles double precision not null default 10 check (leash_range_tiles > 0),
  wander_radius_tiles double precision not null default 2.5 check (wander_radius_tiles >= 0),
  wander_speed_mult double precision not null default 0.45 check (wander_speed_mult > 0),
  wander_pause_min_ms integer not null default 1600 check (wander_pause_min_ms >= 0),
  wander_pause_max_ms integer not null default 3800 check (wander_pause_max_ms >= wander_pause_min_ms),
  walk_style text not null default 'step'
    check (walk_style in ('tip_tap', 'hop', 'step', 'hover', 'heavy', 'none')),
  flee_hp_percent double precision not null default 0 check (flee_hp_percent >= 0 and flee_hp_percent <= 1),
  flee_speed_mult double precision not null default 1.1 check (flee_speed_mult > 0),
  attack_range_tiles double precision not null default 1.2 check (attack_range_tiles > 0),
  attack_cooldown_ms integer not null default 1300 check (attack_cooldown_ms > 0),
  respawn_sec integer not null default 10 check (respawn_sec > 0),
  xp_reward integer not null default 10 check (xp_reward >= 0),
  gold_min integer not null default 0 check (gold_min >= 0),
  gold_max integer not null default 0 check (gold_max >= gold_min),
  sprite_key text not null,
  sprite_size integer not null default 16 check (sprite_size in (16, 20, 24, 32, 48, 64)),
  sprite_url text,
  sprite_meta jsonb,
  is_dummy boolean not null default false,
  emissive_hex text,
  drop_table jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.game_items (
  id text primary key,
  name text not null,
  top_category text not null default 'materials'
    check (top_category in ('starting', 'consumables', 'equipment', 'event_seasonal', 'materials')),
  category text not null default 'loot'
    check (category in ('consumable', 'ore', 'weapon', 'armor', 'tool', 'loot', 'scroll', 'event')),
  icon_key text not null,
  sprite_url text,
  sprite_meta jsonb,
  stackable boolean not null default true,
  max_stack integer not null default 9999 check (max_stack >= 1),
  equip_slot text,
  required_level integer not null default 1 check (required_level >= 1),
  heal_amount integer,
  buff_type text check (buff_type is null or buff_type in ('speed', 'strength', 'defense')),
  buff_duration_sec integer,
  attack_power integer,
  defense_power integer,
  attack_range_tiles double precision,
  attack_cooldown_ms integer,
  mining_power integer,
  gold_value integer not null default 1 check (gold_value >= 0),
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.game_world_assets (
  slug text primary key,
  archetype_id text not null,
  name text not null,
  prompt text not null default '',
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  frame_width integer not null check (frame_width > 0),
  frame_height integer not null check (frame_height > 0),
  sheet_cols integer not null default 1,
  sheet_rows integer not null default 1,
  directions jsonb,
  sprite_url text,
  manifest jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- =============================================================================
-- 2. PHASE 1 PLAYER, CHARACTER, INVENTORY & ECONOMY TABLES
-- =============================================================================

create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete cascade,
  auth_provider text not null default 'guest',
  email text,
  shards_balance integer not null default 0 check (shards_balance >= 0),
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.characters (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  name text not null unique,
  active_world_id text,
  lease_version bigint not null default 0,
  tile_x double precision not null default 17.5,
  tile_y double precision not null default 13.5,
  hp integer not null default 420 check (hp >= 0),
  max_hp integer not null default 420 check (max_hp >= 1),
  gold bigint not null default 120 check (gold >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.character_skills (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters(id) on delete cascade,
  skill_id text not null,
  xp bigint not null default 0 check (xp >= 0),
  unique (character_id, skill_id)
);

create table if not exists public.character_items (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters(id) on delete cascade,
  container text not null check (container in ('inv', 'bank', 'equip', 'hotbar')),
  slot_index integer not null check (slot_index >= 0),
  item_id text not null,
  qty integer not null default 1 check (qty >= 1),
  modifiers jsonb,
  unique (character_id, container, slot_index)
);

create table if not exists public.character_wardrobe (
  character_id uuid primary key references public.characters(id) on delete cascade,
  loadout jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.iap_transactions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  provider_tx_id text not null unique,
  product_id text not null,
  shards_granted integer not null check (shards_granted > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.market_orders (
  id uuid primary key default gen_random_uuid(),
  character_id uuid not null references public.characters(id) on delete cascade,
  side text not null check (side in ('buy', 'sell')),
  item_id text not null,
  price_each bigint not null check (price_each > 0),
  qty_total integer not null check (qty_total > 0),
  qty_filled integer not null default 0 check (qty_filled >= 0 and qty_filled <= qty_total),
  escrow_gold bigint not null default 0 check (escrow_gold >= 0),
  status text not null default 'open' check (status in ('open', 'filled', 'cancelled')),
  created_at timestamptz not null default now()
);

-- =============================================================================
-- 3. INDEXES (Foreign Keys + Hot Queries)
-- =============================================================================

create index if not exists idx_game_items_top_category on public.game_items (top_category);
create index if not exists idx_game_monsters_level on public.game_monsters (level);
create index if not exists idx_characters_account_id on public.characters (account_id);
create index if not exists idx_character_skills_character_id on public.character_skills (character_id);
create index if not exists idx_character_items_character_id on public.character_items (character_id);
create index if not exists idx_iap_transactions_account_id on public.iap_transactions (account_id);
create index if not exists idx_market_orders_character_id on public.market_orders (character_id);
create index if not exists idx_market_orders_book on public.market_orders (item_id, side, status, price_each)
  where status = 'open';

-- =============================================================================
-- 4. UPDATED_AT TRIGGERS
-- =============================================================================

drop trigger if exists trg_game_settings_updated_at on public.game_settings;
create trigger trg_game_settings_updated_at before update on public.game_settings
  for each row execute function public.set_updated_at();

drop trigger if exists trg_game_xp_levels_updated_at on public.game_xp_levels;
create trigger trg_game_xp_levels_updated_at before update on public.game_xp_levels
  for each row execute function public.set_updated_at();

drop trigger if exists trg_game_monsters_updated_at on public.game_monsters;
create trigger trg_game_monsters_updated_at before update on public.game_monsters
  for each row execute function public.set_updated_at();

drop trigger if exists trg_game_items_updated_at on public.game_items;
create trigger trg_game_items_updated_at before update on public.game_items
  for each row execute function public.set_updated_at();

drop trigger if exists trg_game_world_assets_updated_at on public.game_world_assets;
create trigger trg_game_world_assets_updated_at before update on public.game_world_assets
  for each row execute function public.set_updated_at();

drop trigger if exists trg_characters_updated_at on public.characters;
create trigger trg_characters_updated_at before update on public.characters
  for each row execute function public.set_updated_at();

drop trigger if exists trg_character_wardrobe_updated_at on public.character_wardrobe;
create trigger trg_character_wardrobe_updated_at before update on public.character_wardrobe
  for each row execute function public.set_updated_at();

-- =============================================================================
-- 5. ROW LEVEL SECURITY (Enabled on ALL public tables)
-- =============================================================================

alter table public.game_settings enable row level security;
alter table public.game_xp_levels enable row level security;
alter table public.game_monsters enable row level security;
alter table public.game_items enable row level security;
alter table public.game_world_assets enable row level security;
alter table public.accounts enable row level security;
alter table public.characters enable row level security;
alter table public.character_skills enable row level security;
alter table public.character_items enable row level security;
alter table public.character_wardrobe enable row level security;
alter table public.iap_transactions enable row level security;
alter table public.market_orders enable row level security;

-- Public read-only access for game configuration catalog (writes via secret backend key only)
drop policy if exists "game_settings_public_read" on public.game_settings;
create policy "game_settings_public_read" on public.game_settings
  for select to anon, authenticated using (true);

drop policy if exists "game_xp_levels_public_read" on public.game_xp_levels;
create policy "game_xp_levels_public_read" on public.game_xp_levels
  for select to anon, authenticated using (true);

drop policy if exists "game_monsters_public_read" on public.game_monsters;
create policy "game_monsters_public_read" on public.game_monsters
  for select to anon, authenticated using (true);

drop policy if exists "game_items_public_read" on public.game_items;
create policy "game_items_public_read" on public.game_items
  for select to anon, authenticated using (true);

drop policy if exists "game_world_assets_public_read" on public.game_world_assets;
create policy "game_world_assets_public_read" on public.game_world_assets
  for select to anon, authenticated using (true);

-- Owner-only read policies on player data (writes are strictly server-authoritative!)
drop policy if exists "accounts_self_read" on public.accounts;
create policy "accounts_self_read" on public.accounts
  for select to authenticated
  using (auth_user_id = (select auth.uid()));

drop policy if exists "characters_self_read" on public.characters;
create policy "characters_self_read" on public.characters
  for select to authenticated
  using (
    exists (
      select 1 from public.accounts a
      where a.id = characters.account_id and a.auth_user_id = (select auth.uid())
    )
  );

drop policy if exists "character_skills_self_read" on public.character_skills;
create policy "character_skills_self_read" on public.character_skills
  for select to authenticated
  using (
    exists (
      select 1 from public.characters c
      join public.accounts a on a.id = c.account_id
      where c.id = character_skills.character_id and a.auth_user_id = (select auth.uid())
    )
  );

drop policy if exists "character_items_self_read" on public.character_items;
create policy "character_items_self_read" on public.character_items
  for select to authenticated
  using (
    exists (
      select 1 from public.characters c
      join public.accounts a on a.id = c.account_id
      where c.id = character_items.character_id and a.auth_user_id = (select auth.uid())
    )
  );

drop policy if exists "character_wardrobe_self_read" on public.character_wardrobe;
create policy "character_wardrobe_self_read" on public.character_wardrobe
  for select to authenticated
  using (
    exists (
      select 1 from public.characters c
      join public.accounts a on a.id = c.account_id
      where c.id = character_wardrobe.character_id and a.auth_user_id = (select auth.uid())
    )
  );

drop policy if exists "iap_transactions_self_read" on public.iap_transactions;
create policy "iap_transactions_self_read" on public.iap_transactions
  for select to authenticated
  using (
    exists (
      select 1 from public.accounts a
      where a.id = iap_transactions.account_id and a.auth_user_id = (select auth.uid())
    )
  );

drop policy if exists "market_orders_open_or_self_read" on public.market_orders;
create policy "market_orders_open_or_self_read" on public.market_orders
  for select to authenticated
  using (
    status = 'open' or exists (
      select 1 from public.characters c
      join public.accounts a on a.id = c.account_id
      where c.id = market_orders.character_id and a.auth_user_id = (select auth.uid())
    )
  );

-- =============================================================================
-- 6. EXPLICIT DATA API GRANTS (Required on modern hardened Supabase projects)
-- =============================================================================

grant usage on schema public to anon, authenticated, service_role;

-- Backend World Server & Admin API (sb_secret_... -> service_role) gets full read/write
grant select, insert, update, delete on table
  public.game_settings,
  public.game_xp_levels,
  public.game_monsters,
  public.game_items,
  public.game_world_assets,
  public.accounts,
  public.characters,
  public.character_skills,
  public.character_items,
  public.character_wardrobe,
  public.iap_transactions,
  public.market_orders
to service_role;

-- Public read-only catalog access for game clients (protected by RLS above)
grant select on table
  public.game_settings,
  public.game_xp_levels,
  public.game_monsters,
  public.game_items,
  public.game_world_assets
to anon, authenticated;

-- Authenticated self-read access on player tables (enforced by owner RLS above)
grant select on table
  public.accounts,
  public.characters,
  public.character_skills,
  public.character_items,
  public.character_wardrobe,
  public.iap_transactions,
  public.market_orders
to authenticated;

notify pgrst, 'reload schema';
