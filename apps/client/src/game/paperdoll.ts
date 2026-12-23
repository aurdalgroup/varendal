import { Container, Sprite, Texture } from "pixi.js";
import type { CosmeticDef, DyePalette } from "@varendal/content-schema";
import { Direction, PlayerAction, type CosmeticLoadout } from "@varendal/shared";
import { DYE_MASK, PaletteDyeFilter } from "./dyeFilter.js";
import {
  applyPixelOutline,
  canvasToNearestTexture,
  drawPixelOvalShadow,
  makeCanvas,
  px,
} from "./pixelArtFactory.js";

/**
 * 32x32 Hybrid Socket-Anchored Modular Paperdoll System.
 * Compact chibi hero (~14x22 px) anchored at (16, 28) foot-center with per-frame
 * pixel socket anchors (head, torso, cape, mainHand, offHand).
 * Dyeable sprites are authored in DYE_MASK indexed tones and recolored on GPU
 * via PaletteDyeFilter; glowing weapons/crowns emit into Pass 3 Emissive Overlay!
 */
export interface PaperdollAtlas {
  body: Record<string, [Texture, Texture]>; // dirKey -> [frame0, frame1]
  helms: Record<string, Record<string, Texture>>;
  helmsEmissive: Record<string, Texture>;
  chests: Record<string, Record<string, Texture>>;
  capes: Record<string, Record<string, Texture>>;
  capesEmissive: Record<string, Texture>;
  weapons: Record<string, Texture>;
  weaponsEmissive: Record<string, Texture>;
  pickaxe: Texture;
  shields: Record<string, Texture>;
  shieldsEmissive: Record<string, Texture>;
  destroy(): void;
}

function makeBodyFrame(dir: "down" | "up" | "side", stride: number): Texture {
  const c = makeCanvas(32, 32, (ctx) => {
    const bob = stride === 1 ? -1 : 0;
    // Pixelated rounded shadow with fading edge pixels under feet
    drawPixelOvalShadow(ctx, 9, 25, 14, 6);

    // Boots (alternating stride)
    const leftLegY = stride === 1 ? 23 : 24;
    const rightLegY = stride === 1 ? 24 : 23;
    if (dir === "side") {
      px(ctx, 12 + stride, leftLegY, "#593822", 4, 4);
      px(ctx, 16 - stride, rightLegY, "#754c30", 4, 4);
    } else {
      px(ctx, 11, leftLegY, "#593822", 4, 4);
      px(ctx, 17, rightLegY, "#754c30", 4, 4);
    }

    // Under-tunic & arms
    px(ctx, 11, 16 + bob, "#3b4254", 10, 8);
    // Skin hands
    px(ctx, 9, 19 + bob, "#f2c19c", 2, 3);
    px(ctx, 21, 19 + bob, "#f2c19c", 2, 3);

    // Head (chibi proportions matching Pwntus in docs/reference/03!)
    px(ctx, 11, 8 + bob, "#f2c19c", 10, 8);
    px(ctx, 12, 9 + bob, "#ffdac0", 6, 4);

    // Hair & face depending on direction
    if (dir === "up") {
      px(ctx, 11, 7 + bob, "#4d3324", 10, 7);
      px(ctx, 12, 8 + bob, "#6b4732", 7, 3);
    } else if (dir === "side") {
      px(ctx, 11, 7 + bob, "#4d3324", 8, 4);
      px(ctx, 18, 12 + bob, "#18141c", 2, 2); // eye facing right
    } else {
      px(ctx, 11, 7 + bob, "#4d3324", 10, 3);
      px(ctx, 13, 12 + bob, "#18141c", 2, 2);
      px(ctx, 17, 12 + bob, "#18141c", 2, 2);
    }
  });
  applyPixelOutline(c);
  return canvasToNearestTexture(c);
}

function makeHelm(style: string, dir: "down" | "up" | "side"): Texture {
  const c = makeCanvas(32, 32, (ctx) => {
    if (style === "none") return;
    if (style === "horned") {
      // Iconic CoA winged-horn frost/vanguard helm!
      px(ctx, 10, 6, DYE_MASK.MID, 12, 7);
      px(ctx, 11, 5, DYE_MASK.HIGHLIGHT, 10, 4);
      px(ctx, 12, 5, DYE_MASK.ACCENT, 4, 2);
      if (dir === "down") {
        // Open visor revealing face eyes
        ctx.clearRect(12, 11, 8, 3);
        px(ctx, 15, 10, DYE_MASK.SHADOW, 2, 3);
      } else if (dir === "side") {
        ctx.clearRect(17, 11, 4, 3);
      }
      // Side wings / horns
      px(ctx, 7, 5, DYE_MASK.ACCENT, 3, 2);
      px(ctx, 8, 7, DYE_MASK.HIGHLIGHT, 2, 2);
      px(ctx, 22, 5, DYE_MASK.ACCENT, 3, 2);
      px(ctx, 22, 7, DYE_MASK.HIGHLIGHT, 2, 2);
    } else if (style === "crown") {
      px(ctx, 10, 6, DYE_MASK.MID, 12, 4);
      px(ctx, 10, 4, DYE_MASK.ACCENT, 2, 3);
      px(ctx, 15, 3, DYE_MASK.ACCENT, 2, 4);
      px(ctx, 20, 4, DYE_MASK.ACCENT, 2, 3);
      px(ctx, 15, 7, "#38d9ff", 2, 2);
    } else if (style === "hood") {
      px(ctx, 9, 5, DYE_MASK.SHADOW, 14, 10);
      px(ctx, 10, 6, DYE_MASK.MID, 12, 8);
      px(ctx, 12, 6, DYE_MASK.HIGHLIGHT, 6, 3);
      if (dir === "down") ctx.clearRect(12, 10, 8, 4);
      if (dir === "side") ctx.clearRect(17, 10, 4, 4);
    }
  });
  applyPixelOutline(c);
  return canvasToNearestTexture(c);
}

function makeChest(style: string, dir: "down" | "up" | "side"): Texture {
  const c = makeCanvas(32, 32, (ctx) => {
    if (style === "plate") {
      // Pauldrons + breastplate + armored greaves
      px(ctx, 9, 16, DYE_MASK.MID, 14, 4);
      px(ctx, 10, 15, DYE_MASK.HIGHLIGHT, 12, 3);
      px(ctx, 11, 16, DYE_MASK.MID, 10, 8);
      px(ctx, 12, 17, DYE_MASK.HIGHLIGHT, 8, 3);
      px(ctx, 14, 18, DYE_MASK.ACCENT, 4, 2);
      // Belt
      px(ctx, 11, 21, DYE_MASK.SHADOW, 10, 2);
      px(ctx, 15, 21, "#f0c94d", 2, 2);
      // Leg plates
      px(ctx, 11, 23, DYE_MASK.MID, 4, 2);
      px(ctx, 17, 23, DYE_MASK.MID, 4, 2);
    } else if (style === "robe") {
      px(ctx, 10, 16, DYE_MASK.SHADOW, 12, 9);
      px(ctx, 11, 16, DYE_MASK.MID, 10, 8);
      px(ctx, 14, 16, DYE_MASK.ACCENT, 4, 8);
      if (dir === "side") {
        px(ctx, 13, 16, DYE_MASK.HIGHLIGHT, 5, 6);
      }
    } else {
      // Shadow Scale Mail
      px(ctx, 9, 15, DYE_MASK.SHADOW, 14, 9);
      px(ctx, 10, 16, DYE_MASK.MID, 12, 7);
      px(ctx, 11, 17, DYE_MASK.HIGHLIGHT, 3, 2);
      px(ctx, 18, 17, DYE_MASK.HIGHLIGHT, 3, 2);
      px(ctx, 13, 20, DYE_MASK.ACCENT, 6, 2);
    }
  });
  applyPixelOutline(c);
  return canvasToNearestTexture(c);
}

function makeCape(style: string, dir: "down" | "up" | "side"): Texture {
  const c = makeCanvas(32, 32, (ctx) => {
    if (style === "none") return;
    if (style === "royal") {
      if (dir === "side") {
        px(ctx, 6, 15, DYE_MASK.SHADOW, 7, 11);
        px(ctx, 7, 16, DYE_MASK.MID, 5, 9);
        px(ctx, 7, 24, DYE_MASK.ACCENT, 5, 2);
      } else {
        px(ctx, 9, 15, DYE_MASK.SHADOW, 14, 11);
        px(ctx, 10, 16, DYE_MASK.MID, 12, 9);
        px(ctx, 11, 24, DYE_MASK.ACCENT, 10, 2);
      }
    } else if (style === "wings") {
      // Stylized drakeling wings behind shoulders
      px(ctx, 3, 10, DYE_MASK.SHADOW, 7, 10);
      px(ctx, 4, 11, DYE_MASK.MID, 5, 7);
      px(ctx, 5, 11, DYE_MASK.ACCENT, 2, 4);
      px(ctx, 22, 10, DYE_MASK.SHADOW, 7, 10);
      px(ctx, 23, 11, DYE_MASK.MID, 5, 7);
      px(ctx, 25, 11, DYE_MASK.ACCENT, 2, 4);
    }
  });
  applyPixelOutline(c);
  return canvasToNearestTexture(c);
}

function makeWeapon(style: string): { base: Texture; emissive?: Texture } {
  const colors: Record<string, { blade: string; edge: string; glow?: string }> = {
    glacial: { blade: "#1e78e8", edge: "#9ceeff", glow: "#38d9ff" },
    inferno: { blade: "#d93b14", edge: "#ffd166", glow: "#ff6b2b" },
    void: { blade: "#8b1fe8", edge: "#f5b8ff", glow: "#d946ef" },
    emerald: { blade: "#169c46", edge: "#bbf7d0", glow: "#4ade80" },
    steel: { blade: "#8f9eb3", edge: "#f1f5f9" },
  };
  const cfg = colors[style] ?? colors.steel!;

  // 20x20 sprite anchored at hilt (4, 15) pointing up-right diagonally!
  const baseCanvas = makeCanvas(22, 22, (ctx) => {
    for (let i = 0; i < 12; i++) {
      px(ctx, 6 + i, 13 - i, cfg.blade, 3, 3);
      px(ctx, 7 + i, 13 - i, cfg.edge, 1, 2);
    }
    // Crossguard & hilt
    px(ctx, 4, 12, "#e0c26e", 6, 2);
    px(ctx, 6, 14, "#e0c26e", 2, 4);
    px(ctx, 3, 15, "#6b4226", 3, 3);
  });
  applyPixelOutline(baseCanvas);

  let emissive: Texture | undefined;
  if (cfg.glow) {
    const emCanvas = makeCanvas(22, 22, (ctx) => {
      for (let i = 1; i < 12; i++) {
        px(ctx, 6 + i, 13 - i, cfg.glow!, 3, 3);
        px(ctx, 7 + i, 13 - i, "#ffffff", 1, 1);
      }
    });
    emissive = canvasToNearestTexture(emCanvas);
  }

  return { base: canvasToNearestTexture(baseCanvas), emissive };
}

function makePickaxeSprite(): Texture {
  const c = makeCanvas(20, 20, (ctx) => {
    for (let i = 0; i < 10; i++) {
      px(ctx, 4 + i, 14 - i, "#8c5932", 2, 2);
    }
    px(ctx, 8, 3, "#9eb0c4", 8, 3);
    px(ctx, 14, 5, "#9eb0c4", 3, 6);
    px(ctx, 9, 4, "#e2edf7", 5, 1);
  });
  applyPixelOutline(c);
  return canvasToNearestTexture(c);
}

function makeShield(style: string): { base: Texture; emissive?: Texture } {
  const c = makeCanvas(12, 14, (ctx) => {
    if (style === "none") return;
    if (style === "kite") {
      px(ctx, 2, 2, DYE_MASK.SHADOW, 8, 9);
      px(ctx, 3, 3, DYE_MASK.MID, 6, 7);
      px(ctx, 4, 3, DYE_MASK.HIGHLIGHT, 4, 3);
      px(ctx, 5, 5, DYE_MASK.ACCENT, 2, 4);
      px(ctx, 4, 11, DYE_MASK.SHADOW, 4, 2);
    } else {
      px(ctx, 2, 3, DYE_MASK.SHADOW, 8, 8);
      px(ctx, 3, 4, DYE_MASK.MID, 6, 6);
      px(ctx, 5, 6, "#38d9ff", 2, 2);
    }
  });
  applyPixelOutline(c);
  let emissive: Texture | undefined;
  if (style === "round") {
    emissive = canvasToNearestTexture(
      makeCanvas(12, 14, (ctx) => {
        px(ctx, 5, 6, "#38d9ff", 2, 2);
      })
    );
  }
  return { base: canvasToNearestTexture(c), emissive };
}

export function buildPaperdollAtlas(): PaperdollAtlas {
  const dirs: Array<"down" | "up" | "side"> = ["down", "up", "side"];
  const body: Record<string, [Texture, Texture]> = {};
  for (const d of dirs) {
    body[d] = [makeBodyFrame(d, 0), makeBodyFrame(d, 1)];
  }

  const helms: Record<string, Record<string, Texture>> = {};
  for (const s of ["horned", "crown", "hood", "none"]) {
    helms[s] = {};
    for (const d of dirs) helms[s]![d] = makeHelm(s, d);
  }
  const helmsEmissive: Record<string, Texture> = {
    crown: canvasToNearestTexture(
      makeCanvas(32, 32, (ctx) => {
        px(ctx, 15, 7, "#38d9ff", 2, 2);
      })
    ),
  };

  const chests: Record<string, Record<string, Texture>> = {};
  for (const s of ["plate", "robe", "scale"]) {
    chests[s] = {};
    for (const d of dirs) chests[s]![d] = makeChest(s, d);
  }

  const capes: Record<string, Record<string, Texture>> = {};
  for (const s of ["royal", "wings", "none"]) {
    capes[s] = {};
    for (const d of dirs) capes[s]![d] = makeCape(s, d);
  }
  const capesEmissive: Record<string, Texture> = {
    wings: canvasToNearestTexture(
      makeCanvas(32, 32, (ctx) => {
        px(ctx, 5, 11, "#ff8844", 2, 4);
        px(ctx, 25, 11, "#ff8844", 2, 4);
      })
    ),
  };

  const weapons: Record<string, Texture> = {};
  const weaponsEmissive: Record<string, Texture> = {};
  for (const s of ["glacial", "inferno", "void", "emerald", "steel"]) {
    const built = makeWeapon(s);
    weapons[s] = built.base;
    if (built.emissive) weaponsEmissive[s] = built.emissive;
  }

  const shields: Record<string, Texture> = {};
  const shieldsEmissive: Record<string, Texture> = {};
  for (const s of ["kite", "round", "none"]) {
    const built = makeShield(s);
    shields[s] = built.base;
    if (built.emissive) shieldsEmissive[s] = built.emissive;
  }

  const pickaxe = makePickaxeSprite();

  return {
    body,
    helms,
    helmsEmissive,
    chests,
    capes,
    capesEmissive,
    weapons,
    weaponsEmissive,
    pickaxe,
    shields,
    shieldsEmissive,
    destroy() {
      Object.values(body).forEach(([a, b]) => {
        a.destroy(true);
        b.destroy(true);
      });
      Object.values(helms).forEach((m) => Object.values(m).forEach((t) => t.destroy(true)));
      Object.values(helmsEmissive).forEach((t) => t.destroy(true));
      Object.values(chests).forEach((m) => Object.values(m).forEach((t) => t.destroy(true)));
      Object.values(capes).forEach((m) => Object.values(m).forEach((t) => t.destroy(true)));
      Object.values(capesEmissive).forEach((t) => t.destroy(true));
      Object.values(weapons).forEach((t) => t.destroy(true));
      Object.values(weaponsEmissive).forEach((t) => t.destroy(true));
      Object.values(shields).forEach((t) => t.destroy(true));
      Object.values(shieldsEmissive).forEach((t) => t.destroy(true));
      pickaxe.destroy(true);
    },
  };
}

/**
 * Live 32x32 Modular Paperdoll view with GPU PaletteDyeFilter + synced Pass 3 Emissive twin!
 */
export class PaperdollRig {
  readonly root = new Container();
  readonly emissiveRoot = new Container();

  private rigFlip = new Container();
  private emissiveFlip = new Container();
  private dyeContainer = new Container();

  private capeSprite = new Sprite();
  private bodySprite = new Sprite();
  private chestSprite = new Sprite();
  private helmSprite = new Sprite();
  private shieldSprite = new Sprite();
  private weaponSprite = new Sprite();

  private weaponEmissive = new Sprite();
  private helmEmissive = new Sprite();
  private capeEmissive = new Sprite();
  private weaponAura = new Sprite();

  private dyeFilter: PaletteDyeFilter;
  private lastLoadoutKey = "";
  private swingTimer = 0;

  constructor(
    private atlas: PaperdollAtlas,
    radialLightTex: Texture,
    initialRamp: [string, string, string, string]
  ) {
    this.dyeFilter = new PaletteDyeFilter(initialRamp);

    // Anchor paperdoll at foot-center (16, 28)
    for (const s of [
      this.capeSprite,
      this.bodySprite,
      this.chestSprite,
      this.helmSprite,
      this.helmEmissive,
      this.capeEmissive,
    ]) {
      s.anchor.set(0.5, 28 / 32);
    }

    this.shieldSprite.anchor.set(0.5, 0.5);
    this.weaponSprite.anchor.set(4 / 22, 16 / 22);
    this.weaponEmissive.anchor.set(4 / 22, 16 / 22);

    this.weaponAura.texture = radialLightTex;
    this.weaponAura.anchor.set(0.5, 0.5);
    this.weaponAura.blendMode = "add";

    // Dyeable parts live inside dyeContainer with ONE single GPU PaletteDyeFilter!
    this.dyeContainer.filters = [this.dyeFilter];
    this.dyeContainer.addChild(this.capeSprite, this.chestSprite, this.helmSprite, this.shieldSprite);

    // Build ordered layer stack
    this.rigFlip.addChild(this.bodySprite, this.dyeContainer, this.weaponSprite);
    this.root.addChild(this.rigFlip);

    // Pass 3 Emissive twin (rendered ABOVE the darkness lightmap with 'add' blend mode!)
    this.emissiveFlip.addChild(
      this.weaponAura,
      this.capeEmissive,
      this.helmEmissive,
      this.weaponEmissive
    );
    this.emissiveRoot.addChild(this.emissiveFlip);
  }

  triggerSwing(): void {
    this.swingTimer = 0.28;
  }

  update(params: {
    dtSec: number;
    timeSec: number;
    xPx: number;
    yPx: number;
    facing: Direction;
    action: PlayerAction;
    loadout: CosmeticLoadout;
    cosmeticsById: Map<string, CosmeticDef>;
    dyesById: Map<string, DyePalette>;
  }): { weaponGlowHex: string | null; weaponGlowIntensity: number } {
    const { dtSec, timeSec, xPx, yPx, facing, action, loadout, cosmeticsById, dyesById } = params;

    // Keep smooth floating-point world coordinates (nearest-neighbor textures stay crisp without 3px stepping!)
    this.root.position.set(xPx, yPx);
    this.emissiveRoot.position.set(xPx, yPx);

    if (this.swingTimer > 0) {
      this.swingTimer = Math.max(0, this.swingTimer - dtSec);
    }

    const helmDef = cosmeticsById.get(loadout.helmId);
    const chestDef = cosmeticsById.get(loadout.chestId);
    const capeDef = cosmeticsById.get(loadout.capeId);
    const weaponDef = cosmeticsById.get(loadout.weaponId);
    const shieldDef = cosmeticsById.get(loadout.shieldId);
    const dyeDef = dyesById.get(loadout.dyeId);

    const loadoutKey = `${loadout.helmId}|${loadout.chestId}|${loadout.capeId}|${loadout.weaponId}|${loadout.shieldId}|${loadout.dyeId}`;
    if (loadoutKey !== this.lastLoadoutKey) {
      this.lastLoadoutKey = loadoutKey;
      if (dyeDef) {
        this.dyeFilter.setRamp(dyeDef.ramp);
      }
    }

    const dirKey: "down" | "up" | "side" =
      facing === Direction.Up
        ? "up"
        : facing === Direction.Down
        ? "down"
        : "side";
    const flipX = facing === Direction.Left ? -1 : 1;
    this.rigFlip.scale.x = flipX;
    this.emissiveFlip.scale.x = flipX;

    const isMoving = action === PlayerAction.Walk;
    const stride = isMoving ? (Math.floor(timeSec * 8) % 2) : 0;
    const bobY = stride === 1 ? -1 : 0;

    // Assign directional textures
    this.bodySprite.texture = this.atlas.body[dirKey]![stride]!;

    const helmStyle = helmDef?.styleKey ?? "none";
    this.helmSprite.visible = helmStyle !== "none";
    this.helmSprite.texture = this.atlas.helms[helmStyle]?.[dirKey] ?? Texture.EMPTY;
    this.helmSprite.position.set(0, bobY);

    const chestStyle = chestDef?.styleKey ?? "plate";
    this.chestSprite.texture = this.atlas.chests[chestStyle]?.[dirKey] ?? Texture.EMPTY;
    this.chestSprite.position.set(0, bobY);

    const capeStyle = capeDef?.styleKey ?? "none";
    this.capeSprite.visible = capeStyle !== "none";
    this.capeSprite.texture = this.atlas.capes[capeStyle]?.[dirKey] ?? Texture.EMPTY;
    this.capeSprite.position.set(0, bobY);
    // Keep cape behind body when facing down/side, over back when facing up!
    if (dirKey === "up") {
      this.dyeContainer.setChildIndex(this.capeSprite, this.dyeContainer.children.length - 1);
    } else {
      this.dyeContainer.setChildIndex(this.capeSprite, 0);
    }

    const shieldStyle = shieldDef?.styleKey ?? "none";
    this.shieldSprite.visible = shieldStyle !== "none";
    this.shieldSprite.texture = this.atlas.shields[shieldStyle] ?? Texture.EMPTY;
    this.shieldSprite.position.set(dirKey === "side" ? -4 : -7, -9 + bobY);

    // Per-frame mainHand socket (weapon OR pickaxe when auto-mining!)
    const isMining = action === PlayerAction.Mine;
    const weaponStyle = weaponDef?.styleKey ?? "glacial";
    this.weaponSprite.texture = isMining
      ? this.atlas.pickaxe
      : this.atlas.weapons[weaponStyle] ?? this.atlas.weapons.glacial!;

    let handX = dirKey === "side" ? 5 : 7;
    let handY = -9 + bobY;
    let weaponRot = 0;

    if (isMining) {
      const chop = Math.sin(timeSec * 12);
      weaponRot = -0.35 + chop * 0.75;
    } else if (this.swingTimer > 0 || action === PlayerAction.Attack) {
      const t = this.swingTimer > 0 ? 1 - this.swingTimer / 0.28 : (timeSec * 6) % 1;
      weaponRot = -1.1 + t * 2.5;
      handX += Math.sin(t * Math.PI) * 3;
    } else if (isMoving) {
      weaponRot = Math.sin(timeSec * 8) * 0.14;
    }

    this.weaponSprite.position.set(handX, handY);
    this.weaponSprite.rotation = weaponRot;

    // Pass 3 Emissive weapon + crown + wings synced to exact socket coordinates!
    const emWeaponTex = !isMining ? this.atlas.weaponsEmissive[weaponStyle] : undefined;
    if (emWeaponTex && weaponDef?.emissiveHex) {
      this.weaponEmissive.visible = true;
      this.weaponEmissive.texture = emWeaponTex;
      this.weaponEmissive.position.set(handX, handY);
      this.weaponEmissive.rotation = weaponRot;
      const pulse = 0.75 + Math.sin(timeSec * 5.2) * 0.2;
      this.weaponEmissive.alpha = pulse;

      this.weaponAura.visible = true;
      this.weaponAura.tint = parseInt(weaponDef.emissiveHex.replace("#", ""), 16);
      this.weaponAura.position.set(handX + 5, handY - 5);
      const auraScale = (0.34 + Math.sin(timeSec * 4.5) * 0.04) * (weaponDef.glowIntensity ?? 1);
      this.weaponAura.scale.set(auraScale);
      this.weaponAura.alpha = 0.55;
    } else {
      this.weaponEmissive.visible = false;
      this.weaponAura.visible = false;
    }

    const emHelm = this.atlas.helmsEmissive[helmStyle];
    if (emHelm && helmStyle !== "none") {
      this.helmEmissive.visible = true;
      this.helmEmissive.texture = emHelm;
      this.helmEmissive.position.set(0, bobY);
    } else {
      this.helmEmissive.visible = false;
    }

    const emCape = this.atlas.capesEmissive[capeStyle];
    if (emCape && capeStyle !== "none") {
      this.capeEmissive.visible = true;
      this.capeEmissive.texture = emCape;
      this.capeEmissive.position.set(0, bobY);
    } else {
      this.capeEmissive.visible = false;
    }

    return {
      weaponGlowHex: !isMining ? (weaponDef?.emissiveHex ?? null) : null,
      weaponGlowIntensity: weaponDef?.glowIntensity ?? 0.9,
    };
  }

  destroy(): void {
    this.root.destroy({ children: true });
    this.emissiveRoot.destroy({ children: true });
  }
}
