export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface OklabColor {
  L: number;
  a: number;
  b: number;
}

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/** Convert 8-bit sRGB into Björn Ottosson's perceptual Oklab color space */
export function rgbToOklab(r: number, g: number, b: number): OklabColor {
  const lr = srgbToLinear(r);
  const lg = srgbToLinear(g);
  const lb = srgbToLinear(b);

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);

  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

export function oklabDistSq(c1: OklabColor, c2: OklabColor): number {
  const dL = c1.L - c2.L;
  const da = c1.a - c2.a;
  const db = c1.b - c2.b;
  return dL * dL + da * da + db * db;
}

export function hexToRgb(hex: string): RgbColor {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export interface PaletteEntry {
  hex: string;
  rgb: RgbColor;
  lab: OklabColor;
}

export function buildOklabPalette(hexColors: string[]): PaletteEntry[] {
  return hexColors.map((hex) => {
    const rgb = hexToRgb(hex);
    return { hex, rgb, lab: rgbToOklab(rgb.r, rgb.g, rgb.b) };
  });
}

export function nearestPaletteColor(
  r: number,
  g: number,
  b: number,
  palette: PaletteEntry[]
): PaletteEntry {
  const lab = rgbToOklab(r, g, b);
  let best = palette[0]!;
  let bestDist = Infinity;
  for (const entry of palette) {
    const d = oklabDistSq(lab, entry.lab);
    if (d < bestDist) {
      bestDist = d;
      best = entry;
    }
  }
  return best;
}
