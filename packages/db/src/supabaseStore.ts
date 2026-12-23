import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type {
  ItemDef,
  MonsterDef,
  WorldAssetDef,
  XpLevelEntry,
  XpTableFile,
} from "@varendal/content-schema";

export interface SupabaseEnvConfig {
  projectId: string;
  url: string;
  publishableKey: string;
  secretKey: string;
}

export interface SupabaseStatus {
  configured: boolean;
  connected: boolean;
  schemaReady: boolean;
  storageReady: boolean;
  projectId: string;
  url: string;
  counts?: {
    xpLevels: number;
    monsters: number;
    items: number;
    worldAssets: number;
    characters: number;
  };
  error?: string;
}

export interface PersistedCharacterRecord {
  characterId: string;
  accountId: string;
  ownerAuthUserId?: string | null;
  activeWorldId?: string | null;
  leaseVersion: number;
  name: string;
  floor: number;
  tileX: number;
  tileY: number;
  hp: number;
  maxHp: number;
  gold: number;
  meleeXp: number;
  miningXp: number;
  woodcuttingXp: number;
  hotbar: Array<{ itemId: string; qty: number } | null>;
  inventory: Array<{ itemId: string; qty: number } | null>;
  bank: Array<{ itemId: string; qty: number } | null>;
  loadout?: Record<string, string>;
}

export type WorldServerStatus = "online" | "draining" | "maintenance" | "offline";

export interface WorldDirectoryEntry {
  id: string;
  name: string;
  region: string;
  httpUrl: string;
  wsUrl: string;
  playersOnline: number;
  maxPlayers: number;
  status: WorldServerStatus;
  contentVersion: number;
  appVersion: string;
  sortOrder: number;
  lastHeartbeatAt: string;
}

export interface VerifiedSupabaseUser {
  id: string;
  email: string | null;
}

/** Loads .env from repo root if variables aren't already in process.env */
export function loadSupabaseEnv(repoRoot: string): SupabaseEnvConfig | null {
  const envPath = resolve(repoRoot, ".env");
  const fileVars: Record<string, string> = {};
  if (existsSync(envPath)) {
    const raw = readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      fileVars[key] = val;
    }
  }

  const get = (k: string) => process.env[k] || fileVars[k] || "";
  const url = get("SUPABASE_URL").replace(/\/+$/, "");
  const secretKey = get("SUPABASE_SECRET_KEY");
  const publishableKey = get("SUPABASE_PUBLISHABLE_KEY");
  const projectId =
    get("SUPABASE_PROJECT_ID") ||
    url.match(/^https:\/\/([a-z0-9-]+)\.supabase\.co/i)?.[1] ||
    "";

  if (!url || !secretKey) return null;
  return { projectId, url, publishableKey, secretKey };
}

/**
 * Lightweight, server-only Supabase PostgREST + Storage client using the secret key.
 * Zero native driver bloat — works identically in Node, Bun, and Hetzner World Servers.
 */
export class VarendalSupabaseStore {
  constructor(private readonly cfg: SupabaseEnvConfig) {}

  get projectId(): string {
    return this.cfg.projectId;
  }

  get url(): string {
    return this.cfg.url;
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      apikey: this.cfg.secretKey,
      Authorization: `Bearer ${this.cfg.secretKey}`,
      "Content-Type": "application/json",
      ...extra,
    };
  }

  private async rest<T>(
    path: string,
    init?: RequestInit & { extraHeaders?: Record<string, string> }
  ): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
    try {
      const res = await fetch(`${this.cfg.url}/rest/v1/${path}`, {
        ...init,
        headers: this.headers(init?.extraHeaders),
      });
      const text = await res.text();
      if (!res.ok) {
        return { ok: false, status: res.status, data: null, error: text.slice(0, 320) };
      }
      if (!text) return { ok: true, status: res.status, data: null };
      return { ok: true, status: res.status, data: JSON.parse(text) as T };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        data: null,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async getStatus(): Promise<SupabaseStatus> {
    const base: SupabaseStatus = {
      configured: true,
      connected: false,
      schemaReady: false,
      storageReady: false,
      projectId: this.cfg.projectId,
      url: this.cfg.url,
    };

    try {
      const rootRes = await fetch(`${this.cfg.url}/rest/v1/`, {
        headers: this.headers(),
      });
      if (!rootRes.ok) {
        return { ...base, error: `REST API returned HTTP ${rootRes.status}` };
      }
      base.connected = true;

      // Check Storage bucket
      const bucketRes = await fetch(`${this.cfg.url}/storage/v1/bucket/varendal-sprites`, {
        headers: this.headers(),
      });
      base.storageReady = bucketRes.ok;

      // Check whether Phase 1 tables exist
      const [xpRes, mobRes, itemRes, worldRes, charRes] = await Promise.all([
        this.rest<Array<{ level: number }>>("game_xp_levels?select=level"),
        this.rest<Array<{ id: string }>>("game_monsters?select=id"),
        this.rest<Array<{ id: string }>>("game_items?select=id"),
        this.rest<Array<{ slug: string }>>("game_world_assets?select=slug"),
        this.rest<Array<{ id: string }>>("characters?select=id"),
      ]);

      if (xpRes.ok && mobRes.ok && itemRes.ok && charRes.ok) {
        base.schemaReady = true;
        base.counts = {
          xpLevels: xpRes.data?.length ?? 0,
          monsters: mobRes.data?.length ?? 0,
          items: itemRes.data?.length ?? 0,
          worldAssets: worldRes.ok ? (worldRes.data?.length ?? 0) : 0,
          characters: charRes.data?.length ?? 0,
        };
      } else {
        const firstErr = xpRes.error || mobRes.error || itemRes.error || charRes.error || "";
        if (firstErr.includes("42501") || firstErr.includes("permission denied")) {
          base.error =
            "Tables exist, but Data API roles need explicit GRANT statements (included in the updated migration SQL).";
        } else {
          base.error = firstErr || "Phase 1 SQL migration has not been applied yet.";
        }
      }
      return base;
    } catch (err) {
      return {
        ...base,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  /** Uploads a PNG or JSON asset to public Supabase Storage bucket `varendal-sprites` */
  async uploadSpriteAsset(
    objectPath: string,
    bytes: Buffer | Uint8Array,
    contentType = "image/png"
  ): Promise<string | null> {
    try {
      const cleanPath = objectPath.replace(/^\/+/, "");
      const res = await fetch(
        `${this.cfg.url}/storage/v1/object/varendal-sprites/${cleanPath}`,
        {
          method: "POST",
          headers: {
            apikey: this.cfg.secretKey,
            Authorization: `Bearer ${this.cfg.secretKey}`,
            "Content-Type": contentType,
            "x-upsert": "true",
          },
          body: Buffer.from(bytes),
        }
      );
      if (!res.ok) return null;
      return `${this.cfg.url}/storage/v1/object/public/varendal-sprites/${cleanPath}`;
    } catch {
      return null;
    }
  }

  // ===========================================================================
  // Game Configuration CRUD (XP Table, Monsters, Items)
  // ===========================================================================

  async fetchXpTable(): Promise<XpTableFile | null> {
    const [settingsRes, levelsRes] = await Promise.all([
      this.rest<Array<{ key: string; value: Record<string, unknown> }>>(
        "game_settings?key=eq.xp_config&select=key,value"
      ),
      this.rest<Array<{ level: number; total_xp: number; xp_to_next: number }>>(
        "game_xp_levels?select=level,total_xp,xp_to_next&order=level.asc"
      ),
    ]);
    if (!levelsRes.ok || !levelsRes.data || levelsRes.data.length === 0) return null;
    const cfg = settingsRes.data?.[0]?.value ?? {};
    const levels: XpLevelEntry[] = levelsRes.data.map((r) => ({
      level: Number(r.level),
      totalXp: Number(r.total_xp),
      xpToNext: Number(r.xp_to_next),
    }));
    return {
      version: 1,
      maxCombatLevel: Number(cfg.maxCombatLevel ?? 120),
      maxSkillLevel: Number(cfg.maxSkillLevel ?? 120),
      maxPetLevel: Number(cfg.maxPetLevel ?? 110),
      petXpRatio: Number(cfg.petXpRatio ?? 0.2),
      levels,
    };
  }

  async saveXpTable(table: XpTableFile): Promise<{ ok: boolean; error?: string }> {
    const settingRes = await this.rest("game_settings?on_conflict=key", {
      method: "POST",
      extraHeaders: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([
        {
          key: "xp_config",
          value: {
            maxCombatLevel: table.maxCombatLevel,
            maxSkillLevel: table.maxSkillLevel,
            maxPetLevel: table.maxPetLevel,
            petXpRatio: table.petXpRatio,
          },
        },
      ]),
    });
    if (!settingRes.ok) return { ok: false, error: settingRes.error };

    const rows = table.levels.map((e) => ({
      level: e.level,
      total_xp: e.totalXp,
      xp_to_next: e.xpToNext,
    }));
    const lvlRes = await this.rest("game_xp_levels?on_conflict=level", {
      method: "POST",
      extraHeaders: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(rows),
    });
    if (lvlRes.ok) await this.bumpContentReloadNonce();
    return { ok: lvlRes.ok, error: lvlRes.error };
  }

  async fetchMonsters(): Promise<MonsterDef[] | null> {
    const [res, extrasRes] = await Promise.all([
      this.rest<Array<Record<string, unknown>>>(
        "game_monsters?select=*&order=level.asc,name.asc"
      ),
      this.rest<
        Array<{
          key: string;
          value: Record<
            string,
            {
              deathSplat?: string;
              attackStat?: number;
              defenceStat?: number;
              hpStat?: number;
              strengthStat?: number;
              multicombat?: boolean;
              magicOnly?: boolean;
            }
          >;
        }>
      >("game_settings?key=eq.monster_extras&select=key,value"),
    ]);
    if (!res.ok || !res.data || res.data.length === 0) return null;
    const extras = extrasRes.data?.[0]?.value ?? {};
    return res.data.map((row) => {
      const id = String(row.id);
      const extra = extras[id];
      const deathSplat =
        (row.death_splat as MonsterDef["deathSplat"] | undefined) ??
        (extra?.deathSplat as MonsterDef["deathSplat"] | undefined) ??
        (Boolean(row.is_dummy)
          ? "none"
          : id.includes("slime") || id.includes("mushroom")
          ? "slime"
          : id.includes("bat") || id.includes("spider")
          ? "ichor"
          : id.includes("golem")
          ? "rubble"
          : "blood");
      return {
        id,
        name: String(row.name),
        level: Number(row.level),
        maxHp: Number(row.max_hp),
        damage: Number(row.damage),
        attackStat: Number(extra?.attackStat ?? Math.max(1, Number(row.level))),
        defenceStat: Number(extra?.defenceStat ?? Math.max(1, Number(row.level))),
        hpStat: Number(extra?.hpStat ?? 1),
        strengthStat: Number(extra?.strengthStat ?? 1),
        multicombat: Boolean(extra?.multicombat ?? false),
        magicOnly: Boolean(extra?.magicOnly ?? false),
        speedTilesPerSec: Number(row.speed_tiles_per_sec),
        aggroBehavior: row.aggro_behavior as MonsterDef["aggroBehavior"],
        aggroRangeTiles: Number(row.aggro_range_tiles),
        leashRangeTiles: Number(row.leash_range_tiles),
        wanderRadiusTiles: Number(row.wander_radius_tiles),
        wanderSpeedMult: Number(row.wander_speed_mult),
        wanderPauseMs: [
          Number(row.wander_pause_min_ms ?? 1600),
          Number(row.wander_pause_max_ms ?? 3800),
        ] as [number, number],
        walkStyle: (row.walk_style as MonsterDef["walkStyle"]) ?? "step",
        deathSplat,
        fleeHpPercent: Number(row.flee_hp_percent ?? 0),
        fleeSpeedMult: Number(row.flee_speed_mult ?? 1.1),
        attackRangeTiles: Number(row.attack_range_tiles),
        attackCooldownMs: Number(row.attack_cooldown_ms),
        respawnSec: Number(row.respawn_sec),
        xpReward: Number(row.xp_reward),
        goldMin: Number(row.gold_min ?? 0),
        goldMax: Number(row.gold_max ?? 0),
        spriteKey: String(row.sprite_key),
        spriteSize: Number(row.sprite_size ?? 16) as MonsterDef["spriteSize"],
        spriteUrl: row.sprite_url ? String(row.sprite_url) : undefined,
        isDummy: Boolean(row.is_dummy),
        emissiveHex: row.emissive_hex ? String(row.emissive_hex) : undefined,
        dropTable: Array.isArray(row.drop_table) ? (row.drop_table as MonsterDef["dropTable"]) : [],
      };
    });
  }

  async upsertMonsters(monsters: MonsterDef[]): Promise<{ ok: boolean; error?: string }> {
    const rows = monsters.map((m) => ({
      id: m.id,
      name: m.name,
      level: m.level,
      max_hp: m.maxHp,
      damage: m.damage,
      speed_tiles_per_sec: m.speedTilesPerSec,
      aggro_behavior: m.aggroBehavior,
      aggro_range_tiles: m.aggroRangeTiles,
      leash_range_tiles: m.leashRangeTiles,
      wander_radius_tiles: m.wanderRadiusTiles,
      wander_speed_mult: m.wanderSpeedMult,
      wander_pause_min_ms: m.wanderPauseMs[0],
      wander_pause_max_ms: m.wanderPauseMs[1],
      walk_style: m.walkStyle,
      flee_hp_percent: m.fleeHpPercent,
      flee_speed_mult: m.fleeSpeedMult,
      attack_range_tiles: m.attackRangeTiles,
      attack_cooldown_ms: m.attackCooldownMs,
      respawn_sec: m.respawnSec,
      xp_reward: m.xpReward,
      gold_min: m.goldMin,
      gold_max: m.goldMax,
      sprite_key: m.spriteKey,
      sprite_size: m.spriteSize,
      sprite_url: m.spriteUrl ?? null,
      is_dummy: m.isDummy,
      emissive_hex: m.emissiveHex ?? null,
      drop_table: m.dropTable,
    }));
    const res = await this.rest("game_monsters?on_conflict=id", {
      method: "POST",
      extraHeaders: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(rows),
    });
    if (!res.ok) return { ok: false, error: res.error };

    // Persist deathSplat + CoA combat stats cleanly in game_settings JSONB (works without manual ALTER TABLE!)
    const prevExtrasRes = await this.rest<
      Array<{ key: string; value: Record<string, Record<string, unknown>> }>
    >("game_settings?key=eq.monster_extras&select=key,value");
    const mergedExtras: Record<string, Record<string, unknown>> = {
      ...(prevExtrasRes.data?.[0]?.value ?? {}),
    };
    for (const m of monsters) {
      mergedExtras[m.id] = {
        ...(mergedExtras[m.id] ?? {}),
        deathSplat: m.deathSplat,
        attackStat: m.attackStat,
        defenceStat: m.defenceStat,
        hpStat: m.hpStat,
        strengthStat: m.strengthStat,
        multicombat: m.multicombat,
        magicOnly: m.magicOnly,
      };
    }
    await this.rest("game_settings?on_conflict=key", {
      method: "POST",
      extraHeaders: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([{ key: "monster_extras", value: mergedExtras }]),
    });
    await this.bumpContentReloadNonce();
    return { ok: true };
  }

  async deleteMonster(id: string): Promise<{ ok: boolean; error?: string }> {
    const res = await this.rest(`game_monsters?id=eq.${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) await this.bumpContentReloadNonce();
    return { ok: res.ok, error: res.error };
  }

  async pruneMonstersNotIn(keepIds: string[]): Promise<{ ok: boolean; error?: string }> {
    const existing = await this.rest<Array<{ id: string }>>("game_monsters?select=id");
    if (!existing.ok || !existing.data) return { ok: false, error: existing.error };
    const keepSet = new Set(keepIds);
    for (const row of existing.data) {
      if (!keepSet.has(row.id)) {
        await this.deleteMonster(row.id);
      }
    }
    return { ok: true };
  }

  async fetchItems(): Promise<ItemDef[] | null> {
    const res = await this.rest<Array<Record<string, unknown>>>(
      "game_items?select=*&order=top_category.asc,name.asc"
    );
    if (!res.ok || !res.data) return null;
    return res.data.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      topCategory: (row.top_category as ItemDef["topCategory"]) ?? "materials",
      category: (row.category as ItemDef["category"]) ?? "loot",
      iconKey: String(row.icon_key),
      spriteUrl: row.sprite_url ? String(row.sprite_url) : undefined,
      stackable: row.stackable !== false,
      maxStack: Number(row.max_stack ?? 9999),
      equipSlot: row.equip_slot ? String(row.equip_slot) : undefined,
      requiredLevel: Number(row.required_level ?? 1),
      healAmount: row.heal_amount != null ? Number(row.heal_amount) : undefined,
      buffType: row.buff_type ? (row.buff_type as ItemDef["buffType"]) : undefined,
      buffDurationSec: row.buff_duration_sec != null ? Number(row.buff_duration_sec) : undefined,
      attackPower: row.attack_power != null ? Number(row.attack_power) : undefined,
      defensePower: row.defense_power != null ? Number(row.defense_power) : undefined,
      attackRangeTiles:
        row.attack_range_tiles != null ? Number(row.attack_range_tiles) : undefined,
      attackCooldownMs:
        row.attack_cooldown_ms != null ? Number(row.attack_cooldown_ms) : undefined,
      miningPower: row.mining_power != null ? Number(row.mining_power) : undefined,
      goldValue: Number(row.gold_value ?? 1),
      description: String(row.description ?? ""),
    }));
  }

  async upsertItems(items: ItemDef[]): Promise<{ ok: boolean; error?: string }> {
    if (items.length === 0) return { ok: true };
    const rows = items.map((it) => ({
      id: it.id,
      name: it.name,
      top_category: it.topCategory,
      category: it.category,
      icon_key: it.iconKey,
      sprite_url: it.spriteUrl ?? null,
      stackable: it.stackable,
      max_stack: it.maxStack,
      equip_slot: it.equipSlot ?? null,
      required_level: it.requiredLevel ?? 1,
      heal_amount: it.healAmount ?? null,
      buff_type: it.buffType ?? null,
      buff_duration_sec: it.buffDurationSec ?? null,
      attack_power: it.attackPower ?? null,
      defense_power: it.defensePower ?? null,
      attack_range_tiles: it.attackRangeTiles ?? null,
      attack_cooldown_ms: it.attackCooldownMs ?? null,
      mining_power: it.miningPower ?? null,
      gold_value: it.goldValue,
      description: it.description,
    }));
    const res = await this.rest("game_items?on_conflict=id", {
      method: "POST",
      extraHeaders: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(rows),
    });
    if (res.ok) await this.bumpContentReloadNonce();
    return { ok: res.ok, error: res.error };
  }

  async deleteItem(id: string): Promise<{ ok: boolean; error?: string }> {
    const res = await this.rest(`game_items?id=eq.${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) await this.bumpContentReloadNonce();
    return { ok: res.ok, error: res.error };
  }

  async pruneItemsNotIn(keepIds: string[]): Promise<{ ok: boolean; error?: string }> {
    const existing = await this.rest<Array<{ id: string }>>("game_items?select=id");
    if (!existing.ok || !existing.data) return { ok: false, error: existing.error };
    const keepSet = new Set(keepIds);
    for (const row of existing.data) {
      if (!keepSet.has(row.id)) {
        await this.deleteItem(row.id);
      }
    }
    return { ok: true };
  }

  async fetchWorldAssets(): Promise<WorldAssetDef[] | null> {
    const res = await this.rest<Array<Record<string, unknown>>>(
      "game_world_assets?select=*&order=archetype_id.asc,name.asc"
    );
    if (!res.ok || !res.data || res.data.length === 0) return null;

    const mapped: WorldAssetDef[] = res.data.map((row) => {
      const m = (row.manifest && typeof row.manifest === "object"
        ? (row.manifest as Record<string, unknown>)
        : {}) as Record<string, unknown>;
      const kind: WorldAssetDef["kind"] =
        m.kind === "ground_tile" || row.archetype_id === "ground_tile"
          ? "ground_tile"
          : m.kind === "decor"
          ? "decor"
          : "structure";
      return {
        id: String(row.slug),
        name: String(row.name),
        kind,
        ldtkIntGridId: m.ldtkIntGridId != null ? Number(m.ldtkIntGridId) : undefined,
        ldtkPropKind: m.ldtkPropKind ? String(m.ldtkPropKind) : undefined,
        biome: String(m.biome ?? "overworld"),
        walkable: m.walkable !== false,
        swatchHex: String(m.swatchHex ?? "#56833c"),
        width: Number(row.width ?? 16),
        height: Number(row.height ?? 16),
        blendPriority: m.blendPriority != null ? Number(m.blendPriority) : 20,
        edgeStyle: (m.edgeStyle as WorldAssetDef["edgeStyle"]) ?? "turf",
        shadowStyle: (m.shadowStyle as WorldAssetDef["shadowStyle"]) ?? "auto",
        locked: Boolean(m.locked),
        overheadSplitRow: m.overheadSplitRow != null ? Number(m.overheadSplitRow) : undefined,
        prompt: String(row.prompt ?? ""),
        spriteUrl: row.sprite_url ? String(row.sprite_url) : undefined,
      };
    });

    // Keep ground tiles ordered cleanly by LDtk IntGrid ID first, then structures, then decor
    const kindOrder: Record<WorldAssetDef["kind"], number> = {
      ground_tile: 0,
      structure: 1,
      decor: 2,
    };
    mapped.sort((a, b) => {
      if (a.kind !== b.kind) return kindOrder[a.kind] - kindOrder[b.kind];
      if (a.kind === "ground_tile") {
        return (a.ldtkIntGridId ?? 999) - (b.ldtkIntGridId ?? 999);
      }
      return a.name.localeCompare(b.name);
    });
    return mapped;
  }

  async upsertWorldAssets(assets: WorldAssetDef[]): Promise<{ ok: boolean; error?: string }> {
    const rows = assets.map((a) => ({
      slug: a.id,
      archetype_id: a.kind === "ground_tile" ? "ground_tile" : "large_structure",
      name: a.name,
      prompt: a.prompt ?? "",
      width: a.width,
      height: a.height,
      frame_width: a.width,
      frame_height: a.height,
      sheet_cols: a.kind === "ground_tile" && a.width >= 48 ? Math.floor(a.width / 16) : 1,
      sheet_rows: a.kind === "ground_tile" && a.height >= 48 ? Math.floor(a.height / 16) : 1,
      sprite_url: a.spriteUrl ?? null,
      manifest: {
        kind: a.kind,
        ldtkIntGridId: a.ldtkIntGridId ?? null,
        ldtkPropKind: a.ldtkPropKind ?? null,
        biome: a.biome,
        walkable: a.walkable,
        swatchHex: a.swatchHex,
        blendPriority: a.blendPriority ?? 20,
        edgeStyle: a.edgeStyle ?? "turf",
        shadowStyle: a.shadowStyle ?? "auto",
        locked: Boolean(a.locked),
        overheadSplitRow: a.overheadSplitRow ?? null,
      },
    }));
    const res = await this.rest("game_world_assets?on_conflict=slug", {
      method: "POST",
      extraHeaders: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(rows),
    });
    if (res.ok) await this.bumpContentReloadNonce();
    return { ok: res.ok, error: res.error };
  }

  async deleteWorldAsset(id: string): Promise<{ ok: boolean; error?: string }> {
    const res = await this.rest(`game_world_assets?slug=eq.${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) await this.bumpContentReloadNonce();
    return { ok: res.ok, error: res.error };
  }

  // ===========================================================================
  // Phase 2 Multi-World Directory & Coordinated Content Reload Signaling
  // ===========================================================================

  async getContentReloadNonce(): Promise<number> {
    const res = await this.rest<Array<{ key: string; value: { nonce?: number } }>>(
      "game_settings?key=eq.content_reload_nonce&select=key,value&limit=1"
    );
    return Number(res.data?.[0]?.value?.nonce ?? 1);
  }

  async bumpContentReloadNonce(): Promise<number> {
    const next = Date.now();
    await this.rest("game_settings?on_conflict=key", {
      method: "POST",
      extraHeaders: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([
        {
          key: "content_reload_nonce",
          value: { nonce: next, updatedAt: new Date(next).toISOString() },
        },
      ]),
    });
    return next;
  }

  async upsertWorldHeartbeat(params: {
    id: string;
    name: string;
    region: string;
    httpUrl: string;
    wsUrl: string;
    playersOnline: number;
    maxPlayers?: number;
    status: WorldServerStatus;
    contentVersion: number;
    appVersion?: string;
    sortOrder?: number;
  }): Promise<{ ok: boolean; error?: string }> {
    const res = await this.rest("game_worlds?on_conflict=id", {
      method: "POST",
      extraHeaders: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([
        {
          id: params.id,
          name: params.name,
          region: params.region,
          http_url: params.httpUrl,
          ws_url: params.wsUrl,
          players_online: params.playersOnline,
          max_players: params.maxPlayers ?? 500,
          status: params.status,
          content_version: params.contentVersion,
          app_version: params.appVersion ?? "0.1.0",
          sort_order: params.sortOrder ?? 1,
          last_heartbeat_at: new Date().toISOString(),
        },
      ]),
    });
    return { ok: res.ok, error: res.error };
  }

  async fetchWorldDirectory(): Promise<WorldDirectoryEntry[] | null> {
    const res = await this.rest<Array<Record<string, unknown>>>(
      "game_worlds?select=*&order=sort_order.asc,name.asc"
    );
    if (!res.ok || !res.data) return null;
    return res.data.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      region: String(r.region ?? "EU"),
      httpUrl: String(r.http_url),
      wsUrl: String(r.ws_url),
      playersOnline: Number(r.players_online ?? 0),
      maxPlayers: Number(r.max_players ?? 500),
      status: (r.status as WorldServerStatus) ?? "online",
      contentVersion: Number(r.content_version ?? 1),
      appVersion: String(r.app_version ?? "0.1.0"),
      sortOrder: Number(r.sort_order ?? 1),
      lastHeartbeatAt: String(r.last_heartbeat_at ?? new Date().toISOString()),
    }));
  }

  // ===========================================================================
  // Phase 1 Authoritative Auth Verification & Character Persistence
  // ===========================================================================

  /** Verifies a Supabase Auth access token server-side via GoTrue /auth/v1/user */
  async verifyAccessToken(accessToken: string): Promise<VerifiedSupabaseUser | null> {
    if (!accessToken) return null;
    try {
      const res = await fetch(`${this.cfg.url}/auth/v1/user`, {
        headers: {
          apikey: this.cfg.publishableKey || this.cfg.secretKey,
          Authorization: `Bearer ${accessToken}`,
        },
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { id?: string; email?: string | null };
      if (!json.id) return null;
      return { id: json.id, email: json.email ?? null };
    } catch {
      return null;
    }
  }

  async loadCharacterByName(name: string): Promise<PersistedCharacterRecord | null> {
    const charRes = await this.rest<Array<Record<string, unknown>>>(
      `characters?name=eq.${encodeURIComponent(name)}&select=*&limit=1`
    );
    const c = charRes.data?.[0];
    if (!charRes.ok || !c) return null;

    const charId = String(c.id);
    const accountId = String(c.account_id);
    const [accRes, skillsRes, itemsRes, wardrobeRes] = await Promise.all([
      this.rest<Array<{ auth_user_id: string | null }>>(
        `accounts?id=eq.${encodeURIComponent(accountId)}&select=auth_user_id&limit=1`
      ),
      this.rest<Array<{ skill_id: string; xp: number }>>(
        `character_skills?character_id=eq.${encodeURIComponent(charId)}&select=skill_id,xp`
      ),
      this.rest<Array<{ container: string; slot_index: number; item_id: string; qty: number }>>(
        `character_items?character_id=eq.${encodeURIComponent(charId)}&select=container,slot_index,item_id,qty`
      ),
      this.rest<Array<{ loadout: Record<string, string> }>>(
        `character_wardrobe?character_id=eq.${encodeURIComponent(charId)}&select=loadout`
      ),
    ]);

    const hotbar: Array<{ itemId: string; qty: number } | null> = new Array(8).fill(null);
    const inventory: Array<{ itemId: string; qty: number } | null> = new Array(30).fill(null);
    const bank: Array<{ itemId: string; qty: number } | null> = new Array(30).fill(null);

    for (const row of itemsRes.data ?? []) {
      if (row.container === "hotbar" && row.slot_index >= 0 && row.slot_index < 8) {
        hotbar[row.slot_index] = { itemId: row.item_id, qty: Number(row.qty) };
      } else if (row.container === "inv" && row.slot_index >= 0 && row.slot_index < 30) {
        inventory[row.slot_index] = { itemId: row.item_id, qty: Number(row.qty) };
      } else if (row.container === "bank" && row.slot_index >= 0 && row.slot_index < 30) {
        bank[row.slot_index] = { itemId: row.item_id, qty: Number(row.qty) };
      }
    }

    const meleeSkill = skillsRes.data?.find((s) => s.skill_id === "melee");
    const miningSkill = skillsRes.data?.find((s) => s.skill_id === "mining");
    const wcSkill = skillsRes.data?.find((s) => s.skill_id === "woodcutting");

    return {
      characterId: charId,
      accountId,
      ownerAuthUserId: accRes.data?.[0]?.auth_user_id ?? null,
      activeWorldId: c.active_world_id ? String(c.active_world_id) : null,
      leaseVersion: Number(c.lease_version ?? 0),
      name: String(c.name),
      floor: Number(c.floor ?? 0),
      tileX: Number(c.tile_x),
      tileY: Number(c.tile_y),
      hp: Number(c.hp),
      maxHp: Number(c.max_hp),
      gold: Number(c.gold),
      meleeXp: Number(meleeSkill?.xp ?? 0),
      miningXp: Number(miningSkill?.xp ?? 0),
      woodcuttingXp: Number(wcSkill?.xp ?? 0),
      hotbar,
      inventory,
      bank,
      loadout: wardrobeRes.data?.[0]?.loadout,
    };
  }

  /** Looks up the character bound to an authenticated Supabase Auth user ID (if any). */
  async loadCharacterByAuthUserId(authUserId: string): Promise<PersistedCharacterRecord | null> {
    const accRes = await this.rest<Array<{ id: string }>>(
      `accounts?auth_user_id=eq.${encodeURIComponent(authUserId)}&select=id&limit=1`
    );
    const accId = accRes.data?.[0]?.id;
    if (!accId) return null;
    const charRes = await this.rest<Array<{ name: string }>>(
      `characters?account_id=eq.${encodeURIComponent(accId)}&select=name&limit=1`
    );
    const name = charRes.data?.[0]?.name;
    if (!name) return null;
    return this.loadCharacterByName(name);
  }

  async saveCharacterSnapshot(params: {
    name: string;
    authUserId?: string | null;
    email?: string | null;
    worldId: string | null;
    leaseVersion?: number;
    floor?: number;
    tileX: number;
    tileY: number;
    hp: number;
    maxHp: number;
    gold: number;
    meleeXp: number;
    miningXp: number;
    woodcuttingXp: number;
    hotbar: Array<{ itemId: string; qty: number } | null>;
    inventory: Array<{ itemId: string; qty: number } | null>;
    bank: Array<{ itemId: string; qty: number } | null>;
    loadout: Record<string, string>;
  }): Promise<boolean> {
    try {
      const existing = await this.rest<Array<{ id: string; account_id: string; lease_version?: number }>>(
        `characters?name=eq.${encodeURIComponent(params.name)}&select=id,account_id,lease_version&limit=1`
      );
      let charId = existing.data?.[0]?.id;
      const nextLease =
        params.leaseVersion != null
          ? params.leaseVersion
          : Number(existing.data?.[0]?.lease_version ?? 0) + 1;

      if (!charId) {
        let accId: string | undefined;
        if (params.authUserId) {
          const accFound = await this.rest<Array<{ id: string }>>(
            `accounts?auth_user_id=eq.${encodeURIComponent(params.authUserId)}&select=id&limit=1`
          );
          accId = accFound.data?.[0]?.id;
        }
        if (!accId) {
          const accRes = await this.rest<Array<{ id: string }>>("accounts", {
            method: "POST",
            extraHeaders: { Prefer: "return=representation" },
            body: JSON.stringify([
              {
                auth_user_id: params.authUserId ?? null,
                auth_provider: params.authUserId ? "email" : "guest",
                email: params.email ?? null,
              },
            ]),
          });
          accId = accRes.data?.[0]?.id;
        }
        if (!accId) return false;

        const basePayload: Record<string, unknown> = {
          account_id: accId,
          name: params.name,
          active_world_id: params.worldId,
          lease_version: nextLease,
          tile_x: params.tileX,
          tile_y: params.tileY,
          hp: params.hp,
          max_hp: params.maxHp,
          gold: params.gold,
        };
        let createdChar = await this.rest<Array<{ id: string }>>("characters", {
          method: "POST",
          extraHeaders: { Prefer: "return=representation" },
          body: JSON.stringify([{ ...basePayload, floor: params.floor ?? 0 }]),
        });
        // Graceful fallback if Phase 2 `floor` column migration has not been applied yet
        if (!createdChar.ok && createdChar.error?.includes("floor")) {
          createdChar = await this.rest<Array<{ id: string }>>("characters", {
            method: "POST",
            extraHeaders: { Prefer: "return=representation" },
            body: JSON.stringify([basePayload]),
          });
        }
        charId = createdChar.data?.[0]?.id;
        if (!charId) return false;
      } else {
        const patchBase: Record<string, unknown> = {
          active_world_id: params.worldId,
          lease_version: nextLease,
          tile_x: params.tileX,
          tile_y: params.tileY,
          hp: params.hp,
          max_hp: params.maxHp,
          gold: params.gold,
        };
        const patchRes = await this.rest(`characters?id=eq.${encodeURIComponent(charId)}`, {
          method: "PATCH",
          extraHeaders: { Prefer: "return=minimal" },
          body: JSON.stringify({ ...patchBase, floor: params.floor ?? 0 }),
        });
        if (!patchRes.ok && patchRes.error?.includes("floor")) {
          await this.rest(`characters?id=eq.${encodeURIComponent(charId)}`, {
            method: "PATCH",
            extraHeaders: { Prefer: "return=minimal" },
            body: JSON.stringify(patchBase),
          });
        }
      }

      // Upsert skills (Melee, Mining, Woodcutting) + wardrobe
      await Promise.all([
        this.rest("character_skills?on_conflict=character_id,skill_id", {
          method: "POST",
          extraHeaders: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify([
            { character_id: charId, skill_id: "melee", xp: params.meleeXp },
            { character_id: charId, skill_id: "mining", xp: params.miningXp },
            { character_id: charId, skill_id: "woodcutting", xp: params.woodcuttingXp },
          ]),
        }),
        this.rest("character_wardrobe?on_conflict=character_id", {
          method: "POST",
          extraHeaders: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify([{ character_id: charId, loadout: params.loadout }]),
        }),
      ]);

      // Replace hotbar + inv + bank slots cleanly
      await this.rest(
        `character_items?character_id=eq.${encodeURIComponent(charId)}&container=in.(hotbar,inv,bank)`,
        { method: "DELETE" }
      );
      const itemRows: Array<Record<string, unknown>> = [];
      params.hotbar.forEach((slot, idx) => {
        if (slot && slot.qty > 0) {
          itemRows.push({
            character_id: charId,
            container: "hotbar",
            slot_index: idx,
            item_id: slot.itemId,
            qty: slot.qty,
          });
        }
      });
      params.inventory.forEach((slot, idx) => {
        if (slot && slot.qty > 0) {
          itemRows.push({
            character_id: charId,
            container: "inv",
            slot_index: idx,
            item_id: slot.itemId,
            qty: slot.qty,
          });
        }
      });
      params.bank.forEach((slot, idx) => {
        if (slot && slot.qty > 0) {
          itemRows.push({
            character_id: charId,
            container: "bank",
            slot_index: idx,
            item_id: slot.itemId,
            qty: slot.qty,
          });
        }
      });
      if (itemRows.length > 0) {
        await this.rest("character_items", {
          method: "POST",
          extraHeaders: { Prefer: "return=minimal" },
          body: JSON.stringify(itemRows),
        });
      }

      return true;
    } catch {
      return false;
    }
  }
}
