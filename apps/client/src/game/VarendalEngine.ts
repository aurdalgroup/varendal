import {
  Application,
  Container,
  Graphics,
  Rectangle,
  RenderTexture,
  Sprite,
  Text,
  Texture,
  TilingSprite,
} from "pixi.js";
import {
  DEFAULT_LOADOUT,
  DEFAULT_TERRAIN_BLEND_RULES,
  Direction,
  distanceTiles,
  INTERACT_RANGE_TILES,
  MonsterState,
  PLAYER_BASE_SPEED,
  PLAYER_SPEED_BUFF_MULT,
  PlayerAction,
  renderAutoBorderedTile,
  stepPlayerPosition,
  TILE_SIZE,
  TileType,
  vectorToDirection,
  type TerrainBlendRule,
  type TileRgba,
  type WorldLight,
} from "@varendal/shared";
import type {
  NetLootDrop,
  NetMonster,
  NetPlayer,
  NetResourceNode,
  WorldEvent,
} from "@varendal/protocol";
import { resolveServerHttpBase, type ClientGameContent } from "./contentClient.js";
import { buildPaperdollAtlas, PaperdollRig, type PaperdollAtlas } from "./paperdoll.js";
import {
  buildAutoGroundShadow,
  buildWorldAtlas,
  canvasToNearestTexture,
  type AutoGroundShadow,
  type WorldAtlas,
} from "./pixelArtFactory.js";

export interface InteractPrompt {
  kind: "mine" | "chop" | "loot" | "bank" | "portal";
  label: string;
  iconKey: string;
  targetId: number;
}

export interface HudFrameSync {
  zoneName: string;
  zoneBiome: string;
  playerFloor: number;
  playerHp: number;
  playerMaxHp: number;
  playerLevel: number;
  playerTileX: number;
  playerTileY: number;
  isMining: boolean;
  interactPrompt: InteractPrompt | null;
}

interface RenderPlayer {
  id: number;
  rig: PaperdollRig;
  nameLabel: Text;
  titleAlpha: number;
  hpBg: Graphics;
  hpFill: Graphics;
  lightSprite: Sprite;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  nextX: number;
  nextY: number;
  interpElapsed: number;
  interpDuration: number;
  net: NetPlayer;
}

interface RenderMonster {
  id: number;
  container: Container;
  shadow: Sprite;
  sprite: Sprite;
  emissiveSprite?: Sprite;
  nameLabel: Text;
  titleAlpha: number;
  fleeTag: Text;
  hpBg: Graphics;
  hpFill: Graphics;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  nextX: number;
  nextY: number;
  interpElapsed: number;
  interpDuration: number;
  animPhase: number;
  hopY: number;
  net: NetMonster;
  hitFlashSec: number;
}

interface RenderNode {
  id: number;
  sprite: Sprite;
  shadow: Sprite | null;
  shadowFull: AutoGroundShadow | null;
  shadowDepleted: AutoGroundShadow | null;
  emissiveSprite?: Sprite;
  ring: Graphics;
  net: NetResourceNode;
  shakeSec: number;
}

interface RenderLoot {
  id: number;
  container: Container;
  shadow: Sprite;
  sprite: Sprite;
  net: NetLootDrop;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  arcElapsed: number;
  arcDuration: number;
  fadingOut: boolean;
  fadeElapsed: number;
  fadeDuration: number;
}

interface PooledSplat {
  sprite: Sprite;
  active: boolean;
  life: number;
  holdDuration: number;
  totalDuration: number;
  baseAlpha: number;
}

interface RenderLightProp {
  def: WorldLight;
  propSprite: Sprite;
  emissiveSprite: Sprite;
  lightSprite: Sprite;
  phase: number;
  keepSprite?: boolean;
  /** Optional 4-frame animated pixel textures for campfires, forge hearths, lanterns, wells & cauldrons */
  propFrames?: Texture[];
  emissiveFrames?: Texture[];
  fps?: number;
}

interface PooledFloatText {
  text: Text;
  active: boolean;
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
}

interface PooledSlash {
  sprite: Sprite;
  active: boolean;
  life: number;
  maxLife: number;
}

interface PooledSpark {
  gfx: Sprite;
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

interface PooledAmbientParticle {
  sprite: Sprite;
  active: boolean;
  kind: "butterfly" | "spore" | "snow" | "ember" | "smoke" | "dust";
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  phase: number;
  baseColor: number;
}

interface AnimatedStaticProp {
  sprite: Sprite;
  frames: Texture[];
  fps: number;
  phase: number;
  xPx: number;
  yPx: number;
}

interface BobbingProp {
  sprite: Sprite;
  baseY: number;
  ampPx: number;
  speed: number;
  phase: number;
  xPx: number;
}

function parseHexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Threshold-triggered fade: animates cleanly toward 1 when inside radius, or 0 when outside
 * (never lingers half-transparent at intermediate distances).
 */
function stepThresholdFade(current: number, inRange: boolean, dtSec: number, durationSec = 0.2): number {
  const step = dtSec / durationSec;
  return inRange ? Math.min(1, current + step) : Math.max(0, current - step);
}

function rgbToHexNum(r: number, g: number, b: number): number {
  return (
    ((Math.max(0, Math.min(255, Math.round(r))) & 255) << 16) |
    ((Math.max(0, Math.min(255, Math.round(g))) & 255) << 8) |
    (Math.max(0, Math.min(255, Math.round(b))) & 255)
  );
}

/**
 * Varendal PixiJS v8 Landscape-First 3-Pass Renderer:
 *   Pass 1: Crisp 16x16 nearest-neighbor World + Y-sorted 32x32 Paperdolls/Mobs/Props + Overhead Arch
 *   Pass 2: Half-Res Lightmap RenderTexture (0.6s ambient zone lerp + flickering LDtk torches) x 'multiply'
 *   Pass 3: Emissive Overlay ('add' blend mode ABOVE darkness mask!) + Pooled floating combat text
 */
export class VarendalEngine {
  private app: Application;
  private worldAtlas!: WorldAtlas;
  private paperdollAtlas!: PaperdollAtlas;

  // Stage passes
  private worldCamera = new Container();
  private groundLayer = new Container();
  private shadowLayer = new Container();
  private propsBelowLayer = new Container();
  private entityLayer = new Container();
  private propsOverheadLayer = new Container();

  private lightScene = new Container();
  private lightAmbientBg!: Sprite;
  private lightCamera = new Container();
  private lightmapTex!: RenderTexture;
  private lightmapSprite!: Sprite;

  private emissiveCamera = new Container();
  private uiWorldCamera = new Container();

  // Dynamic entity pools/maps
  private players = new Map<number, RenderPlayer>();
  private monsters = new Map<number, RenderMonster>();
  private nodes = new Map<number, RenderNode>();
  private loots = new Map<number, RenderLoot>();
  private pendingLootArcs = new Map<number, { fromX: number; fromY: number; toX: number; toY: number }>();
  private lightProps: RenderLightProp[] = [];
  private bankRings: Array<{ ring: Graphics; x: number; y: number }> = [];
  private portalRings: Array<{ ring: Graphics; x: number; y: number; kind: string }> = [];
  private signLabels: Array<{ text: Text; x: number; y: number; alpha: number }> = [];
  private waterSprites: Array<{ sprite: Sprite; frames: Texture[]; phase: number }> = [];
  private oceanBackdrop: TilingSprite | null = null;
  private oceanBackdropFrames: Texture[] = [];
  private floorFadeSprite: Sprite | null = null;
  private floorFadeAlpha = 0;
  private currentFloor = 0;
  private lastScreenW = 0;
  private lastScreenH = 0;

  // Per-floor static scene handles so switching floors (0 <-> -1 <-> +1) is instant & leak-free!
  private staticGroundObjects: Array<Sprite | Container> = [];
  private staticShadowObjects: Array<Sprite | Container> = [];
  private staticBelowObjects: Array<Sprite | Graphics | Container> = [];
  private staticEntityObjects: Array<Sprite | Container> = [];
  private staticOverheadObjects: Array<Sprite | Container> = [];
  private staticEmissiveObjects: Array<Sprite | Container> = [];
  private staticLightObjects: Array<Sprite | Container> = [];

  // Object pools (Invariant #5: never allocate per-hit text/particles!)
  private floatTextPool: PooledFloatText[] = [];
  private slashPool: PooledSlash[] = [];
  private sparkPool: PooledSpark[] = [];
  private splatPool: PooledSplat[] = [];
  private ambientPool: PooledAmbientParticle[] = [];
  private ambientSpawnAccum = 0;
  private animatedStaticProps: AnimatedStaticProp[] = [];
  private bobbingProps: BobbingProp[] = [];
  private smokeSources: Array<{ xPx: number; yPx: number }> = [];
  private swampWaterVariantFrames: Texture[][] = [];

  // Chunked per-floor baked ground cache (64×64-tile chunks -> NEVER exceeds 4096px WebGL limit!)
  private floorGroundCache = new Map<
    number,
    {
      groundCanvas: HTMLCanvasElement;
      shoreCanvas: HTMLCanvasElement | null;
      groundChunks: Array<{ tex: Texture; xPx: number; yPx: number }>;
      shoreChunks: Array<{ tex: Texture; xPx: number; yPx: number }>;
    }
  >();
  private bakedGroundSprites: Sprite[] = [];
  private waterShoreSprites: Sprite[] = [];
  private worldMapBaseCache = new Map<string, HTMLCanvasElement>();
  private propImagesByKind = new Map<string, HTMLImageElement>();
  private lightImagesByKind = new Map<string, HTMLImageElement>();
  private propAnimFrames = new Map<string, { frames: Texture[]; emissiveFrames: Texture[]; fps: number }>();
  private lightEmissiveFrames = new Map<string, Texture[]>();
  private propSpritesByKind = new Map<string, Sprite[]>();
  private propEmissiveSpritesByKind = new Map<string, Sprite[]>();
  private propShadowSpritesByKind = new Map<
    string,
    Array<{ sprite: Sprite; baseX: number; baseY: number }>
  >();
  private autoShadowCache = new Map<string, AutoGroundShadow | null>();
  // Fog-of-war explored 2×2 tile chunks (persisted locally so unexplored map areas blur in black!)
  private exploredChunks = new Set<string>();
  private lastExploredChunkKey = "";
  private exploredSaveTimer = 0;
  private exploredDirty = false;
  private localPlayerId = 0;
  private localInput = {
    moveX: 0,
    moveY: 0,
    attacking: false,
    facing: Direction.Down as Direction,
  };
  private stoppedForSec = 1;
  private camX = 17.5 * TILE_SIZE;
  private camY = 13.5 * TILE_SIZE;
  private lastSnapshotTimeMs = 0;
  private ambientRgb: [number, number, number] = [255, 255, 255];
  private targetAmbientRgb: [number, number, number] = [255, 255, 255];
  private currentZoneId = "";
  private hideNames = false;
  private timeSec = 0;
  private hudSyncAccumulator = 0;
  private worldReady = false;
  private pendingSnapshot: {
    players: NetPlayer[];
    monsters: NetMonster[];
    nodes: NetResourceNode[];
    loots: NetLootDrop[];
  } | null = null;
  private destroyed = false;

  constructor(
    private hostEl: HTMLElement,
    private content: ClientGameContent,
    private onHudSync: (sync: HudFrameSync) => void,
    private onZoneEntered: (zoneName: string, biome: string) => void,
    private onIconsUpdated?: (icons: Record<string, string>) => void
  ) {
    this.app = new Application();
  }

  getUiIconUrls(): Record<string, string> {
    return this.worldAtlas?.uiIconUrls ?? {};
  }

  setLocalPlayerId(id: number): void {
    this.localPlayerId = id;
  }

  setLocalInput(moveX: number, moveY: number, attacking: boolean, facing: Direction): void {
    this.localInput.moveX = moveX;
    this.localInput.moveY = moveY;
    this.localInput.attacking = attacking;
    this.localInput.facing = facing;
  }

  setHideNames(hide: boolean): void {
    this.hideNames = hide;
  }

  private static readonly EXPLORE_STORAGE_KEY = "varendal_explored_chunks_v4";
  private static readonly EXPLORE_CHUNK_SIZE = 2;

  private initExploredMap(): void {
    this.exploredChunks.clear();
    try {
      const saved = window.localStorage.getItem(VarendalEngine.EXPLORE_STORAGE_KEY);
      if (saved) {
        const arr = JSON.parse(saved) as unknown;
        if (Array.isArray(arr)) {
          for (const k of arr) {
            if (typeof k === "string") this.exploredChunks.add(k);
          }
        }
      }
    } catch {
      // Ignore storage errors in private browsing
    }
    // Reveal starter plaza around spawn with a snug authentic CoA Fog-of-War discovery radius!
    const sp = this.content.world.playerSpawns[0] ?? { x: 67.5, y: 162.5, floor: 0 };
    this.revealAroundTile(sp.x, sp.y, 9.5, false, sp.floor);
  }

  private revealAroundTile(
    tileX: number,
    tileY: number,
    radiusTiles = 7.5,
    persist = true,
    floor = this.currentFloor
  ): void {
    const cs = VarendalEngine.EXPLORE_CHUNK_SIZE;
    const cxCenter = Math.floor(tileX / cs);
    const cyCenter = Math.floor(tileY / cs);
    const keyNow = `${floor}:${cxCenter},${cyCenter},${radiusTiles}`;
    if (persist && keyNow === this.lastExploredChunkKey) return;
    if (persist) this.lastExploredChunkKey = keyNow;

    const rChunks = Math.ceil(radiusTiles / cs);
    const rSq = (radiusTiles / cs) * (radiusTiles / cs);
    let added = false;
    for (let dy = -rChunks; dy <= rChunks; dy++) {
      for (let dx = -rChunks; dx <= rChunks; dx++) {
        if (dx * dx + dy * dy > rSq) continue;
        const k = `${floor}:${cxCenter + dx},${cyCenter + dy}`;
        if (!this.exploredChunks.has(k)) {
          this.exploredChunks.add(k);
          added = true;
        }
      }
    }
    if (added && persist) {
      this.exploredDirty = true;
    }
  }

  private flushExploredStorage(): void {
    if (!this.exploredDirty) return;
    this.exploredDirty = false;
    try {
      window.localStorage.setItem(
        VarendalEngine.EXPLORE_STORAGE_KEY,
        JSON.stringify(Array.from(this.exploredChunks))
      );
    } catch {
      // Ignore quota errors
    }
  }

  isWorldTileExplored(tx: number, ty: number, floor = this.currentFloor): boolean {
    const cs = VarendalEngine.EXPLORE_CHUNK_SIZE;
    return this.exploredChunks.has(`${floor}:${Math.floor(tx / cs)},${Math.floor(ty / cs)}`);
  }

  /**
   * Renders an authentic Curse-of-Aros miniature-sprite World Map for the requested floor
   * directly from a cached baked terrain + real forged prop/tree/building base canvas
   * + fast smooth-gradient black fog-of-war over unexplored areas (60 FPS even while panning/zooming!).
   */
  renderWorldMapCanvas(
    targetCanvas: HTMLCanvasElement,
    pixelsPerTile: number,
    floor = this.currentFloor
  ): void {
    const { world } = this.content;
    const fl = world.getFloor(floor) ?? world.getFloor(0)!;
    const baked = this.ensureFloorGroundBaked(fl.floor);

    const w = Math.max(1, Math.round(fl.widthTiles * pixelsPerTile));
    const h = Math.max(1, Math.round(fl.heightTiles * pixelsPerTile));
    if (targetCanvas.width !== w) targetCanvas.width = w;
    if (targetCanvas.height !== h) targetCanvas.height = h;
    const ctx = targetCanvas.getContext("2d");
    if (!ctx) return;

    const cacheKey = `${fl.floor}:${pixelsPerTile}`;
    let baseCanvas = this.worldMapBaseCache.get(cacheKey);
    if (!baseCanvas) {
      baseCanvas = document.createElement("canvas");
      baseCanvas.width = w;
      baseCanvas.height = h;
      const bctx = baseCanvas.getContext("2d");
      if (bctx) {
        bctx.imageSmoothingEnabled = false;
        bctx.fillStyle = fl.floor < 0 ? "#06080f" : fl.floor > 0 ? "#182334" : "#6bc0db";
        bctx.fillRect(0, 0, w, h);

        // 1. Fast GPU-tiled turquoise ocean pattern fill (1 call instead of 90,000+ drawImage calls!)
        const waterFill = this.worldAtlas?.tileCanvases.get(TileType.Water)?.[0];
        if (fl.floor === 0 && waterFill) {
          const patTile = document.createElement("canvas");
          patTile.width = Math.max(1, pixelsPerTile);
          patTile.height = Math.max(1, pixelsPerTile);
          const pctx = patTile.getContext("2d");
          if (pctx) {
            pctx.imageSmoothingEnabled = false;
            pctx.drawImage(waterFill, 0, 0, patTile.width, patTile.height);
            const pat = bctx.createPattern(patTile, "repeat");
            if (pat) {
              bctx.fillStyle = pat;
              bctx.fillRect(0, 0, w, h);
            }
          }
        }

        // Paint only rare SwampWater (or non-surface Water ponds) individually
        const swampWaterFill = this.worldAtlas?.tileCanvases.get(TileType.SwampWater)?.[0];
        for (let gy = 0; gy < fl.heightTiles; gy++) {
          for (let gx = 0; gx < fl.widthTiles; gx++) {
            const tx = fl.minTileX + gx;
            const ty = fl.minTileY + gy;
            const t = world.getTile(tx, ty, fl.floor);
            if (t === TileType.SwampWater) {
              const rx = gx * pixelsPerTile;
              const ry = gy * pixelsPerTile;
              if (swampWaterFill) {
                bctx.drawImage(swampWaterFill, rx, ry, pixelsPerTile, pixelsPerTile);
              } else {
                bctx.fillStyle = "#265c34";
                bctx.fillRect(rx, ry, pixelsPerTile, pixelsPerTile);
              }
            } else if (fl.floor !== 0 && t === TileType.Water) {
              const rx = gx * pixelsPerTile;
              const ry = gy * pixelsPerTile;
              if (waterFill) {
                bctx.drawImage(waterFill, rx, ry, pixelsPerTile, pixelsPerTile);
              } else {
                bctx.fillStyle = "#6bc0db";
                bctx.fillRect(rx, ry, pixelsPerTile, pixelsPerTile);
              }
            }
          }
        }

        // 2. Real baked auto-bordered land terrain + shorelines on top
        if (baked?.groundCanvas) {
          bctx.drawImage(baked.groundCanvas, 0, 0, w, h);
        }
        if (baked?.shoreCanvas) {
          bctx.drawImage(baked.shoreCanvas, 0, 0, w, h);
        }

        const scale = pixelsPerTile / TILE_SIZE;
        const isFlatKind = (kind: string) =>
          kind === "woven_rug" ||
          kind === "rug_blue_nordic" ||
          kind === "mud_hollow" ||
          kind === "subtle_stones" ||
          kind === "subtle_stones_b" ||
          kind === "stone_rubble" ||
          kind === "snow_footprints" ||
          kind === "snow_footprints_b" ||
          kind === "snow_footprints_c" ||
          kind === "fallen_leaves" ||
          kind === "fallen_leaves_b" ||
          kind === "clover_fern" ||
          kind === "leaf_sprigs" ||
          kind === "dirt_sprouts" ||
          kind === "dune_grass" ||
          kind === "lush_fern" ||
          kind === "driftwood_log" ||
          kind === "wildflower" ||
          kind === "grass_tuft" ||
          kind === "mushroom" ||
          kind === "tan_mushroom" ||
          kind === "frost_mushroom" ||
          kind === "pebble_cluster" ||
          kind === "glow_mushroom" ||
          kind === "swamp_glow_shrooms" ||
          kind === "swamp_lilypads" ||
          kind === "meadow_wildflowers_lush" ||
          kind === "stairs_stone_down" ||
          kind === "stairs_stone_up" ||
          kind === "mine_ladder_down";

        // 3. Flat ground decals, floor rugs & stairs using REAL forged miniature sprites
        for (const prop of fl.props) {
          if (!isFlatKind(prop.kind)) continue;
          const img = this.propImagesByKind.get(prop.kind);
          if (!img) continue;
          const cx = (prop.x - fl.minTileX) * pixelsPerTile;
          const cy = (prop.y - fl.minTileY) * pixelsPerTile;
          const dw = Math.max(1, Math.round(img.width * scale));
          const dh = Math.max(1, Math.round(img.height * scale));
          bctx.drawImage(img, Math.round(cx - dw * 0.5), Math.round(cy - dh * 0.5), dw, dh);
        }

        // 4. Collect & Y-sort all standing props, trees, bushes, ships, workstations, lights & resource nodes
        interface MapDrawable {
          footY: number;
          cx: number;
          cy: number;
          anchorY: number;
          img: HTMLImageElement;
          shadowKey?: string;
        }
        const drawables: MapDrawable[] = [];

        for (const prop of fl.props) {
          if (isFlatKind(prop.kind)) continue;
          const img = this.propImagesByKind.get(prop.kind);
          if (!img) continue;
          const cx = (prop.x - fl.minTileX) * pixelsPerTile;
          const cy = (prop.y - fl.minTileY) * pixelsPerTile + 5 * scale;
          drawables.push({
            footY: prop.y,
            cx,
            cy,
            anchorY: 0.92,
            img,
            shadowKey: prop.kind,
          });
        }

        for (const node of fl.resourceSpawns) {
          const def = this.content.nodesById.get(node.nodeDefId);
          const spriteKey = def?.spriteKey ?? node.nodeDefId;
          const img =
            this.propImagesByKind.get(spriteKey) ||
            this.propImagesByKind.get(node.nodeDefId);
          if (!img) continue;
          const isTree = Boolean(def?.spriteKey.startsWith("tree_"));
          const cx = (node.x - fl.minTileX) * pixelsPerTile;
          const cy = (node.y - fl.minTileY) * pixelsPerTile + (isTree ? 5 : 2) * scale;
          drawables.push({
            footY: node.y,
            cx,
            cy,
            anchorY: isTree ? 0.92 : 0.82,
            img,
            shadowKey: spriteKey,
          });
        }

        for (const light of fl.lights) {
          const img = this.lightImagesByKind.get(light.kind);
          if (!img) continue;
          const cx = (light.x - fl.minTileX) * pixelsPerTile;
          const cy = (light.y - fl.minTileY) * pixelsPerTile + 3 * scale;
          drawables.push({
            footY: light.y,
            cx,
            cy,
            anchorY: 0.85,
            img,
            shadowKey: `light:${light.kind}`,
          });
        }

        drawables.sort((a, b) => a.footY - b.footY);

        if (pixelsPerTile >= 3) {
          bctx.save();
          bctx.imageSmoothingEnabled = pixelsPerTile < 8;
          for (const d of drawables) {
            if (!d.shadowKey) continue;
            const sh = this.autoShadowCache.get(d.shadowKey);
            if (!sh?.canvas) continue;
            const sw = Math.max(2, Math.round(sh.canvas.width * scale));
            const shH = Math.max(1, Math.round(sh.canvas.height * scale));
            const sx = Math.round(d.cx + sh.offsetX * scale);
            const sy = Math.round(d.cy + sh.offsetY * scale);
            bctx.drawImage(sh.canvas, sx, sy, sw, shH);
          }
          bctx.restore();
          bctx.imageSmoothingEnabled = false;
        }

        for (const d of drawables) {
          const dw = Math.max(2, Math.round(d.img.width * scale));
          const dh = Math.max(2, Math.round(d.img.height * scale));
          bctx.drawImage(
            d.img,
            Math.round(d.cx - dw * 0.5),
            Math.round(d.cy - dh * d.anchorY),
            dw,
            dh
          );
        }
      }

      if (this.worldMapBaseCache.size >= 6) {
        const oldestKey = this.worldMapBaseCache.keys().next().value;
        if (oldestKey) this.worldMapBaseCache.delete(oldestKey);
      }
      this.worldMapBaseCache.set(cacheKey, baseCanvas);
    }

    // Blit cached crisp map base in ONE instant GPU call!
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(baseCanvas, 0, 0);

    // 5. Fast Velvety-Smooth Black Fog-of-War over unexplored areas (ZERO expensive full-canvas CPU blur!)
    const fogScale = 2;
    const fogCanvas = document.createElement("canvas");
    fogCanvas.width = fl.widthTiles * fogScale;
    fogCanvas.height = fl.heightTiles * fogScale;
    const fctx = fogCanvas.getContext("2d");
    if (fctx) {
      fctx.fillStyle = "#06080f";
      fctx.fillRect(0, 0, fogCanvas.width, fogCanvas.height);

      fctx.globalCompositeOperation = "destination-out";
      const cs = VarendalEngine.EXPLORE_CHUNK_SIZE;
      const prefix = `${fl.floor}:`;
      for (const k of this.exploredChunks) {
        if (!k.startsWith(prefix)) continue;
        const parts = k.slice(prefix.length).split(",");
        const cxTile = (Number(parts[0]) + 0.5) * cs;
        const cyTile = (Number(parts[1]) + 0.5) * cs;
        const fx = (cxTile - fl.minTileX) * fogScale;
        const fy = (cyTile - fl.minTileY) * fogScale;
        if (fx < -24 || fy < -24 || fx > fogCanvas.width + 24 || fy > fogCanvas.height + 24) {
          continue;
        }
        // Smooth multi-stop soft radial gradient reproduces velvety blurred fog edges in <2ms!
        const r = cs * fogScale * 1.48;
        const grad = fctx.createRadialGradient(fx, fy, r * 0.28, fx, fy, r);
        grad.addColorStop(0, "rgba(0,0,0,1)");
        grad.addColorStop(0.42, "rgba(0,0,0,0.92)");
        grad.addColorStop(0.72, "rgba(0,0,0,0.38)");
        grad.addColorStop(1, "rgba(0,0,0,0)");
        fctx.fillStyle = grad;
        fctx.beginPath();
        fctx.arc(fx, fy, r, 0, Math.PI * 2);
        fctx.fill();
      }

      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(fogCanvas, 0, 0, w, h);
      ctx.restore();
      ctx.imageSmoothingEnabled = false;
    }
  }

  async init(): Promise<void> {
    // Invariant #5: cap resolution <= 2, autoDensity: true, antialias: false.
    // Note: roundPixels: false so sprites & camera glide smoothly at native Retina sub-pixel
    // precision while nearest-neighbor textures keep every pixel razor-sharp (CoA feel!).
    await this.app.init({
      resizeTo: this.hostEl,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      autoDensity: true,
      antialias: false,
      roundPixels: false,
      backgroundColor: 0x0b0e18,
      powerPreference: "high-performance",
    });

    if (this.destroyed) {
      this.app.destroy(true);
      return;
    }

    this.app.canvas.style.display = "block";
    this.app.canvas.style.width = "100%";
    this.app.canvas.style.height = "100%";
    this.hostEl.appendChild(this.app.canvas);
    this.worldAtlas = buildWorldAtlas();
    this.paperdollAtlas = buildPaperdollAtlas();

    // Pass 1 hierarchy: ground -> cast crown/prop ground shadows -> walk-over decor -> Y-sorted entities -> overhead roofs
    this.entityLayer.sortableChildren = true;
    this.worldCamera.addChild(
      this.groundLayer,
      this.shadowLayer,
      this.propsBelowLayer,
      this.entityLayer,
      this.propsOverheadLayer
    );

    // Pass 2 Half-Res Lightmap setup (dynamic: true is REQUIRED in PixiJS v8 so resize() updates frame UVs!)
    const initW = Math.max(2, this.app.screen.width);
    const initH = Math.max(2, this.app.screen.height);
    const lw = Math.max(2, Math.ceil(initW / 2));
    const lh = Math.max(2, Math.ceil(initH / 2));
    this.lastScreenW = initW;
    this.lastScreenH = initH;

    this.lightmapTex = RenderTexture.create({
      width: lw,
      height: lh,
      resolution: 1,
      antialias: false,
      dynamic: true,
    });
    this.lightAmbientBg = new Sprite(Texture.WHITE);
    this.lightAmbientBg.position.set(-2, -2);
    this.lightAmbientBg.width = lw + 4;
    this.lightAmbientBg.height = lh + 4;
    this.lightScene.addChild(this.lightAmbientBg, this.lightCamera);

    this.lightmapSprite = new Sprite(this.lightmapTex);
    this.lightmapSprite.position.set(0, 0);
    this.lightmapSprite.width = initW;
    this.lightmapSprite.height = initH;
    this.lightmapSprite.blendMode = "multiply";

    // Smooth floor transition curtain (220ms dark crossfade when climbing/descending layers!)
    this.floorFadeSprite = new Sprite(Texture.WHITE);
    this.floorFadeSprite.tint = 0x090b14;
    this.floorFadeSprite.width = initW;
    this.floorFadeSprite.height = initH;
    this.floorFadeSprite.alpha = 0;
    this.floorFadeSprite.visible = false;

    // Compose 3-pass stage: Pass 1 -> Pass 2 (multiply) -> Pass 3 (emissive add) -> Crisp UI labels -> Floor fade
    // Keep stage hidden until all forged sprites finish loading so procedural fallbacks never flash on reload!
    this.app.stage.visible = false;
    this.app.stage.addChild(
      this.worldCamera,
      this.lightmapSprite,
      this.emissiveCamera,
      this.uiWorldCamera,
      this.floorFadeSprite
    );

    await Promise.all([
      this.loadForgedStudioOverrides(),
      this.loadForgedWorldAssets(false),
      this.loadForgedItemIcons(),
    ]);
    if (this.destroyed) return;

    this.initExploredMap();
    this.buildStaticWorldFromLdtk();
    this.initObjectPools();
    this.worldReady = true;
    if (this.pendingSnapshot) {
      const buffered = this.pendingSnapshot;
      this.pendingSnapshot = null;
      this.applySnapshot(buffered);
    }
    this.app.stage.visible = true;

    this.app.renderer.on("resize", this.handleResize);
    window.addEventListener("resize", this.handleResize);
    window.addEventListener("orientationchange", this.handleResize);
    window.visualViewport?.addEventListener("resize", this.handleResize);
    this.syncViewportSize();
    this.app.ticker.add(this.tick);
  }

  /**
   * Loads forged 4-direction monster sprites dynamically from content/sprites/ or Supabase Storage URLs
   * for EVERY configured monster in content.monsters!
   */
  private async loadForgedStudioOverrides(): Promise<void> {
    const base = resolveServerHttpBase();

    const loadOneMob = async (spriteKey: string, explicitUrl?: string) => {
      const slugCandidates =
        spriteKey === "glade_chicken" ? [spriteKey, "nano_banana_chicken"] : [spriteKey];

      for (const slug of slugCandidates) {
        const localManifestUrl = `${base}/sprites/mob_character/${slug}/manifest.json`;
        const remoteManifestUrl = explicitUrl
          ? explicitUrl.replace(/\/[^/]+\.png(?:\?.*)?$/i, "/manifest.json")
          : null;
        const imageUrl = explicitUrl || `${base}/sprites/mob_character/${slug}/${slug}.png`;
        try {
          const [manifest, img] = await Promise.all([
            (async () => {
              for (const mUrl of [localManifestUrl, remoteManifestUrl].filter(Boolean) as string[]) {
                try {
                  const r = await fetch(`${mUrl}?v=${this.content.contentVersion}`);
                  if (r.ok) return (await r.json()) as Record<string, unknown>;
                } catch {
                  // try next manifest URL
                }
              }
              return null;
            })(),
            new Promise<HTMLImageElement>((resolveImg, rejectImg) => {
              const el = new Image();
              el.crossOrigin = "anonymous";
              el.onload = () => resolveImg(el);
              el.onerror = rejectImg;
              el.src = `${imageUrl}${imageUrl.includes("?") ? "&" : "?"}v=${this.content.contentVersion}`;
            }),
          ]);
          if (this.destroyed || !this.worldAtlas) return;

          const sheetTex = Texture.from(img);
          sheetTex.source.scaleMode = "nearest";

          const inferredRows = img.height >= img.width * 1.5 ? 4 : 1;
          const inferredCols =
            inferredRows === 1 && Math.abs(img.width - img.height) <= 2 ? 1 : 2;
          const sheetCols = Math.max(1, Number(manifest?.sheetCols ?? inferredCols));
          const sheetRows = Math.max(1, Number(manifest?.sheetRows ?? inferredRows));
          const fw = Math.floor(img.width / sheetCols);
          const fh = Math.floor(img.height / sheetRows);

          const sliceRow = (rowIdx: number): Texture[] => {
            const y = Math.min(sheetRows - 1, rowIdx) * fh;
            const out: Texture[] = [];
            for (let c = 0; c < sheetCols; c++) {
              out.push(
                new Texture({
                  source: sheetTex.source,
                  frame: new Rectangle(c * fw, y, fw, fh),
                })
              );
            }
            return out;
          };

          if (sheetRows >= 4) {
            this.worldAtlas.monsters.set(spriteKey, {
              byDir: {
                [Direction.Down]: sliceRow(0),
                [Direction.Up]: sliceRow(1),
                [Direction.Left]: sliceRow(2),
                [Direction.Right]: sliceRow(3),
              },
              hasDirectionalRows: true,
            });
          } else {
            const rowFrames = sliceRow(0);
            this.worldAtlas.monsters.set(spriteKey, {
              byDir: {
                [Direction.Down]: rowFrames,
                [Direction.Up]: rowFrames,
                [Direction.Left]: rowFrames,
                [Direction.Right]: rowFrames,
              },
              hasDirectionalRows: false,
            });
          }
          // Forged sprites already draw their own crisp eyes/highlights; remove old procedural emissive overlay
          this.worldAtlas.monstersEmissive.delete(spriteKey);
          for (const rm of this.monsters.values()) {
            const mDef = this.content.monstersById.get(rm.net.defId);
            if (mDef?.spriteKey === spriteKey && rm.emissiveSprite) {
              rm.emissiveSprite.destroy();
              rm.emissiveSprite = undefined;
            }
          }
          return;
        } catch {
          // Try next candidate or keep procedural fallback
        }
      }
    };

    const seen = new Set<string>();
    await Promise.all(
      this.content.monsters
        .filter((m) => {
          if (seen.has(m.spriteKey)) return false;
          seen.add(m.spriteKey);
          return true;
        })
        .map((m) => loadOneMob(m.spriteKey, m.spriteUrl))
    );
  }

  /**
   * Builds a pixel-exact additive emissive mask directly from any canvas
   * (flames, glowing lanterns, crystals, bioluminescent mushrooms) so Pass 3 glow aligns 1:1.
   */
  private buildForgedEmissiveFromCanvas(
    srcCanvas: HTMLCanvasElement,
    intensityMult = 0.72,
    warmTint?: [number, number, number]
  ): Texture {
    const c = document.createElement("canvas");
    c.width = srcCanvas.width;
    c.height = srcCanvas.height;
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(srcCanvas, 0, 0);
    const idata = ctx.getImageData(0, 0, c.width, c.height);
    const d = idata.data;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3] ?? 0;
      if (a < 128) {
        d[i + 3] = 0;
        continue;
      }
      const r = d[i] ?? 0;
      const g = d[i + 1] ?? 0;
      const b = d[i + 2] ?? 0;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const isWarmFlame = r > 195 && g > 100 && b < 185 && r - b >= 70;
      const isBrightGlow = lum > 0.72 || (maxC > 190 && sat > 0.4 && (b > 175 || r > 205 || g > 175));
      if (isWarmFlame || isBrightGlow) {
        if (warmTint) {
          d[i] = Math.min(255, Math.round(r * warmTint[0]));
          d[i + 1] = Math.min(255, Math.round(g * warmTint[1]));
          d[i + 2] = Math.min(255, Math.round(b * warmTint[2]));
        }
        d[i + 3] = Math.min(255, Math.round(a * intensityMult));
      } else {
        d[i] = 0;
        d[i + 1] = 0;
        d[i + 2] = 0;
        d[i + 3] = 0;
      }
    }
    ctx.putImageData(idata, 0, 0);
    return canvasToNearestTexture(c);
  }

  private buildForgedEmissiveTexture(img: HTMLImageElement): Texture {
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0);
    return this.buildForgedEmissiveFromCanvas(c);
  }

  /**
   * Generates a crisp 4-frame nearest-neighbor pixel animation + synced additive emissive frames
   * from a single forged prop/light sprite:
   *  - "fire": sways flame tongues, pulses white-gold inner core, re-traces crisp #141118 open-flame
   *    outlines, and lifts dancing pixel embers (campfires, torches, braziers, forge hearths).
   *  - "lantern": animates the candle core swaying/breathing inside the warm glass pane + subtle halo.
   *  - "shimmer": diagonal shimmering light ripples & twinkling sparkles across arcane crystals,
   *    bubbling cauldrons, and wishing-well water.
   */
  private buildAnimatedLightFrames(
    img: HTMLImageElement,
    mode: "fire" | "lantern" | "shimmer" | "banner" | "bubble"
  ): { frames: Texture[]; emissiveFrames: Texture[]; fps: number } {
    const w = img.width;
    const h = img.height;
    const baseCanvas = document.createElement("canvas");
    baseCanvas.width = w;
    baseCanvas.height = h;
    const bctx = baseCanvas.getContext("2d")!;
    bctx.imageSmoothingEnabled = false;
    bctx.drawImage(img, 0, 0);
    const baseData = bctx.getImageData(0, 0, w, h).data;

    const idxOf = (x: number, y: number) => (y * w + x) * 4;
    const inBounds = (x: number, y: number) => x >= 0 && x < w && y >= 0 && y < h;

    const frames: Texture[] = [];
    const emissiveFrames: Texture[] = [];

    if (mode === "fire") {
      // 1. Classify vivid flame pixels (orange/gold flames, scarlet hearth coals, and white-hot cores)
      const isPrimaryFlame = new Uint8Array(w * h);
      const isFlame = new Uint8Array(w * h);
      let minY = h;
      let maxY = -1;
      let sumX = 0;
      let count = 0;

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = idxOf(x, y);
          const a = baseData[i + 3] ?? 0;
          if (a < 128) continue;
          const r = baseData[i] ?? 0;
          const g = baseData[i + 1] ?? 0;
          const b = baseData[i + 2] ?? 0;
          const isOrangeGold = r >= 200 && r - b >= 95 && g >= 78;
          const isScarletHearth = r >= 180 && g <= 105 && b <= 90 && r - g >= 75;
          if (isOrangeGold || isScarletHearth) {
            isPrimaryFlame[y * w + x] = 1;
            isFlame[y * w + x] = 1;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            sumX += x;
            count++;
          }
        }
      }

      // Include bright white-gold inner flame cores touching primary flame pixels (radius 2)
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (isFlame[y * w + x]) continue;
          const i = idxOf(x, y);
          const a = baseData[i + 3] ?? 0;
          if (a < 128) continue;
          const r = baseData[i] ?? 0;
          const g = baseData[i + 1] ?? 0;
          const b = baseData[i + 2] ?? 0;
          if (r >= 225 && g >= 200 && b <= 215 && r - b >= 20) {
            let nearFlame = false;
            for (let dy = -2; dy <= 2 && !nearFlame; dy++) {
              for (let dx = -2; dx <= 2 && !nearFlame; dx++) {
                const nx = x + dx;
                const ny = y + dy;
                if (inBounds(nx, ny) && isPrimaryFlame[ny * w + nx]) nearFlame = true;
              }
            }
            if (nearFlame) {
              isFlame[y * w + x] = 1;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
              sumX += x;
              count++;
            }
          }
        }
      }

      // Identify dark outline pixels that exclusively border the open flame (e.g., campfire/torch/brazier)
      const isFlameOutline = new Uint8Array(w * h);
      let exposedOutlineCount = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (isFlame[y * w + x]) continue;
          const i = idxOf(x, y);
          const a = baseData[i + 3] ?? 0;
          if (a < 128) continue;
          const r = baseData[i] ?? 0;
          const g = baseData[i + 1] ?? 0;
          const b = baseData[i + 2] ?? 0;
          if (r > 52 || g > 50 || b > 62) continue;

          let touchesFlame = false;
          let touchesAir = false;
          let touchesSolidBody = false;
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const) {
            const nx = x + dx;
            const ny = y + dy;
            if (!inBounds(nx, ny)) {
              touchesAir = true;
              continue;
            }
            const na = baseData[idxOf(nx, ny) + 3] ?? 0;
            if (na < 128) {
              touchesAir = true;
            } else if (isFlame[ny * w + nx]) {
              touchesFlame = true;
            } else {
              const nr = baseData[idxOf(nx, ny)] ?? 0;
              const ng = baseData[idxOf(nx, ny) + 1] ?? 0;
              const nb = baseData[idxOf(nx, ny) + 2] ?? 0;
              if (nr > 55 || ng > 55 || nb > 65) touchesSolidBody = true;
            }
          }
          if (touchesFlame && touchesAir && !touchesSolidBody) {
            isFlameOutline[y * w + x] = 1;
            exposedOutlineCount++;
          }
        }
      }

      const isOpenFlame = exposedOutlineCount >= 5;
      const flameSpanY = Math.max(4, maxY - minY);
      const flameCenterX = count > 0 ? sumX / count : w * 0.5;
      // Measure original flame half-width across the broad lower third so synthesized rising flames fit 1:1!
      let flameMinX = w;
      let flameMaxX = 0;
      for (let y = minY; y <= maxY; y++) {
        for (let x = 0; x < w; x++) {
          if (isFlame[y * w + x]) {
            if (x < flameMinX) flameMinX = x;
            if (x > flameMaxX) flameMaxX = x;
          }
        }
      }
      const baseHalfW = Math.max(2.2, (flameMaxX - flameMinX + 1) * 0.46);

      // Build 6 seamless upward-rising looping pixel-art flame frames (10 fps):
      // Continuous upward-scrolling wave field eliminates ALL horizontal splits/cracks and makes
      // licking tongues & glowing embers genuinely rise upward out of the logs/hearth!
      const FRAME_COUNT = 6;
      for (let f = 0; f < FRAME_COUNT; f++) {
        const phase = (f / FRAME_COUNT) * Math.PI * 2;
        const fc = document.createElement("canvas");
        fc.width = w;
        fc.height = h;
        const fctx = fc.getContext("2d")!;
        fctx.imageSmoothingEnabled = false;
        const outImg = fctx.createImageData(w, h);
        const out = outImg.data;
        out.set(baseData);

        if (count > 0) {
          // Clear original flame + exposed open-flame outlines (keeps logs, stone ring, bowl & handle 100% crisp!)
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const p = y * w + x;
              if (isFlame[p] || (isOpenFlame && isFlameOutline[p])) {
                const i = p * 4;
                if (isOpenFlame) {
                  out[i] = 0;
                  out[i + 1] = 0;
                  out[i + 2] = 0;
                  out[i + 3] = 0;
                } else {
                  out[i] = 46;
                  out[i + 1] = 16;
                  out[i + 2] = 12;
                  out[i + 3] = 255;
                }
              }
            }
          }

          const newFlameMask = new Uint8Array(w * h);

          if (isOpenFlame) {
            // Continuous upward-advected silhouette & heat field (zero discontinuous jumps -> zero cracks!)
            const topY = Math.max(1, minY - 2);
            for (let y = maxY; y >= topY; y--) {
              const hNorm = (maxY - y) / flameSpanY; // 0 at burning wood base -> 1+ at tip
              // Upward-traveling wave: as phase increases, crest moves toward smaller y (UP!)
              const upWave1 = Math.sin(y * 0.52 + phase);
              const upWave2 = Math.sin(y * 0.92 + phase * 2 + 1.1);
              const swayX = (upWave1 * 0.85 + upWave2 * 0.45) * Math.min(1.35, hNorm * 1.3);
              const rowCx = flameCenterX + swayX;

              // Natural teardrop flame taper: full rounded base -> waving licks -> pointed curling tip
              const heightMod = 1.0 + 0.14 * Math.sin(phase * 2 + 0.6);
              const effH = hNorm / heightMod;
              if (effH > 1.06) continue;

              const baseProfile =
                effH < 0.25
                  ? 0.86 + (effH / 0.25) * 0.14
                  : Math.pow(Math.max(0, 1 - (effH - 0.22) / 0.86), 0.72);
              const lickPulse = 1 + 0.2 * Math.sin(y * 0.65 + phase + 0.4) * Math.min(1, effH * 1.4);
              const halfW = baseHalfW * baseProfile * lickPulse;

              for (let x = Math.max(1, Math.floor(flameMinX - 2)); x <= Math.min(w - 2, Math.ceil(flameMaxX + 2)); x++) {
                // Never overwrite solid non-flame body (logs, stones, iron brazier bowl)
                const sp = y * w + x;
                const origOpaque = (baseData[sp * 4 + 3] ?? 0) >= 128;
                if (origOpaque && !isFlame[sp] && !isFlameOutline[sp]) continue;

                const dx = x - rowCx;
                const radial = Math.abs(dx) / Math.max(0.55, halfW);
                // Secondary upward-traveling tongue ripple breaks upper flame sides into lively licks!
                const sideLick =
                  effH > 0.35 ? 0.16 * Math.sin(y * 0.75 + phase + (dx > 0 ? 0.8 : -0.8)) : 0;
                const heat = 1.0 - radial + sideLick - effH * 0.12;
                if (heat <= 0.04) continue;

                // Continuous color ramp driven by rising heat pockets:
                // Bright pale-gold heart -> vivid gold -> fiery tangerine-orange -> deep ember tip
                const heatPulse =
                  heat +
                  0.18 * Math.sin(y * 0.62 + phase - Math.abs(dx) * 0.35) -
                  effH * 0.42;

                let r: number;
                let g: number;
                let b: number;
                if (heatPulse > 0.56) {
                  // White-gold glowing core rising from logs
                  r = 255;
                  g = 244;
                  b = 148;
                } else if (heatPulse > 0.34) {
                  // Bright golden-yellow flame heart
                  r = 255;
                  g = 208;
                  b = 58;
                } else if (heatPulse > 0.14) {
                  // Vivid fiery tangerine orange
                  r = 255;
                  g = 136;
                  b = 22;
                } else {
                  // Deep warm ember-orange outer tongue
                  r = 232;
                  g = 76;
                  b = 14;
                }

                const di = sp * 4;
                out[di] = r;
                out[di + 1] = g;
                out[di + 2] = b;
                out[di + 3] = 255;
                newFlameMask[sp] = 1;
              }
            }

            // Re-trace ONE continuous crisp 1px #141118 dark pixel outline strictly around the flame perimeter!
            for (let y = 0; y < h; y++) {
              for (let x = 0; x < w; x++) {
                const p = y * w + x;
                if (out[p * 4 + 3]! >= 128) continue;
                let adjFlame = false;
                for (const [dx, dy] of [
                  [1, 0],
                  [-1, 0],
                  [0, 1],
                  [0, -1],
                ] as const) {
                  const nx = x + dx;
                  const ny = y + dy;
                  if (inBounds(nx, ny) && newFlameMask[ny * w + nx]) {
                    adjFlame = true;
                    break;
                  }
                }
                if (adjFlame) {
                  out[p * 4] = 20;
                  out[p * 4 + 1] = 17;
                  out[p * 4 + 2] = 24;
                  out[p * 4 + 3] = 255;
                }
              }
            }

            // Two ascending ember sparks that rise smoothly pixel-by-pixel across the 6-frame loop!
            const spark1Step = f; // 0..5 -> rises continuously upward
            const spark2Step = (f + 3) % FRAME_COUNT;
            const sparks = [
              {
                x: Math.round(flameCenterX + Math.sin(phase) * 1.4),
                y: minY - 1 - Math.floor(spark1Step * 0.7),
                step: spark1Step,
              },
              {
                x: Math.round(flameCenterX - 1.5 + Math.cos(phase + 1.2) * 1.2),
                y: minY - Math.floor(spark2Step * 0.65),
                step: spark2Step,
              },
            ];
            for (const spk of sparks) {
              if (spk.step >= 4) continue; // spark fades cleanly at apex!
              if (inBounds(spk.x, spk.y) && out[idxOf(spk.x, spk.y) + 3]! < 128) {
                const si = idxOf(spk.x, spk.y);
                out[si] = 255;
                out[si + 1] = spk.step <= 1 ? 228 : spk.step === 2 ? 156 : 92;
                out[si + 2] = spk.step <= 1 ? 76 : 24;
                out[si + 3] = 255;
              }
            }
          } else {
            // Enclosed stone hearth (forge_anvil): scroll rising yellow/orange/crimson waves inside the arch!
            for (let y = maxY; y >= minY; y--) {
              const hNorm = (maxY - y) / flameSpanY;
              for (let x = flameMinX; x <= flameMaxX; x++) {
                const sp = y * w + x;
                if (!isFlame[sp]) continue;
                const dx = (x - flameCenterX) / Math.max(1.5, baseHalfW);
                const wave = Math.sin(y * 0.75 + phase + dx * 1.4);
                const heat = 1.0 - hNorm * 0.72 - Math.abs(dx) * 0.45 + wave * 0.22;
                const di = sp * 4;
                if (heat > 0.62) {
                  out[di] = 255;
                  out[di + 1] = 238;
                  out[di + 2] = 128;
                } else if (heat > 0.38) {
                  out[di] = 255;
                  out[di + 1] = 186;
                  out[di + 2] = 44;
                } else if (heat > 0.16) {
                  out[di] = 244;
                  out[di + 1] = 104;
                  out[di + 2] = 20;
                } else {
                  out[di] = 186;
                  out[di + 1] = 38;
                  out[di + 2] = 18;
                }
                out[di + 3] = 255;
              }
            }
          }
        }

        const emMult = 0.46 + 0.1 * Math.sin(phase);
        fctx.putImageData(outImg, 0, 0);
        frames.push(canvasToNearestTexture(fc));
        emissiveFrames.push(this.buildForgedEmissiveFromCanvas(fc, emMult, [1.0, 0.64, 0.16]));
      }

      return { frames, emissiveFrames, fps: 10 };
    }

    if (mode === "lantern") {
      // Detect glowing lantern glass pane pixels (including warm yellow AND pale cream core pixels!)
      const panePixels: Array<{ x: number; y: number }> = [];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = idxOf(x, y);
          const a = baseData[i + 3] ?? 0;
          if (a < 128) continue;
          const r = baseData[i] ?? 0;
          const g = baseData[i + 1] ?? 0;
          const b = baseData[i + 2] ?? 0;
          if ((r >= 175 && g >= 135 && b <= 220 && r - b >= 22) || (r >= 225 && g >= 210 && b >= 145)) {
            panePixels.push({ x, y });
          }
        }
      }

      const cx =
        panePixels.length > 0
          ? panePixels.reduce((acc, p) => acc + p.x, 0) / panePixels.length
          : w * 0.5;
      const cy =
        panePixels.length > 0
          ? panePixels.reduce((acc, p) => acc + p.y, 0) / panePixels.length
          : h * 0.4;

      const candleOffsets: Array<[number, number, number, number]> = [
        [0, 0, 1.0, 0.52],
        [0.65, -0.5, 1.1, 0.66],
        [-0.55, -0.25, 1.04, 0.58],
        [0.2, 0.45, 0.92, 0.44],
      ];

      for (let f = 0; f < candleOffsets.length; f++) {
        const [ox, oy, mult, emMult] = candleOffsets[f]!;
        const fc = document.createElement("canvas");
        fc.width = w;
        fc.height = h;
        const fctx = fc.getContext("2d")!;
        fctx.imageSmoothingEnabled = false;
        const outImg = fctx.createImageData(w, h);
        const out = outImg.data;
        out.set(baseData);

        for (const p of panePixels) {
          const dist = Math.hypot(p.x - (cx + ox), p.y - (cy + oy));
          const hot = Math.max(0, 1 - dist / 2.3);
          const i = idxOf(p.x, p.y);
          // Rich warm candle-gold glass (#ffaa22 outer -> #ffe97a bright center; never cold white!)
          out[i] = Math.min(255, Math.round((238 + hot * 17) * mult));
          out[i + 1] = Math.min(242, Math.round((168 + hot * 72) * mult));
          out[i + 2] = Math.max(24, Math.min(115, Math.round((32 + hot * 74) * mult)));
        }

        fctx.putImageData(outImg, 0, 0);
        frames.push(canvasToNearestTexture(fc));
        emissiveFrames.push(this.buildForgedEmissiveFromCanvas(fc, emMult, [1.0, 0.72, 0.18]));
      }

      return { frames, emissiveFrames, fps: 5.2 };
    }

    if (mode === "banner") {
      // Crisp 6-frame medieval cloth wave: pole stays rock-solid while banner cloth ripples in the wind!
      let minX = w;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if ((baseData[idxOf(x, y) + 3] ?? 0) >= 128 && x < minX) minX = x;
        }
      }
      // Find the vertical pole column near the left-center third of the sprite
      let poleX = Math.min(w - 1, minX + 5);
      let bestColCount = 0;
      for (let x = minX; x <= Math.min(w - 1, minX + 12); x++) {
        let colCount = 0;
        for (let y = Math.floor(h * 0.55); y < h; y++) {
          if ((baseData[idxOf(x, y) + 3] ?? 0) >= 128) colCount++;
        }
        if (colCount > bestColCount) {
          bestColCount = colCount;
          poleX = x;
        }
      }
      const flagStartX = poleX + 2;
      const FRAME_COUNT = 6;
      for (let f = 0; f < FRAME_COUNT; f++) {
        const phase = (f / FRAME_COUNT) * Math.PI * 2;
        const fc = document.createElement("canvas");
        fc.width = w;
        fc.height = h;
        const fctx = fc.getContext("2d")!;
        fctx.imageSmoothingEnabled = false;
        const outImg = fctx.createImageData(w, h);
        const out = outImg.data;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const dstI = idxOf(x, y);
            if (x < flagStartX) {
              out[dstI] = baseData[dstI]!;
              out[dstI + 1] = baseData[dstI + 1]!;
              out[dstI + 2] = baseData[dstI + 2]!;
              out[dstI + 3] = baseData[dstI + 3]!;
            } else {
              const dist = (x - flagStartX) / Math.max(4, w - flagStartX);
              const dy = Math.round(Math.sin(dist * Math.PI * 2.2 - phase) * Math.min(1.4, dist * 1.9));
              const sy = y - dy;
              if (sy >= 0 && sy < h) {
                const srcI = idxOf(x, sy);
                const a = baseData[srcI + 3] ?? 0;
                if (a >= 128) {
                  // Subtle fabric fold highlight/shadow moving down the cloth wave!
                  const shade = 1 + Math.cos(dist * Math.PI * 2.2 - phase) * 0.08 * dist;
                  out[dstI] = Math.max(0, Math.min(255, Math.round(baseData[srcI]! * shade)));
                  out[dstI + 1] = Math.max(0, Math.min(255, Math.round(baseData[srcI + 1]! * shade)));
                  out[dstI + 2] = Math.max(0, Math.min(255, Math.round(baseData[srcI + 2]! * shade)));
                  out[dstI + 3] = 255;
                }
              }
            }
          }
        }
        fctx.putImageData(outImg, 0, 0);
        frames.push(canvasToNearestTexture(fc));
        emissiveFrames.push(Texture.EMPTY);
      }
      return { frames, emissiveFrames, fps: 6.2 };
    }

    if (mode === "bubble") {
      // Live 6-frame bubbling toxic green cauldron / swamp vent animation!
      const oozePixels: Array<{ x: number; y: number }> = [];
      let sumX = 0;
      let minOozeY = h;
      let maxOozeY = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = idxOf(x, y);
          if ((baseData[i + 3] ?? 0) < 128) continue;
          const r = baseData[i] ?? 0;
          const g = baseData[i + 1] ?? 0;
          const b = baseData[i + 2] ?? 0;
          if (g >= 150 && g - b >= 45) {
            oozePixels.push({ x, y });
            sumX += x;
            if (y < minOozeY) minOozeY = y;
            if (y > maxOozeY) maxOozeY = y;
          }
        }
      }
      const cx = oozePixels.length > 0 ? sumX / oozePixels.length : w * 0.5;
      const surfaceY = oozePixels.length > 0 ? minOozeY + 2 : Math.floor(h * 0.35);
      const FRAME_COUNT = 6;
      for (let f = 0; f < FRAME_COUNT; f++) {
        const phase = (f / FRAME_COUNT) * Math.PI * 2;
        const fc = document.createElement("canvas");
        fc.width = w;
        fc.height = h;
        const fctx = fc.getContext("2d")!;
        fctx.imageSmoothingEnabled = false;
        const outImg = fctx.createImageData(w, h);
        const out = outImg.data;
        out.set(baseData);

        // Pulse the glowing toxic liquid swirl
        for (const p of oozePixels) {
          const i = idxOf(p.x, p.y);
          const wave = Math.sin(phase + p.x * 0.55 - p.y * 0.45);
          const mult = 1 + wave * 0.16;
          out[i] = Math.max(0, Math.min(255, Math.round(baseData[i]! * mult)));
          out[i + 1] = Math.max(0, Math.min(255, Math.round(baseData[i + 1]! * mult)));
          out[i + 2] = Math.max(0, Math.min(255, Math.round(baseData[i + 2]! * mult)));
        }

        // Draw 3 ascending & popping neon-chartreuse bubbles above the toxic rim!
        const setBubblePx = (bx: number, by: number, r: number, g: number, b: number) => {
          if (!inBounds(bx, by)) return;
          const di = idxOf(bx, by);
          out[di] = r;
          out[di + 1] = g;
          out[di + 2] = b;
          out[di + 3] = 255;
        };
        const bubSpecs = [
          { ox: -4, step: f },
          { ox: 3, step: (f + 2) % FRAME_COUNT },
          { ox: -1, step: (f + 4) % FRAME_COUNT },
        ];
        for (const bs of bubSpecs) {
          const bx = Math.round(cx + bs.ox + Math.sin(phase + bs.ox) * 1.0);
          const by = Math.round(surfaceY - bs.step * 1.45);
          if (bs.step < 4) {
            setBubblePx(bx, by, 145, 250, 72);
            setBubblePx(bx + 1, by, 215, 255, 138);
            setBubblePx(bx, by + 1, 92, 205, 52);
            setBubblePx(bx + 1, by + 1, 145, 250, 72);
          } else if (bs.step === 4) {
            // Crisp little bubble pop ring!
            setBubblePx(bx - 1, by, 180, 255, 112);
            setBubblePx(bx + 2, by, 180, 255, 112);
            setBubblePx(bx, by - 1, 224, 255, 160);
          }
        }

        fctx.putImageData(outImg, 0, 0);
        frames.push(canvasToNearestTexture(fc));
        emissiveFrames.push(this.buildForgedEmissiveFromCanvas(fc, 0.85 + (f % 2) * 0.14, [0.55, 1.0, 0.28]));
      }
      return { frames, emissiveFrames, fps: 6.0 };
    }

    // mode === "shimmer": Arcane crystals, glowing swamp mushrooms, frost crystals & shimmering well water
    const shimmerPixels: Array<{ x: number; y: number; kind: "cyan" | "purple" | "green" | "ember" }> = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = idxOf(x, y);
        const a = baseData[i + 3] ?? 0;
        if (a < 128) continue;
        const r = baseData[i] ?? 0;
        const g = baseData[i + 1] ?? 0;
        const b = baseData[i + 2] ?? 0;
        if (b >= 155 && r >= 130 && g <= 145) {
          shimmerPixels.push({ x, y, kind: "purple" });
        } else if (g >= 130 && g - b >= 42 && r <= 185 && g - r >= 18) {
          shimmerPixels.push({ x, y, kind: "green" });
        } else if (b >= 125 && g >= 125 && r <= 135 && Math.min(g, b) - r >= 35) {
          shimmerPixels.push({ x, y, kind: "cyan" });
        } else if (r >= 155 && g <= 85 && b <= 85 && r - b >= 75) {
          shimmerPixels.push({ x, y, kind: "ember" });
        }
      }
    }

    for (let f = 0; f < 4; f++) {
      const fc = document.createElement("canvas");
      fc.width = w;
      fc.height = h;
      const fctx = fc.getContext("2d")!;
      fctx.imageSmoothingEnabled = false;
      const outImg = fctx.createImageData(w, h);
      const out = outImg.data;
      out.set(baseData);

      const phase = (f * Math.PI) / 2;
      for (let k = 0; k < shimmerPixels.length; k++) {
        const p = shimmerPixels[k]!;
        const i = idxOf(p.x, p.y);
        const wave = Math.sin(phase + (p.x * 0.65 - p.y * 0.55));
        const isSparkle =
          shimmerPixels.length > 6 && (k + f * 7) % Math.max(9, Math.floor(shimmerPixels.length / 3)) === 0;

        if (isSparkle && p.kind !== "ember") {
          out[i] = Math.min(255, baseData[i]! + 85);
          out[i + 1] = Math.min(255, baseData[i + 1]! + 85);
          out[i + 2] = Math.min(255, baseData[i + 2]! + 85);
        } else {
          const boost = p.kind === "ember" ? 1 + wave * 0.24 : 1 + wave * 0.14;
          out[i] = Math.max(0, Math.min(255, Math.round(baseData[i]! * boost)));
          out[i + 1] = Math.max(0, Math.min(255, Math.round(baseData[i + 1]! * boost)));
          out[i + 2] = Math.max(0, Math.min(255, Math.round(baseData[i + 2]! * boost)));
        }
      }

      fctx.putImageData(outImg, 0, 0);
      frames.push(canvasToNearestTexture(fc));
      emissiveFrames.push(this.buildForgedEmissiveFromCanvas(fc, 0.72 + (f % 2) * 0.14));
    }

    return { frames, emissiveFrames, fps: 4.8 };
  }

  /**
   * Builds 6 looping animated bubbling toxic-emerald frames for every 16x16 variant of TileType.SwampWater
   * so Murkwood Swamp ponds visibly swirl and bubble with glowing chartreuse marsh gas!
   */
  private buildAnimatedSwampWaterFrames(baseCanvases: HTMLCanvasElement[]): Texture[][] {
    const FRAME_COUNT = 6;
    return baseCanvases.map((srcCanvas, vIdx) => {
      const sctx = srcCanvas.getContext("2d")!;
      const base = sctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
      const frames: Texture[] = [];
      // Deterministic bubble positions per tile variant
      const b1x = 3 + ((vIdx * 5) % 9);
      const b1y = 3 + ((vIdx * 3) % 9);
      const b2x = 2 + ((vIdx * 7 + 5) % 10);
      const b2y = 4 + ((vIdx * 5 + 3) % 8);
      const hasBubble1 = vIdx % 2 === 0;
      const hasBubble2 = vIdx % 3 === 1;

      for (let f = 0; f < FRAME_COUNT; f++) {
        const fc = document.createElement("canvas");
        fc.width = TILE_SIZE;
        fc.height = TILE_SIZE;
        const fctx = fc.getContext("2d")!;
        fctx.imageSmoothingEnabled = false;
        const outImg = fctx.createImageData(TILE_SIZE, TILE_SIZE);
        const out = outImg.data;
        const phase = (f / FRAME_COUNT) * Math.PI * 2;
        const shiftX = Math.round(Math.sin(phase) * 1);

        for (let y = 0; y < TILE_SIZE; y++) {
          for (let x = 0; x < TILE_SIZE; x++) {
            const sx = (x + shiftX + TILE_SIZE) % TILE_SIZE;
            const si = (y * TILE_SIZE + sx) * 4;
            const di = (y * TILE_SIZE + x) * 4;
            const wave = Math.sin(phase + x * 0.45 + y * 0.35 + vIdx * 1.1);
            const gBoost = wave > 0.45 ? 1.18 : wave < -0.55 ? 0.9 : 1.0;
            out[di] = Math.min(255, Math.round(base[si]! * (gBoost > 1 ? 1.08 : 0.96)));
            out[di + 1] = Math.min(255, Math.round(base[si + 1]! * gBoost));
            out[di + 2] = Math.min(255, Math.round(base[si + 2]! * 0.96));
            out[di + 3] = 255;
          }
        }

        const drawBubble = (bx: number, by: number, step: number) => {
          const put = (px: number, py: number, r: number, g: number, b: number) => {
            if (px < 0 || py < 0 || px >= TILE_SIZE || py >= TILE_SIZE) return;
            const di = (py * TILE_SIZE + px) * 4;
            out[di] = r;
            out[di + 1] = g;
            out[di + 2] = b;
            out[di + 3] = 255;
          };
          if (step === 1) {
            put(bx, by, 128, 224, 68);
          } else if (step === 2 || step === 3) {
            put(bx, by, 212, 255, 130);
            put(bx + 1, by, 138, 240, 72);
            put(bx, by + 1, 92, 198, 54);
            put(bx + 1, by + 1, 66, 152, 46);
          } else if (step === 4) {
            // Crisp popping ring!
            put(bx - 1, by, 152, 245, 86);
            put(bx + 2, by, 152, 245, 86);
            put(bx, by - 1, 185, 255, 118);
            put(bx + 1, by + 2, 118, 214, 66);
          }
        };

        if (hasBubble1) drawBubble(b1x, b1y, (f + vIdx) % FRAME_COUNT);
        if (hasBubble2) drawBubble(b2x, b2y, (f + vIdx + 3) % FRAME_COUNT);

        fctx.putImageData(outImg, 0, 0);
        frames.push(canvasToNearestTexture(fc));
      }
      return frames;
    });
  }

  /**
   * Loads forged ground tiles (16x16 or 48x48 3x3 seamless sheets) and multi-tile structures
   * configured in Varendal Admin (`worldAssets`), re-baking the seamless ground texture and
   * hot-swapping matching LDtk prop sprites in place!
   */
  private async loadForgedWorldAssets(rebuildExisting = true): Promise<void> {
    if (!this.content.worldAssets || this.content.worldAssets.length === 0) return;
    const base = resolveServerHttpBase();
    const ver = this.content.contentVersion;

    const loadImg = (rawUrl: string): Promise<HTMLImageElement> =>
      new Promise((resolveImg, rejectImg) => {
        const fullUrl = rawUrl.startsWith("/") ? `${base}${rawUrl}` : rawUrl;
        const el = new Image();
        el.crossOrigin = "anonymous";
        el.onload = () => resolveImg(el);
        el.onerror = rejectImg;
        el.src = `${fullUrl}${fullUrl.includes("?") ? "&" : "?"}v=${ver}`;
      });

    let groundUpdated = false;
    let iconsUpdated = false;

    await Promise.all(
      this.content.worldAssets.map(async (asset) => {
        if (!asset.spriteUrl) return;
        try {
          const img = await loadImg(asset.spriteUrl);
          if (this.destroyed || !this.worldAtlas) return;

          if (asset.kind === "ground_tile" && asset.ldtkIntGridId) {
            const cols = Math.max(1, Math.floor(img.width / TILE_SIZE));
            const rows = Math.max(1, Math.floor(img.height / TILE_SIZE));
            const canvases: HTMLCanvasElement[] = [];
            const textures: Texture[] = [];
            for (let r = 0; r < rows; r++) {
              for (let c = 0; c < cols; c++) {
                const tileCanvas = document.createElement("canvas");
                tileCanvas.width = TILE_SIZE;
                tileCanvas.height = TILE_SIZE;
                const ctx = tileCanvas.getContext("2d")!;
                ctx.imageSmoothingEnabled = false;
                ctx.drawImage(
                  img,
                  c * TILE_SIZE,
                  r * TILE_SIZE,
                  TILE_SIZE,
                  TILE_SIZE,
                  0,
                  0,
                  TILE_SIZE,
                  TILE_SIZE
                );
                canvases.push(tileCanvas);
                textures.push(canvasToNearestTexture(tileCanvas));
              }
            }
            if (canvases.length > 0) {
              this.worldAtlas.tileCanvases.set(asset.ldtkIntGridId, canvases);
              this.worldAtlas.tiles.set(asset.ldtkIntGridId, textures);
              if (asset.ldtkIntGridId === TileType.Water) {
                for (const wt of textures) {
                  wt.source.style.addressMode = "repeat";
                }
                this.oceanBackdropFrames = textures;
                if (this.oceanBackdrop && textures[0]) {
                  this.oceanBackdrop.texture = textures[0];
                }
              } else if (asset.ldtkIntGridId === TileType.SwampWater) {
                this.swampWaterVariantFrames = this.buildAnimatedSwampWaterFrames(canvases);
                for (const w of this.waterSprites) {
                  const vFrames =
                    this.swampWaterVariantFrames[w.phase % this.swampWaterVariantFrames.length];
                  if (vFrames && vFrames.length > 0) {
                    w.frames = vFrames;
                    w.sprite.texture = vFrames[0]!;
                  }
                }
              }
              groundUpdated = true;
            }
          } else if (asset.kind === "structure" || asset.kind === "decor") {
            const propKey = asset.ldtkPropKind || asset.id;
            // Register under BOTH `asset.id` and `asset.ldtkPropKind` (plus oak_tree <-> tree_oak alias)
            // so no LDtk prop can EVER fail to find its sprite and become an invisible solid obstacle!
            const propKeys = Array.from(
              new Set(
                [
                  propKey,
                  asset.id,
                  asset.id === "oak_tree" ? "tree_oak" : "",
                  propKey === "tree_oak" ? "oak_tree" : "",
                ].filter(Boolean)
              )
            );
            const tex = Texture.from(img);
            tex.source.scaleMode = "nearest";

            const isFlatDecalKey =
              propKey === "woven_rug" ||
              propKey === "rug_blue_nordic" ||
              propKey === "mud_hollow" ||
              propKey === "subtle_stones" ||
              propKey === "subtle_stones_b" ||
              propKey === "stone_rubble" ||
              propKey === "snow_footprints" ||
              propKey === "snow_footprints_b" ||
              propKey === "snow_footprints_c" ||
              propKey === "fallen_leaves" ||
              propKey === "fallen_leaves_b" ||
              propKey === "clover_fern" ||
              propKey === "leaf_sprigs" ||
              propKey === "dirt_sprouts" ||
              propKey === "dune_grass" ||
              propKey === "lush_fern" ||
              propKey === "swamp_lilypads" ||
              propKey === "meadow_wildflowers_lush" ||
              propKey === "stairs_stone_down" ||
              propKey === "stairs_stone_up" ||
              propKey === "mine_ladder_down";
            const isStandingFloraKey =
              propKey === "rose_bush" ||
              propKey === "sunflower" ||
              propKey === "winter_snowdrop" ||
              propKey === "berry_bush" ||
              propKey === "flowering_bush" ||
              propKey === "frostberry_bush" ||
              propKey === "mountain_shrub" ||
              propKey === "water_reeds" ||
              propKey === "swamp_cattails" ||
              propKey === "wheat_patch";
            const hotAnchorY = propKey.startsWith("ore_")
              ? 0.82
              : isFlatDecalKey
              ? 0.5
              : asset.kind === "decor" && !isStandingFloraKey
              ? 0.78
              : 0.92;

            const nextShadow = this.computePropShadow(
              propKey,
              tex,
              asset.shadowStyle ?? "auto",
              hotAnchorY
            );

            for (const key of propKeys) {
              this.worldAtlas.props.set(key, tex);
              this.propImagesByKind.set(key, img);
              if (key !== propKey && nextShadow !== undefined) {
                this.autoShadowCache.set(key, nextShadow);
              }
              const liveSprites = this.propSpritesByKind.get(key);
              if (liveSprites) {
                for (const spr of liveSprites) {
                  spr.texture = tex;
                }
              }
              const liveShadows = this.propShadowSpritesByKind.get(key);
              if (liveShadows && nextShadow) {
                for (const entry of liveShadows) {
                  entry.sprite.texture = nextShadow.texture;
                  entry.sprite.position.set(
                    entry.baseX + nextShadow.offsetX,
                    entry.baseY + nextShadow.offsetY
                  );
                }
              }
            }

            const nodeLookupKey = propKeys.find((k) => this.worldAtlas.nodesFull.has(k));
            if (nodeLookupKey) {
              this.worldAtlas.nodesFull.set(nodeLookupKey, tex);
              const forgedNodeEm =
                nodeLookupKey === "ore_crystal" ? this.buildForgedEmissiveTexture(img) : null;
              if (forgedNodeEm) {
                this.worldAtlas.nodesEmissive.set(nodeLookupKey, forgedNodeEm);
              }
              for (const rn of this.nodes.values()) {
                const def = this.content.nodesById.get(rn.net.defId);
                if (def?.spriteKey === nodeLookupKey) {
                  const isDepleted = rn.net.charges <= 0;
                  if (!isDepleted) rn.sprite.texture = tex;
                  if (forgedNodeEm && rn.emissiveSprite) {
                    rn.emissiveSprite.texture = forgedNodeEm;
                    rn.emissiveSprite.anchor.set(0.5, 0.82);
                  }
                  if (nextShadow) {
                    rn.shadowFull = nextShadow;
                    if (!isDepleted && rn.shadow) {
                      rn.shadow.texture = nextShadow.texture;
                      rn.shadow.position.set(
                        rn.sprite.x + nextShadow.offsetX,
                        rn.sprite.y + nextShadow.offsetY
                      );
                    }
                  }
                }
              }
            }
            if (
              propKey === "glow_mushroom" ||
              propKey === "cave_crystal_prop" ||
              propKey === "campfire" ||
              propKey === "well_shrine" ||
              propKey === "stone_fountain" ||
              propKey === "forge_anvil" ||
              propKey === "arcane_table" ||
              propKey === "ancient_monolith" ||
              propKey === "obsidian_shrine" ||
              propKey === "church_altar" ||
              propKey === "bakery_oven" ||
              propKey === "hearth_fireplace" ||
              propKey === "bookshelf_desk" ||
              propKey === "cottage_table_mugs" ||
              propKey === "alchemist_shelf" ||
              propKey === "poison_bog_vent" ||
              propKey === "giant_swamp_mushroom" ||
              propKey === "swamp_totem" ||
              propKey === "swamp_glow_shrooms" ||
              propKey === "ice_crystal_spire" ||
              propKey === "frozen_well" ||
              propKey === "town_banner_post" ||
              propKey === "frost_banner_post"
            ) {
              const animMode: "fire" | "lantern" | "shimmer" | "banner" | "bubble" | null =
                propKey === "campfire" ||
                propKey === "forge_anvil" ||
                propKey === "church_altar" ||
                propKey === "bakery_oven" ||
                propKey === "hearth_fireplace"
                  ? "fire"
                  : propKey === "bookshelf_desk" || propKey === "cottage_table_mugs"
                  ? "lantern"
                  : propKey === "poison_bog_vent"
                  ? "bubble"
                  : propKey === "town_banner_post" || propKey === "frost_banner_post"
                  ? "banner"
                  : propKey === "well_shrine" ||
                    propKey === "stone_fountain" ||
                    propKey === "arcane_table" ||
                    propKey === "alchemist_shelf" ||
                    propKey === "ancient_monolith" ||
                    propKey === "obsidian_shrine" ||
                    propKey === "giant_swamp_mushroom" ||
                    propKey === "swamp_totem" ||
                    propKey === "swamp_glow_shrooms" ||
                    propKey === "ice_crystal_spire" ||
                    propKey === "frozen_well"
                  ? "shimmer"
                  : null;
              if (animMode) {
                const anim = this.buildAnimatedLightFrames(img, animMode);
                for (const key of propKeys) {
                  this.propAnimFrames.set(key, anim);
                  if (animMode !== "banner") {
                    this.worldAtlas.propsEmissive.set(key, anim.emissiveFrames[0]!);
                  }
                }
                for (const lp of this.lightProps) {
                  if (lp.def.id.startsWith("prop-light-") && lp.propSprite) {
                    const matched = propKeys.some((k) =>
                      this.propSpritesByKind.get(k)?.includes(lp.propSprite)
                    );
                    if (matched) {
                      lp.propFrames = anim.frames;
                      lp.emissiveFrames = anim.emissiveFrames;
                      lp.fps = anim.fps;
                    }
                  }
                }
                for (const ap of this.animatedStaticProps) {
                  const matched = propKeys.some((k) =>
                    this.propSpritesByKind.get(k)?.includes(ap.sprite)
                  );
                  if (matched) {
                    ap.frames = anim.frames;
                    ap.fps = anim.fps;
                  }
                }
              } else {
                const forgedPropEm = this.buildForgedEmissiveTexture(img);
                for (const key of propKeys) {
                  this.worldAtlas.propsEmissive.set(key, forgedPropEm);
                  const liveEms = this.propEmissiveSpritesByKind.get(key);
                  if (liveEms) {
                    for (const em of liveEms) {
                      em.texture = forgedPropEm;
                      em.anchor.set(0.5, hotAnchorY);
                    }
                  }
                }
              }
            }
            if (propKey === "bank_chest" && asset.spriteUrl) {
              const fullBankUrl = asset.spriteUrl.startsWith("/")
                ? `${base}${asset.spriteUrl}`
                : asset.spriteUrl;
              this.worldAtlas.uiIconUrls.interact_chest = `${fullBankUrl}${
                fullBankUrl.includes("?") ? "&" : "?"
              }v=${ver}`;
              iconsUpdated = true;
            }
            // Also mirror forged snow_pine onto harvestable tree_pine automatically!
            if (propKey === "snow_pine" && this.worldAtlas.nodesFull.has("tree_pine")) {
              this.worldAtlas.nodesFull.set("tree_pine", tex);
              this.propImagesByKind.set("tree_pine", img);
              for (const rn of this.nodes.values()) {
                const def = this.content.nodesById.get(rn.net.defId);
                if (def?.spriteKey === "tree_pine") {
                  const isDepleted = rn.net.charges <= 0;
                  if (!isDepleted) rn.sprite.texture = tex;
                  if (nextShadow) {
                    rn.shadowFull = nextShadow;
                    if (!isDepleted && rn.shadow) {
                      rn.shadow.texture = nextShadow.texture;
                      rn.shadow.position.set(
                        rn.sprite.x + nextShadow.offsetX,
                        rn.sprite.y + nextShadow.offsetY
                      );
                    }
                  }
                }
              }
            }
            // Hot-swap LDtk LightSource props (lantern, torch, brazier, crystal) + pixel-exact emissive!
            const lightMap: Record<string, string> = {
              light_lantern: "lantern",
              light_torch: "torch",
              light_brazier: "brazier",
              cave_crystal_prop: "crystal",
            };
            const lightKey = lightMap[propKey] ?? lightMap[asset.id];
            if (lightKey) {
              this.lightImagesByKind.set(lightKey, img);
              const mode: "fire" | "lantern" | "shimmer" =
                lightKey === "lantern" ? "lantern" : lightKey === "crystal" ? "shimmer" : "fire";
              const anim = this.buildAnimatedLightFrames(img, mode);
              this.worldAtlas.lights.set(lightKey, anim.frames);
              this.worldAtlas.lightsEmissive.set(lightKey, anim.emissiveFrames[0]!);
              this.lightEmissiveFrames.set(lightKey, anim.emissiveFrames);
              for (const lp of this.lightProps) {
                if (!lp.keepSprite && lp.def.kind === lightKey) {
                  lp.propFrames = anim.frames;
                  lp.emissiveFrames = anim.emissiveFrames;
                  lp.fps = anim.fps;
                  lp.propSprite.texture = anim.frames[0]!;
                  lp.emissiveSprite.texture = anim.emissiveFrames[0]!;
                }
              }
            }

            // Hot-swap depleted harvestable tree stumps & mined-out ore bases!
            if (propKey === "tree_stump" || asset.id === "tree_stump") {
              this.worldAtlas.nodesDepleted.set("tree_oak", tex);
              this.worldAtlas.nodesDepleted.set("tree_pine", tex);
              for (const rn of this.nodes.values()) {
                const def = this.content.nodesById.get(rn.net.defId);
                if (def?.spriteKey.startsWith("tree_") && rn.net.charges <= 0) {
                  rn.sprite.texture = tex;
                }
              }
            }
            if (propKey === "depleted_ore" || asset.id === "depleted_ore") {
              this.worldAtlas.nodesDepleted.set("ore_copper", tex);
              this.worldAtlas.nodesDepleted.set("ore_iron", tex);
              this.worldAtlas.nodesDepleted.set("ore_crystal", tex);
              for (const rn of this.nodes.values()) {
                const def = this.content.nodesById.get(rn.net.defId);
                if (def?.spriteKey.startsWith("ore_") && rn.net.charges <= 0) {
                  rn.sprite.texture = tex;
                }
              }
            }
          }
        } catch {
          // Keep crisp procedural fallback if asset fails to load
        }
      })
    );

    this.worldMapBaseCache.clear();
    if (rebuildExisting && groundUpdated && !this.destroyed) {
      this.rebuildBakedGroundLayer();
    }
    if (iconsUpdated && !this.destroyed) {
      this.onIconsUpdated?.({ ...this.worldAtlas.uiIconUrls });
    }
  }

  /**
   * Loads forged 32x32 item & potion icons from `content.items` into BOTH ground loot sprites
   * (`worldAtlas.loots`) AND the React HUD (`uiIconUrls` for Hotbar, Inventory, Bank, Interact!).
   */
  private async loadForgedItemIcons(): Promise<void> {
    if (!this.content.items || this.content.items.length === 0) return;
    const base = resolveServerHttpBase();
    let updatedAny = false;

    await Promise.all(
      this.content.items.map(async (item) => {
        if (!item.spriteUrl) return;
        const fullUrl = item.spriteUrl.startsWith("/") ? `${base}${item.spriteUrl}` : item.spriteUrl;
        const versioned = `${fullUrl}${fullUrl.includes("?") ? "&" : "?"}v=${this.content.contentVersion}`;
        try {
          const img = await new Promise<HTMLImageElement>((resolveImg, rejectImg) => {
            const el = new Image();
            el.crossOrigin = "anonymous";
            el.onload = () => resolveImg(el);
            el.onerror = rejectImg;
            el.src = versioned;
          });
          if (this.destroyed || !this.worldAtlas) return;
          const tex = Texture.from(img);
          tex.source.scaleMode = "nearest";
          this.worldAtlas.loots.set(item.iconKey, tex);
          this.worldAtlas.loots.set(item.id, tex);
          this.worldAtlas.uiIconUrls[item.iconKey] = versioned;
          this.worldAtlas.uiIconUrls[item.id] = versioned;
          updatedAny = true;

          // Update any live ground loot sprites using this item
          const groundScale = 15 / Math.max(12, tex.height);
          for (const rl of this.loots.values()) {
            if (rl.net.itemId === item.id) {
              rl.sprite.texture = tex;
              rl.sprite.scale.set(groundScale);
            }
          }
        } catch {
          // Keep procedural fallback if item sprite fails to load
        }
      })
    );

    if (updatedAny && !this.destroyed) {
      this.onIconsUpdated?.({ ...this.worldAtlas.uiIconUrls });
    }
  }

  private syncLightmapViewport(): void {
    if (this.destroyed || !this.lightmapTex) return;
    const w = Math.max(2, Math.ceil(this.app.screen.width));
    const h = Math.max(2, Math.ceil(this.app.screen.height));
    if (w === this.lastScreenW && h === this.lastScreenH) return;

    this.lastScreenW = w;
    this.lastScreenH = h;
    const lw = Math.max(2, Math.ceil(w / 2));
    const lh = Math.max(2, Math.ceil(h / 2));
    this.lightmapTex.resize(lw, lh, 1);
    this.lightAmbientBg.position.set(-2, -2);
    this.lightAmbientBg.width = lw + 4;
    this.lightAmbientBg.height = lh + 4;
    this.lightmapSprite.position.set(0, 0);
    this.lightmapSprite.width = w;
    this.lightmapSprite.height = h;
    if (this.floorFadeSprite) {
      this.floorFadeSprite.width = w;
      this.floorFadeSprite.height = h;
    }
  }

  private syncViewportSize(): void {
    if (this.destroyed || !this.app.renderer) return;
    const rect = this.hostEl.getBoundingClientRect();
    const w = Math.max(2, Math.round(rect.width || window.innerWidth));
    const h = Math.max(2, Math.round(rect.height || window.innerHeight));
    if (
      Math.abs(w - this.app.screen.width) >= 1 ||
      Math.abs(h - this.app.screen.height) >= 1
    ) {
      this.app.renderer.resize(w, h);
    }
    this.syncLightmapViewport();
  }

  private handleResize = (): void => {
    this.syncViewportSize();
    // iOS Safari / Home Screen PWAs occasionally settle visualViewport one frame after orientationchange
    window.requestAnimationFrame(() => this.syncViewportSize());
  };

  private static readonly GROUND_CHUNK_TILES = 64; // 64×16 = 1024px chunks (100% safe under 4096px GPU limit!)

  private disposeFloorGroundCache(): void {
    for (const entry of this.floorGroundCache.values()) {
      for (const c of entry.groundChunks) c.tex.destroy(true);
      for (const c of entry.shoreChunks) c.tex.destroy(true);
    }
    this.floorGroundCache.clear();
    this.worldMapBaseCache.clear();
  }

  private sliceCanvasToChunks(
    src: HTMLCanvasElement,
    minTileX: number,
    minTileY: number,
    widthTiles: number,
    heightTiles: number,
    skipEmpty: boolean
  ): Array<{ tex: Texture; xPx: number; yPx: number }> {
    const chunkTiles = VarendalEngine.GROUND_CHUNK_TILES;
    const chunks: Array<{ tex: Texture; xPx: number; yPx: number }> = [];
    const srcCtx = skipEmpty ? src.getContext("2d") : null;

    for (let cy = 0; cy < heightTiles; cy += chunkTiles) {
      const chTiles = Math.min(chunkTiles, heightTiles - cy);
      for (let cx = 0; cx < widthTiles; cx += chunkTiles) {
        const cwTiles = Math.min(chunkTiles, widthTiles - cx);
        const sx = cx * TILE_SIZE;
        const sy = cy * TILE_SIZE;
        const sw = cwTiles * TILE_SIZE;
        const sh = chTiles * TILE_SIZE;

        if (skipEmpty && srcCtx) {
          const data = srcCtx.getImageData(sx, sy, sw, sh).data;
          let anyOpaque = false;
          for (let i = 3; i < data.length; i += 16) {
            if (data[i]! > 0) {
              anyOpaque = true;
              break;
            }
          }
          if (!anyOpaque) continue;
        }

        const c = document.createElement("canvas");
        c.width = sw;
        c.height = sh;
        const cctx = c.getContext("2d")!;
        cctx.imageSmoothingEnabled = false;
        cctx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);
        chunks.push({
          tex: canvasToNearestTexture(c),
          xPx: (minTileX + cx) * TILE_SIZE,
          yPx: (minTileY + cy) * TILE_SIZE,
        });
      }
    }
    return chunks;
  }

  private ensureFloorGroundBaked(floor: number): {
    groundCanvas: HTMLCanvasElement;
    shoreCanvas: HTMLCanvasElement | null;
    groundChunks: Array<{ tex: Texture; xPx: number; yPx: number }>;
    shoreChunks: Array<{ tex: Texture; xPx: number; yPx: number }>;
  } | null {
    const cached = this.floorGroundCache.get(floor);
    if (cached) return cached;

    const { world } = this.content;
    const fl = world.getFloor(floor);
    if (!fl) return null;

    // Extract 16x16 RGBA buffers from current worldAtlas tileCanvases
    const tileVariants = new Map<number, TileRgba[]>();
    for (const [tileId, canvases] of this.worldAtlas.tileCanvases.entries()) {
      const list: TileRgba[] = [];
      for (const c of canvases) {
        const ctx = c.getContext("2d");
        if (!ctx) continue;
        const img = ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE);
        list.push({ width: TILE_SIZE, height: TILE_SIZE, data: img.data });
      }
      if (list.length > 0) tileVariants.set(tileId, list);
    }

    const rules = new Map<number, TerrainBlendRule>(
      Object.values(DEFAULT_TERRAIN_BLEND_RULES).map((r) => [r.tileId, r])
    );
    for (const asset of this.content.worldAssets ?? []) {
      if (asset.kind === "ground_tile" && typeof asset.ldtkIntGridId === "number") {
        const def = DEFAULT_TERRAIN_BLEND_RULES[asset.ldtkIntGridId];
        rules.set(asset.ldtkIntGridId, {
          tileId: asset.ldtkIntGridId,
          blendPriority: asset.blendPriority ?? def?.blendPriority ?? 20,
          edgeStyle: asset.edgeStyle ?? def?.edgeStyle ?? "turf",
        });
      }
    }

    const pxW = fl.widthTiles * TILE_SIZE;
    const pxH = fl.heightTiles * TILE_SIZE;

    const groundCanvas = document.createElement("canvas");
    groundCanvas.width = pxW;
    groundCanvas.height = pxH;
    const gctx = groundCanvas.getContext("2d")!;
    gctx.imageSmoothingEnabled = false;
    const groundImg = gctx.createImageData(pxW, pxH);

    const shoreCanvas = document.createElement("canvas");
    shoreCanvas.width = pxW;
    shoreCanvas.height = pxH;
    const sctx = shoreCanvas.getContext("2d")!;
    sctx.imageSmoothingEnabled = false;
    const shoreImg = sctx.createImageData(pxW, pxH);
    let hasWaterShore = false;

    const getTile = (x: number, y: number) => world.getTile(x, y, floor);

    const blitInto = (dst: Uint8ClampedArray, src: Uint8ClampedArray, ox: number, oy: number) => {
      for (let py = 0; py < TILE_SIZE; py++) {
        const rowDst = ((oy + py) * pxW + ox) * 4;
        const rowSrc = py * TILE_SIZE * 4;
        dst.set(src.subarray(rowSrc, rowSrc + TILE_SIZE * 4), rowDst);
      }
    };

    for (let gy = 0; gy < fl.heightTiles; gy++) {
      for (let gx = 0; gx < fl.widthTiles; gx++) {
        const tx = fl.minTileX + gx;
        const ty = fl.minTileY + gy;
        const tileId = world.getTile(tx, ty, floor);
        if (tileId === TileType.Void) continue;

        const ox = gx * TILE_SIZE;
        const oy = gy * TILE_SIZE;

        if (tileId === TileType.Water || tileId === TileType.SwampWater) {
          // Leave Water & SwampWater transparent in groundCanvas so the 1-draw-call animated
          // oceanBackdrop and bubbling SwampWater tiles shine cleanly beneath shoreCanvas!
          const shore = renderAutoBorderedTile({
            tx,
            ty,
            getTile,
            tileVariants,
            rules,
            overlayOnly: true,
          });
          for (let i = 3; i < shore.data.length; i += 4) {
            if (shore.data[i]! > 0) {
              blitInto(shoreImg.data, shore.data, ox, oy);
              hasWaterShore = true;
              break;
            }
          }
          continue;
        }

        const blended = renderAutoBorderedTile({
          tx,
          ty,
          getTile,
          tileVariants,
          rules,
        });
        blitInto(groundImg.data, blended.data, ox, oy);
      }
    }

    gctx.putImageData(groundImg, 0, 0);
    if (hasWaterShore) sctx.putImageData(shoreImg, 0, 0);

    const groundChunks = this.sliceCanvasToChunks(
      groundCanvas,
      fl.minTileX,
      fl.minTileY,
      fl.widthTiles,
      fl.heightTiles,
      false
    );
    const shoreChunks = hasWaterShore
      ? this.sliceCanvasToChunks(
          shoreCanvas,
          fl.minTileX,
          fl.minTileY,
          fl.widthTiles,
          fl.heightTiles,
          true
        )
      : [];

    const built = {
      groundCanvas,
      shoreCanvas: hasWaterShore ? shoreCanvas : null,
      groundChunks,
      shoreChunks,
    };
    this.floorGroundCache.set(floor, built);
    return built;
  }

  private rebuildBakedGroundLayer(invalidateCache = true): void {
    if (invalidateCache) {
      this.disposeFloorGroundCache();
    }
    for (const s of this.bakedGroundSprites) {
      this.groundLayer.removeChild(s);
      s.destroy();
    }
    this.bakedGroundSprites = [];
    for (const s of this.waterShoreSprites) {
      this.groundLayer.removeChild(s);
      s.destroy();
    }
    this.waterShoreSprites = [];

    const baked = this.ensureFloorGroundBaked(this.currentFloor);
    if (!baked) return;

    let insertIdx = this.oceanBackdrop ? 1 : 0;
    for (const chunk of baked.groundChunks) {
      const spr = new Sprite(chunk.tex);
      spr.position.set(chunk.xPx, chunk.yPx);
      this.groundLayer.addChildAt(spr, insertIdx++);
      this.bakedGroundSprites.push(spr);
    }

    for (const chunk of baked.shoreChunks) {
      const spr = new Sprite(chunk.tex);
      spr.position.set(chunk.xPx, chunk.yPx);
      this.groundLayer.addChild(spr);
      this.waterShoreSprites.push(spr);
    }
  }

  /**
   * Computes & caches a silhouette-matched top-down pixelated ground shadow for any prop/tree/node.
   */
  private computePropShadow(
    key: string,
    tex: Texture,
    overrideStyle?: "auto" | "canopy" | "palm" | "flush" | "compact" | "building" | "flat" | "subtle" | "none",
    anchorY = 0.92
  ): AutoGroundShadow | null {
    // Dedicated 3D zenith shape overrides for star-frond palm trees and flush-grounded octagonal stonework!
    let style =
      key === "palm_tree"
        ? "palm"
        : key === "well_shrine" ||
          key === "stone_fountain" ||
          key === "frozen_well" ||
          key === "poison_bog_vent"
        ? "flush"
        : overrideStyle;
    if (!style) {
      const asset = this.content.worldAssets?.find(
        (a) => a.ldtkPropKind === key || a.id === key
      );
      if (asset?.shadowStyle) {
        style = asset.shadowStyle;
      } else if (
        key === "wildflower" ||
        key === "grass_tuft" ||
        key === "glow_mushroom" ||
        key === "mud_hollow" ||
        key === "sea_rock" ||
        key === "harbor_rowboat" ||
        key === "ship_bow" ||
        key === "ship_mid_mast" ||
        key === "ship_stern_cabin" ||
        key === "stone_gate_arch" ||
        key === "stairs_stone_down" ||
        key === "stairs_stone_up" ||
        key === "mine_ladder_down" ||
        key === "subtle_stones" ||
        key === "subtle_stones_b" ||
        key === "stone_rubble" ||
        key === "snow_footprints" ||
        key === "snow_footprints_b" ||
        key === "snow_footprints_c" ||
        key === "fallen_leaves" ||
        key === "fallen_leaves_b" ||
        key === "clover_fern" ||
        key === "leaf_sprigs" ||
        key === "dirt_sprouts" ||
        key === "dune_grass" ||
        key === "lush_fern" ||
        key === "swamp_lilypads" ||
        key === "meadow_wildflowers_lush" ||
        key === "swamp_glow_shrooms" ||
        key === "woven_rug" ||
        key === "rug_blue_nordic"
      ) {
        style = "none";
      } else if (
        key === "mushroom" ||
        key === "tan_mushroom" ||
        key === "frost_mushroom" ||
        key === "pebble_cluster" ||
        key === "snow_boulder" ||
        key === "slate_boulder" ||
        key === "water_reeds" ||
        key === "swamp_cattails" ||
        key === "wheat_patch" ||
        key === "driftwood_log"
      ) {
        style = "subtle";
      } else if (
        key === "pine_tree" ||
        key === "tall_pine" ||
        key === "snow_pine" ||
        key === "snow_pine_grand" ||
        key === "snow_pine_sapling" ||
        key === "apple_tree" ||
        key === "lemon_tree" ||
        key === "oak_tree" ||
        key === "oak_sapling" ||
        key === "tree_oak" ||
        key === "tree_pine" ||
        key === "birch_tree" ||
        key === "autumn_tree" ||
        key === "willow_tree" ||
        key === "swamp_willow" ||
        key === "swamp_cypress" ||
        key === "palm_tree" ||
        key === "dead_tree" ||
        key === "dead_sapling" ||
        key === "alpine_pine" ||
        key === "flowering_bush" ||
        key === "berry_bush" ||
        key === "frostberry_bush" ||
        key === "mountain_shrub"
      ) {
        style = "canopy";
      } else if (
        key === "merchant_wagon" ||
        key === "market_stall" ||
        key === "blacksmith_cottage" ||
        key === "abandoned_shed" ||
        key === "frozen_shipwreck" ||
        key === "tavern_bar" ||
        key === "wooden_cart" ||
        key === "windmill_tower"
      ) {
        style = "building";
      } else if (
        key === "well_shrine" ||
        key === "stone_fountain" ||
        key === "frozen_well" ||
        key === "poison_bog_vent" ||
        key === "forge_anvil" ||
        key === "craft_workbench" ||
        key === "arcane_table" ||
        key === "church_altar" ||
        key === "wooden_pew" ||
        key === "weapon_rack" ||
        key === "watchtower_turret" ||
        key === "harbor_crane" ||
        key === "ancient_monolith" ||
        key === "obsidian_shrine" ||
        key === "desert_obelisk" ||
        key === "giant_swamp_mushroom" ||
        key === "swamp_totem" ||
        key === "flower_garden_bed" ||
        key === "herb_garden_box" ||
        key === "scarecrow" ||
        key === "bakery_oven" ||
        key === "bookshelf_desk" ||
        key === "cozy_bed" ||
        key === "ice_crystal_spire" ||
        key === "fur_rack" ||
        key === "desert_cactus" ||
        key === "wasteland_bones" ||
        key === "log_pile" ||
        key === "hay_bale" ||
        key === "ruined_pillar" ||
        key === "crag_spire" ||
        key === "rock_cairn" ||
        key === "town_bench" ||
        key === "flower_planter" ||
        key === "woodworking_bench" ||
        key === "tool_rack" ||
        key === "dining_table_feast" ||
        key === "alchemist_shelf" ||
        key === "hearth_fireplace" ||
        key === "wooden_wardrobe" ||
        key === "ale_keg_stand" ||
        key === "cottage_table_mugs" ||
        key === "sack_grain_pile" ||
        key === "armor_stand"
      ) {
        style = "compact";
      } else if (
        key === "wood_fence_h" ||
        key === "signpost" ||
        key === "notice_board" ||
        key === "winter_notice_board" ||
        key === "town_banner_post" ||
        key === "frost_banner_post"
      ) {
        style = "flat";
      } else {
        style = "auto";
      }
    }
    const prev = this.autoShadowCache.get(key);
    if (prev?.texture) prev.texture.destroy(true);
    const built = buildAutoGroundShadow(tex, style, anchorY);
    this.autoShadowCache.set(key, built);
    return built;
  }

  private clearStaticWorld(): void {
    for (const s of this.bakedGroundSprites) {
      this.groundLayer.removeChild(s);
      s.destroy();
    }
    this.bakedGroundSprites = [];
    for (const s of this.waterShoreSprites) {
      this.groundLayer.removeChild(s);
      s.destroy();
    }
    this.waterShoreSprites = [];

    if (this.oceanBackdrop) {
      this.groundLayer.removeChild(this.oceanBackdrop);
      this.oceanBackdrop.destroy();
      this.oceanBackdrop = null;
    }

    for (const obj of this.staticGroundObjects) {
      this.groundLayer.removeChild(obj);
      obj.destroy();
    }
    this.staticGroundObjects = [];
    this.waterSprites = [];

    for (const obj of this.staticShadowObjects) {
      this.shadowLayer.removeChild(obj);
      obj.destroy();
    }
    this.staticShadowObjects = [];

    for (const obj of this.staticBelowObjects) {
      this.propsBelowLayer.removeChild(obj);
      obj.destroy();
    }
    this.staticBelowObjects = [];
    this.bankRings = [];
    this.portalRings = [];

    for (const obj of this.staticEntityObjects) {
      this.entityLayer.removeChild(obj);
      obj.destroy();
    }
    this.staticEntityObjects = [];

    for (const obj of this.staticOverheadObjects) {
      this.propsOverheadLayer.removeChild(obj);
      obj.destroy();
    }
    this.staticOverheadObjects = [];

    for (const obj of this.staticEmissiveObjects) {
      this.emissiveCamera.removeChild(obj);
      obj.destroy();
    }
    this.staticEmissiveObjects = [];

    for (const obj of this.staticLightObjects) {
      this.lightCamera.removeChild(obj);
      obj.destroy();
    }
    this.staticLightObjects = [];

    for (const sign of this.signLabels) {
      this.uiWorldCamera.removeChild(sign.text);
      sign.text.destroy();
    }
    this.signLabels = [];

    this.lightProps = [];
    this.animatedStaticProps = [];
    this.bobbingProps = [];
    this.smokeSources = [];
    for (const ap of this.ambientPool) {
      ap.active = false;
      ap.sprite.visible = false;
    }
    this.propSpritesByKind.clear();
    this.propEmissiveSpritesByKind.clear();
    this.propShadowSpritesByKind.clear();
  }

  private switchFloor(nextFloor: number): void {
    if (nextFloor === this.currentFloor) return;
    this.currentFloor = nextFloor;
    this.currentZoneId = "";
    this.lastExploredChunkKey = "";
    // Clear floor-local transient VFX (splats/sparks) so underground blood never carries onto surface
    for (const sp of this.splatPool) {
      sp.active = false;
      sp.sprite.visible = false;
    }
    for (const pk of this.sparkPool) {
      pk.active = false;
      pk.gfx.visible = false;
    }
    this.buildStaticWorldFromLdtk(nextFloor);
    // Smooth dark crossfade curtain (220ms fade-out) for crisp Tibia-meets-CoA atmosphere!
    this.floorFadeAlpha = 0.88;
    if (this.floorFadeSprite) {
      this.floorFadeSprite.alpha = this.floorFadeAlpha;
      this.floorFadeSprite.visible = true;
    }
  }

  private buildStaticWorldFromLdtk(floor = this.currentFloor): void {
    this.clearStaticWorld();
    const { world } = this.content;
    const fl = world.getFloor(floor) ?? world.getFloor(0)!;
    this.currentFloor = fl.floor;

    // 0. Infinite shimmering ocean horizon backdrop on surface (floor = 0); hidden underground & on summits!
    const oceanTexes = this.worldAtlas.tiles.get(TileType.Water);
    if (fl.floor === 0 && oceanTexes && oceanTexes.length > 0) {
      for (const wt of oceanTexes) {
        wt.source.style.addressMode = "repeat";
      }
      this.oceanBackdropFrames = oceanTexes;
      const padTiles = 28;
      this.oceanBackdrop = new TilingSprite({
        texture: oceanTexes[0]!,
        width: (fl.widthTiles + padTiles * 2) * TILE_SIZE,
        height: (fl.heightTiles + padTiles * 2) * TILE_SIZE,
      });
      this.oceanBackdrop.position.set(
        (fl.minTileX - padTiles) * TILE_SIZE,
        (fl.minTileY - padTiles) * TILE_SIZE
      );
      this.groundLayer.addChild(this.oceanBackdrop);
    }

    // 1. Add animated bubbling SwampWater tiles for THIS floor (regular Water renders via 1-draw-call oceanBackdrop!)
    const fallbackSwampTexes = this.worldAtlas.tiles.get(TileType.SwampWater);
    if (this.swampWaterVariantFrames.length === 0) {
      const swCanvases = this.worldAtlas.tileCanvases.get(TileType.SwampWater);
      if (swCanvases && swCanvases.length > 0) {
        this.swampWaterVariantFrames = this.buildAnimatedSwampWaterFrames(swCanvases);
      }
    }
    for (let gy = 0; gy < fl.heightTiles; gy++) {
      for (let gx = 0; gx < fl.widthTiles; gx++) {
        const tx = fl.minTileX + gx;
        const ty = fl.minTileY + gy;
        const tVal = world.getTile(tx, ty, fl.floor);
        if (tVal === TileType.SwampWater) {
          const vCount = Math.max(1, this.swampWaterVariantFrames.length);
          const vHash =
            vCount === 9
              ? (((ty % 3) + 3) % 3) * 3 + (((tx % 3) + 3) % 3)
              : Math.abs((tx * 73856093) ^ (ty * 19349663)) % vCount;
          const frames = this.swampWaterVariantFrames[vHash] ?? fallbackSwampTexes;
          if (frames && frames.length > 0) {
            const phase = Math.abs((tx * 17 + ty * 31) % frames.length);
            const spr = new Sprite(frames[phase]!);
            spr.position.set(tx * TILE_SIZE, ty * TILE_SIZE);
            this.groundLayer.addChild(spr);
            this.staticGroundObjects.push(spr);
            this.waterSprites.push({ sprite: spr, frames, phase });
          }
        } else if (tVal === TileType.Water && fl.floor !== 0) {
          const waterTexes = this.worldAtlas.tiles.get(TileType.Water);
          if (waterTexes && waterTexes.length > 0) {
            const hash = Math.abs((tx * 73856093) ^ (ty * 19349663)) % waterTexes.length;
            const spr = new Sprite(waterTexes[hash]!);
            spr.position.set(tx * TILE_SIZE, ty * TILE_SIZE);
            this.groundLayer.addChild(spr);
            this.staticGroundObjects.push(spr);
            this.waterSprites.push({ sprite: spr, frames: waterTexes, phase: hash });
          }
        }
      }
    }

    // Attach 64×64-tile chunked ground & shore sprites (cached per floor — instant switching!)
    this.rebuildBakedGroundLayer(false);

    // 2. Dynamically render Overhead Cave Archway stone lintel over every CaveArchway entrance row!
    for (let gy = 0; gy < fl.heightTiles; gy++) {
      let runStart = -1;
      for (let gx = 0; gx <= fl.widthTiles; gx++) {
        const tx = fl.minTileX + gx;
        const ty = fl.minTileY + gy;
        const isArch =
          gx < fl.widthTiles && world.getTile(tx, ty, fl.floor) === TileType.CaveArchway;
        const isTopOfArch =
          isArch && world.getTile(tx, ty - 1, fl.floor) !== TileType.CaveArchway;
        if (isTopOfArch && runStart === -1) {
          runStart = tx;
        } else if (!isTopOfArch && runStart !== -1) {
          const centerTx = (runStart + tx) / 2;
          const archSprite = new Sprite(this.worldAtlas.caveArchOverhead);
          archSprite.anchor.set(0.5, 0);
          archSprite.position.set(centerTx * TILE_SIZE, ty * TILE_SIZE - 6);
          this.propsOverheadLayer.addChild(archSprite);
          this.staticOverheadObjects.push(archSprite);
          runStart = -1;
        }
      }
    }

    // 3. Render THIS floor's LDtk Props (trees, buildings, ships, city gates, stairs, decals)
    for (const prop of fl.props) {
      const tex = this.worldAtlas.props.get(prop.kind);
      if (!tex) continue;
      const pxPos = prop.x * TILE_SIZE;
      const pyPos = prop.y * TILE_SIZE;

      // Special AAA City Gate Archway: lower flanking columns Y-sort cleanly while the upper stone arch bridge
      // renders on propsOverheadLayer so heroes walk RIGHT UNDERNEATH the fortified city gates!
      if (prop.kind === "stone_gate_arch") {
        const archSpr = new Sprite(tex);
        archSpr.anchor.set(0.5, 0.92);
        archSpr.position.set(pxPos, pyPos + 5);
        this.propsOverheadLayer.addChild(archSpr);
        this.staticOverheadObjects.push(archSpr);
        const list = this.propSpritesByKind.get(prop.kind) ?? [];
        list.push(archSpr);
        this.propSpritesByKind.set(prop.kind, list);
        continue;
      }

      const spr = new Sprite(tex);
      const isFlatDecal =
        prop.kind === "woven_rug" ||
        prop.kind === "rug_blue_nordic" ||
        prop.kind === "mud_hollow" ||
        prop.kind === "subtle_stones" ||
        prop.kind === "subtle_stones_b" ||
        prop.kind === "stone_rubble" ||
        prop.kind === "snow_footprints" ||
        prop.kind === "snow_footprints_b" ||
        prop.kind === "snow_footprints_c" ||
        prop.kind === "fallen_leaves" ||
        prop.kind === "fallen_leaves_b" ||
        prop.kind === "clover_fern" ||
        prop.kind === "leaf_sprigs" ||
        prop.kind === "dirt_sprouts" ||
        prop.kind === "dune_grass" ||
        prop.kind === "lush_fern" ||
        prop.kind === "swamp_lilypads" ||
        prop.kind === "meadow_wildflowers_lush" ||
        prop.kind === "stairs_stone_down" ||
        prop.kind === "stairs_stone_up" ||
        prop.kind === "mine_ladder_down";
      const isStairOrLadder =
        prop.kind === "stairs_stone_down" ||
        prop.kind === "stairs_stone_up" ||
        prop.kind === "mine_ladder_down";
      const isTallStandingFlora =
        prop.kind === "rose_bush" ||
        prop.kind === "sunflower" ||
        prop.kind === "winter_snowdrop" ||
        prop.kind === "berry_bush" ||
        prop.kind === "flowering_bush" ||
        prop.kind === "frostberry_bush" ||
        prop.kind === "mountain_shrub" ||
        prop.kind === "water_reeds" ||
        prop.kind === "swamp_cattails" ||
        prop.kind === "wheat_patch";
      const renderYSorted = !isFlatDecal && (Boolean(prop.blocksMovement) || isTallStandingFlora);

      if (renderYSorted) {
        spr.anchor.set(0.5, 0.92);
        spr.position.set(pxPos, pyPos + 5);
        spr.zIndex = Math.round(pyPos + 5);
        this.entityLayer.addChild(spr);
        this.staticEntityObjects.push(spr);
      } else if (isFlatDecal) {
        spr.anchor.set(0.5, 0.5);
        spr.position.set(pxPos, pyPos);
        if (
          prop.kind !== "mud_hollow" &&
          prop.kind !== "swamp_lilypads" &&
          prop.kind !== "woven_rug" &&
          prop.kind !== "rug_blue_nordic" &&
          !isStairOrLadder
        ) {
          const vHash = Math.abs((Math.floor(prop.x) * 374761393) ^ (Math.floor(prop.y) * 668265263));
          const flipX = (vHash & 1) === 1 ? -1 : 1;
          const preserveHorizontal =
            prop.kind === "subtle_stones" ||
            prop.kind === "subtle_stones_b" ||
            prop.kind === "stone_rubble" ||
            prop.kind === "dune_grass" ||
            prop.kind === "lush_fern" ||
            prop.kind === "dirt_sprouts" ||
            prop.kind === "meadow_wildflowers_lush";
          const flipY = !preserveHorizontal && (vHash & 2) === 2 ? -1 : 1;
          const rotSteps = preserveHorizontal ? 0 : (vHash >> 2) & 3;
          spr.scale.set(flipX, flipY);
          spr.rotation = rotSteps * (Math.PI / 2);
        }
        this.propsBelowLayer.addChild(spr);
        this.staticBelowObjects.push(spr);
      } else {
        spr.anchor.set(0.5, 0.78);
        spr.position.set(pxPos, pyPos + 2);
        const mHash = Math.abs((Math.floor(prop.x) * 73856093) ^ (Math.floor(prop.y) * 19349663));
        if ((mHash & 1) === 1) spr.scale.x = -1;
        this.propsBelowLayer.addChild(spr);
        this.staticBelowObjects.push(spr);
      }

      const propAnchorY = renderYSorted ? 0.92 : isFlatDecal ? 0.5 : 0.78;
      const baseY = renderYSorted ? pyPos + 5 : isFlatDecal ? pyPos : pyPos + 2;
      let shadowMeta = this.autoShadowCache.get(prop.kind);
      if (shadowMeta === undefined) {
        shadowMeta = this.computePropShadow(prop.kind, tex, undefined, propAnchorY);
      }
      if (shadowMeta) {
        const sh = new Sprite(shadowMeta.texture);
        sh.anchor.set(0, 0);
        sh.position.set(pxPos + shadowMeta.offsetX, baseY + shadowMeta.offsetY);
        this.shadowLayer.addChild(sh);
        this.staticShadowObjects.push(sh);
        const shList = this.propShadowSpritesByKind.get(prop.kind) ?? [];
        shList.push({ sprite: sh, baseX: pxPos, baseY });
        this.propShadowSpritesByKind.set(prop.kind, shList);
      }

      const list = this.propSpritesByKind.get(prop.kind) ?? [];
      list.push(spr);
      this.propSpritesByKind.set(prop.kind, list);

      let createdEmSprite: Sprite | null = null;
      const emTex = this.worldAtlas.propsEmissive.get(prop.kind);
      if (emTex) {
        const em = new Sprite(emTex);
        em.anchor.set(0.5, propAnchorY);
        em.position.set(pxPos, baseY);
        em.blendMode = "add";
        this.emissiveCamera.addChild(em);
        this.staticEmissiveObjects.push(em);
        const emList = this.propEmissiveSpritesByKind.get(prop.kind) ?? [];
        emList.push(em);
        this.propEmissiveSpritesByKind.set(prop.kind, emList);
        createdEmSprite = em;
      }

      // Wind-rippling heraldic banners & gentle floating water bobbers (lily pads & rowboats!)
      if (prop.kind === "town_banner_post" || prop.kind === "frost_banner_post") {
        const animInfo = this.propAnimFrames.get(prop.kind);
        if (animInfo && animInfo.frames.length > 1) {
          this.animatedStaticProps.push({
            sprite: spr,
            frames: animInfo.frames,
            fps: animInfo.fps,
            phase: pxPos * 0.04 + pyPos * 0.03,
            xPx: pxPos,
            yPx: pyPos,
          });
        }
      }
      if (
        prop.kind === "swamp_lilypads" ||
        (prop.kind === "harbor_rowboat" &&
          world.getTile(Math.floor(prop.x), Math.floor(prop.y), fl.floor) === TileType.Water)
      ) {
        this.bobbingProps.push({
          sprite: spr,
          baseY: spr.y,
          ampPx: prop.kind === "harbor_rowboat" ? 0.9 : 0.65,
          speed: prop.kind === "harbor_rowboat" ? 1.8 : 1.45,
          phase: pxPos * 0.05 + pyPos * 0.04,
          xPx: pxPos,
        });
      }
      if (
        prop.kind === "campfire" ||
        prop.kind === "bakery_oven" ||
        prop.kind === "forge_anvil" ||
        prop.kind === "hearth_fireplace"
      ) {
        this.smokeSources.push({
          xPx: pxPos,
          yPx:
            prop.kind === "bakery_oven"
              ? pyPos - 26
              : prop.kind === "hearth_fireplace"
              ? pyPos - 24
              : prop.kind === "forge_anvil"
              ? pyPos - 18
              : pyPos - 10,
        });
      }

      if (
        prop.kind === "campfire" ||
        prop.kind === "well_shrine" ||
        prop.kind === "stone_fountain" ||
        prop.kind === "frozen_well" ||
        prop.kind === "forge_anvil" ||
        prop.kind === "bakery_oven" ||
        prop.kind === "hearth_fireplace" ||
        prop.kind === "bookshelf_desk" ||
        prop.kind === "cottage_table_mugs" ||
        prop.kind === "alchemist_shelf" ||
        prop.kind === "arcane_table" ||
        prop.kind === "ancient_monolith" ||
        prop.kind === "obsidian_shrine" ||
        prop.kind === "church_altar" ||
        prop.kind === "poison_bog_vent" ||
        prop.kind === "giant_swamp_mushroom" ||
        prop.kind === "swamp_totem" ||
        prop.kind === "swamp_glow_shrooms" ||
        prop.kind === "ice_crystal_spire"
      ) {
        const animInfo = this.propAnimFrames.get(prop.kind);
        const lightSprite = new Sprite(this.worldAtlas.radialLight);
        lightSprite.anchor.set(0.5, 0.5);
        lightSprite.position.set(pxPos, pyPos - 4);
        const lightHex =
          prop.kind === "campfire" ||
          prop.kind === "forge_anvil" ||
          prop.kind === "church_altar" ||
          prop.kind === "bakery_oven" ||
          prop.kind === "hearth_fireplace" ||
          prop.kind === "bookshelf_desk" ||
          prop.kind === "cottage_table_mugs"
            ? "#ff922b"
            : prop.kind === "obsidian_shrine"
            ? "#ff5722"
            : prop.kind === "arcane_table"
            ? "#a855f7"
            : prop.kind === "poison_bog_vent" ||
              prop.kind === "giant_swamp_mushroom" ||
              prop.kind === "swamp_totem" ||
              prop.kind === "swamp_glow_shrooms"
            ? "#7ef542"
            : prop.kind === "ancient_monolith" ||
              prop.kind === "ice_crystal_spire" ||
              prop.kind === "frozen_well"
            ? "#38bdf8"
            : "#38d9a9";
        lightSprite.tint = parseInt(lightHex.slice(1), 16);
        lightSprite.blendMode = "add";
        this.lightCamera.addChild(lightSprite);
        this.staticLightObjects.push(lightSprite);
        this.lightProps.push({
          def: {
            id: `prop-light-${prop.id}`,
            floor: fl.floor,
            x: prop.x,
            y: prop.y,
            color: lightHex,
            radiusTiles:
              prop.kind === "campfire" || prop.kind === "bakery_oven" || prop.kind === "hearth_fireplace"
                ? 6.2
                : prop.kind === "poison_bog_vent" ||
                  prop.kind === "ancient_monolith" ||
                  prop.kind === "obsidian_shrine" ||
                  prop.kind === "ice_crystal_spire"
                ? 5.8
                : prop.kind === "swamp_glow_shrooms" ||
                  prop.kind === "bookshelf_desk" ||
                  prop.kind === "cottage_table_mugs" ||
                  prop.kind === "alchemist_shelf"
                ? 3.2
                : 4.8,
            intensity:
              prop.kind === "campfire" || prop.kind === "bakery_oven" || prop.kind === "hearth_fireplace"
                ? 0.9
                : prop.kind === "swamp_glow_shrooms" ||
                  prop.kind === "bookshelf_desk" ||
                  prop.kind === "cottage_table_mugs" ||
                  prop.kind === "alchemist_shelf"
                ? 0.52
                : 0.76,
            flickerSpeed:
              prop.kind === "campfire" ||
              prop.kind === "forge_anvil" ||
              prop.kind === "church_altar" ||
              prop.kind === "bakery_oven" ||
              prop.kind === "hearth_fireplace"
                ? 7.6
                : prop.kind === "poison_bog_vent"
                ? 4.4
                : 3.0,
            kind: "brazier",
          },
          propSprite: spr,
          emissiveSprite: createdEmSprite ?? new Sprite(Texture.EMPTY),
          lightSprite,
          phase: pxPos * 0.03 + pyPos * 0.02,
          keepSprite: true,
          propFrames: animInfo?.frames,
          emissiveFrames: animInfo?.emissiveFrames,
          fps: animInfo?.fps ?? 8,
        });
      }

      if (prop.kind === "bank_chest") {
        const ring = new Graphics();
        ring.position.set(pxPos, pyPos + 4);
        this.propsBelowLayer.addChild(ring);
        this.staticBelowObjects.push(ring);
        this.bankRings.push({ ring, x: prop.x, y: prop.y });
      }

      if (prop.label) {
        const signText = new Text({
          text: prop.label,
          resolution: this.app.renderer.resolution,
          style: {
            fontFamily: "ui-monospace, Menlo, Consolas, monospace",
            fontSize: 13,
            fontWeight: "bold",
            fill: "#fff0b3",
            stroke: { color: "#141118", width: 3.5, join: "round" },
          },
        });
        signText.anchor.set(0.5, 1);
        signText.alpha = 0;
        signText.visible = false;
        this.uiWorldCamera.addChild(signText);
        this.signLabels.push({ text: signText, x: pxPos, y: pyPos, alpha: 0 });
      }
    }

    // 3b. Portal highlight rings & floating proximity captions for stairs/ladders on THIS floor
    for (const portal of fl.portals) {
      const pxPos = portal.x * TILE_SIZE;
      const pyPos = portal.y * TILE_SIZE;
      const ring = new Graphics();
      ring.position.set(pxPos, pyPos);
      this.propsBelowLayer.addChild(ring);
      this.staticBelowObjects.push(ring);
      this.portalRings.push({ ring, x: portal.x, y: portal.y, kind: portal.kind });

      const arrow = portal.targetFloor < portal.floor ? "▼" : "▲";
      const pText = new Text({
        text: `${arrow} ${portal.label}`,
        resolution: this.app.renderer.resolution,
        style: {
          fontFamily: "ui-monospace, Menlo, Consolas, monospace",
          fontSize: 13,
          fontWeight: "bold",
          fill: portal.targetFloor < portal.floor ? "#93c5fd" : "#fde68a",
          stroke: { color: "#141118", width: 3.5, join: "round" },
        },
      });
      pText.anchor.set(0.5, 1);
      pText.alpha = 0;
      pText.visible = false;
      this.uiWorldCamera.addChild(pText);
      this.signLabels.push({ text: pText, x: pxPos, y: pyPos, alpha: 0 });
    }

    // 4. Render THIS floor's LDtk LightSources (torches, braziers, lanterns, crystals!)
    let lightIdx = 0;
    for (const light of fl.lights) {
      const pxPos = light.x * TILE_SIZE;
      const pyPos = light.y * TILE_SIZE;
      const frames = this.worldAtlas.lights.get(light.kind) ?? this.worldAtlas.lights.get("torch")!;
      const propSprite = new Sprite(frames[0]!);
      propSprite.anchor.set(0.5, 0.85);
      propSprite.position.set(pxPos, pyPos + 3);
      propSprite.zIndex = Math.round(pyPos + 3);
      this.entityLayer.addChild(propSprite);
      this.staticEntityObjects.push(propSprite);

      const lightShadowKey = `light:${light.kind}`;
      let lShadowMeta = this.autoShadowCache.get(lightShadowKey);
      if (lShadowMeta === undefined) {
        lShadowMeta = this.computePropShadow(lightShadowKey, frames[0]!, "compact", 0.85);
      }
      if (lShadowMeta) {
        const lShadow = new Sprite(lShadowMeta.texture);
        lShadow.anchor.set(0, 0);
        lShadow.position.set(pxPos + lShadowMeta.offsetX, pyPos + 3 + lShadowMeta.offsetY);
        this.shadowLayer.addChild(lShadow);
        this.staticShadowObjects.push(lShadow);
      }

      const emTex =
        this.worldAtlas.lightsEmissive.get(light.kind) ??
        this.worldAtlas.lightsEmissive.get("torch")!;
      const emissiveSprite = new Sprite(emTex);
      emissiveSprite.anchor.set(0.5, 0.85);
      emissiveSprite.position.set(pxPos, pyPos + 3);
      emissiveSprite.blendMode = "add";
      this.emissiveCamera.addChild(emissiveSprite);
      this.staticEmissiveObjects.push(emissiveSprite);

      const lightSprite = new Sprite(this.worldAtlas.radialLight);
      lightSprite.anchor.set(0.5, 0.5);
      lightSprite.position.set(pxPos, pyPos - 4);
      lightSprite.tint = parseInt(light.color.replace("#", ""), 16);
      lightSprite.blendMode = "add";
      this.lightCamera.addChild(lightSprite);
      this.staticLightObjects.push(lightSprite);

      this.lightProps.push({
        def: light,
        propSprite,
        emissiveSprite,
        lightSprite,
        phase: lightIdx++ * 1.73,
        propFrames: frames,
        emissiveFrames: this.lightEmissiveFrames.get(light.kind),
        fps: light.kind === "lantern" ? 5.5 : light.kind === "crystal" ? 4.5 : 8.5,
      });
    }
  }

  private initObjectPools(): void {
    // Pool 40 floating damage/XP texts (native 1:1 Retina screen-space crispness!)
    for (let i = 0; i < 40; i++) {
      const text = new Text({
        text: "",
        resolution: this.app.renderer.resolution,
        style: {
          fontFamily: "ui-monospace, Menlo, Consolas, monospace",
          fontSize: 16,
          fontWeight: "bold",
          fill: "#ffe055",
          stroke: { color: "#141118", width: 3.5, join: "round" },
        },
      });
      text.anchor.set(0.5, 0.5);
      text.visible = false;
      this.uiWorldCamera.addChild(text);
      this.floatTextPool.push({ text, active: false, x: 0, y: 0, vy: 0, life: 0, maxLife: 0.9 });
    }

    // Pool 16 melee AoE slash VFX
    for (let i = 0; i < 16; i++) {
      const sprite = new Sprite(this.worldAtlas.slashArc);
      sprite.anchor.set(0.5, 0.5);
      sprite.blendMode = "add";
      sprite.visible = false;
      this.emissiveCamera.addChild(sprite);
      this.slashPool.push({ sprite, active: false, life: 0, maxLife: 0.22 });
    }

    // Pool 48 mining & combat sparks
    for (let i = 0; i < 48; i++) {
      const gfx = new Sprite(Texture.WHITE);
      gfx.width = 2;
      gfx.height = 2;
      gfx.blendMode = "add";
      gfx.visible = false;
      this.emissiveCamera.addChild(gfx);
      this.sparkPool.push({ gfx, active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 0.4 });
    }

    // Pool 48 ground death splatters (blood, slime, ichor, rubble) — strictly below entities & loot
    const defaultSplatTex = this.worldAtlas.splats.get("blood")?.[0] ?? Texture.WHITE;
    for (let i = 0; i < 48; i++) {
      const sprite = new Sprite(defaultSplatTex);
      sprite.anchor.set(0.5, 0.5);
      sprite.visible = false;
      this.propsBelowLayer.addChild(sprite);
      this.splatPool.push({
        sprite,
        active: false,
        life: 0,
        holdDuration: 4.1,
        totalDuration: 5.0,
        baseAlpha: 0.92,
      });
    }

    // Pool 56 crisp biome ambient particles (meadow butterflies, glowing swamp spores, arctic snowflakes, ash embers & hearth smoke!)
    for (let i = 0; i < 56; i++) {
      const sprite = new Sprite(Texture.WHITE);
      sprite.anchor.set(0.5, 0.5);
      sprite.visible = false;
      this.propsOverheadLayer.addChild(sprite);
      this.ambientPool.push({
        sprite,
        active: false,
        kind: "butterfly",
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: 3,
        phase: Math.random() * Math.PI * 2,
        baseColor: 0xffffff,
      });
    }
  }

  private spawnFloatText(xPx: number, yPx: number, label: string, color: string, size = 16): void {
    const slot = this.floatTextPool.find((f) => !f.active) ?? this.floatTextPool[0];
    if (!slot) return;
    slot.active = true;
    slot.x = xPx + (Math.random() - 0.5) * 10;
    slot.y = yPx - 14;
    slot.vy = -22;
    slot.life = 0;
    slot.maxLife = 0.85;
    slot.text.text = label;
    slot.text.style.fill = color;
    slot.text.style.fontSize = size <= 12 ? Math.round(size * 1.65) : size;
    slot.text.alpha = 1;
    slot.text.visible = true;
  }

  private spawnSlash(xPx: number, yPx: number, facing: Direction, tintHex: string): void {
    const slot = this.slashPool.find((s) => !s.active) ?? this.slashPool[0];
    if (!slot) return;
    slot.active = true;
    slot.life = 0;
    slot.maxLife = 0.22;
    slot.sprite.position.set(xPx, yPx - 6);
    slot.sprite.tint = parseInt(tintHex.replace("#", ""), 16);
    slot.sprite.scale.set(0.75);
    slot.sprite.alpha = 0.92;
    slot.sprite.rotation =
      facing === Direction.Right
        ? 0
        : facing === Direction.Down
        ? Math.PI / 2
        : facing === Direction.Left
        ? Math.PI
        : -Math.PI / 2;
    slot.sprite.visible = true;
  }

  private spawnSparks(xPx: number, yPx: number, colorHex: string, count = 6): void {
    const tint = parseInt(colorHex.replace("#", ""), 16);
    let spawned = 0;
    for (const s of this.sparkPool) {
      if (s.active) continue;
      s.active = true;
      s.x = xPx;
      s.y = yPx - 6;
      const a = Math.random() * Math.PI * 2;
      const spd = 18 + Math.random() * 36;
      s.vx = Math.cos(a) * spd;
      s.vy = Math.sin(a) * spd - 16;
      s.life = 0;
      s.maxLife = 0.35 + Math.random() * 0.2;
      s.gfx.tint = tint;
      s.gfx.alpha = 1;
      s.gfx.position.set(s.x, s.y);
      s.gfx.visible = true;
      spawned++;
      if (spawned >= count) break;
    }
  }

  /**
   * Spawns randomized pixelated ground splatters (blood, slime, ichor, rubble) on monster death.
   * Varies shape, orientation, size, and directional scatter; sits cleanly on ground and fades out at ~5s.
   */
  private spawnDeathSplats(
    xPx: number,
    yPx: number,
    splatKind: string,
    hitDirX: number,
    hitDirY: number
  ): void {
    if (!splatKind || splatKind === "none") return;
    const variants = this.worldAtlas.splats.get(splatKind);
    if (!variants || variants.length === 0) return;

    const allocSlot = (): PooledSplat | undefined => {
      const free = this.splatPool.find((s) => !s.active);
      if (free) return free;
      // Recycle oldest active splat if pool is saturated
      let oldest = this.splatPool[0];
      for (const s of this.splatPool) {
        if (oldest && s.life > oldest.life) oldest = s;
      }
      return oldest;
    };

    // 1 primary splatter + 1-2 smaller directional droplets biased along the killing blow!
    const clusterCount = 2 + Math.floor(Math.random() * 2);
    for (let k = 0; k < clusterCount; k++) {
      const slot = allocSlot();
      if (!slot) break;
      const isPrimary = k === 0;
      const tex = variants[Math.floor(Math.random() * variants.length)]!;
      const forwardDist = isPrimary ? 1.5 + Math.random() * 3 : 4 + Math.random() * 8;
      const perpX = -hitDirY;
      const perpY = hitDirX;
      const sideScatter = (Math.random() - 0.5) * (isPrimary ? 5 : 10);
      const sx = xPx + hitDirX * forwardDist + perpX * sideScatter;
      const sy = yPx + hitDirY * forwardDist + perpY * sideScatter + 2;

      const scaleMag = isPrimary ? 0.92 + Math.random() * 0.24 : 0.62 + Math.random() * 0.24;
      const flipX = Math.random() < 0.5 ? -1 : 1;
      const flipY = Math.random() < 0.5 ? -1 : 1;

      slot.active = true;
      slot.life = 0;
      slot.holdDuration = 4.0 + Math.random() * 0.35; // ~4.1s crisp on ground
      slot.totalDuration = 4.9 + Math.random() * 0.35; // ~5.0s total before vanished
      slot.baseAlpha = isPrimary ? 0.92 : 0.82;
      slot.sprite.texture = tex;
      slot.sprite.position.set(Math.round(sx), Math.round(sy));
      slot.sprite.scale.set(scaleMag * flipX, scaleMag * flipY);
      slot.sprite.alpha = slot.baseAlpha;
      slot.sprite.visible = true;
    }
  }

  applySnapshot(snap: {
    players: NetPlayer[];
    monsters: NetMonster[];
    nodes: NetResourceNode[];
    loots: NetLootDrop[];
  }): void {
    if (this.destroyed || !this.worldAtlas) return;
    if (!this.worldReady) {
      this.pendingSnapshot = snap;
      return;
    }

    const nowMs = performance.now();
    const measuredIntervalSec =
      this.lastSnapshotTimeMs > 0
        ? Math.max(0.075, Math.min(0.16, (nowMs - this.lastSnapshotTimeMs) / 1000))
        : 0.1;
    this.lastSnapshotTimeMs = nowMs;

    // 1. Sync Players
    const seenPlayers = new Set<number>();
    for (const np of snap.players) {
      seenPlayers.add(np.id);
      let rp = this.players.get(np.id);
      const srvPxX = np.x * TILE_SIZE;
      const srvPxY = np.y * TILE_SIZE;

      if (!rp) {
        const dye = this.content.dyesById.get(np.loadout.dyeId) ?? this.content.dyes[0]!;
        const rig = new PaperdollRig(this.paperdollAtlas, this.worldAtlas.radialLight, dye.ramp);
        this.entityLayer.addChild(rig.root);
        this.emissiveCamera.addChild(rig.emissiveRoot);

        const nameLabel = new Text({
          text: `${np.name}\n${np.level}`,
          resolution: this.app.renderer.resolution,
          style: {
            fontFamily: "ui-monospace, Menlo, Consolas, monospace",
            fontSize: 13,
            fontWeight: "bold",
            fill: "#ffe44d",
            align: "center",
            stroke: { color: "#141118", width: 3.5, join: "round" },
            lineHeight: 15,
          },
        });
        nameLabel.anchor.set(0.5, 1);
        this.uiWorldCamera.addChild(nameLabel);

        const hpBg = new Graphics();
        const hpFill = new Graphics();
        this.uiWorldCamera.addChild(hpBg, hpFill);

        const lightSprite = new Sprite(this.worldAtlas.radialLight);
        lightSprite.anchor.set(0.5, 0.5);
        lightSprite.blendMode = "add";
        this.lightCamera.addChild(lightSprite);

        rp = {
          id: np.id,
          rig,
          nameLabel,
          titleAlpha: np.id === this.localPlayerId ? 1 : 0,
          hpBg,
          hpFill,
          lightSprite,
          x: srvPxX,
          y: srvPxY,
          prevX: srvPxX,
          prevY: srvPxY,
          nextX: srvPxX,
          nextY: srvPxY,
          interpElapsed: 0,
          interpDuration: measuredIntervalSec,
          net: np,
        };
        this.players.set(np.id, rp);
        if (np.id === this.localPlayerId) {
          this.camX = rp.x;
          this.camY = rp.y;
        }
      } else {
        const floorChanged = rp.net.floor !== np.floor;
        if (floorChanged) {
          rp.x = srvPxX;
          rp.y = srvPxY;
          rp.prevX = srvPxX;
          rp.prevY = srvPxY;
        } else {
          // Record continuous prev -> next segment (zero 10 Hz pulsing for remote players!)
          rp.prevX = rp.x;
          rp.prevY = rp.y;
        }
        rp.nextX = srvPxX;
        rp.nextY = srvPxY;
        rp.interpElapsed = 0;
        rp.interpDuration = measuredIntervalSec;
        rp.net = np;
        rp.nameLabel.text = `${np.name}\n${np.level}`;
        if (np.id === this.localPlayerId && np.floor !== this.currentFloor) {
          this.switchFloor(np.floor);
          this.camX = srvPxX;
          this.camY = srvPxY;
        }
      }
    }
    for (const [id, rp] of this.players) {
      if (!seenPlayers.has(id)) {
        rp.rig.destroy();
        rp.nameLabel.destroy();
        rp.hpBg.destroy();
        rp.hpFill.destroy();
        rp.lightSprite.destroy();
        this.players.delete(id);
      }
    }

    // 2. Sync Monsters
    const seenMobs = new Set<number>();
    for (const nm of snap.monsters) {
      seenMobs.add(nm.id);
      let rm = this.monsters.get(nm.id);
      const def = this.content.monstersById.get(nm.defId);
      const srvPxX = nm.x * TILE_SIZE;
      const srvPxY = nm.y * TILE_SIZE;

      if (!rm && def) {
        const mobSprites =
          this.worldAtlas.monsters.get(def.spriteKey) ??
          this.worldAtlas.monsters.get("moss_slime")!;
        const initialFrames = mobSprites.byDir[nm.facing] ?? mobSprites.byDir[Direction.Down];
        const container = new Container();
        const shadowTex =
          def.spriteSize <= 16
            ? this.worldAtlas.shadows.small
            : def.spriteSize >= 48
            ? this.worldAtlas.shadows.large
            : this.worldAtlas.shadows.medium;
        const shadow = new Sprite(shadowTex);
        shadow.anchor.set(0.5, 0.5);
        shadow.position.set(0, 1);
        shadow.visible = !def.isDummy;
        const sprite = new Sprite(initialFrames[0]!);
        sprite.anchor.set(0.5, 0.85);
        container.addChild(shadow, sprite);
        this.entityLayer.addChild(container);

        let emissiveSprite: Sprite | undefined;
        const emTex = this.worldAtlas.monstersEmissive.get(def.spriteKey);
        if (emTex) {
          emissiveSprite = new Sprite(emTex);
          emissiveSprite.anchor.set(0.5, 0.85);
          emissiveSprite.blendMode = "add";
          this.emissiveCamera.addChild(emissiveSprite);
        }

        const labelColor =
          def.aggroBehavior === "dummy"
            ? "#ffd97d"
            : def.aggroBehavior === "timid"
            ? "#d9f99d"
            : def.aggroBehavior === "aggressive"
            ? "#ff7b7b"
            : "#fde68a";

        const nameLabel = new Text({
          text: def.isDummy ? def.name : `${def.name} ${def.level}`,
          resolution: this.app.renderer.resolution,
          style: {
            fontFamily: "ui-monospace, Menlo, Consolas, monospace",
            fontSize: 12,
            fontWeight: "bold",
            fill: labelColor,
            stroke: { color: "#141118", width: 3.2, join: "round" },
          },
        });
        nameLabel.anchor.set(0.5, 1);
        this.uiWorldCamera.addChild(nameLabel);

        const fleeTag = new Text({
          text: "!",
          resolution: this.app.renderer.resolution,
          style: {
            fontFamily: "ui-monospace, Menlo, Consolas, monospace",
            fontSize: 17,
            fontWeight: "bold",
            fill: "#ffd43b",
            stroke: { color: "#141118", width: 3.5, join: "round" },
          },
        });
        fleeTag.anchor.set(0.5, 1);
        fleeTag.visible = false;
        this.uiWorldCamera.addChild(fleeTag);

        const hpBg = new Graphics();
        const hpFill = new Graphics();
        this.uiWorldCamera.addChild(hpBg, hpFill);

        rm = {
          id: nm.id,
          container,
          shadow,
          sprite,
          emissiveSprite,
          nameLabel,
          titleAlpha: 0,
          fleeTag,
          hpBg,
          hpFill,
          x: srvPxX,
          y: srvPxY,
          prevX: srvPxX,
          prevY: srvPxY,
          nextX: srvPxX,
          nextY: srvPxY,
          interpElapsed: 0,
          interpDuration: measuredIntervalSec,
          animPhase: nm.id * 0.7,
          hopY: 0,
          net: nm,
          hitFlashSec: 0,
        };
        this.monsters.set(nm.id, rm);
      } else if (rm) {
        const jumpDist = Math.hypot(srvPxX - rm.x, srvPxY - rm.y);
        if (jumpDist > 48) {
          rm.x = srvPxX;
          rm.y = srvPxY;
          rm.prevX = srvPxX;
          rm.prevY = srvPxY;
        } else {
          rm.prevX = rm.x;
          rm.prevY = rm.y;
        }
        rm.nextX = srvPxX;
        rm.nextY = srvPxY;
        rm.interpElapsed = 0;
        rm.interpDuration = measuredIntervalSec;
        rm.net = nm;
      }
    }
    for (const [id, rm] of this.monsters) {
      if (!seenMobs.has(id)) {
        rm.container.destroy({ children: true });
        rm.emissiveSprite?.destroy();
        rm.nameLabel.destroy();
        rm.fleeTag.destroy();
        rm.hpBg.destroy();
        rm.hpFill.destroy();
        this.monsters.delete(id);
      }
    }

    // 3. Sync Resource Nodes
    for (const nn of snap.nodes) {
      let rn = this.nodes.get(nn.id);
      const def = this.content.nodesById.get(nn.defId);
      if (!rn && def) {
        const tex =
          this.worldAtlas.nodesFull.get(def.spriteKey) ??
          this.worldAtlas.nodesFull.get("ore_copper")!;
        const depTex = this.worldAtlas.nodesDepleted.get(def.spriteKey) ?? tex;
        const isTree = def.spriteKey.startsWith("tree_");
        const depleted = nn.charges <= 0;
        const sprite = new Sprite(depleted ? depTex : tex);
        sprite.anchor.set(0.5, isTree ? 0.92 : 0.82);
        const footY = nn.y * TILE_SIZE + (isTree ? 5 : 2);
        sprite.position.set(nn.x * TILE_SIZE, footY);
        sprite.zIndex = Math.round(footY);
        this.entityLayer.addChild(sprite);

        // Automatic crown / boulder ground shadow (swaps cleanly to stump shadow when chopped!)
        const nodeAnchorY = isTree ? 0.92 : 0.82;
        let fullShadowMeta = this.autoShadowCache.get(def.spriteKey);
        if (fullShadowMeta === undefined) {
          fullShadowMeta = this.computePropShadow(
            def.spriteKey,
            tex,
            isTree ? "canopy" : "compact",
            nodeAnchorY
          );
        }
        const depKey = `${def.spriteKey}:depleted`;
        let depShadowMeta = this.autoShadowCache.get(depKey);
        if (depShadowMeta === undefined) {
          depShadowMeta = this.computePropShadow(depKey, depTex, "compact", nodeAnchorY);
        }
        let shadow: Sprite | null = null;
        const activeShadow = depleted && depShadowMeta ? depShadowMeta : fullShadowMeta;
        if (activeShadow) {
          shadow = new Sprite(activeShadow.texture);
          shadow.anchor.set(0, 0);
          shadow.position.set(nn.x * TILE_SIZE + activeShadow.offsetX, footY + activeShadow.offsetY);
          this.shadowLayer.addChild(shadow);
        }

        let emissiveSprite: Sprite | undefined;
        const emTex = this.worldAtlas.nodesEmissive.get(def.spriteKey);
        if (emTex) {
          emissiveSprite = new Sprite(emTex);
          emissiveSprite.anchor.set(0.5, 0.8);
          emissiveSprite.position.set(nn.x * TILE_SIZE, nn.y * TILE_SIZE + 2);
          emissiveSprite.blendMode = "add";
          emissiveSprite.visible = !depleted;
          this.emissiveCamera.addChild(emissiveSprite);
        }

        const ring = new Graphics();
        ring.position.set(nn.x * TILE_SIZE, nn.y * TILE_SIZE + 2);
        this.propsBelowLayer.addChild(ring);

        rn = {
          id: nn.id,
          sprite,
          shadow,
          shadowFull: fullShadowMeta ?? null,
          shadowDepleted: depShadowMeta ?? null,
          emissiveSprite,
          ring,
          net: nn,
          shakeSec: 0,
        };
        this.nodes.set(nn.id, rn);
      } else if (rn && def) {
        rn.net = nn;
        const depleted = nn.charges <= 0;
        const nextTex = depleted
          ? this.worldAtlas.nodesDepleted.get(def.spriteKey)
          : this.worldAtlas.nodesFull.get(def.spriteKey);
        if (nextTex) rn.sprite.texture = nextTex;
        if (rn.shadow) {
          const nextSh = depleted ? rn.shadowDepleted : rn.shadowFull;
          if (nextSh) {
            rn.shadow.texture = nextSh.texture;
            rn.shadow.position.set(rn.sprite.x + nextSh.offsetX, rn.sprite.y + nextSh.offsetY);
          }
        }
        if (rn.emissiveSprite) rn.emissiveSprite.visible = !depleted;
      }
    }

    // 4. Sync Ground Loot Drops (snappy directional drop arc -> static rest -> smooth pickup/despawn fade!)
    const seenLoots = new Set<number>();
    for (const nl of snap.loots) {
      seenLoots.add(nl.id);
      const existing = this.loots.get(nl.id);
      if (!existing) {
        const item = this.content.itemsById.get(nl.itemId);
        const tex =
          this.worldAtlas.loots.get(item?.iconKey ?? "ore_copper") ??
          this.worldAtlas.loots.get("ore_copper")!;

        const container = new Container();
        const shadow = new Sprite(this.worldAtlas.shadows.loot);
        shadow.anchor.set(0.5, 0.5);
        shadow.position.set(0, -1);

        const sprite = new Sprite(tex);
        sprite.anchor.set(0.5, 0.88);
        sprite.scale.set(15 / Math.max(12, tex.height));

        container.addChild(shadow, sprite);
        const toX = nl.x * TILE_SIZE;
        const toY = nl.y * TILE_SIZE;
        const pendingArc = this.pendingLootArcs.get(nl.id);
        if (pendingArc) this.pendingLootArcs.delete(nl.id);

        const fromX = pendingArc ? pendingArc.fromX * TILE_SIZE : toX;
        const fromY = pendingArc ? pendingArc.fromY * TILE_SIZE : toY;
        const arcDuration = 0.34;
        // If spawned via a fresh loot_drop arc, start at t=0; pre-existing drops on join start settled statically!
        const arcElapsed = pendingArc ? 0 : arcDuration;

        container.position.set(fromX, fromY);
        container.zIndex = Math.round(fromY);
        this.entityLayer.addChild(container);

        this.loots.set(nl.id, {
          id: nl.id,
          container,
          shadow,
          sprite,
          net: nl,
          fromX,
          fromY,
          toX,
          toY,
          arcElapsed,
          arcDuration,
          fadingOut: false,
          fadeElapsed: 0,
          fadeDuration: 0.3,
        });
      } else {
        existing.net = nl;
        existing.fadingOut = false;
      }
    }
    for (const rl of this.loots.values()) {
      if (!seenLoots.has(rl.id) && !rl.fadingOut) {
        // CoA-style smooth fade-out when picked up or expired instead of an abrupt pop!
        rl.fadingOut = true;
        rl.fadeElapsed = 0;
      }
    }
  }

  applyWorldEvents(events: WorldEvent[]): void {
    if (this.destroyed || !this.worldAtlas || !this.worldReady) return;
    for (const ev of events) {
      if ("floor" in ev && ev.floor !== this.currentFloor) continue;
      if (ev.kind === "damage") {
        const xPx = ev.x * TILE_SIZE;
        const yPx = ev.y * TILE_SIZE;
        if (ev.isHeal) {
          this.spawnFloatText(xPx, yPx, `+${ev.amount}`, "#5ce68a", 10);
        } else if (ev.targetType === "player") {
          this.spawnFloatText(xPx, yPx, `-${ev.amount}`, "#ff595e", 10);
        } else {
          const mob = this.monsters.get(ev.targetId);
          if (mob) mob.hitFlashSec = 0.14;
          this.spawnFloatText(
            xPx,
            yPx,
            ev.isCrit ? `${ev.amount}!` : `${ev.amount}`,
            ev.isCrit ? "#ff9f1c" : "#ffe055",
            ev.isCrit ? 12 : 10
          );
          this.spawnSparks(xPx, yPx, ev.isCrit ? "#ffb703" : "#38d9ff", ev.isCrit ? 8 : 5);
        }
      } else if (ev.kind === "swing") {
        const rp = this.players.get(ev.playerId);
        if (rp) {
          rp.rig.triggerSwing();
          const weaponDef = this.content.cosmeticsById.get(rp.net.loadout.weaponId);
          this.spawnSlash(
            rp.x,
            rp.y,
            ev.facing,
            weaponDef?.emissiveHex ?? "#e0f7ff"
          );
        }
      } else if (ev.kind === "mine_hit") {
        const rn = this.nodes.get(ev.nodeId);
        if (rn) rn.shakeSec = 0.22;
        const itemDef = this.content.itemsById.get(ev.itemId);
        this.spawnSparks(ev.x * TILE_SIZE, ev.y * TILE_SIZE, "#ffdd7d", 7);
        this.spawnFloatText(
          ev.x * TILE_SIZE,
          ev.y * TILE_SIZE,
          `+1 ${itemDef?.name ?? ev.itemId}`,
          "#8be9fd",
          9
        );
      } else if (ev.kind === "mob_death") {
        const def = this.content.monstersById.get(ev.defId);
        const splatKind = def?.deathSplat ?? "blood";
        this.spawnDeathSplats(
          ev.x * TILE_SIZE,
          ev.y * TILE_SIZE,
          splatKind,
          ev.hitDirX,
          ev.hitDirY
        );
      } else if (ev.kind === "loot_drop") {
        const existing = this.loots.get(ev.lootId);
        if (existing) {
          existing.fromX = ev.fromX * TILE_SIZE;
          existing.fromY = ev.fromY * TILE_SIZE;
          existing.toX = ev.toX * TILE_SIZE;
          existing.toY = ev.toY * TILE_SIZE;
          existing.arcElapsed = 0;
          existing.arcDuration = 0.34;
          existing.container.position.set(existing.fromX, existing.fromY);
          existing.container.zIndex = Math.round(existing.fromY);
        } else {
          this.pendingLootArcs.set(ev.lootId, {
            fromX: ev.fromX,
            fromY: ev.fromY,
            toX: ev.toX,
            toY: ev.toY,
          });
        }
      }
    }
  }

  private computeNearestInteractable(local: RenderPlayer): InteractPrompt | null {
    const px = local.x / TILE_SIZE;
    const py = local.y / TILE_SIZE;
    const fl = this.currentFloor;

    // 1. Check pickupable loot drops first on THIS floor (ignore loots already fading out after pickup!)
    let bestLoot: RenderLoot | null = null;
    let bestLootDist = INTERACT_RANGE_TILES;
    for (const rl of this.loots.values()) {
      if (rl.fadingOut || rl.net.floor !== fl) continue;
      const canPickup = rl.net.ownerId === 0 || rl.net.ownerId === local.id;
      if (!canPickup) continue;
      const d = distanceTiles(px, py, rl.net.x, rl.net.y);
      if (d <= bestLootDist) {
        bestLootDist = d;
        bestLoot = rl;
      }
    }
    if (bestLoot) {
      const item = this.content.itemsById.get(bestLoot.net.itemId);
      return {
        kind: "loot",
        label: `Loot ${item?.name ?? bestLoot.net.itemId}`,
        iconKey: "interact_hand",
        targetId: bestLoot.id,
      };
    }

    // 2. Check Town Bank chest within Interact range on THIS floor
    for (const prop of this.content.world.props) {
      if (prop.floor !== fl || prop.kind !== "bank_chest") continue;
      if (distanceTiles(px, py, prop.x, prop.y) <= INTERACT_RANGE_TILES + 0.8) {
        return {
          kind: "bank",
          label: "Open Town Bank",
          iconKey: "interact_chest",
          targetId: 0,
        };
      }
    }

    // 3. Check nearby stairs / ladders floor transition portal on THIS floor!
    const nearPortal = this.content.world.getPortalAt(px, py, fl, INTERACT_RANGE_TILES);
    if (nearPortal) {
      const verb = nearPortal.targetFloor < fl ? "Descend" : "Climb";
      return {
        kind: "portal",
        label: `${verb}: ${nearPortal.label}`,
        iconKey: "interact_hand",
        targetId: 0,
      };
    }

    // 4. Check active ore veins & harvestable trees on THIS floor
    let bestNode: RenderNode | null = null;
    let bestNodeDist = INTERACT_RANGE_TILES;
    for (const rn of this.nodes.values()) {
      if (rn.net.floor !== fl || rn.net.charges <= 0) continue;
      const d = distanceTiles(px, py, rn.net.x, rn.net.y);
      if (d <= bestNodeDist) {
        bestNodeDist = d;
        bestNode = rn;
      }
    }
    if (bestNode) {
      const def = this.content.nodesById.get(bestNode.net.defId);
      const isWoodcutting = def?.skill === "woodcutting";
      return {
        kind: isWoodcutting ? "chop" : "mine",
        label: isWoodcutting ? `Chop ${def?.name ?? "Tree"}` : `Mine ${def?.name ?? "Ore"}`,
        iconKey: isWoodcutting ? "interact_axe" : "interact_pickaxe",
        targetId: bestNode.id,
      };
    }

    return null;
  }

  private tick = (ticker: { deltaMS: number }): void => {
    if (this.destroyed) return;
    const dtSec = Math.min(0.08, ticker.deltaMS / 1000);
    this.timeSec += dtSec;

    // Keep renderer tightly locked to actual visible viewport (handles iOS/Android rotation reliably)
    this.syncViewportSize();

    // Responsive CoA landscape framing: ~14 vertical tiles on phones (1.5x–2.0x), ~15 tiles on desktop (3.0x–3.5x)
    const viewW = Math.max(320, this.app.screen.width);
    const viewH = Math.max(200, this.app.screen.height);
    const isCompactMobile = viewH < 540;
    const targetWorldH = isCompactMobile ? 224 : 240;
    const rawZoom = Math.min(viewH / targetWorldH, viewW / 384);
    const zoom = Math.max(1.5, Math.min(3.5, Math.round(rawZoom * 4) / 4));

    // Animate bubbling SwampWater tiles (viewport-culled!) & infinite ocean horizon in lockstep
    const waterFrame = Math.floor(this.timeSec * 3.6);
    const oceanFrame = Math.floor(this.timeSec * 2.5);
    if (this.oceanBackdrop && this.oceanBackdropFrames.length > 0) {
      this.oceanBackdrop.texture =
        this.oceanBackdropFrames[oceanFrame % this.oceanBackdropFrames.length]!;
      // Fade ocean horizon out cleanly when transitioning into deep underground caverns!
      this.oceanBackdrop.alpha = Math.max(0, Math.min(1, (this.ambientRgb[0] - 42) / 170));
    }
    const viewHalfW = this.app.screen.width / (2 * zoom) + 48;
    const viewHalfH = this.app.screen.height / (2 * zoom) + 48;
    for (const ws of this.waterSprites) {
      const visible =
        Math.abs(ws.sprite.x - this.camX) <= viewHalfW &&
        Math.abs(ws.sprite.y - this.camY) <= viewHalfH;
      ws.sprite.visible = visible;
      if (visible) {
        ws.sprite.texture = ws.frames[(waterFrame + ws.phase) % ws.frames.length]!;
      }
    }
    for (const ap of this.animatedStaticProps) {
      if (
        Math.abs(ap.xPx - this.camX) <= viewHalfW + 48 &&
        Math.abs(ap.yPx - this.camY) <= viewHalfH + 48
      ) {
        const idx = Math.floor(this.timeSec * ap.fps + ap.phase) % ap.frames.length;
        ap.sprite.texture = ap.frames[idx]!;
      }
    }
    for (const bp of this.bobbingProps) {
      if (
        Math.abs(bp.xPx - this.camX) <= viewHalfW + 32 &&
        Math.abs(bp.baseY - this.camY) <= viewHalfH + 32
      ) {
        bp.sprite.y = bp.baseY + Math.sin(this.timeSec * bp.speed + bp.phase) * bp.ampPx;
      }
    }

    // Update Players first so localPlayer coordinates are fresh for proximity title fades
    const localRef = this.players.get(this.localPlayerId);
    let refX = localRef ? localRef.x : this.camX;
    let refY = localRef ? localRef.y : this.camY;
    // Update local player position first with crisp zero-coast 60 FPS prediction & zero stop-rebound!
    if (localRef) {
      const hasSpeedBuff = localRef.net.speedBuffSec > 0;
      const inX = this.localInput.moveX;
      const inY = this.localInput.moveY;
      const isMovingLocally = Math.hypot(inX, inY) > 0.05;

      if (isMovingLocally) {
        this.stoppedForSec = 0;
        const stepped = stepPlayerPosition(
          this.content.world,
          localRef.x / TILE_SIZE,
          localRef.y / TILE_SIZE,
          inX,
          inY,
          dtSec,
          hasSpeedBuff,
          this.currentFloor
        );
        localRef.x = stepped.x * TILE_SIZE;
        localRef.y = stepped.y * TILE_SIZE;
      } else {
        this.stoppedForSec = Math.min(10, this.stoppedForSec + dtSec);
      }

      // Server reconciliation engineered for zero rubber-banding when stopping from a sprint:
      // - Server uses sub-tick integration so stop positions match within ~1-3px
      // - While stopped, hold rock-solid for small network variance (< 14px); absorb it invisibly on next move!
      // - Only pull while stopped if server genuinely rejected movement (> 14px) or teleported (> 52px).
      const speedPx =
        PLAYER_BASE_SPEED * (hasSpeedBuff ? PLAYER_SPEED_BUFF_MULT : 1) * TILE_SIZE;
      const lookaheadSec = isMovingLocally ? 0.055 : 0;
      const expectedSrvX = localRef.nextX + inX * speedPx * lookaheadSec;
      const expectedSrvY = localRef.nextY + inY * speedPx * lookaheadSec;
      const errX = expectedSrvX - localRef.x;
      const errY = expectedSrvY - localRef.y;
      const errDist = Math.hypot(errX, errY);

      if (errDist > 52) {
        // Authoritative teleport / respawn snap
        localRef.x = localRef.nextX;
        localRef.y = localRef.nextY;
      } else if (isMovingLocally && errDist > 6) {
        // While moving, smoothly blend any tiny drift forward into stride (invisible to eye!)
        const nudge = 1 - Math.exp(-4.5 * dtSec);
        localRef.x += errX * nudge;
        localRef.y += errY * nudge;
      } else if (!isMovingLocally && this.stoppedForSec > 0.16 && errDist > 14) {
        // Only correct while stationary on genuine collision/authority divergence (never small stop drift!)
        const settle = 1 - Math.exp(-9 * dtSec);
        localRef.x += (localRef.nextX - localRef.x) * settle;
        localRef.y += (localRef.nextY - localRef.y) * settle;
      }

      refX = localRef.x;
      refY = localRef.y;

      // Uncover Fog of War smoothly around the hero on THIS floor (~7.5 tiles)!
      this.revealAroundTile(refX / TILE_SIZE, refY / TILE_SIZE, 7.5, true, this.currentFloor);
      this.exploredSaveTimer += dtSec;
      if (this.exploredSaveTimer >= 1.5) {
        this.exploredSaveTimer = 0;
        this.flushExploredStorage();
      }

      // Pure CoA monotonic trailing camera glide:
      // Smoothly trails behind while sprinting and glides to a dead-smooth stop with ZERO overshoot/rebound!
      const camAlpha = 1 - Math.exp(-6.2 * dtSec);
      this.camX += (localRef.x - this.camX) * camAlpha;
      this.camY += (localRef.y - this.camY) * camAlpha;
    }

    // Compute camera screen transform once for both world layers and 1:1 Retina screen-space labels
    const screenCx = this.app.screen.width * 0.5;
    const screenCy = this.app.screen.height * (isCompactMobile ? 0.42 : 0.46);
    const camPosX = screenCx - this.camX * zoom;
    const camPosY = screenCy - this.camY * zoom;
    const toScreenX = (wx: number) => wx * zoom + camPosX;
    const toScreenY = (wy: number) => wy * zoom + camPosY;

    let localPlayer: RenderPlayer | undefined = localRef;

    for (const rp of this.players.values()) {
      const onFloor = rp.net.floor === this.currentFloor;
      rp.rig.root.visible = onFloor;
      rp.rig.emissiveRoot.visible = onFloor;
      rp.lightSprite.visible = onFloor;
      if (!onFloor) {
        rp.nameLabel.visible = false;
        rp.hpBg.visible = false;
        rp.hpFill.visible = false;
        continue;
      }
      let renderFacing = rp.net.facing;
      let renderAction = rp.net.action;

      if (rp.id === this.localPlayerId) {
        const isMovingLocally = Math.hypot(this.localInput.moveX, this.localInput.moveY) > 0.05;
        if (isMovingLocally) {
          renderFacing = vectorToDirection(
            this.localInput.moveX,
            this.localInput.moveY,
            this.localInput.facing
          );
          renderAction = this.localInput.attacking ? PlayerAction.Attack : PlayerAction.Walk;
        } else if (this.localInput.attacking) {
          renderAction = PlayerAction.Attack;
        } else {
          renderAction = rp.net.action === PlayerAction.Mine ? PlayerAction.Mine : PlayerAction.Idle;
        }
      } else {
        // Remote player: constant-velocity linear interpolation across the 10 Hz tick window
        rp.interpElapsed += dtSec;
        const alpha = Math.min(1, rp.interpElapsed / Math.max(0.05, rp.interpDuration));
        const jumpDist = Math.hypot(rp.nextX - rp.prevX, rp.nextY - rp.prevY);
        if (jumpDist > 56) {
          rp.x = rp.nextX;
          rp.y = rp.nextY;
        } else {
          rp.x = rp.prevX + (rp.nextX - rp.prevX) * alpha;
          rp.y = rp.prevY + (rp.nextY - rp.prevY) * alpha;
        }
      }

      const glowInfo = rp.rig.update({
        dtSec,
        timeSec: this.timeSec,
        xPx: rp.x,
        yPx: rp.y,
        facing: renderFacing,
        action: renderAction,
        loadout: rp.net.loadout ?? DEFAULT_LOADOUT,
        cosmeticsById: this.content.cosmeticsById,
        dyesById: this.content.dyesById,
      });

      rp.rig.root.zIndex = rp.y;

      // Threshold-based CoA title fade: cleanly fades in to 1 inside radius, fades out to 0 outside
      const playerDistTiles =
        rp.id === this.localPlayerId
          ? 0
          : Math.hypot(rp.x - refX, rp.y - refY) / TILE_SIZE;
      const inRange = !this.hideNames && (rp.id === this.localPlayerId || playerDistTiles <= 6.0);
      rp.titleAlpha =
        rp.id === this.localPlayerId
          ? this.hideNames
            ? 0
            : 1
          : stepThresholdFade(rp.titleAlpha, inRange, dtSec);
      rp.nameLabel.visible = rp.titleAlpha > 0.01;
      rp.nameLabel.alpha = rp.titleAlpha;
      rp.nameLabel.position.set(toScreenX(rp.x), toScreenY(rp.y - 28));

      const showHp = rp.net.hp < rp.net.maxHp && (rp.id === this.localPlayerId || rp.titleAlpha > 0.01);
      rp.hpBg.visible = showHp;
      rp.hpFill.visible = showHp;
      if (showHp) {
        const barAlpha = rp.id === this.localPlayerId ? 1 : rp.titleAlpha;
        rp.hpBg.alpha = barAlpha;
        rp.hpFill.alpha = barAlpha;
        const barW = Math.round(24 * zoom);
        const barH = 7;
        const bx = toScreenX(rp.x) - barW / 2;
        const by = toScreenY(rp.y - 27);
        const pct = Math.max(0, Math.min(1, rp.net.hp / Math.max(1, rp.net.maxHp)));
        rp.hpBg.clear().rect(bx - 1.5, by - 1.5, barW + 3, barH + 3).fill(0x141118);
        rp.hpFill.clear().rect(bx, by, barW * pct, barH).fill(0xd92b2b);
      }

      // Personal player lantern + emissive weapon light in Pass 2 Lightmap!
      rp.lightSprite.position.set(rp.x, rp.y - 10);
      const weaponTint = glowInfo.weaponGlowHex
        ? parseInt(glowInfo.weaponGlowHex.replace("#", ""), 16)
        : 0xffd7a3;
      rp.lightSprite.tint = weaponTint;
      const radiusPx = (glowInfo.weaponGlowHex ? 4.4 : 3.4) * TILE_SIZE * 2;
      const pulse = 1 + Math.sin(this.timeSec * 4.2 + rp.id) * 0.04;
      rp.lightSprite.width = radiusPx * pulse;
      rp.lightSprite.height = radiusPx * pulse;
      rp.lightSprite.alpha = glowInfo.weaponGlowHex ? 0.72 : 0.52;
    }

    // Update Monsters with constant-velocity linear snapshot interpolation + CoA proximity title fade!
    for (const rm of this.monsters.values()) {
      const mobOnFloor = rm.net.floor === this.currentFloor;
      rm.container.visible = mobOnFloor;
      if (!mobOnFloor) {
        if (rm.emissiveSprite) rm.emissiveSprite.visible = false;
        rm.nameLabel.visible = false;
        rm.fleeTag.visible = false;
        rm.hpBg.visible = false;
        rm.hpFill.visible = false;
        continue;
      }
      rm.interpElapsed += dtSec;
      const alpha = Math.min(1, rm.interpElapsed / Math.max(0.05, rm.interpDuration));
      rm.x = rm.prevX + (rm.nextX - rm.prevX) * alpha;
      rm.y = rm.prevY + (rm.nextY - rm.prevY) * alpha;

      const isMoving = Math.hypot(rm.nextX - rm.prevX, rm.nextY - rm.prevY) > 0.25;
      const isFleeing = rm.net.state === MonsterState.Flee;
      const def = this.content.monstersById.get(rm.net.defId);
      const walkStyle = def?.walkStyle ?? "step";

      const mobSprites = this.worldAtlas.monsters.get(def?.spriteKey ?? "moss_slime");
      const dirFrames = mobSprites
        ? mobSprites.byDir[rm.net.facing] ?? mobSprites.byDir[Direction.Down]
        : [];
      const frameCount = Math.max(1, dirFrames.length);

      // Data-driven 60 FPS locomotion feel (ground tip-tap/hop/step + authentic CoA high-altitude flying flap!)
      let frameIdx = 0;
      let targetHopY = 0;
      let targetRot = 0;
      let scaleY = 1;
      let scaleXMag = 1;

      if (walkStyle === "hover") {
        // Persistent continuous wing-flapping even while stationary (matching Curse of Aros bats/butterflies!)
        // 4-frame wingbeat loops at ~8-11 fps (~2 flaps/sec); floats clearly ~11px above its ground shadow!
        const flapFps =
          frameCount >= 4
            ? isFleeing
              ? 11.5
              : isMoving
              ? 9.6
              : 8.2
            : isFleeing
            ? 9.2
            : isMoving
            ? 7.2
            : 5.4;
        rm.animPhase += dtSec * flapFps;
        frameIdx = Math.floor(rm.animPhase) % frameCount;
        const cycleRad = (rm.animPhase / Math.max(2, frameCount)) * Math.PI * 2;
        // Subtle aerodynamic lift synced to downstroke + clear vertical separation above ground shadow
        targetHopY = -11.0 - Math.sin(cycleRad) * 1.4;
      } else if (walkStyle === "tip_tap") {
        if (isMoving || isFleeing) {
          const stepHz = isFleeing ? 13.5 : 10.2;
          rm.animPhase += dtSec * stepHz;
          const stepWave = Math.abs(Math.sin(rm.animPhase * Math.PI));
          frameIdx = Math.floor(rm.animPhase) % frameCount;
          targetHopY = -Math.pow(stepWave, 0.72) * 1.4;
          const tiltSign = frameIdx % 2 === 0 ? 1 : -1;
          targetRot = tiltSign * stepWave * 0.04;
        }
      } else if (walkStyle === "hop") {
        if (isMoving || isFleeing) {
          const stepHz = isFleeing ? 6.8 : 4.8;
          rm.animPhase += dtSec * stepHz;
          const hopWave = Math.abs(Math.sin(rm.animPhase * Math.PI));
          frameIdx = hopWave > 0.35 ? 1 % frameCount : 0;
          targetHopY = -hopWave * 3.3;
          scaleY = 0.91 + hopWave * 0.17;
          scaleXMag = 1 / scaleY;
        }
      } else if (walkStyle === "heavy") {
        if (isMoving || isFleeing) {
          rm.animPhase += dtSec * (isFleeing ? 5.2 : 3.8);
          const stepWave = Math.abs(Math.sin(rm.animPhase * Math.PI));
          frameIdx = Math.floor(rm.animPhase) % frameCount;
          targetHopY = -stepWave * 1.1;
        }
      } else if (walkStyle === "step") {
        if (isMoving || isFleeing) {
          rm.animPhase += dtSec * (isFleeing ? 8.8 : 6.4);
          const stepWave = Math.abs(Math.sin(rm.animPhase * Math.PI));
          frameIdx = Math.floor(rm.animPhase) % frameCount;
          targetHopY = -stepWave * 1.4;
        }
      }

      // Crisp settle back to 0 when stopped (no harsh 1-frame snap)
      if (isMoving || isFleeing || walkStyle === "hover") {
        rm.hopY = targetHopY;
      } else {
        rm.hopY += (0 - rm.hopY) * Math.min(1, dtSec * 28);
        if (Math.abs(rm.hopY) < 0.05) rm.hopY = 0;
      }

      if (mobSprites && dirFrames.length > 0) {
        rm.sprite.texture = dirFrames[frameIdx % dirFrames.length]!;
        const flipSign = mobSprites.hasDirectionalRows
          ? 1
          : rm.net.facing === Direction.Left
          ? -1
          : 1;
        rm.sprite.scale.set(flipSign * scaleXMag, scaleY);
      }

      rm.sprite.y = rm.hopY;
      rm.sprite.rotation += (targetRot - rm.sprite.rotation) * Math.min(1, dtSec * 26);

      // Pixelated ground shadow stays anchored on the floor below flying mobs and softens with elevation!
      if (walkStyle === "hover") {
        rm.shadow.position.set(0, 3);
        const bobNorm = Math.max(0, Math.min(1, (-rm.hopY - 9.5) / 3.5));
        rm.shadow.alpha = 0.86 - bobNorm * 0.16;
      } else {
        rm.shadow.position.set(0, 1);
        const hopNorm = Math.min(1, Math.abs(rm.hopY) / 3.5);
        rm.shadow.alpha = 1 - hopNorm * 0.24;
      }

      if (rm.hitFlashSec > 0) {
        rm.hitFlashSec = Math.max(0, rm.hitFlashSec - dtSec);
        rm.sprite.tint = 0xffaaaa;
      } else {
        rm.sprite.tint = 0xffffff;
      }

      rm.container.position.set(rm.x, rm.y);
      rm.container.zIndex = rm.y;

      if (rm.emissiveSprite) {
        rm.emissiveSprite.position.set(rm.x, rm.y + rm.hopY);
        rm.emissiveSprite.visible = rm.net.facing !== Direction.Up;
        rm.emissiveSprite.scale.x = rm.net.facing === Direction.Left ? -1 : 1;
        rm.emissiveSprite.alpha = 0.8 + Math.sin(this.timeSec * 6 + rm.id) * 0.2;
      }

      // CoA threshold fade: animates cleanly 0<->1 when crossing ~5.2 tiles (never stuck half-transparent!)
      const mobDistTiles = Math.hypot(rm.x - refX, rm.y - refY) / TILE_SIZE;
      const mobInRange = !this.hideNames && mobDistTiles <= 5.2;
      rm.titleAlpha = stepThresholdFade(rm.titleAlpha, mobInRange, dtSec);
      const spriteH = rm.sprite.texture?.height ?? (def?.spriteSize === 16 ? 16 : 32);
      const aerialLift = walkStyle === "hover" ? Math.round(-rm.hopY) : 0;
      const labelOffset = Math.max(16, Math.round(spriteH * 0.85) + 3) + aerialLift;
      rm.nameLabel.visible = rm.titleAlpha > 0.01;
      rm.nameLabel.alpha = rm.titleAlpha;
      rm.nameLabel.position.set(toScreenX(rm.x), toScreenY(rm.y - labelOffset));

      rm.fleeTag.visible = isFleeing && mobDistTiles <= 8.5;
      if (rm.fleeTag.visible) {
        const hop = Math.abs(Math.sin(this.timeSec * 12 + rm.id)) * 2.5;
        rm.fleeTag.alpha = 1;
        rm.fleeTag.position.set(toScreenX(rm.x), toScreenY(rm.y - labelOffset - 7 - hop));
      }

      const showBar = rm.net.hp < rm.net.maxHp && mobDistTiles <= 8.5;
      rm.hpBg.visible = showBar;
      rm.hpFill.visible = showBar;
      if (showBar) {
        rm.hpBg.alpha = 1;
        rm.hpFill.alpha = 1;
        const bw = Math.round(22 * zoom);
        const bh = 6;
        const bx = toScreenX(rm.x) - bw / 2;
        const by = toScreenY(rm.y - labelOffset + 2);
        const pct = Math.max(0, Math.min(1, rm.net.hp / Math.max(1, rm.net.maxHp)));
        rm.hpBg.clear().rect(bx - 1.5, by - 1.5, bw + 3, bh + 3).fill(0x141118);
        rm.hpFill.clear().rect(bx, by, bw * pct, bh).fill(0xef4444);
      }
    }

    // Threshold fade on signpost world labels too (~4.5 tiles, crisp 1:1 screen space!)
    for (const sign of this.signLabels) {
      const distTiles = Math.hypot(sign.x - refX, sign.y - refY) / TILE_SIZE;
      sign.alpha = stepThresholdFade(sign.alpha, distTiles <= 4.5, dtSec);
      sign.text.visible = sign.alpha > 0.01;
      sign.text.alpha = sign.alpha;
      if (sign.text.visible) {
        sign.text.position.set(toScreenX(sign.x), toScreenY(sign.y - 18));
      }
    }

    // Update Resource Nodes & Bank Chest highlight rings
    const interactPrompt = localPlayer ? this.computeNearestInteractable(localPlayer) : null;
    for (const br of this.bankRings) {
      br.ring.clear();
      if (interactPrompt?.kind === "bank") {
        const pulseAlpha = 0.6 + Math.sin(this.timeSec * 5.5) * 0.25;
        br.ring.circle(0, 0, 12).stroke({ width: 1.5, color: 0xfbbf24, alpha: pulseAlpha });
      }
    }
    for (const pr of this.portalRings) {
      pr.ring.clear();
      const dTiles = Math.hypot(pr.x * TILE_SIZE - refX, pr.y * TILE_SIZE - refY) / TILE_SIZE;
      if (dTiles <= 4.0) {
        const pulseAlpha = 0.42 + Math.sin(this.timeSec * 4.5) * 0.22;
        const col = pr.kind.includes("down") ? 0x60a5fa : 0xfde047;
        pr.ring.circle(0, 0, 10.5).stroke({ width: 1.4, color: col, alpha: pulseAlpha });
      }
    }
    for (const rn of this.nodes.values()) {
      const nodeOnFloor = rn.net.floor === this.currentFloor;
      rn.sprite.visible = nodeOnFloor;
      if (rn.shadow) rn.shadow.visible = nodeOnFloor;
      rn.ring.visible = nodeOnFloor;
      if (!nodeOnFloor) {
        if (rn.emissiveSprite) rn.emissiveSprite.visible = false;
        continue;
      }
      if (rn.emissiveSprite) rn.emissiveSprite.visible = rn.net.charges > 0;
      let shakeX = 0;
      if (rn.shakeSec > 0) {
        rn.shakeSec = Math.max(0, rn.shakeSec - dtSec);
        shakeX = Math.sin(rn.shakeSec * 70) * 1.8;
      }
      const def = this.content.nodesById.get(rn.net.defId);
      const yOffset = def?.spriteKey.startsWith("tree_") ? 5 : 2;
      rn.sprite.position.set(
        Math.round(rn.net.x * TILE_SIZE + shakeX),
        Math.round(rn.net.y * TILE_SIZE + yOffset)
      );
      const isHighlighted =
        (interactPrompt?.kind === "mine" || interactPrompt?.kind === "chop") &&
        interactPrompt.targetId === rn.id;
      rn.ring.clear();
      if (isHighlighted && rn.net.charges > 0) {
        const pulseAlpha = 0.55 + Math.sin(this.timeSec * 6) * 0.25;
        rn.ring.circle(0, 0, 11).stroke({ width: 1.5, color: 0xffe066, alpha: pulseAlpha });
      }
    }

    // Update ground loot drops: snappy directional hop + mini-rebound -> STATIC on ground -> smooth fade-out!
    for (const [id, rl] of this.loots) {
      rl.container.visible = rl.net.floor === this.currentFloor;
      if (rl.arcElapsed < rl.arcDuration) {
        rl.arcElapsed = Math.min(rl.arcDuration, rl.arcElapsed + dtSec);
        const u = rl.arcElapsed / rl.arcDuration; // 0..1
        // Primary parabolic launch (0..0.68) + crisp small landing rebound bounce (0.68..1.0)
        const horizT = 1 - Math.pow(1 - u, 2.2);
        const cx = rl.fromX + (rl.toX - rl.fromX) * horizT;
        const cy = rl.fromY + (rl.toY - rl.fromY) * horizT;
        let heightPx = 0;
        if (u < 0.7) {
          const p1 = u / 0.7;
          heightPx = Math.sin(p1 * Math.PI) * 6.0;
        } else {
          const p2 = (u - 0.7) / 0.3;
          heightPx = Math.sin(p2 * Math.PI) * 1.8;
        }
        rl.container.position.set(cx, cy);
        rl.container.zIndex = Math.round(cy);
        rl.sprite.y = -heightPx;
        const shadowFade = Math.max(0.55, 1 - heightPx / 14);
        rl.shadow.alpha = shadowFade;
      } else {
        // Static resting pose cleanly on the ground!
        rl.container.position.set(rl.toX, rl.toY);
        rl.container.zIndex = Math.round(rl.toY);
        rl.sprite.y = 0;
        rl.shadow.alpha = 0.9;
      }

      if (rl.fadingOut) {
        rl.fadeElapsed += dtSec;
        const f = Math.min(1, rl.fadeElapsed / rl.fadeDuration);
        const alpha = 1 - f;
        rl.sprite.alpha = alpha;
        rl.shadow.alpha *= alpha;
        rl.sprite.y -= f * 2.0; // subtle CoA dissolve lift on pickup
        if (f >= 1) {
          rl.container.destroy({ children: true });
          this.loots.delete(id);
        }
      }
    }

    // Update pixelated death splatters (~4.1s crisp on ground, smooth fade-out by ~5s)
    for (const sp of this.splatPool) {
      if (!sp.active) continue;
      sp.life += dtSec;
      if (sp.life >= sp.totalDuration) {
        sp.active = false;
        sp.sprite.visible = false;
      } else if (sp.life > sp.holdDuration) {
        const fadeT =
          (sp.life - sp.holdDuration) / Math.max(0.05, sp.totalDuration - sp.holdDuration);
        sp.sprite.alpha = sp.baseAlpha * (1 - fadeT);
      }
    }

    // Update ALL animated campfires, forge hearths, lanterns, torches, braziers, cauldrons & wishing wells!
    for (const lp of this.lightProps) {
      const lxPx = lp.def.x * TILE_SIZE;
      const lyPx = lp.def.y * TILE_SIZE;
      const inView =
        Math.abs(lxPx - this.camX) <= viewHalfW + 130 &&
        Math.abs(lyPx - this.camY) <= viewHalfH + 130;
      lp.lightSprite.visible = inView;
      if (!inView) continue;

      const animFps = lp.fps ?? 7.5;
      const frames =
        lp.propFrames ??
        (!lp.keepSprite
          ? this.worldAtlas.lights.get(lp.def.kind) ?? this.worldAtlas.lights.get("torch")
          : undefined);
      if (frames && frames.length > 1) {
        const idx = Math.floor(this.timeSec * animFps + lp.phase * 1.9) % frames.length;
        lp.propSprite.texture = frames[idx]!;
        if (lp.emissiveFrames && lp.emissiveFrames.length > 0) {
          lp.emissiveSprite.texture = lp.emissiveFrames[idx % lp.emissiveFrames.length]!;
        }
      }

      // Smooth organic multi-harmonic torch / campfire / lantern flicker!
      const wave =
        Math.sin(this.timeSec * lp.def.flickerSpeed + lp.phase) * 0.6 +
        Math.sin(this.timeSec * lp.def.flickerSpeed * 1.73 + lp.phase * 2.1) * 0.4;
      const radiusMult = 1 + wave * 0.09;
      const alphaMult = 1 + wave * 0.14;
      const diameterPx = lp.def.radiusTiles * TILE_SIZE * 2 * radiusMult;
      lp.lightSprite.width = diameterPx;
      lp.lightSprite.height = diameterPx;
      lp.lightSprite.alpha = Math.max(0.22, Math.min(1, lp.def.intensity * alphaMult));
      lp.emissiveSprite.alpha = Math.max(0.5, Math.min(1, 0.82 + wave * 0.22));
    }

    // Update living biome ambient particles (butterflies, toxic swamp spores, snow, ash embers & chimney smoke!)
    this.ambientSpawnAccum += dtSec;
    if (this.ambientSpawnAccum >= 0.14) {
      this.ambientSpawnAccum = 0;
      const camTx = Math.floor(this.camX / TILE_SIZE);
      const camTy = Math.floor(this.camY / TILE_SIZE);
      const camZone = this.content.world.getZoneAt(camTx, camTy, this.currentFloor);
      const camTile = this.content.world.getTile(camTx, camTy, this.currentFloor);
      const slot = this.ambientPool.find((p) => !p.active);
      if (slot) {
        // 22% chance to puff a gentle chimney/hearth smoke wisp off a nearby visible campfire/oven/forge!
        let spawnedSmoke = false;
        if (Math.random() < 0.28 && this.smokeSources.length > 0) {
          const nearbySmoke = this.smokeSources.filter(
            (s) => Math.abs(s.xPx - this.camX) <= viewHalfW && Math.abs(s.yPx - this.camY) <= viewHalfH
          );
          if (nearbySmoke.length > 0) {
            const src = nearbySmoke[Math.floor(Math.random() * nearbySmoke.length)]!;
            slot.active = true;
            slot.kind = "smoke";
            slot.x = src.xPx + (Math.random() - 0.5) * 4;
            slot.y = src.yPx;
            slot.vx = 3.5 + Math.random() * 3.5;
            slot.vy = -10 - Math.random() * 5;
            slot.life = 0;
            slot.maxLife = 1.8 + Math.random() * 0.8;
            slot.phase = Math.random() * Math.PI * 2;
            slot.baseColor = 0xd6d8df;
            slot.sprite.tint = slot.baseColor;
            slot.sprite.blendMode = "normal";
            slot.sprite.width = 2;
            slot.sprite.height = 2;
            slot.sprite.visible = true;
            spawnedSmoke = true;
          }
        }
        if (!spawnedSmoke) {
          const rx = this.camX + (Math.random() - 0.5) * viewHalfW * 1.9;
          const ry = this.camY + (Math.random() - 0.5) * viewHalfH * 1.9;
          const rTile = this.content.world.getTile(
            Math.floor(rx / TILE_SIZE),
            Math.floor(ry / TILE_SIZE),
            this.currentFloor
          );
          const isSnowHere =
            camZone.biome === "snow" || camZone.biome === "frosthold" || rTile === TileType.Snow;
          const isSwampHere =
            camZone.biome === "swamp" ||
            rTile === TileType.SwampGround ||
            rTile === TileType.SwampWater;
          const isWasteHere =
            camZone.biome === "wasteland" || rTile === TileType.WastelandSoil;

          if (this.currentFloor < 0) {
            slot.active = true;
            slot.kind = "dust";
            slot.x = rx;
            slot.y = ry;
            slot.vx = (Math.random() - 0.5) * 4;
            slot.vy = -3 - Math.random() * 3;
            slot.life = 0;
            slot.maxLife = 3.2 + Math.random() * 1.5;
            slot.baseColor = Math.random() < 0.5 ? 0x93c5fd : 0xcbd5e1;
            slot.sprite.tint = slot.baseColor;
            slot.sprite.blendMode = "add";
            slot.sprite.width = 1.5;
            slot.sprite.height = 1.5;
            slot.sprite.visible = true;
          } else if (isSwampHere) {
            // Rising glowing neon-lime toxic marsh spores & acid gas wisps!
            slot.active = true;
            slot.kind = "spore";
            slot.x = rx;
            slot.y = ry;
            slot.vx = (Math.random() - 0.5) * 5;
            slot.vy = -7 - Math.random() * 6;
            slot.life = 0;
            slot.maxLife = 2.4 + Math.random() * 1.6;
            slot.phase = Math.random() * Math.PI * 2;
            slot.baseColor = Math.random() < 0.65 ? 0xa3ff52 : 0x5cf5b2;
            slot.sprite.tint = slot.baseColor;
            slot.sprite.blendMode = "add";
            slot.sprite.width = 2;
            slot.sprite.height = 2;
            slot.sprite.visible = true;
          } else if (isSnowHere) {
            // Drifting northern pixel snowflakes!
            slot.active = true;
            slot.kind = "snow";
            slot.x = rx;
            slot.y = this.camY - viewHalfH - 4 + Math.random() * viewHalfH * 0.8;
            slot.vx = -6 - Math.random() * 7;
            slot.vy = 14 + Math.random() * 10;
            slot.life = 0;
            slot.maxLife = 3.4 + Math.random() * 1.8;
            slot.phase = Math.random() * Math.PI * 2;
            slot.baseColor = Math.random() < 0.7 ? 0xf8fcff : 0xc7e8ff;
            slot.sprite.tint = slot.baseColor;
            slot.sprite.blendMode = "normal";
            slot.sprite.width = Math.random() < 0.4 ? 2 : 1.5;
            slot.sprite.height = slot.sprite.width;
            slot.sprite.visible = true;
          } else if (isWasteHere) {
            // Drifting scorched ash embers!
            slot.active = true;
            slot.kind = "ember";
            slot.x = rx;
            slot.y = ry;
            slot.vx = 5 + Math.random() * 7;
            slot.vy = -8 - Math.random() * 7;
            slot.life = 0;
            slot.maxLife = 2.2 + Math.random() * 1.4;
            slot.phase = Math.random() * Math.PI * 2;
            slot.baseColor = Math.random() < 0.6 ? 0xff7b24 : 0xffcf4d;
            slot.sprite.tint = slot.baseColor;
            slot.sprite.blendMode = "add";
            slot.sprite.width = 1.8;
            slot.sprite.height = 1.8;
            slot.sprite.visible = true;
          } else if (
            (rTile === TileType.Grass || camTile === TileType.Grass) &&
            Math.random() < 0.55
          ) {
            // Fluttering sunny meadow & garden butterflies!
            slot.active = true;
            slot.kind = "butterfly";
            slot.x = rx;
            slot.y = ry;
            const ang = Math.random() * Math.PI * 2;
            slot.vx = Math.cos(ang) * (8 + Math.random() * 7);
            slot.vy = Math.sin(ang) * (5 + Math.random() * 5);
            slot.life = 0;
            slot.maxLife = 3.6 + Math.random() * 2.4;
            slot.phase = Math.random() * Math.PI * 2;
            const colors = [0xffe066, 0x7dd3fc, 0xffa8c5, 0xfef08a];
            slot.baseColor = colors[Math.floor(Math.random() * colors.length)]!;
            slot.sprite.tint = slot.baseColor;
            slot.sprite.blendMode = "normal";
            slot.sprite.width = 3;
            slot.sprite.height = 2;
            slot.sprite.visible = true;
          }
        }
      }
    }

    for (const p of this.ambientPool) {
      if (!p.active) continue;
      p.life += dtSec;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      const u = p.life / p.maxLife;
      const fade = u < 0.15 ? u / 0.15 : u > 0.78 ? (1 - u) / 0.22 : 1;
      if (p.kind === "butterfly") {
        // Organic fluttering flight path + flapping pixel wings!
        p.x += (p.vx + Math.sin(this.timeSec * 3.1 + p.phase) * 9) * dtSec;
        p.y += (p.vy + Math.cos(this.timeSec * 4.7 + p.phase) * 7) * dtSec;
        const flap = Math.sin(this.timeSec * 18 + p.phase) > 0;
        p.sprite.width = flap ? 3 : 1.5;
        p.sprite.height = flap ? 2 : 2.5;
        p.sprite.alpha = fade * 0.92;
      } else if (p.kind === "spore") {
        p.x += (p.vx + Math.sin(this.timeSec * 2.4 + p.phase) * 6) * dtSec;
        p.y += p.vy * dtSec;
        p.sprite.alpha = fade * (0.55 + Math.sin(this.timeSec * 6 + p.phase) * 0.28);
      } else if (p.kind === "smoke") {
        p.x += (p.vx + Math.sin(this.timeSec * 2.0 + p.phase) * 3) * dtSec;
        p.y += p.vy * dtSec;
        const s = 2 + u * 2.6;
        p.sprite.width = s;
        p.sprite.height = s;
        p.sprite.alpha = fade * 0.36;
      } else if (p.kind === "snow") {
        p.x += (p.vx + Math.sin(this.timeSec * 2.6 + p.phase) * 6) * dtSec;
        p.y += p.vy * dtSec;
        p.sprite.alpha = fade * 0.85;
      } else {
        p.x += (p.vx + Math.sin(this.timeSec * 3.5 + p.phase) * 5) * dtSec;
        p.y += p.vy * dtSec;
        p.sprite.alpha = fade * 0.72;
      }
      p.sprite.position.set(p.x, p.y);
    }

    // Update object-pooled floating texts, slashes, sparks
    for (const ft of this.floatTextPool) {
      if (!ft.active) continue;
      ft.life += dtSec;
      if (ft.life >= ft.maxLife) {
        ft.active = false;
        ft.text.visible = false;
      } else {
        ft.y += ft.vy * dtSec;
        ft.vy *= 0.94;
        ft.text.position.set(toScreenX(ft.x), toScreenY(ft.y));
        ft.text.alpha = 1 - Math.pow(ft.life / ft.maxLife, 2);
      }
    }

    for (const sl of this.slashPool) {
      if (!sl.active) continue;
      sl.life += dtSec;
      if (sl.life >= sl.maxLife) {
        sl.active = false;
        sl.sprite.visible = false;
      } else {
        const p = sl.life / sl.maxLife;
        sl.sprite.scale.set(0.65 + p * 0.55);
        sl.sprite.alpha = (1 - p) * 0.9;
      }
    }

    for (const sp of this.sparkPool) {
      if (!sp.active) continue;
      sp.life += dtSec;
      if (sp.life >= sp.maxLife) {
        sp.active = false;
        sp.gfx.visible = false;
      } else {
        sp.x += sp.vx * dtSec;
        sp.y += sp.vy * dtSec;
        sp.vy += 90 * dtSec;
        sp.gfx.position.set(sp.x, sp.y);
        sp.gfx.alpha = 1 - sp.life / sp.maxLife;
      }
    }

    // Zone transition & HUD sync
    if (localPlayer) {
      const zone = this.content.world.getZoneAt(
        Math.floor(localPlayer.x / TILE_SIZE),
        Math.floor(localPlayer.y / TILE_SIZE),
        this.currentFloor
      );
      if (zone.id !== this.currentZoneId) {
        this.currentZoneId = zone.id;
        this.targetAmbientRgb = parseHexRgb(zone.ambientColor);
        this.onZoneEntered(zone.name, zone.biome);
      }

      this.hudSyncAccumulator += dtSec;
      if (this.hudSyncAccumulator >= 0.08) {
        this.hudSyncAccumulator = 0;
        this.onHudSync({
          zoneName: zone.name,
          zoneBiome: zone.biome,
          playerFloor: this.currentFloor,
          playerHp: localPlayer.net.hp,
          playerMaxHp: localPlayer.net.maxHp,
          playerLevel: localPlayer.net.level,
          playerTileX: localPlayer.x / TILE_SIZE,
          playerTileY: localPlayer.y / TILE_SIZE,
          isMining: localPlayer.net.action === PlayerAction.Mine,
          interactPrompt,
        });
      }
    }

    // Fade out floor-transition crossfade curtain smoothly (~220ms)
    if (this.floorFadeAlpha > 0 && this.floorFadeSprite) {
      this.floorFadeAlpha = Math.max(0, this.floorFadeAlpha - dtSec * 4.2);
      this.floorFadeSprite.alpha = this.floorFadeAlpha;
      this.floorFadeSprite.visible = this.floorFadeAlpha > 0.01;
    }

    // Smooth 0.6s ambient color lerp (Overworld #ffffff <-> Deep Cave #0e1530)
    const ambStep = 1 - Math.exp(-5.0 * dtSec);
    for (let i = 0; i < 3; i++) {
      this.ambientRgb[i] =
        this.ambientRgb[i]! + (this.targetAmbientRgb[i]! - this.ambientRgb[i]!) * ambStep;
    }

    this.worldCamera.scale.set(zoom);
    this.worldCamera.position.set(camPosX, camPosY);

    this.emissiveCamera.scale.set(zoom);
    this.emissiveCamera.position.set(camPosX, camPosY);

    // Keep uiWorldCamera at 1:1 native screen scale so titles & damage numbers are razor-sharp (zero zoom blur!)
    this.uiWorldCamera.scale.set(1);
    this.uiWorldCamera.position.set(0, 0);

    // Always keep Pass 2 half-res lightmap synced to exact viewport size (prevents bottom un-darkened strip on resize!)
    this.syncLightmapViewport();

    // Render Pass 2 Half-Res Lightmap RenderTexture!
    this.lightAmbientBg.tint = rgbToHexNum(
      this.ambientRgb[0],
      this.ambientRgb[1],
      this.ambientRgb[2]
    );
    this.lightCamera.scale.set(zoom * 0.5);
    this.lightCamera.position.set(camPosX * 0.5, camPosY * 0.5);

    this.app.renderer.render({
      container: this.lightScene,
      target: this.lightmapTex,
      clear: true,
    });
  };

  destroy(): void {
    this.destroyed = true;
    this.app.renderer?.off("resize", this.handleResize);
    window.removeEventListener("resize", this.handleResize);
    window.removeEventListener("orientationchange", this.handleResize);
    window.visualViewport?.removeEventListener("resize", this.handleResize);
    if (this.app.ticker) this.app.ticker.remove(this.tick);
    for (const rp of this.players.values()) rp.rig.destroy();
    this.players.clear();
    this.clearStaticWorld();
    this.disposeFloorGroundCache();
    this.floorFadeSprite?.destroy();
    this.floorFadeSprite = null;
    for (const sh of this.autoShadowCache.values()) sh?.texture.destroy(true);
    this.autoShadowCache.clear();
    this.worldAtlas?.destroy();
    this.paperdollAtlas?.destroy();
    this.lightmapTex?.destroy(true);
    this.app.destroy(true, { children: true });
  }
}
