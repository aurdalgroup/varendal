import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { forgePixelSprite, packSpritesheetAtlas, type ForgeOptions } from "./pipeline.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_PALETTE_PATH = resolve(__dirname, "../palette.json");

interface PaletteFile {
  name: string;
  outline: string;
  colors: string[];
}

function parseArgs(argv: string[]) {
  const opts = {
    inPath: "",
    outDir: resolve(__dirname, "../out"),
    size: 32,
    chroma: "auto" as string | "auto" | "none",
    tolerance: 0.14,
    outline: true,
    packAtlas: true,
    demo: false,
    palettePath: DEFAULT_PALETTE_PATH,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--demo") opts.demo = true;
    else if (arg === "--in" && argv[i + 1]) opts.inPath = resolve(argv[++i]!);
    else if (arg === "--out" && argv[i + 1]) opts.outDir = resolve(argv[++i]!);
    else if (arg === "--size" && argv[i + 1]) opts.size = Number(argv[++i]!);
    else if (arg === "--chroma" && argv[i + 1]) opts.chroma = argv[++i]!;
    else if (arg === "--tolerance" && argv[i + 1]) opts.tolerance = Number(argv[++i]!);
    else if (arg === "--palette" && argv[i + 1]) opts.palettePath = resolve(argv[++i]!);
    else if (arg === "--no-outline") opts.outline = false;
    else if (arg === "--no-atlas") opts.packAtlas = false;
  }
  return opts;
}

/** Synthesizes realistic high-res blurry/anti-aliased mock Nano Banana PNGs for --demo verification */
function generateDemoInputs(demoDir: string): string[] {
  mkdirSync(demoDir, { recursive: true });
  const files: string[] = [];

  // Demo 1: 256x256 anti-aliased Frost Helm on lime chroma backdrop with edge halos & orphan speckles
  const helm = new PNG({ width: 256, height: 256 });
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const idx = (y * 256 + x) * 4;
      const dx = (x - 128) / 68;
      const dy = (y - 140) / 64;
      const dist = Math.hypot(dx, dy);
      const leftHorn = Math.hypot((x - 58) / 28, (y - 84) / 36) < 0.7;
      const rightHorn = Math.hypot((x - 198) / 28, (y - 84) / 36) < 0.7;

      if (dist < 1.0 || leftHorn || rightHorn) {
        const shade = Math.max(0, Math.min(1, 1 - (y - 60) / 160));
        helm.data[idx] = Math.round(35 + shade * 85);
        helm.data[idx + 1] = Math.round(110 + shade * 120);
        helm.data[idx + 2] = Math.round(180 + shade * 70);
        helm.data[idx + 3] = 255;
      } else {
        // Chroma green backdrop with slight AI compression noise
        helm.data[idx] = 28 + ((x * 7 + y) % 8);
        helm.data[idx + 1] = 236 - ((x + y * 3) % 10);
        helm.data[idx + 2] = 44 + ((x * 3) % 8);
        helm.data[idx + 3] = 255;
      }
    }
  }
  const helmPath = join(demoDir, "nano_banana_frost_helm.png");
  writeFileSync(helmPath, PNG.sync.write(helm));
  files.push(helmPath);

  // Demo 2: 256x256 Glowing Runeblade on magenta chroma backdrop
  const sword = new PNG({ width: 256, height: 256 });
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const idx = (y * 256 + x) * 4;
      const onBlade = Math.abs(x + y - 256) < 16 && x > 68 && x < 216;
      const onGuard = Math.abs(x - y - 10) < 44 && Math.abs(x + y - 170) < 12;
      const onHilt = Math.abs(x + y - 256) < 9 && x <= 74 && x >= 44;

      if (onBlade) {
        sword.data[idx] = 245;
        sword.data[idx + 1] = 115 + Math.round((x / 256) * 110);
        sword.data[idx + 2] = 45;
        sword.data[idx + 3] = 255;
      } else if (onGuard) {
        sword.data[idx] = 225;
        sword.data[idx + 1] = 190;
        sword.data[idx + 2] = 85;
        sword.data[idx + 3] = 255;
      } else if (onHilt) {
        sword.data[idx] = 105;
        sword.data[idx + 1] = 65;
        sword.data[idx + 2] = 40;
        sword.data[idx + 3] = 255;
      } else {
        sword.data[idx] = 242;
        sword.data[idx + 1] = 20;
        sword.data[idx + 2] = 238;
        sword.data[idx + 3] = 255;
      }
    }
  }
  const swordPath = join(demoDir, "nano_banana_inferno_blade.png");
  writeFileSync(swordPath, PNG.sync.write(sword));
  files.push(swordPath);

  return files;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const paletteFile = JSON.parse(readFileSync(args.palettePath, "utf8")) as PaletteFile;

  let inputFiles: string[] = [];
  if (args.demo) {
    const demoDir = join(args.outDir, "demo-raw");
    inputFiles = generateDemoInputs(demoDir);
    console.log(`[asset-forge] Generated ${inputFiles.length} mock Nano Banana inputs in ${demoDir}`);
  } else if (args.inPath) {
    const st = statSync(args.inPath);
    if (st.isDirectory()) {
      inputFiles = readdirSync(args.inPath)
        .filter((f) => extname(f).toLowerCase() === ".png")
        .map((f) => join(args.inPath, f));
    } else {
      inputFiles = [args.inPath];
    }
  } else {
    console.log(`Varendal Asset Forge — Nano Banana -> Palette-Locked Pixel Sprites & PixiJS Atlas
Usage:
  pnpm forge --demo
  pnpm forge --in <file-or-dir> --out <dir> [--size 32] [--chroma auto|#00ff00] [--no-outline] [--no-atlas]`);
    process.exit(0);
  }

  mkdirSync(args.outDir, { recursive: true });
  const forgeOpts: ForgeOptions = {
    targetWidth: args.size,
    targetHeight: args.size,
    paletteHexes: paletteFile.colors,
    outlineHex: paletteFile.outline,
    enableOutline: args.outline,
    chromaHex: args.chroma,
    chromaTolerance: args.tolerance,
    footBaselinePadding: args.size === 32 ? 4 : 1,
  };

  console.log(
    `[asset-forge] Palette: ${paletteFile.name} (${paletteFile.colors.length} colors) | Target: ${args.size}x${args.size} | Chroma: ${args.chroma}`
  );

  const forgedSprites: Array<{ name: string; png: PNG }> = [];
  for (const file of inputFiles) {
    const rawBuf = readFileSync(file);
    const inputPng = PNG.sync.read(rawBuf);
    const { png, stats } = forgePixelSprite(inputPng, forgeOpts);
    const base = basename(file, extname(file));
    const outFile = join(args.outDir, `${base}_${args.size}x${args.size}.png`);
    writeFileSync(outFile, PNG.sync.write(png));
    forgedSprites.push({ name: base, png });
    console.log(
      `  ✓ ${base}: ${stats.inputDimensions} -> ${stats.outputDimensions} | bgRemoved=${stats.bgPixelsRemoved} | speckles=${stats.specklesRemoved} | outline=${stats.outlinePixelsAdded}px | colors=${stats.uniqueColorsOut}`
    );
  }

  if (args.packAtlas && forgedSprites.length > 0) {
    const { atlasPng, atlasJson } = packSpritesheetAtlas(forgedSprites, "atlas.png");
    const atlasPngPath = join(args.outDir, "atlas.png");
    const atlasJsonPath = join(args.outDir, "atlas.json");
    writeFileSync(atlasPngPath, PNG.sync.write(atlasPng));
    writeFileSync(atlasJsonPath, JSON.stringify(atlasJson, null, 2) + "\n", "utf8");
    console.log(
      `[asset-forge] Packed PixiJS v8 atlas (${atlasPng.width}x${atlasPng.height}) -> ${atlasPngPath} & ${atlasJsonPath}`
    );
  }
}

main();
