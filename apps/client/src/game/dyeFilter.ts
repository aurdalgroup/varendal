import { Filter, GlProgram, GpuProgram, UniformGroup } from "pixi.js";

const VERTEX_GL = `
in vec2 aPosition;
out vec2 vTextureCoord;

uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;

vec4 filterVertexPosition(void) {
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  return vec4(position, 0.0, 1.0);
}

vec2 filterTextureCoord(void) {
  return aPosition * (uOutputFrame.zw * uInputSize.zw);
}

void main(void) {
  gl_Position = filterVertexPosition();
  vTextureCoord = filterTextureCoord();
}
`;

/**
 * Indexed 4-tone GPU palette-swap shader.
 * Dyeable cosmetic sprites encode 4 indexed magenta sentinel tones:
 *   Tone 0 (shadow):    rgb(64,  0,  64) -> R~0.25, G<0.05, B~0.25
 *   Tone 1 (mid):       rgb(128, 0, 128) -> R~0.50, G<0.05, B~0.50
 *   Tone 2 (highlight): rgb(192, 0, 192) -> R~0.75, G<0.05, B~0.75
 *   Tone 3 (accent):    rgb(248, 0, 248) -> R~0.97, G<0.05, B~0.97
 * Non-mask pixels (outlines, skin, leather, steel) pass through unmodified!
 */
const FRAGMENT_GL = `
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform vec4 uRamp0;
uniform vec4 uRamp1;
uniform vec4 uRamp2;
uniform vec4 uRamp3;

void main(void) {
  vec4 c = texture(uTexture, vTextureCoord);
  if (c.a < 0.01) {
    finalColor = c;
    return;
  }

  vec3 rgb = c.rgb / c.a;

  // Detect pure magenta dye mask channel (G near 0, R ~= B > 0.15)
  if (rgb.g < 0.06 && abs(rgb.r - rgb.b) < 0.06 && rgb.r > 0.15) {
    float idx = rgb.r;
    vec3 mapped;
    if (idx < 0.38) {
      mapped = uRamp0.rgb;
    } else if (idx < 0.63) {
      mapped = uRamp1.rgb;
    } else if (idx < 0.86) {
      mapped = uRamp2.rgb;
    } else {
      mapped = uRamp3.rgb;
    }
    finalColor = vec4(mapped * c.a, c.a);
    return;
  }

  finalColor = c;
}
`;

const SOURCE_WGSL = `
struct GlobalFilterUniforms {
  uInputSize: vec4<f32>,
  uInputPixel: vec4<f32>,
  uInputClamp: vec4<f32>,
  uOutputFrame: vec4<f32>,
  uGlobalFrame: vec4<f32>,
  uOutputTexture: vec4<f32>,
};

struct DyeUniforms {
  uRamp0: vec4<f32>,
  uRamp1: vec4<f32>,
  uRamp2: vec4<f32>,
  uRamp3: vec4<f32>,
};

@group(0) @binding(0) var<uniform> gfu: GlobalFilterUniforms;
@group(0) @binding(1) var uTexture: texture_2d<f32>;
@group(0) @binding(2) var uSampler: sampler;
@group(1) @binding(0) var<uniform> dyeUniforms: DyeUniforms;

struct VSOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

fn filterVertexPosition(aPosition: vec2<f32>) -> vec4<f32> {
  var position = aPosition * gfu.uOutputFrame.zw + gfu.uOutputFrame.xy;
  position.x = position.x * (2.0 / gfu.uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * gfu.uOutputTexture.z / gfu.uOutputTexture.y) - gfu.uOutputTexture.z;
  return vec4<f32>(position, 0.0, 1.0);
}

fn filterTextureCoord(aPosition: vec2<f32>) -> vec2<f32> {
  return aPosition * (gfu.uOutputFrame.zw * gfu.uInputSize.zw);
}

@vertex
fn mainVertex(@location(0) aPosition: vec2<f32>) -> VSOutput {
  return VSOutput(filterVertexPosition(aPosition), filterTextureCoord(aPosition));
}

@fragment
fn mainFragment(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let c = textureSample(uTexture, uSampler, uv);
  if (c.a < 0.01) {
    return c;
  }
  let rgb = c.rgb / c.a;
  if (rgb.g < 0.06 && abs(rgb.r - rgb.b) < 0.06 && rgb.r > 0.15) {
    var mapped: vec3<f32>;
    if (rgb.r < 0.38) {
      mapped = dyeUniforms.uRamp0.rgb;
    } else if (rgb.r < 0.63) {
      mapped = dyeUniforms.uRamp1.rgb;
    } else if (rgb.r < 0.86) {
      mapped = dyeUniforms.uRamp2.rgb;
    } else {
      mapped = dyeUniforms.uRamp3.rgb;
    }
    return vec4<f32>(mapped * c.a, c.a);
  }
  return c;
}
`;

export function hexToRgbNorm(hex: string): [number, number, number, number] {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  return [r, g, b, 1];
}

let sharedGlProgram: GlProgram | null = null;
let sharedGpuProgram: GpuProgram | null = null;

/**
 * PixiJS v8 GPU palette-swap filter (works on both WebGL2 & WebGPU).
 * Updates 4 color-ramp uniforms instantaneously with zero texture reuploads.
 */
export class PaletteDyeFilter extends Filter {
  private dyeUniforms: UniformGroup;
  private rampBuffers: [Float32Array, Float32Array, Float32Array, Float32Array];

  constructor(ramp: [string, string, string, string]) {
    if (!sharedGlProgram) {
      sharedGlProgram = GlProgram.from({
        vertex: VERTEX_GL,
        fragment: FRAGMENT_GL,
        name: "varendal-palette-dye",
      });
    }
    if (!sharedGpuProgram) {
      sharedGpuProgram = GpuProgram.from({
        vertex: { source: SOURCE_WGSL, entryPoint: "mainVertex" },
        fragment: { source: SOURCE_WGSL, entryPoint: "mainFragment" },
      });
    }

    const rampBuffers: [Float32Array, Float32Array, Float32Array, Float32Array] = [
      new Float32Array(hexToRgbNorm(ramp[0])),
      new Float32Array(hexToRgbNorm(ramp[1])),
      new Float32Array(hexToRgbNorm(ramp[2])),
      new Float32Array(hexToRgbNorm(ramp[3])),
    ];

    const dyeUniforms = new UniformGroup({
      uRamp0: { value: rampBuffers[0], type: "vec4<f32>" },
      uRamp1: { value: rampBuffers[1], type: "vec4<f32>" },
      uRamp2: { value: rampBuffers[2], type: "vec4<f32>" },
      uRamp3: { value: rampBuffers[3], type: "vec4<f32>" },
    });

    super({
      glProgram: sharedGlProgram,
      gpuProgram: sharedGpuProgram,
      resources: { dyeUniforms },
      resolution: "inherit",
      antialias: "off",
      padding: 2,
    });

    this.dyeUniforms = dyeUniforms;
    this.rampBuffers = rampBuffers;
  }

  setRamp(ramp: [string, string, string, string]): void {
    this.rampBuffers[0].set(hexToRgbNorm(ramp[0]));
    this.rampBuffers[1].set(hexToRgbNorm(ramp[1]));
    this.rampBuffers[2].set(hexToRgbNorm(ramp[2]));
    this.rampBuffers[3].set(hexToRgbNorm(ramp[3]));
    this.dyeUniforms.update();
  }
}

/** Sentinel hex colors used when painting dyeable cosmetic masks */
export const DYE_MASK = {
  SHADOW: "#400040",
  MID: "#800080",
  HIGHLIGHT: "#c000c0",
  ACCENT: "#f800f8",
} as const;
