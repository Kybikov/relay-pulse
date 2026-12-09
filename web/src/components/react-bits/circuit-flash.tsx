"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import * as THREE from "three";
import { cn } from "@/lib/utils";

export type CircuitFlashShape = "rect" | "square" | "dot" | "diamond";

export interface CircuitFlashHandle {
  replay: () => void;
  flash: (x?: number, y?: number) => void;
}

export interface CircuitFlashProps {
  colors?: [string, string];
  backgroundColor?: string;
  cellSize?: number;
  cellAspect?: number;
  shape?: CircuitFlashShape;
  coverage?: number;
  scale?: number;
  drift?: number;
  brightness?: number;
  twinkle?: number;
  signals?: number;
  traceLength?: number;
  points?: number;
  labels?: number;
  rays?: number;
  target?: [number, number];
  focus?: number;
  regions?: boolean;
  status?: boolean;
  grid?: number;
  glow?: number;
  grain?: number;
  speed?: number;
  seed?: number;
  interactive?: boolean;
  intro?: boolean;
  paused?: boolean;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

type Lab = [number, number, number];
type Rgb = [number, number, number];

interface Polar {
  L: number;
  C: number;
  h: number;
}

interface Run {
  cells: number[];
  peaks: number[];
  hues: number[];
  hots: number[];
  start: number;
  rate: number;
  decay: number;
  head: number;
}

interface Point {
  mode: number;
  wait: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  check: number;
  alpha: number;
  scale: number;
  spin: number;
  focus: number;
  focusGoal: number;
  focusUntil: number;
  glint: number;
  filled: boolean;
  group: number;
  labelled: boolean;
  labelAt: number;
  labelOut: number;
  corner: number;
}

interface Region {
  l: number;
  t: number;
  r: number;
  b: number;
  vl: number;
  vt: number;
  vr: number;
  vb: number;
  alpha: number;
}

const DEFAULT_COLORS: [string, string] = ["#96E4CB", "#88E7EA"];
const DEFAULT_TARGET: [number, number] = [0.62, 0.44];
const MAX_LIT = 8192;
const MAX_RUNS = 640;
const MAX_POINTS = 64;
const BASE_RATE = 46;
const FIELD_UNIT = 230;
const ATTACK = 0.045;
const DECAY_CURVE = 3.2;
const DECAY_FLOOR = Math.exp(-DECAY_CURVE);
const INTRO_SECONDS = 2.4;
const PIXEL_BUDGET = 9e6;
const ANGLE = (Math.PI * 2) / 16777216;
const FONT = 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

const VERTEX = `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const NOISE = `
uint scramble(uint x) {
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}

float slopeDot(uvec2 c, uint seed, vec2 d) {
  uint h = scramble(c.x * 0x9e3779b1u ^ scramble(c.y ^ seed));
  float a = float(h >> 8u) * ${ANGLE.toExponential(10)};
  return cos(a) * d.x + sin(a) * d.y;
}

float wave(vec2 p, uint seed) {
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  uvec2 c = uvec2(ivec2(i) + 32768);
  float a = slopeDot(c, seed, f);
  float b = slopeDot(c + uvec2(1u, 0u), seed, f - vec2(1.0, 0.0));
  float d = slopeDot(c + uvec2(0u, 1u), seed, f - vec2(0.0, 1.0));
  float e = slopeDot(c + uvec2(1u, 1u), seed, f - vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(d, e, u.x), u.y) * 1.41421356;
}

float terrain(vec2 q, float t, uint seed) {
  vec2 bend = vec2(wave(q * 0.6 + vec2(t * 0.031, 4.7), seed), wave(q * 0.6 + vec2(9.2, -t * 0.027), seed));
  q += 0.7 * bend;
  return 0.6 * wave(q + vec2(t * 0.045, -t * 0.018), seed) + 0.28 * wave(q * 2.07 + vec2(13.1 - t * 0.07, t * 0.05), seed) + 0.12 * wave(q * 4.23 + vec2(t * 0.11, 27.3 + t * 0.09), seed);
}

float speck(uvec2 cell, uint lane) {
  return float(scramble(cell.x * 0x85ebca6bu ^ scramble(cell.y * 0xc2b2ae35u ^ lane)) >> 8u) / 16777216.0;
}
`;

const FIELD_FRAGMENT = `
uniform vec2 uOriginCss;
uniform vec2 uPitchCss;
uniform float uFreq;
uniform float uTime;
uniform float uThreshold;
uniform float uSeed;

out vec4 fragColor;
${NOISE}
void main() {
  uvec2 cell = uvec2(gl_FragCoord.xy);
  uint seed = uint(uSeed);
  vec2 q = (uOriginCss + (vec2(cell) + 0.5) * uPitchCss) * uFreq;
  float f = terrain(q, uTime, seed);
  float fine = wave(q * 5.3 + vec2(31.7, -uTime * 0.05), seed) * 0.5 + 0.5;
  float density = smoothstep(uThreshold - 0.08, uThreshold + 0.14, f) * (0.8 + 0.2 * fine) * 1.12;
  float pick = speck(cell, seed + 101u);
  float presence = smoothstep(pick - 0.06, pick + 0.06, density);
  float heat = smoothstep(uThreshold, uThreshold + 0.35, f);
  float bright = (0.45 + 0.55 * heat) * (0.55 + 0.8 * speck(cell, seed + 202u)) * (0.76 + 0.48 * fine);
  fragColor = vec4(presence, clamp(bright / 1.8, 0.0, 1.0), heat, 1.0);
}
`;

const DISPLAY_FRAGMENT = `
uniform vec2 uSize;
uniform vec2 uPitch;
uniform vec2 uOrigin;
uniform ivec2 uCells;
uniform ivec2 uGridStep;
uniform ivec2 uGridShift;
uniform sampler2D uField;
uniform sampler2D uSpark;
uniform vec3 uBase;
uniform vec3 uTint;
uniform vec3 uSparkA;
uniform vec3 uSparkB;
uniform vec3 uHot;
uniform vec3 uLine;
uniform float uLevel;
uniform vec2 uCellExtent;
uniform vec2 uBarExtent;
uniform float uBarWiden;
uniform int uShape;
uniform float uGlow;
uniform float uInk;
uniform float uGridAlpha;
uniform vec3 uScan;
uniform float uScanBand;
uniform float uGrain;
uniform float uTick;

out vec4 fragColor;

const mat3 LAB_TO_CONE = mat3(1.0, 1.0, 1.0, 0.3963377774, -0.1055613458, -0.0894841775, 0.2158037573, -0.0638541728, -1.291485548);
const mat3 CONE_TO_RGB = mat3(4.0767416621, -1.2684380046, -0.0041960863, -3.3077115913, 2.6097574011, -0.7034186147, 0.2309699292, -0.3413193965, 1.707614701);

vec3 toLight(vec3 lab) {
  vec3 cone = LAB_TO_CONE * lab;
  return CONE_TO_RGB * (cone * cone * cone);
}

vec3 toDisplay(vec3 v) {
  return mix(v * 12.92, 1.055 * pow(max(v, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, v));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float diamond(vec2 p, vec2 extent) {
  vec2 e = max(extent, vec2(0.001));
  vec2 q = abs(p) / e;
  return (q.x + q.y - 1.0) / length(1.0 / e);
}

float box(vec2 p, vec2 extent, float radius) {
  vec2 q = abs(p) - extent + radius;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

float rest(vec2 p, vec2 extent) {
  if (uShape == 2) return length(p) - extent.x;
  if (uShape == 3) {
    float bevel = 0.24 * min(extent.x, extent.y);
    return diamond(p, extent - bevel) - bevel;
  }
  return box(p, extent, 0.0);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  vec2 rel = p - uOrigin;
  vec2 slot = floor(rel / uPitch);
  ivec2 cell = clamp(ivec2(slot), ivec2(0), uCells - 1);
  vec2 centre = uOrigin + (slot + 0.5) * uPitch;
  vec2 local = p - centre;
  vec4 field = texelFetch(uField, cell, 0);
  vec4 spark = texelFetch(uSpark, cell, 0);

  float shown = 1.0;
  float front = 0.0;
  if (uScan.z < 100000.0) {
    float d = distance(centre, uScan.xy);
    shown = smoothstep(uScan.z, uScan.z - uScanBand, d);
    float x = (d - uScan.z + uScanBand * 0.6) / (uScanBand * 0.45);
    front = exp(-x * x);
  }
  float presence = field.r * shown;
  float bright = field.g * 1.8;
  float level = spark.r;
  float hue = clamp(spark.g / max(level, 0.004), 0.0, 1.0);
  float hot = clamp(spark.b / max(level, 0.004), 0.0, 1.0);
  float boot = front * presence * 0.42;
  float booting = step(level, boot);
  level = max(level, boot);
  hue *= 1.0 - booting;
  hot *= 1.0 - booting;

  ivec2 lane = (ivec2(slot) + uGridStep - uGridShift) % uGridStep;
  float edgeX = float(lane.x == 0) * step(local.x, 1.0 - 0.5 * uPitch.x);
  float edgeY = float(lane.y == 0) * step(local.y, 1.0 - 0.5 * uPitch.y);
  vec3 lab = mix(uBase, uLine, uGridAlpha * max(edgeX, edgeY) * shown);

  float grow = mix(0.4, 1.0, smoothstep(0.0, 1.0, presence));
  float morph = smoothstep(0.05, 0.2, level);
  float dist = mix(rest(local, uCellExtent * grow), box(local, vec2(uBarExtent.x + uBarWiden * hot, uBarExtent.y), 0.0), morph);
  float cover = clamp(0.5 - dist, 0.0, 1.0) * max(step(0.002, presence), morph);

  vec3 still = mix(uBase, uTint, clamp(uLevel * presence * bright, 0.0, 1.0));
  vec3 sparkColor = mix(mix(uSparkA, uSparkB, hue), uHot, hot * smoothstep(0.5, 1.0, level));
  lab = mix(lab, mix(still, sparkColor, smoothstep(0.0, 0.8, level)), cover);

  vec2 texel = 1.0 / vec2(uCells);
  vec4 halo = texture(uSpark, rel / uPitch * texel);
  float glow = halo.r * halo.r * uGlow * (1.0 - 0.7 * cover);
  vec3 glowColor = mix(uSparkA, uSparkB, clamp(halo.g / max(halo.r, 0.004), 0.0, 1.0));
  lab = mix(lab, glowColor, glow * 0.16 * uInk);

  vec3 light = max(toLight(lab), 0.0) + max(toLight(glowColor), 0.0) * glow * 0.2 * (1.0 - uInk);
  light /= max(max(light.r, max(light.g, light.b)), 1.0);
  vec3 color = toDisplay(light);
  float mask = clamp(distance(lab, uBase) * 6.0 + glow * 4.0, 0.0, 1.0);
  color += (hash12(gl_FragCoord.xy + fract(uTick * 13.0) * 911.0) - 0.5) * uGrain * 0.1 * mask;
  color += (hash12(gl_FragCoord.xy * 1.7 + 3.1) - 0.5) / 255.0 * mask;
  fragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}
`;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const finite = (value: number | undefined, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);

const smooth = (edge0: number, edge1: number, value: number) => {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

const smoother = (value: number) => {
  const t = clamp(value, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};

const spring = (value: number, velocity: number, goal: number, omega: number, dt: number): [number, number] => {
  const offset = value - goal;
  const carry = velocity + omega * offset;
  const decay = Math.exp(-omega * dt);
  return [goal + (offset + carry * dt) * decay, (velocity - omega * carry * dt) * decay];
};

const subscribeToMotion = (notify: () => void) => {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};

const readMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const random = (seed: number) => {
  let state = (Math.floor(seed * 2654435761) >>> 0) || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) % 100000) / 100000;
  };
};

const scramble = (value: number) => {
  let x = value >>> 0;
  x = (x ^ (x >>> 16)) >>> 0;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x = (x ^ (x >>> 15)) >>> 0;
  x = Math.imul(x, 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
};

const slopeDot = (cx: number, cy: number, seed: number, dx: number, dy: number) => {
  const a = (scramble(Math.imul(cx, 0x9e3779b1) ^ scramble(cy ^ seed)) >>> 8) * ANGLE;
  return Math.cos(a) * dx + Math.sin(a) * dy;
};

const wave = (x: number, y: number, seed: number) => {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const cx = (ix + 32768) >>> 0;
  const cy = (iy + 32768) >>> 0;
  const a = slopeDot(cx, cy, seed, fx, fy);
  const b = slopeDot(cx + 1, cy, seed, fx - 1, fy);
  const d = slopeDot(cx, cy + 1, seed, fx, fy - 1);
  const e = slopeDot(cx + 1, cy + 1, seed, fx - 1, fy - 1);
  const top = a + (b - a) * ux;
  return (top + (d + (e - d) * ux - top) * uy) * 1.41421356;
};

const terrain = (qx: number, qy: number, t: number, seed: number) => {
  const x = qx + 0.7 * wave(qx * 0.6 + t * 0.031, qy * 0.6 + 4.7, seed);
  const y = qy + 0.7 * wave(qx * 0.6 + 9.2, qy * 0.6 - t * 0.027, seed);
  return 0.6 * wave(x + t * 0.045, y - t * 0.018, seed) + 0.28 * wave(x * 2.07 + 13.1 - t * 0.07, y * 2.07 + t * 0.05, seed) + 0.12 * wave(x * 4.23 + t * 0.11, y * 4.23 + 27.3 + t * 0.09, seed);
};

const speck = (col: number, row: number, lane: number) => (scramble(Math.imul(col, 0x85ebca6b) ^ scramble(Math.imul(row, 0xc2b2ae35) ^ lane)) >>> 8) / 16777216;

let levelCache: Float32Array | null = null;

const terrainLevels = () => {
  if (levelCache) return levelCache;
  const rand = random(7);
  const count = 4000;
  const values = new Float32Array(count);
  for (let index = 0; index < count; index += 1) values[index] = terrain(rand() * 300 + 40, rand() * 300 + 40, rand() * 200, 0);
  values.sort();
  const table = new Float32Array(101);
  for (let step = 0; step <= 100; step += 1) table[step] = values[Math.min(count - 1, Math.round((step / 100) * (count - 1)))];
  levelCache = table;
  return table;
};

const thresholdFor = (coverage: number) => {
  const table = terrainLevels();
  const at = clamp(1 - coverage, 0, 1) * 100;
  const low = Math.min(99, Math.floor(at));
  return table[low] + (table[low + 1] - table[low]) * (at - low);
};

const decode = (channel: number) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);

const encode = (channel: number) => (channel <= 0.0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - 0.055);

const toLab = (input: string, fallback: string): Lab => {
  const color = new THREE.Color(fallback);
  try {
    color.set(input);
  } catch {
    color.set(fallback);
  }
  const rgb = color.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
  const r = decode(rgb.r);
  const g = decode(rgb.g);
  const b = decode(rgb.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};

const toLinear = ([L, a, b]: Lab): Lab => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
};

const visible = (lab: Lab) => {
  const [r, g, b] = toLinear(lab);
  return Math.min(r, g, b) > -0.0005 && Math.max(r, g, b) < 1.0005;
};

const polar = ([L, a, b]: Lab): Polar => ({ L, C: Math.hypot(a, b), h: (Math.atan2(b, a) * 180) / Math.PI });

const fromPolar = (L: number, C: number, h: number): Lab => [L, C * Math.cos((h * Math.PI) / 180), C * Math.sin((h * Math.PI) / 180)];

const fit = (L: number, C: number, h: number): Lab => {
  const lightness = clamp(L, 0, 1);
  let low = 0;
  let high = Math.max(0, C);
  if (visible(fromPolar(lightness, high, h))) return fromPolar(lightness, high, h);
  for (let i = 0; i < 20; i += 1) {
    const mid = (low + high) / 2;
    if (visible(fromPolar(lightness, mid, h))) low = mid;
    else high = mid;
  }
  return fromPolar(lightness, low, h);
};

const blend = (from: Lab, to: Lab, amount: number): Lab => [from[0] + (to[0] - from[0]) * amount, from[1] + (to[1] - from[1]) * amount, from[2] + (to[2] - from[2]) * amount];

const toRgb = (lab: Lab) => toLinear(lab).map((channel) => Math.round(clamp(encode(clamp(channel, 0, 1)), 0, 1) * 255)) as Rgb;

const palette = (first: string, second: string, background: string) => {
  const base = toLab(background, "#0A0A0A");
  const lead = polar(toLab(first, DEFAULT_COLORS[0]));
  const side = polar(toLab(second, DEFAULT_COLORS[1]));
  const ink = smooth(0.5, 0.72, base[0]);
  const dark = {
    tint: fit(lead.L, lead.C, lead.h),
    sparkA: fit(Math.max(lead.L, 0.8), lead.C, lead.h),
    sparkB: fit(Math.max(side.L, 0.78), side.C, side.h),
    hot: fit(0.97, Math.min(lead.C, 0.12) * 0.3, lead.h),
    line: fit(0.9, 0.012, lead.h),
    mark: fit(0.86, Math.min(lead.C, 0.1) * 0.55, lead.h),
    aim: fit(Math.max(lead.L, 0.82), lead.C, lead.h),
    focus: fit(Math.max(side.L, 0.84), side.C, side.h),
  };
  const light = {
    tint: fit(Math.min(lead.L, 0.56), lead.C * 1.05, lead.h),
    sparkA: fit(clamp(lead.L, 0.46, 0.6), lead.C * 1.25, lead.h),
    sparkB: fit(clamp(side.L, 0.44, 0.58), side.C * 1.25, side.h),
    hot: fit(0.32, lead.C * 0.85, lead.h),
    line: fit(0.26, 0.012, lead.h),
    mark: fit(0.36, Math.min(lead.C, 0.1) * 0.7, lead.h),
    aim: fit(0.48, lead.C * 1.2, lead.h),
    focus: fit(0.5, side.C * 1.2, side.h),
  };
  return {
    base,
    ink,
    tint: blend(dark.tint, light.tint, ink),
    sparkA: blend(dark.sparkA, light.sparkA, ink),
    sparkB: blend(dark.sparkB, light.sparkB, ink),
    hot: blend(dark.hot, light.hot, ink),
    line: blend(dark.line, light.line, ink),
    mark: blend(dark.mark, light.mark, ink),
    aim: blend(dark.aim, light.aim, ink),
    focus: blend(dark.focus, light.focus, ink),
  };
};

const parity = (value: number, pitch: number) => {
  const odd = pitch % 2;
  const rounded = Math.round((value - odd) / 2) * 2 + odd;
  return Math.max(odd || 2, rounded);
};

const pad = (value: number) => String(Math.max(0, Math.round(value))).padStart(3, "0");

const makePoint = (): Point => ({
  mode: 0,
  wait: 0,
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  life: 0,
  check: 0,
  alpha: 0,
  scale: 1,
  spin: 0,
  focus: 0,
  focusGoal: 0,
  focusUntil: 0,
  glint: 0,
  filled: false,
  group: -1,
  labelled: false,
  labelAt: 0,
  labelOut: -1,
  corner: 0,
});

const makeRegion = (): Region => ({ l: 0, t: 0, r: 0, b: 0, vl: 0, vt: 0, vr: 0, vb: 0, alpha: 0 });

const CircuitFlash = forwardRef<CircuitFlashHandle, CircuitFlashProps>(function CircuitFlash(
  {
    colors = DEFAULT_COLORS,
    backgroundColor = "#0A0A0A",
    cellSize = 9,
    cellAspect = 1.33,
    shape = "rect",
    coverage = 0.66,
    scale = 1,
    drift = 1,
    brightness = 1,
    twinkle = 1,
    signals = 1,
    traceLength = 7,
    points = 24,
    labels = 6,
    rays = 1,
    target = DEFAULT_TARGET,
    focus = 1,
    regions = true,
    status = true,
    grid = 1,
    glow = 1,
    grain = 0,
    speed = 1,
    seed = 0,
    interactive = true,
    intro = true,
    paused = false,
    className,
    style,
    children,
  },
  ref,
) {
  const rootRef = useRef<HTMLDivElement>(null);
  const glRef = useRef<HTMLCanvasElement>(null);
  const hudRef = useRef<HTMLCanvasElement>(null);
  const replayRef = useRef<() => void>(() => {});
  const flashRef = useRef<(x?: number, y?: number) => void>(() => {});
  const syncRef = useRef<() => void>(() => {});
  const playedRef = useRef(false);
  const reduced = useSyncExternalStore(subscribeToMotion, readMotion, () => false);
  const first = Array.isArray(colors) && typeof colors[0] === "string" ? colors[0] : DEFAULT_COLORS[0];
  const second = Array.isArray(colors) && typeof colors[1] === "string" ? colors[1] : DEFAULT_COLORS[1];
  const targetX = Array.isArray(target) ? finite(target[0], DEFAULT_TARGET[0]) : DEFAULT_TARGET[0];
  const targetY = Array.isArray(target) ? finite(target[1], DEFAULT_TARGET[1]) : DEFAULT_TARGET[1];
  const settingsRef = useRef({ first, second, backgroundColor, cellSize, cellAspect, shape, coverage, scale, drift, brightness, twinkle, signals, traceLength, points, labels, rays, targetX, targetY, focus, regions, status, grid, glow, grain, speed, seed, interactive, paused });

  useEffect(() => {
    settingsRef.current = { first, second, backgroundColor, cellSize, cellAspect, shape, coverage, scale, drift, brightness, twinkle, signals, traceLength, points, labels, rays, targetX, targetY, focus, regions, status, grid, glow, grain, speed, seed, interactive, paused };
  });

  useImperativeHandle(
    ref,
    () => ({
      replay: () => replayRef.current(),
      flash: (x?: number, y?: number) => flashRef.current(x, y),
    }),
    [],
  );

  useEffect(() => {
    const root = rootRef.current;
    const glCanvas = glRef.current;
    const hudCanvas = hudRef.current;
    if (!root || !glCanvas || !hudCanvas) return;
    const hud = hudCanvas.getContext("2d");
    if (!hud) return;
    const doc = root.ownerDocument;
    const viewport = doc.defaultView ?? window;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance" });
    } catch {
      return;
    }
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.setPixelRatio(1);

    const fieldTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
      depthBuffer: false,
      stencilBuffer: false,
    });
    let sparkData = new Uint8Array(4);
    let sparkTexture = new THREE.DataTexture(sparkData, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);

    const fieldUniforms = {
      uOriginCss: { value: new THREE.Vector2() },
      uPitchCss: { value: new THREE.Vector2(9, 12) },
      uFreq: { value: 1 / FIELD_UNIT },
      uTime: { value: 0 },
      uThreshold: { value: 0 },
      uSeed: { value: 0 },
    };
    const uniforms = {
      uSize: { value: new THREE.Vector2(1, 1) },
      uPitch: { value: new THREE.Vector2(18, 24) },
      uOrigin: { value: new THREE.Vector2() },
      uCells: { value: new THREE.Vector2(1, 1) },
      uGridStep: { value: new THREE.Vector2(10, 8) },
      uGridShift: { value: new THREE.Vector2() },
      uField: { value: fieldTarget.texture as THREE.Texture },
      uSpark: { value: sparkTexture as THREE.Texture },
      uBase: { value: new THREE.Vector3() },
      uTint: { value: new THREE.Vector3() },
      uSparkA: { value: new THREE.Vector3() },
      uSparkB: { value: new THREE.Vector3() },
      uHot: { value: new THREE.Vector3() },
      uLine: { value: new THREE.Vector3() },
      uLevel: { value: 0.3 },
      uCellExtent: { value: new THREE.Vector2(6, 9) },
      uBarExtent: { value: new THREE.Vector2(3, 9) },
      uBarWiden: { value: 2 },
      uShape: { value: 0 },
      uGlow: { value: 1 },
      uInk: { value: 0 },
      uGridAlpha: { value: 0.06 },
      uScan: { value: new THREE.Vector3(0, 0, 1e6) },
      uScanBand: { value: 60 },
      uGrain: { value: 0 },
      uTick: { value: 0 },
    };
    const fieldMaterial = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader: FIELD_FRAGMENT, uniforms: fieldUniforms, depthTest: false, depthWrite: false });
    const material = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader: DISPLAY_FRAGMENT, uniforms, depthTest: false, depthWrite: false });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(mesh);
    const camera = new THREE.Camera();

    const rand = random(finite(settingsRef.current.seed, 0) + 3.7);
    const runs: Run[] = [];
    let marks: Point[] = [];
    const zones = [makeRegion(), makeRegion()];
    const pointer = { x: 0, y: 0, inside: false, tapUntil: -1 };
    const aim = { x: 0, y: 0, vx: 0, vy: 0, gx: 0, gy: 0, gliding: false, fromX: 0, fromY: 0, toX: 0, toY: 0, at: 0, dur: 1, dwellUntil: 0, still: 0, locked: false, alpha: 0, scale: 1, spin: 0, tagAt: 0, placed: false };
    const phase = [rand() * 6.28, rand() * 6.28, rand() * 6.28, rand() * 6.28];

    let cssW = 1;
    let cssH = 1;
    let dpr = 1;
    let width = 1;
    let height = 1;
    let pitchX = 18;
    let pitchY = 24;
    let cols = 0;
    let rows = 0;
    let gridLeft = 0;
    let gridTop = 0;
    let colLo = 0;
    let colHi = 0;
    let rowLo = 0;
    let rowHi = 0;
    let slotOf = new Int32Array(1).fill(-1);
    const litCell = new Int32Array(MAX_LIT);
    const litStart = new Float32Array(MAX_LIT);
    const litFrom = new Float32Array(MAX_LIT);
    const litPeak = new Float32Array(MAX_LIT);
    const litHue = new Float32Array(MAX_LIT);
    const litHot = new Float32Array(MAX_LIT);
    const litDecay = new Float32Array(MAX_LIT);
    let litCount = 0;
    let sparkDirty = true;

    let clock = 0;
    let fieldClock = rand() * 400;
    let twinkleIn = 0;
    let runIn = 0;
    let focusIn = 1.2;
    let threshold = 0;
    let freq = 1 / FIELD_UNIT;
    let seedBits = 0;
    let unit = 9;
    let hudScale = 1;
    let squareSide = 19;
    let ground: Rgb = [10, 10, 10];
    let lineInk: Rgb = [226, 230, 229];
    let markInk: Rgb = [180, 220, 205];
    let aimInk: Rgb = [150, 228, 203];
    let focusInk: Rgb = [136, 231, 234];
    let introActive = intro && !reduced && !playedRef.current;
    let introClock = 0;
    let scanX = 0;
    let scanY = 0;
    let scanNear = 0;
    let scanFar = 1;
    let scanRadius = 1e6;
    let scanBand = 60;
    let fontPx = 20;
    let glyph = 12;
    let spacing = 3;
    let raf = 0;
    let ticking = false;
    let last = 0;
    let inView = true;
    let disposed = false;

    const sample = { value: 0, heat: 0 };
    const reserve = { r: 0, b: 0 };

    const reserved = (x: number, y: number) => x - squareSide < reserve.r && y - squareSide < reserve.b;

    const sampleCell = (col: number, row: number) => {
      const qx = ((gridLeft + (col + 0.5) * pitchX) / dpr) * freq;
      const qy = ((gridTop + (row + 0.5) * pitchY) / dpr) * freq;
      const f = terrain(qx, qy, fieldClock, seedBits);
      const fine = wave(qx * 5.3 + 31.7, qy * 5.3 - fieldClock * 0.05, seedBits) * 0.5 + 0.5;
      const density = smooth(threshold - 0.08, threshold + 0.14, f) * (0.8 + 0.2 * fine) * 1.12;
      const pick = speck(col, row, (seedBits + 101) >>> 0);
      sample.value = smooth(pick - 0.06, pick + 0.06, density);
      sample.heat = smooth(threshold, threshold + 0.35, f);
      return sample;
    };

    const colAt = (x: number) => clamp(Math.round((x * dpr - gridLeft) / pitchX - 0.5), colLo, colHi);

    const rowAt = (y: number) => clamp(Math.round((y * dpr - gridTop) / pitchY - 0.5), rowLo, rowHi);

    const centreX = (cell: number) => (gridLeft + ((cell % cols) + 0.5) * pitchX) / dpr;

    const centreY = (cell: number) => (gridTop + (Math.floor(cell / cols) + 0.5) * pitchY) / dpr;

    const scanDistance = (x: number, y: number) => Math.hypot(x * dpr - scanX, y * dpr - scanY);

    const revealed = (cell: number) => !introActive || scanDistance(centreX(cell), centreY(cell)) < scanRadius - scanBand;

    const clearSparks = () => {
      for (let slot = 0; slot < litCount; slot += 1) slotOf[litCell[slot]] = -1;
      litCount = 0;
      sparkData.fill(0);
      sparkDirty = true;
      runs.length = 0;
    };

    const levelOf = (slot: number) => {
      const age = clock - litStart[slot];
      if (age < ATTACK) return litFrom[slot] + (litPeak[slot] - litFrom[slot]) * smoother(age / ATTACK);
      const u = (age - ATTACK) / litDecay[slot];
      if (u >= 1) return -1;
      return (litPeak[slot] * (Math.exp(-DECAY_CURVE * u) - DECAY_FLOOR)) / (1 - DECAY_FLOOR);
    };

    const light = (cell: number, peak: number, hue: number, hot: number, decay: number) => {
      if (cell < 0 || cell >= slotOf.length) return;
      let slot = slotOf[cell];
      if (slot < 0) {
        if (litCount >= MAX_LIT) return;
        slot = litCount;
        litCount += 1;
        slotOf[cell] = slot;
        litCell[slot] = cell;
        litFrom[slot] = 0;
      } else {
        litFrom[slot] = Math.max(0, levelOf(slot));
      }
      litStart[slot] = clock;
      litPeak[slot] = Math.max(peak, litFrom[slot]);
      litHue[slot] = hue;
      litHot[slot] = hot;
      litDecay[slot] = decay;
    };

    const pickCell = (least: number) => {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const col = colLo + Math.floor(rand() * (colHi - colLo + 1));
        const row = rowLo + Math.floor(rand() * (rowHi - rowLo + 1));
        const cell = row * cols + col;
        if (!revealed(cell)) continue;
        const found = sampleCell(col, row);
        if (found.value > least && rand() < 0.35 + 0.65 * found.heat) return cell;
      }
      return -1;
    };

    const addRun = (cells: number[], hotChance: number, hueChance: number, rate: number, decay: number, floor: number) => {
      if (runs.length >= MAX_RUNS || cells.length === 0) return;
      const peaks: number[] = [];
      const hues: number[] = [];
      const hots: number[] = [];
      for (let index = 0; index < cells.length; index += 1) {
        const hot = rand() < hotChance ? 1 : 0;
        peaks.push(hot ? 1 : floor + rand() * (1 - floor));
        hues.push(rand() < hueChance ? 1 : 0);
        hots.push(hot);
      }
      runs.push({ cells, peaks, hues, hots, start: clock, rate, decay, head: 0 });
    };

    const twinkleOnce = () => {
      const start = pickCell(0.3);
      if (start < 0) return;
      let col = start % cols;
      let row = Math.floor(start / cols);
      const roll = rand();
      const count = roll < 0.42 ? 1 : roll < 0.84 ? 2 : 3;
      const upright = rand() < 0.18;
      const dir = rand() < 0.5 ? -1 : 1;
      const cells = [start];
      for (let index = 1; index < count; index += 1) {
        if (upright) row += 1;
        else col += dir;
        if (col < colLo || col > colHi || row > rowHi) break;
        cells.push(row * cols + col);
      }
      addRun(cells, 0.1, 0.06, 140, 0.32 + rand() * 0.3, 0.5);
    };

    const traceOnce = (from: number, direction: number, stretch: number, urgent: boolean) => {
      const start = from >= 0 ? from : pickCell(0.5);
      if (start < 0) return;
      const reach = clamp(Math.round(clamp(finite(settingsRef.current.traceLength, 7), 1, 40) * stretch * (0.55 + rand() * 0.9)), 2, 64);
      const dir = direction || (rand() < 0.5 ? -1 : 1);
      let col = start % cols;
      let row = Math.floor(start / cols);
      let jogged = true;
      const cells = [start];
      for (let step = 1; step < reach; step += 1) {
        if (!jogged && rand() < 0.16) {
          const next = row + (rand() < 0.5 ? -1 : 1);
          if (next < rowLo || next > rowHi) break;
          row = next;
          jogged = true;
        } else {
          col += dir;
          jogged = false;
        }
        if (col < colLo || col > colHi) break;
        const cell = row * cols + col;
        if (!urgent && (!revealed(cell) || sampleCell(col, row).value < 0.15)) break;
        cells.push(cell);
      }
      if (cells.length < 2 && !urgent) return;
      addRun(cells, urgent ? 0.3 : 0.15, urgent ? 0.35 : 0.12, BASE_RATE * (0.8 + rand() * 0.4), 0.75, 0.55);
    };

    const anchorX = (group: number) => cssW * (group === 0 ? 0.24 + 0.05 * Math.sin(clock * 0.07 + phase[0]) : 0.77 + 0.05 * Math.sin(clock * 0.06 + phase[2]));

    const anchorY = (group: number) => cssH * (group === 0 ? 0.66 + 0.06 * Math.cos(clock * 0.05 + phase[1]) : 0.3 + 0.06 * Math.cos(clock * 0.08 + phase[3]));

    const labelCount = () => {
      let count = 0;
      for (const mark of marks) if (mark.labelled && mark.labelOut < 0) count += 1;
      return count;
    };

    const placeMark = (mark: Point) => {
      const settings = settingsRef.current;
      const roll = rand();
      const group = settings.regions ? (roll < 0.32 ? 0 : roll < 0.64 ? 1 : -1) : -1;
      const spread = 0.085 * Math.min(cssW, cssH);
      const margin = Math.max(squareSide, 0.03 * Math.min(cssW, cssH));
      const spacing2 = (2.3 * squareSide) ** 2;
      for (let attempt = 0; attempt < 14; attempt += 1) {
        let x: number;
        let y: number;
        if (group >= 0) {
          const angle = rand() * Math.PI * 2;
          const radius = spread * Math.sqrt(-2 * Math.log(1 - rand() * 0.98)) * 0.75;
          x = anchorX(group) + Math.cos(angle) * radius;
          y = anchorY(group) + Math.sin(angle) * radius;
        } else {
          x = margin + rand() * (cssW - 2 * margin);
          y = margin + rand() * (cssH - 2 * margin);
        }
        if (x < margin || x > cssW - margin || y < margin || y > cssH - margin) continue;
        const col = colAt(x);
        const row = rowAt(y);
        const cell = row * cols + col;
        const cx = centreX(cell);
        const cy = centreY(cell);
        if (introActive) {
          const d = scanDistance(cx, cy);
          if (d > scanRadius - scanBand || d < scanRadius - 3.2 * scanBand) continue;
        }
        if (sampleCell(col, row).value < 0.55 || reserved(cx, cy)) continue;
        if (Math.abs(cx - aim.x) < 4 * squareSide && Math.abs(cy - aim.y) < 3 * squareSide) continue;
        let crowded = false;
        for (const other of marks) {
          if (other === mark || other.mode !== 1) continue;
          if ((other.x - cx) ** 2 + (other.y - cy) ** 2 < spacing2) {
            crowded = true;
            break;
          }
        }
        if (crowded) continue;
        mark.mode = 1;
        mark.x = cx;
        mark.y = cy;
        mark.vx = 0;
        mark.vy = 0;
        mark.life = 8 + rand() * 12;
        mark.check = 0.3;
        mark.alpha = 0;
        mark.scale = 2;
        mark.spin = 0;
        mark.focus = 0;
        mark.focusGoal = 0;
        mark.filled = rand() < 0.38;
        mark.group = group;
        const allowed = Math.round(clamp(finite(settings.labels, 6), 0, 16));
        mark.labelled = labelCount() < allowed;
        mark.labelAt = clock + 0.16;
        mark.labelOut = -1;
        light(cell, 0.95, 0, 0.5, 0.5);
        return true;
      }
      return false;
    };

    const loseMark = (mark: Point) => {
      mark.mode = 2;
      mark.focusGoal = 0;
      if (mark.labelled && mark.labelOut < 0) mark.labelOut = clock;
    };

    const focusMark = (mark: Point, hold: number) => {
      mark.focusGoal = 1;
      mark.focusUntil = clock + hold;
      mark.glint = clock;
    };

    const focusNearest = (x: number, y: number, reach: number) => {
      let best: Point | null = null;
      let bestDistance = reach;
      for (const mark of marks) {
        if (mark.mode !== 1 || mark.alpha < 0.8) continue;
        const d = Math.hypot(mark.x - x, mark.y - y);
        if (d < bestDistance) {
          bestDistance = d;
          best = mark;
        }
      }
      if (best) focusMark(best, 1.6 + rand() * 0.6);
    };

    const glintCells = (mark: Point) => {
      const half = (squareSide * (1 + mark.focus)) / 2 - 2;
      const c0 = colAt(mark.x - half);
      const c1 = colAt(mark.x + half);
      const r0 = rowAt(mark.y - half);
      const r1 = rowAt(mark.y + half);
      for (let row = r0; row <= r1; row += 1) {
        for (let col = c0; col <= c1; col += 1) {
          const cell = row * cols + col;
          const cx = centreX(cell);
          const cy = centreY(cell);
          if (Math.abs(cx - mark.x) > half || Math.abs(cy - mark.y) > half) continue;
          if (rand() < 0.18) continue;
          light(cell, 0.8 + rand() * 0.2, 1, rand() < 0.14 ? 1 : 0, 0.42);
        }
      }
    };

    const waypoint = () => {
      const settings = settingsRef.current;
      const baseX = clamp(settings.targetX, 0.1, 0.9) * cssW;
      const baseY = clamp(settings.targetY, 0.1, 0.9) * cssH;
      const angle = rand() * Math.PI * 2;
      const radius = 0.35 + 0.65 * rand();
      return {
        x: clamp(baseX + Math.cos(angle) * radius * 0.2 * cssW, 0.12 * cssW, 0.88 * cssW),
        y: clamp(baseY + Math.sin(angle) * radius * 0.18 * cssH, 0.14 * cssH, 0.86 * cssH),
      };
    };

    const placeAim = () => {
      const settings = settingsRef.current;
      aim.x = aim.gx = aim.fromX = aim.toX = clamp(settings.targetX, 0.05, 0.95) * cssW;
      aim.y = aim.gy = aim.fromY = aim.toY = clamp(settings.targetY, 0.05, 0.95) * cssH;
      aim.vx = 0;
      aim.vy = 0;
      aim.gliding = false;
      aim.dwellUntil = clock + 2.6;
      aim.placed = true;
    };

    const burst = (cell: number) => {
      const col = cell % cols;
      const row = Math.floor(cell / cols);
      light(cell, 1, 1, 1, 0.8);
      traceOnce(cell, 1, 1.35, true);
      traceOnce(cell, -1, 1.35, true);
      if (row - 1 >= rowLo) traceOnce((row - 1) * cols + col, 1, 0.8, true);
      if (row + 1 <= rowHi) traceOnce((row + 1) * cols + col, -1, 0.8, true);
    };

    const apply = () => {
      const settings = settingsRef.current;
      const colorsNow = palette(settings.first, settings.second, settings.backgroundColor);
      uniforms.uBase.value.set(...colorsNow.base);
      uniforms.uTint.value.set(...colorsNow.tint);
      uniforms.uSparkA.value.set(...colorsNow.sparkA);
      uniforms.uSparkB.value.set(...colorsNow.sparkB);
      uniforms.uHot.value.set(...colorsNow.hot);
      uniforms.uLine.value.set(...colorsNow.line);
      uniforms.uInk.value = colorsNow.ink;
      uniforms.uLevel.value = (0.34 + 0.03 * colorsNow.ink) * clamp(finite(settings.brightness, 1), 0, 3);
      uniforms.uGlow.value = clamp(finite(settings.glow, 1), 0, 3);
      uniforms.uGridAlpha.value = (0.07 + 0.02 * colorsNow.ink) * clamp(finite(settings.grid, 1), 0, 4);
      uniforms.uGrain.value = clamp(finite(settings.grain, 0), 0, 1);
      uniforms.uShape.value = Math.max(0, ["rect", "square", "dot", "diamond"].indexOf(settings.shape));
      ground = toRgb(colorsNow.base);
      lineInk = toRgb(colorsNow.line);
      markInk = toRgb(colorsNow.mark);
      aimInk = toRgb(colorsNow.aim);
      focusInk = toRgb(colorsNow.focus);
      threshold = thresholdFor(clamp(finite(settings.coverage, 0.66), 0, 1));
      fieldUniforms.uThreshold.value = threshold;
      freq = 1 / (FIELD_UNIT * clamp(finite(settings.scale, 1), 0.2, 6));
      fieldUniforms.uFreq.value = freq;
      seedBits = (Math.floor(Math.abs(finite(settings.seed, 0))) * 7919) % 16777216;
      fieldUniforms.uSeed.value = seedBits;
      const wanted = Math.round(clamp(finite(settings.points, 24), 0, MAX_POINTS) * clamp(Math.sqrt((cssW * cssH) / (1280 * 720)), 0.5, 1.5));
      while (marks.length < wanted) {
        const mark = makePoint();
        mark.wait = introActive ? 0.25 + (marks.length / Math.max(1, wanted)) * INTRO_SECONDS * 0.8 : 0.1 + rand() * 1.2;
        marks.push(mark);
      }
      if (marks.length > wanted) marks = marks.slice(0, wanted);
    };

    const layout = () => {
      const settings = settingsRef.current;
      cssW = Math.max(1, root.clientWidth);
      cssH = Math.max(1, root.clientHeight);
      const native = viewport.devicePixelRatio || 1;
      dpr = clamp(Math.min(native, 3, Math.sqrt(PIXEL_BUDGET / (cssW * cssH))), 0.75, 3);
      width = Math.max(1, Math.round(cssW * dpr));
      height = Math.max(1, Math.round(cssH * dpr));
      renderer.setSize(width, height, false);
      if (hudCanvas.width !== width) hudCanvas.width = width;
      if (hudCanvas.height !== height) hudCanvas.height = height;
      const size = clamp(finite(settings.cellSize, 9), 4, 48);
      const aspect = clamp(finite(settings.cellAspect, 1.33), 0.6, 2.5);
      unit = size;
      const nextX = Math.max(3, Math.round(size * dpr));
      const nextY = Math.max(3, Math.round(size * aspect * dpr));
      const nextCols = Math.ceil(width / nextX) + 1;
      const nextRows = Math.ceil(height / nextY) + 1;
      const nextLeft = Math.floor((width - nextCols * nextX) / 2);
      const nextTop = Math.floor((height - nextRows * nextY) / 2);
      const changed = nextX !== pitchX || nextY !== pitchY || nextCols !== cols || nextRows !== rows || nextLeft !== gridLeft || nextTop !== gridTop;
      pitchX = nextX;
      pitchY = nextY;
      gridLeft = nextLeft;
      gridTop = nextTop;
      if (nextCols !== cols || nextRows !== rows) {
        cols = nextCols;
        rows = nextRows;
        fieldTarget.setSize(cols, rows);
        sparkTexture.dispose();
        sparkData = new Uint8Array(cols * rows * 4);
        sparkTexture = new THREE.DataTexture(sparkData, cols, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
        sparkTexture.minFilter = THREE.LinearFilter;
        sparkTexture.magFilter = THREE.LinearFilter;
        sparkTexture.generateMipmaps = false;
        sparkTexture.needsUpdate = true;
        uniforms.uSpark.value = sparkTexture;
        slotOf = new Int32Array(cols * rows).fill(-1);
        litCount = 0;
        runs.length = 0;
      } else if (changed) {
        clearSparks();
      }
      colLo = Math.max(0, Math.ceil(-gridLeft / pitchX - 0.5));
      colHi = Math.min(cols - 1, Math.floor((width - gridLeft) / pitchX - 0.5));
      rowLo = Math.max(0, Math.ceil(-gridTop / pitchY - 0.5));
      rowHi = Math.min(rows - 1, Math.floor((height - gridTop) / pitchY - 0.5));
      uniforms.uSize.value.set(width, height);
      uniforms.uPitch.value.set(pitchX, pitchY);
      uniforms.uOrigin.value.set(gridLeft, gridTop);
      uniforms.uCells.value.set(cols, rows);
      const stepX = Math.max(2, Math.round(96 / size));
      const stepY = Math.max(2, Math.round(96 / (size * aspect)));
      uniforms.uGridStep.value.set(stepX, stepY);
      uniforms.uGridShift.value.set(Math.floor(cols / 2) % stepX, Math.floor(rows / 2) % stepY);
      fieldUniforms.uOriginCss.value.set(gridLeft / dpr, gridTop / dpr);
      fieldUniforms.uPitchCss.value.set(pitchX / dpr, pitchY / dpr);
      const form = Math.max(0, ["rect", "square", "dot", "diamond"].indexOf(settings.shape));
      if (form === 1) {
        const side = parity(0.56 * Math.min(pitchX, pitchY), pitchX);
        uniforms.uCellExtent.value.set(side / 2, side / 2);
      } else if (form === 2) {
        const radius = 0.3 * Math.min(pitchX, pitchY);
        uniforms.uCellExtent.value.set(radius, radius);
      } else if (form === 3) {
        uniforms.uCellExtent.value.set(0.4 * pitchX, 0.42 * pitchY);
      } else {
        uniforms.uCellExtent.value.set(parity(0.56 * pitchX, pitchX) / 2, parity(0.64 * pitchY, pitchY) / 2);
      }
      const barW = parity(0.34 * pitchX, pitchX);
      const barH = parity(0.76 * pitchY, pitchY);
      const hotW = parity(0.52 * pitchX, pitchX);
      uniforms.uBarExtent.value.set(barW / 2, barH / 2);
      uniforms.uBarWiden.value = Math.max(0, (hotW - barW) / 2);
      hudScale = clamp(size / 9, 0.8, 1.6);
      squareSide = clamp(2.1 * size, 14, 44);
      fontPx = Math.max(8, Math.round(12 * hudScale * clamp(cssW / 720, 0.84, 1) * dpr));
      hud.font = `${fontPx}px ${FONT}`;
      glyph = hud.measureText("0").width;
      spacing = Math.round(fontPx * 0.16);
      if (!aim.placed) placeAim();
      scanX = aim.x * dpr;
      scanY = aim.y * dpr;
      const nearX = clamp(scanX, 0, width);
      const nearY = clamp(scanY, 0, height);
      scanNear = Math.hypot(scanX - nearX, scanY - nearY);
      scanFar = Math.max(Math.hypot(scanX, scanY), Math.hypot(scanX - width, scanY), Math.hypot(scanX, scanY - height), Math.hypot(scanX - width, scanY - height));
      scanBand = 3.2 * Math.max(pitchX, pitchY);
    };

    const stepSparks = () => {
      for (let index = runs.length - 1; index >= 0; index -= 1) {
        const run = runs[index];
        const reach = Math.min(run.cells.length, Math.floor((clock - run.start) * run.rate) + 1);
        while (run.head < reach) {
          const at = run.head;
          light(run.cells[at], run.peaks[at], run.hues[at], run.hots[at], run.decay);
          run.head += 1;
        }
        if (run.head >= run.cells.length) runs.splice(index, 1);
      }
      for (let slot = litCount - 1; slot >= 0; slot -= 1) {
        const cell = litCell[slot];
        const level = levelOf(slot);
        const at = cell * 4;
        if (level < 0) {
          sparkData[at] = 0;
          sparkData[at + 1] = 0;
          sparkData[at + 2] = 0;
          slotOf[cell] = -1;
          litCount -= 1;
          if (slot !== litCount) {
            litCell[slot] = litCell[litCount];
            litStart[slot] = litStart[litCount];
            litFrom[slot] = litFrom[litCount];
            litPeak[slot] = litPeak[litCount];
            litHue[slot] = litHue[litCount];
            litHot[slot] = litHot[litCount];
            litDecay[slot] = litDecay[litCount];
            slotOf[litCell[slot]] = slot;
          }
        } else {
          const byte = clamp(level, 0, 1) * 255;
          sparkData[at] = byte;
          sparkData[at + 1] = byte * litHue[slot];
          sparkData[at + 2] = byte * litHot[slot];
          sparkData[at + 3] = 255;
        }
        sparkDirty = true;
      }
    };

    const stepMarks = (dt: number) => {
      const margin = Math.max(squareSide, 0.03 * Math.min(cssW, cssH));
      for (const mark of marks) {
        if (mark.mode === 0) {
          mark.wait -= dt;
          if (mark.wait <= 0 && !placeMark(mark)) mark.wait = introActive ? 0.05 : 0.25;
        } else if (mark.mode === 1) {
          mark.life -= dt;
          const kick = 4.2 * Math.sqrt(dt);
          mark.vx += (-mark.vx / 2.4) * dt + (rand() + rand() + rand() - 1.5) * 2 * kick;
          mark.vy += (-mark.vy / 2.4) * dt + (rand() + rand() + rand() - 1.5) * 2 * kick;
          mark.x += mark.vx * dt;
          mark.y += mark.vy * dt;
          if ((mark.x < margin && mark.vx < 0) || (mark.x > cssW - margin && mark.vx > 0)) mark.vx *= -1;
          if ((mark.y < margin && mark.vy < 0) || (mark.y > cssH - margin && mark.vy > 0)) mark.vy *= -1;
          mark.check -= dt;
          if (mark.check <= 0) {
            mark.check = 0.3;
            if (sampleCell(colAt(mark.x), rowAt(mark.y)).value < 0.1 || reserved(mark.x, mark.y)) mark.life = Math.min(mark.life, 0.4);
          }
          if (mark.focusGoal > 0 && clock > mark.focusUntil) mark.focusGoal = 0;
          if (mark.focus > 0.3 && clock >= mark.glint) {
            glintCells(mark);
            mark.glint = clock + 0.11 + rand() * 0.07;
          }
          if (mark.life <= 0) loseMark(mark);
        } else if (mark.alpha < 0.01) {
          mark.mode = 0;
          mark.alpha = 0;
          mark.labelled = false;
          mark.wait = 0.3 + rand() * 1.4;
        }
        [mark.scale, mark.spin] = spring(mark.scale, mark.spin, mark.mode === 2 ? 1.35 : 1, 14, dt);
        mark.alpha += ((mark.mode === 1 ? 1 : 0) - mark.alpha) * (1 - Math.exp(-dt / (mark.mode === 1 ? 0.12 : 0.22)));
        mark.focus += (mark.focusGoal - mark.focus) * (1 - Math.exp(-dt / 0.16));
        if (mark.labelled && mark.labelOut >= 0 && clock - mark.labelOut > 0.2) {
          mark.labelled = false;
          mark.labelOut = -1;
        }
      }
      const rate = clamp(finite(settingsRef.current.focus, 1), 0, 4);
      if (rate > 0 && !introActive) {
        focusIn -= dt;
        if (focusIn <= 0) {
          focusIn = (1.3 + rand() * 1.5) / rate;
          const ready = marks.filter((mark) => mark.mode === 1 && mark.alpha > 0.9 && mark.focus < 0.1);
          if (ready.length > 0) focusMark(ready[Math.floor(rand() * ready.length)], 1.1 + rand() * 0.8);
        }
      }
    };

    const stepAim = (realDt: number, dt: number) => {
      const settings = settingsRef.current;
      const following = settings.interactive && !settings.paused && !reduced && (pointer.inside || pointer.tapUntil > clock);
      if (following) {
        aim.gx = pointer.x;
        aim.gy = pointer.y;
        aim.gliding = false;
        aim.dwellUntil = clock + 2.4;
      } else if (dt > 0) {
        if (aim.gliding) {
          const u = (clock - aim.at) / aim.dur;
          const e = smoother(u);
          aim.gx = aim.fromX + (aim.toX - aim.fromX) * e;
          aim.gy = aim.fromY + (aim.toY - aim.fromY) * e;
          if (u >= 1) {
            aim.gliding = false;
            aim.dwellUntil = clock + 3 + rand() * 2.6;
          }
        } else if (clock > aim.dwellUntil && !introActive) {
          const next = waypoint();
          aim.fromX = aim.gx;
          aim.fromY = aim.gy;
          aim.toX = next.x;
          aim.toY = next.y;
          aim.at = clock;
          aim.dur = 1.5 + rand() * 0.9;
          aim.gliding = true;
        }
      }
      const step = Math.min(realDt, 0.05);
      const omega = following ? 11 : 20;
      [aim.x, aim.vx] = spring(aim.x, aim.vx, aim.gx, omega, step);
      [aim.y, aim.vy] = spring(aim.y, aim.vy, aim.gy, omega, step);
      const pace = Math.hypot(aim.vx, aim.vy);
      aim.still = pace < 14 ? aim.still + step : 0;
      if (!aim.locked && aim.still > 0.45) {
        aim.locked = true;
        aim.tagAt = clock;
        aim.scale = Math.max(aim.scale, 1.18);
        if (dt > 0) focusNearest(aim.x, aim.y, 6 * squareSide);
      } else if (aim.locked && pace > 60) {
        aim.locked = false;
        aim.tagAt = clock;
      }
      [aim.scale, aim.spin] = spring(aim.scale, aim.spin, 1, 15, step);
      aim.alpha += (1 - aim.alpha) * (1 - Math.exp(-step / 0.2));
    };

    const stepZones = (dt: number) => {
      const settings = settingsRef.current;
      const half = squareSide / 2;
      const margin = 1.5 * unit;
      zones.forEach((zone, group) => {
        let count = 0;
        let l = Infinity;
        let t = Infinity;
        let r = -Infinity;
        let b = -Infinity;
        for (const mark of marks) {
          if (mark.mode !== 1 || mark.group !== group || mark.alpha < 0.6) continue;
          count += 1;
          l = Math.min(l, mark.x - half);
          t = Math.min(t, mark.y - half);
          r = Math.max(r, mark.x + half);
          b = Math.max(b, mark.y + half);
        }
        const goal = settings.regions && count >= 2 ? 1 : 0;
        if (goal > 0) {
          l -= margin;
          t -= margin;
          r += margin;
          b += margin;
          if (zone.alpha < 0.02) {
            zone.l = l - 2 * margin;
            zone.t = t - 2 * margin;
            zone.r = r + 2 * margin;
            zone.b = b + 2 * margin;
            zone.vl = zone.vt = zone.vr = zone.vb = 0;
          }
          [zone.l, zone.vl] = spring(zone.l, zone.vl, l, 3.2, dt);
          [zone.t, zone.vt] = spring(zone.t, zone.vt, t, 3.2, dt);
          [zone.r, zone.vr] = spring(zone.r, zone.vr, r, 3.2, dt);
          [zone.b, zone.vb] = spring(zone.b, zone.vb, b, 3.2, dt);
        }
        zone.alpha += (goal - zone.alpha) * (1 - Math.exp(-dt / 0.35));
      });
    };

    const spawnRate = (factor: number) => {
      const visibleCells = Math.max(1, (colHi - colLo + 1) * (rowHi - rowLo + 1));
      return factor * clamp(finite(settingsRef.current.coverage, 0.66), 0.05, 1) * 0.75 * visibleCells;
    };

    const simulate = (dt: number) => {
      const settings = settingsRef.current;
      clock += dt;
      fieldClock += dt * clamp(finite(settings.drift, 1), 0, 6);
      if (introActive) {
        introClock += dt;
        const progress = clamp(introClock / INTRO_SECONDS, 0, 1);
        scanRadius = scanNear - scanBand + (scanFar - scanNear + 2 * scanBand) * (1 - (1 - progress) ** 3);
        if (progress >= 1) {
          introActive = false;
          scanRadius = 1e6;
        }
      }
      const twinkleRate = spawnRate(0.13 * clamp(finite(settings.twinkle, 1), 0, 4));
      if (twinkleRate > 0) {
        twinkleIn -= dt;
        let guard = 0;
        while (twinkleIn <= 0 && guard < 40) {
          twinkleOnce();
          twinkleIn += -Math.log(1 - rand() * 0.999) / twinkleRate;
          guard += 1;
        }
        if (twinkleIn < 0) twinkleIn = 0;
      }
      const runRate = spawnRate(clamp(finite(settings.signals, 1), 0, 4) / 1100);
      if (runRate > 0) {
        runIn -= dt;
        let guard = 0;
        while (runIn <= 0 && guard < 8) {
          traceOnce(-1, 0, 1, false);
          runIn += -Math.log(1 - rand() * 0.999) / runRate;
          guard += 1;
        }
        if (runIn < 0) runIn = 0;
      }
      stepSparks();
      stepMarks(dt);
      stepZones(dt);
    };

    const step = (realDt: number) => {
      const settings = settingsRef.current;
      const live = !reduced && !settings.paused;
      const dt = live ? realDt * clamp(finite(settings.speed, 1), 0, 4) : 0;
      if (dt > 0) simulate(dt);
      stepAim(realDt, dt);
      fieldUniforms.uTime.value = fieldClock;
      uniforms.uScan.value.set(scanX, scanY, introActive ? scanRadius : 1e6);
      uniforms.uScanBand.value = scanBand;
      uniforms.uTick.value = (clock * 24) % 1000;
      if (sparkDirty) {
        sparkTexture.needsUpdate = true;
        sparkDirty = false;
      }
      return live;
    };

    const rgba = (rgb: Rgb, alpha: number) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${clamp(alpha, 0, 1).toFixed(3)})`;

    const textWidth = (text: string) => text.length * (glyph + spacing) - spacing;

    const writeText = (text: string, x: number, y: number, count: number, scrambleTail: boolean) => {
      const advance = glyph + spacing;
      for (let index = 0; index < count; index += 1) {
        let char = text[index];
        if (scrambleTail && index >= count - 2 && char >= "0" && char <= "9") char = String(Math.floor(rand() * 10));
        hud.fillText(char, x + index * advance, y);
      }
    };

    const typedOf = (text: string, since: number) => clamp(Math.floor((clock - since) / 0.026), 0, text.length);

    const drawTag = (text: string, x: number, y: number, since: number, alpha: number, ink: Rgb) => {
      const typed = typedOf(text, since);
      const padX = Math.round(fontPx * 0.55);
      const boxH = Math.round(fontPx * 1.75);
      const boxW = Math.round(textWidth(text) + 2 * padX);
      const line = Math.max(1, Math.round(dpr));
      const left = Math.round(x);
      const top = Math.round(y);
      hud.fillStyle = rgba(ground, 0.82 * alpha);
      hud.fillRect(left, top, boxW, boxH);
      hud.strokeStyle = rgba(lineInk, 0.5 * alpha);
      hud.lineWidth = line;
      hud.strokeRect(left + line / 2, top + line / 2, boxW - line, boxH - line);
      hud.fillStyle = rgba(ink, 0.92 * alpha);
      writeText(text, left + padX, top + boxH / 2, typed, typed < text.length);
      return { w: boxW, h: boxH };
    };

    const drawRay = (mark: Point, strength: number, lineWidth: number, boxW: number, boxH: number) => {
      const ox = aim.x * dpr;
      const oy = aim.y * dpr;
      const { left, top, size } = squareOf(mark);
      const dx = left + size / 2 - ox;
      const dy = top + size / 2 - oy;
      const ax = Math.abs(dx);
      const ay = Math.abs(dy);
      if (ax + ay < 1) return;
      const from = Math.min(ax > 1e-6 ? boxW / 2 / ax : Infinity, ay > 1e-6 ? boxH / 2 / ay : Infinity);
      const to = 1 - size / 2 / Math.max(ax, ay);
      if (to - from <= 0.02) return;
      const sx = ox + dx * from;
      const sy = oy + dy * from;
      const ex = ox + dx * to;
      const ey = oy + dy * to;
      const gradient = hud.createLinearGradient(sx, sy, ex, ey);
      gradient.addColorStop(0, rgba(lineInk, strength * 0.3));
      gradient.addColorStop(1, rgba(lineInk, strength));
      hud.strokeStyle = gradient;
      hud.lineWidth = lineWidth;
      hud.beginPath();
      hud.moveTo(sx, sy);
      hud.lineTo(ex, ey);
      hud.stroke();
    };

    const squareOf = (mark: Point) => {
      const side = squareSide * mark.scale * (1 + mark.focus) * dpr;
      const left = Math.round(mark.x * dpr - side / 2);
      const top = Math.round(mark.y * dpr - side / 2);
      return { left, top, size: Math.round(side) };
    };

    const drawHud = () => {
      hud.setTransform(1, 0, 0, 1, 0, 0);
      hud.clearRect(0, 0, width, height);
      const settings = settingsRef.current;
      hud.font = `${fontPx}px ${FONT}`;
      hud.textBaseline = "middle";
      hud.textAlign = "left";
      const line = Math.max(1, Math.round(dpr));
      const edge = 6 * dpr;
      const strength = 0.42 * clamp(finite(settings.rays, 1), 0, 3);
      const fine = Math.max(1, Math.round(dpr * 0.5));
      const aimW = Math.round(5 * unit * dpr * aim.scale);
      const aimH = Math.round(3.2 * unit * dpr * aim.scale);
      const labelCap = clamp(finite(settings.labels, 6), 0, 16);
      const tagH = Math.round(fontPx * 1.75);
      const taken: number[] = [];
      const claimRect = (l: number, t: number, r: number, b: number) => {
        taken.push(l, t, r, b);
      };
      const isFree = (l: number, t: number, r: number, b: number) => {
        if (l < edge || t < edge || r > width - edge || b > height - edge) return false;
        for (let i = 0; i < taken.length; i += 4) if (l < taken[i + 2] && r > taken[i] && t < taken[i + 3] && b > taken[i + 1]) return false;
        return true;
      };
      for (const mark of marks) {
        if (mark.alpha < 0.01 || !mark.filled) continue;
        const { left, top, size } = squareOf(mark);
        hud.fillStyle = rgba(ground, 0.62 * mark.alpha * (1 - mark.focus));
        hud.fillRect(left, top, size, size);
      }
      if (strength > 0) for (const mark of marks) if (mark.alpha > 0.01) drawRay(mark, strength * mark.alpha * aim.alpha, fine, aimW, aimH);
      const tabs: { text: string; x: number; y: number; alpha: number }[] = [];
      if (settings.regions) {
        const both = zones[0].alpha > 0.01 && zones[1].alpha > 0.01;
        const sideOf = (index: number) => {
          const centre = (zones[index].l + zones[index].r) / 2;
          if (!both) return centre < cssW / 2 ? "L" : "R";
          const other = (zones[1 - index].l + zones[1 - index].r) / 2;
          return centre <= other ? "L" : "R";
        };
        zones.forEach((zone, index) => {
          if (zone.alpha < 0.01) return;
          const l = Math.round(zone.l * dpr);
          const t = Math.round(zone.t * dpr);
          const r = Math.round(zone.r * dpr);
          const b = Math.round(zone.b * dpr);
          hud.strokeStyle = rgba(lineInk, 0.38 * zone.alpha);
          hud.lineWidth = line;
          hud.strokeRect(l + line / 2, t + line / 2, r - l - line, b - t - line);
          if (labelCap > 0) tabs.push({ text: `SECTOR ${sideOf(index)}`, x: l, y: t - tagH - Math.round(4 * dpr), alpha: zone.alpha });
        });
      }
      for (const mark of marks) {
        if (mark.alpha < 0.01) continue;
        const { left, top, size } = squareOf(mark);
        const tone = mark.focus > 0.5 ? focusInk : markInk;
        hud.strokeStyle = rgba(tone, (0.82 + 0.18 * mark.focus) * mark.alpha);
        hud.lineWidth = line;
        hud.strokeRect(left + line / 2, top + line / 2, size - line, size - line);
        claimRect(left - line, top - line, left + size + line, top + size + line);
      }
      for (const tab of tabs) {
        const size = drawTag(tab.text, tab.x, tab.y, -10, tab.alpha, lineInk);
        claimRect(tab.x, tab.y, tab.x + size.w, tab.y + size.h);
      }
      if (aim.alpha > 0.01) {
        const boxW = aimW;
        const boxH = aimH;
        const left = Math.round(aim.x * dpr - boxW / 2);
        const top = Math.round(aim.y * dpr - boxH / 2);
        const thick = line;
        hud.strokeStyle = rgba(aimInk, 0.82 * aim.alpha);
        hud.lineWidth = thick;
        hud.strokeRect(left + thick / 2, top + thick / 2, boxW - thick, boxH - thick);
        const tick = Math.round(boxH * 0.24);
        const mid = top + Math.round(boxH / 2) + (thick % 2) / 2;
        hud.beginPath();
        hud.moveTo(left - tick, mid);
        hud.lineTo(left, mid);
        hud.moveTo(left + boxW, mid);
        hud.lineTo(left + boxW + tick, mid);
        hud.stroke();
        claimRect(left - tick, top, left + boxW + tick, top + boxH);
        if (labelCap > 0) {
          const word = aim.locked ? "LOCK" : "TARGET";
          const tagW = textWidth(word) + 2 * Math.round(fontPx * 0.55);
          let tagX = left + boxW + Math.round(fontPx * 0.8);
          if (tagX + tagW > width - edge) tagX = left - Math.round(fontPx * 0.8) - tagW;
          const tagY = Math.max(edge, top - Math.round(tagH * 0.75));
          const size = drawTag(word, tagX, tagY, aim.tagAt, aim.alpha, lineInk);
          claimRect(tagX, tagY, tagX + size.w, tagY + size.h);
        }
      }
      if (settings.status) {
        let count = 0;
        for (const mark of marks) if (mark.mode === 1 && mark.alpha > 0.5) count += 1;
        const inset = Math.round(Math.max(16, 0.028 * Math.min(cssW, cssH)) * dpr);
        const size = drawTag(`TRACKING ${count} POINTS`, inset, inset, -10, 1, lineInk);
        claimRect(inset, inset, inset + size.w, inset + size.h);
        reserve.r = (inset + size.w) / dpr;
        reserve.b = (inset + size.h) / dpr;
      } else {
        reserve.r = 0;
        reserve.b = 0;
      }
      if (labelCap > 0) {
        const gap = Math.round(fontPx * 0.45);
        const half = Math.round(fontPx * 0.62);
        for (const mark of marks) {
          if (!mark.labelled || mark.alpha < 0.01) continue;
          const text = `X ${pad(mark.x)} Y ${pad(mark.y)}`;
          const typed = typedOf(text, mark.labelAt);
          if (typed <= 0) continue;
          const fade = mark.labelOut >= 0 ? 1 - clamp((clock - mark.labelOut) / 0.2, 0, 1) : 1;
          const { left, top, size } = squareOf(mark);
          const textW = textWidth(text);
          let chosen = -1;
          let x = 0;
          let y = 0;
          for (let k = 0; k < 4 && chosen < 0; k += 1) {
            const corner = (mark.corner + k) % 4;
            const cx = corner === 0 || corner === 1 ? left + size + gap : left - gap - textW;
            const cy = corner === 0 || corner === 2 ? top - half : top + size + half;
            if (isFree(cx - 2, cy - half, cx + textW + 2, cy + half)) {
              chosen = corner;
              x = cx;
              y = cy;
            }
          }
          if (chosen < 0) continue;
          mark.corner = chosen;
          claimRect(x - 2, y - half, x + textW + 2, y + half);
          hud.fillStyle = rgba(lineInk, 0.86 * mark.alpha * fade);
          writeText(text, Math.round(x), Math.round(y), typed, typed < text.length);
        }
      }
    };

    const render = () => {
      mesh.material = fieldMaterial;
      renderer.setRenderTarget(fieldTarget);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      mesh.material = material;
      uniforms.uField.value = fieldTarget.texture;
      renderer.render(scene, camera);
      drawHud();
    };

    const tick = (stamp: number) => {
      raf = 0;
      ticking = true;
      const interval = last ? stamp - last : 0;
      const dt = Math.min(0.05, last ? interval / 1000 : 1 / 60);
      last = stamp;
      const keepGoing = step(dt);
      render();
      ticking = false;
      const settling = pointer.inside || Math.hypot(aim.vx, aim.vy) > 0.5;
      if ((keepGoing || settling) && inView && !doc.hidden && !disposed) raf = viewport.requestAnimationFrame(tick);
      else last = 0;
    };

    const wake = () => {
      if (raf || ticking || disposed) return;
      if (!inView || doc.hidden) return;
      raf = viewport.requestAnimationFrame(tick);
    };

    const locate = (clientX: number, clientY: number) => {
      const rect = root.getBoundingClientRect();
      if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom || rect.width <= 0) return null;
      const zoom = rect.width / Math.max(1, root.clientWidth);
      return { x: (clientX - rect.left) / zoom, y: (clientY - rect.top) / zoom };
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const spot = locate(event.clientX, event.clientY);
      if (!spot) {
        pointer.inside = false;
        return;
      }
      pointer.x = spot.x;
      pointer.y = spot.y;
      if (!pointer.inside) {
        pointer.inside = true;
        wake();
      }
    };

    const onLeave = () => {
      pointer.inside = false;
    };

    const fire = (x: number, y: number) => {
      const settings = settingsRef.current;
      if (reduced || settings.paused || cols <= 0) return;
      burst(rowAt(y) * cols + colAt(x));
      aim.scale = Math.max(aim.scale, 1.3);
      focusNearest(x, y, 8 * squareSide);
      wake();
    };

    const onClick = (event: MouseEvent) => {
      if (!settingsRef.current.interactive || reduced) return;
      const spot = locate(event.clientX, event.clientY);
      if (!spot) return;
      if (!pointer.inside) {
        pointer.x = spot.x;
        pointer.y = spot.y;
        pointer.tapUntil = clock + 3.2;
      }
      fire(spot.x, spot.y);
    };

    const warm = () => {
      introActive = false;
      scanRadius = 1e6;
      for (let index = 0; index < 300; index += 1) simulate(1 / 60);
      for (const mark of marks) {
        mark.labelAt = -10;
        mark.alpha = mark.mode === 1 ? 1 : 0;
        mark.scale = 1;
      }
      aim.alpha = 1;
      aim.locked = true;
      aim.tagAt = -10;
      sparkTexture.needsUpdate = true;
    };

    replayRef.current = () => {
      if (reduced) return;
      clearSparks();
      introActive = true;
      introClock = 0;
      aim.alpha = 0;
      aim.scale = 1.6;
      aim.locked = false;
      aim.tagAt = clock;
      placeAim();
      scanX = aim.x * dpr;
      scanY = aim.y * dpr;
      scanRadius = scanNear - scanBand;
      marks.forEach((mark, index) => {
        mark.mode = 0;
        mark.alpha = 0;
        mark.focus = 0;
        mark.focusGoal = 0;
        mark.labelled = false;
        mark.wait = 0.25 + (index / Math.max(1, marks.length)) * INTRO_SECONDS * 0.8;
      });
      zones.forEach((zone) => {
        zone.alpha = 0;
      });
      wake();
    };

    flashRef.current = (x = 0.5, y = 0.5) => {
      fire(clamp(x, 0, 1) * cssW, clamp(y, 0, 1) * cssH);
    };

    syncRef.current = () => {
      layout();
      apply();
      step(0);
      render();
      wake();
    };

    layout();
    apply();
    if (introActive) {
      scanRadius = scanNear - scanBand;
      aim.alpha = 0;
      aim.scale = 1.6;
      aim.tagAt = 0.3;
    } else {
      aim.alpha = 1;
    }
    if (reduced) warm();
    step(0);
    render();

    const observer = new ResizeObserver(() => {
      const wasW = cssW;
      const wasH = cssH;
      layout();
      if (wasW > 1 && wasH > 1 && (wasW !== cssW || wasH !== cssH)) {
        const sx = cssW / wasW;
        const sy = cssH / wasH;
        aim.x *= sx;
        aim.gx *= sx;
        aim.toX *= sx;
        aim.fromX *= sx;
        aim.y *= sy;
        aim.gy *= sy;
        aim.toY *= sy;
        aim.fromY *= sy;
        for (const mark of marks) {
          mark.x *= sx;
          mark.y *= sy;
        }
      }
      apply();
      step(0);
      render();
    });
    observer.observe(root);
    const sight = new IntersectionObserver((entries) => {
      inView = entries.some((entry) => entry.isIntersecting);
      if (inView) {
        if (introActive) playedRef.current = true;
        wake();
      }
    });
    sight.observe(root);
    const onVisibility = () => wake();
    doc.addEventListener("visibilitychange", onVisibility);
    doc.addEventListener("pointermove", onMove, { passive: true });
    doc.addEventListener("click", onClick, { passive: true });
    doc.documentElement.addEventListener("pointerleave", onLeave);
    wake();

    return () => {
      disposed = true;
      viewport.cancelAnimationFrame(raf);
      observer.disconnect();
      sight.disconnect();
      doc.removeEventListener("visibilitychange", onVisibility);
      doc.removeEventListener("pointermove", onMove);
      doc.removeEventListener("click", onClick);
      doc.documentElement.removeEventListener("pointerleave", onLeave);
      replayRef.current = () => {};
      flashRef.current = () => {};
      syncRef.current = () => {};
      geometry.dispose();
      material.dispose();
      fieldMaterial.dispose();
      fieldTarget.dispose();
      sparkTexture.dispose();
      renderer.dispose();
    };
  }, [intro, reduced]);

  useEffect(() => {
    syncRef.current();
  }, [first, second, backgroundColor, cellSize, cellAspect, shape, coverage, scale, drift, brightness, twinkle, signals, traceLength, points, labels, rays, targetX, targetY, focus, regions, status, grid, glow, grain, speed, seed, interactive, paused]);

  return (
    <div ref={rootRef} className={cn("relative isolate h-full min-h-[240px] w-full overflow-hidden", className)} style={{ background: backgroundColor, ...style }}>
      <canvas ref={glRef} aria-hidden="true" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block" }} />
      <canvas ref={hudRef} aria-hidden="true" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", display: "block", pointerEvents: "none" }} />
      {children && <div className="relative z-10 h-full w-full">{children}</div>}
    </div>
  );
});

CircuitFlash.displayName = "CircuitFlash";

export { CircuitFlash };
export default CircuitFlash;
