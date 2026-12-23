import test from "node:test";
import assert from "node:assert/strict";
import { PNG } from "pngjs";
import { forgePixelSprite } from "./pipeline.js";

const TEST_PALETTE = [
  "#141118",
  "#472d1c",
  "#7a4e2d",
  "#b88456",
  "#e0c279",
  "#f0c432",
  "#ffffff",
];

function fillRect(
  png: PNG,
  x0: number,
  y0: number,
  w: number,
  h: number,
  r: number,
  g: number,
  b: number,
  a = 255
) {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (x < 0 || y < 0 || x >= png.width || y >= png.height) continue;
      const i = (y * png.width + x) * 4;
      png.data[i] = r;
      png.data[i + 1] = g;
      png.data[i + 2] = b;
      png.data[i + 3] = a;
    }
  }
}

function countHorizontalIslandsInFrame(frame: PNG): number {
  let islands = 0;
  let inIsland = false;
  for (let x = 0; x < frame.width; x++) {
    let hasPixel = false;
    for (let y = 0; y < frame.height; y++) {
      if (frame.data[(y * frame.width + x) * 4 + 3]! > 128) {
        hasPixel = true;
        break;
      }
    }
    if (hasPixel && !inIsland) {
      islands++;
      inIsland = true;
    } else if (!hasPixel) {
      inIsland = false;
    }
  }
  return islands;
}

test("Auto-slicer rescues a 4-column AI sheet requested as 2x3 (4dir_mirror) into 1 centered sprite per cell", () => {
  // Reproduces the exact Training Dummy bug: AI returned 4 columns x 3 rows on lime-green chroma!
  const sheet = new PNG({ width: 512, height: 384 });
  fillRect(sheet, 0, 0, 512, 384, 0, 255, 0, 255);

  for (let row = 0; row < 3; row++) {
    const ry = 26 + row * 124;
    for (let col = 0; col < 4; col++) {
      const cx = 36 + col * 124;
      // Draw a distinct wooden dummy figure in each of the 4 columns
      fillRect(sheet, cx + 10, ry + 18, 36, 62, 184, 132, 86, 255);
      fillRect(sheet, cx + 16, ry + 4, 24, 16, 240, 196, 50, 255);
    }
  }

  const forged = forgePixelSprite(sheet, {
    targetWidth: 32,
    targetHeight: 32,
    paletteHexes: TEST_PALETTE,
    outlineHex: "#141118",
    enableOutline: true,
    chromaHex: "#00ff00",
    chromaTolerance: 0.18,
    footBaselinePadding: 2,
    sheetCols: 2,
    sheetRows: 3,
    directionalMode: "4dir_mirror",
    uniformScale: true,
  });

  assert.equal(forged.sheetCols, 2);
  assert.equal(forged.sheetRows, 4);
  assert.equal(forged.frames.length, 8);
  assert.ok(forged.stats.detectedGrid?.includes("4x3"), "Should report detected 4x3 grid");

  for (let i = 0; i < forged.frames.length; i++) {
    const f = forged.frames[i]!;
    const islands = countHorizontalIslandsInFrame(f);
    assert.equal(
      islands,
      1,
      `Frame ${i} must contain exactly 1 centered sprite, never 2 split halves (found ${islands})`
    );
    // Center column x=16 MUST have opaque pixels (proving sprite isn't split to left/right edges!)
    let centerOpaque = 0;
    for (let y = 0; y < f.height; y++) {
      if (f.data[(y * f.width + 16) * 4 + 3]! > 128) centerOpaque++;
    }
    assert.ok(centerOpaque >= 10, `Frame ${i} center x=16 should be filled, got ${centerOpaque}px`);
  }
});

test("Native RGBA transparent PNG (Nano Banana 3) preserves foreground colors cleanly", () => {
  const png = new PNG({ width: 128, height: 128 });
  png.data.fill(0); // Native transparent background
  // Draw a bright lime-green slime right on transparent alpha (must NOT be keyed out!)
  fillRect(png, 34, 40, 60, 56, 36, 210, 72, 255);

  const forged = forgePixelSprite(png, {
    targetWidth: 16,
    targetHeight: 16,
    paletteHexes: ["#141118", "#248f48", "#43c765", "#8bf09e"],
    outlineHex: "#141118",
    enableOutline: true,
    chromaHex: "#00ff00", // Even if lime-green chroma is selected, native alpha PNG is preserved!
    chromaTolerance: 0.18,
    footBaselinePadding: 1,
    sheetCols: 1,
    sheetRows: 1,
  });

  let opaque = 0;
  for (let i = 3; i < forged.png.data.length; i += 4) {
    if (forged.png.data[i]! > 128) opaque++;
  }
  assert.ok(opaque >= 40, `Expected green slime pixels preserved on native RGBA, got ${opaque}`);
});

test("4-frame flying mob sheet (4x3 -> 4x4) supports center alignment & strips enclosed chroma holes", () => {
  const sheet = new PNG({ width: 512, height: 384 });
  fillRect(sheet, 0, 0, 512, 384, 0, 255, 0, 255);

  for (let row = 0; row < 3; row++) {
    const ry = 20 + row * 124;
    for (let col = 0; col < 4; col++) {
      const cx = 18 + col * 124;
      // Draw a bat silhouette with an enclosed interior lime-green pocket between wing & ear!
      fillRect(sheet, cx + 10, ry + 20, 72, 48, 42, 34, 62, 255);
      fillRect(sheet, cx + 28, ry + 32, 16, 16, 0, 255, 0, 255); // trapped interior green hole
    }
  }

  const forged = forgePixelSprite(sheet, {
    targetWidth: 32,
    targetHeight: 32,
    paletteHexes: ["#141118", "#291a3d", "#3a2554", "#5a3a82", "#43c765"],
    outlineHex: "#141118",
    enableOutline: true,
    chromaHex: "#00ff00",
    chromaTolerance: 0.18,
    footBaselinePadding: 0,
    verticalAlign: "center",
    sheetCols: 4,
    sheetRows: 3,
    directionalMode: "4dir_mirror",
    uniformScale: true,
  });

  assert.equal(forged.sheetCols, 4);
  assert.equal(forged.sheetRows, 4);
  assert.equal(forged.frames.length, 16);
  // Ensure the trapped green pocket was stripped (zero bright green #43c765 pixels!)
  let greenLeaks = 0;
  for (let i = 0; i < forged.png.data.length; i += 4) {
    if (forged.png.data[i + 3]! > 128 && forged.png.data[i + 1]! > forged.png.data[i]! + 60) {
      greenLeaks++;
    }
  }
  assert.equal(greenLeaks, 0, `Expected 0 trapped interior chroma leaks, found ${greenLeaks}`);
});
