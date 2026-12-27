// zero-demos/alpine-sunset/build_and_run.mjs
// Pure hand-authored x86-64 static W^X ELF64 binary composed from 8 UNCHANGED verified zerolang catalog routines:
//   shade/sky_atmosphere@0.0.0   (Rayleigh + Mie + multi-lobe sun corona + finite-distance aerial perspective)
//   shade/fbm_ridged_2d@0.0.0    (hydraulic-eroded multi-octave ridged multifractal + analytical derivatives)
//   shade/fresnel_schlick@0.0.0  (Fresnel grazing lake reflection)
//   img/tonemap_agx@0.0.0        (AgX filmic tone mapping, pinned rodata)
//   img/linear_to_srgb@0.0.0     (exact IEC 61966-2-1 sRGB, pinned rodata)
//   img/write_png_stored@0.0.0   (lossless PNG encoder)
//   sys/write_all@0.0.0 + sys/exit@0.0.0
//
// Renders a 320x180 (16:9) golden-hour alpine canyon reflected in a rippled mirror lake to PNG via stdout.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const REPO = "C:/Users/riyat/Work/ZeroTest/zerolang";
const OUT = "C:/Users/riyat/Work/ZeroTest/zero-demos/alpine-sunset";
mkdirSync(OUT, { recursive: true });

const W = 1920;
const H = 1080;
const COUNT = W * H;

// Tiny exact x86-64 + SSE4.1 opcode emitter (pure hand-encoded bytes, zero external assembler/compiler)
class Asm {
  constructor() { this.ops = []; }
  label(name) { this.ops.push({ label: name }); }
  raw(bytes, comment) { this.ops.push({ bytes, comment }); }
  imm32(n) { const b = Buffer.alloc(4); b.writeInt32LE(n | 0, 0); return [...b]; }
  imm64(n) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n), 0); return [...b]; }
  rel32(opBytes, target, comment) { this.ops.push({ bytes: [...opBytes, 0, 0, 0, 0], rel32: target, comment }); }
  callAbs(addr, comment) { this.rel32([0xe8], { abs: addr }, comment); }
  jmp(target, comment = `jmp ${target}`) { this.rel32([0xe9], target, comment); }
  jcc(cc, target, comment) { this.rel32([0x0f, cc], target, comment); }

  // REX helper for xmm-xmm (reg = dst 0..15, rm = src 0..15)
  _rex(reg, rm, w = 0) {
    const r = (reg >> 3) & 1, b = (rm >> 3) & 1;
    const v = 0x40 | (w << 3) | (r << 2) | b;
    return v === 0x40 ? [] : [v];
  }
  _modrm(reg, rm, mod = 3) { return [(mod << 6) | ((reg & 7) << 3) | (rm & 7)]; }
  // SSE2/SSE packed or scalar reg,reg: prefix (optional), [REX], opcode[], ModRM, optional imm8
  sseRR(prefix, op, dst, src, imm, comment) {
    const rex = this._rex(dst, src);
    const bytes = [...prefix, ...rex, ...op, ...this._modrm(dst, src)];
    if (imm !== undefined && imm !== null) bytes.push(imm & 0xff);
    this.raw(bytes, comment);
  }
  // Load/store xmm from [rsp+disp32]
  movapsLoadRsp(dst, disp, comment) {
    const rex = this._rex(dst, 0);
    this.raw([...rex, 0x0f, 0x28, ((dst & 7) << 3) | 0x84, 0x24, ...this.imm32(disp)], comment);
  }
  movapsStoreRsp(disp, src, comment) {
    const rex = this._rex(src, 0);
    this.raw([...rex, 0x0f, 0x29, ((src & 7) << 3) | 0x84, 0x24, ...this.imm32(disp)], comment);
  }
  // Load xmm from [r15+disp32] (scene constants in .rodata, 16-byte aligned!)
  movapsLoadR15(dst, disp, comment) {
    const rex = this._rex(dst, 15);
    this.raw([...rex, 0x0f, 0x28, ((dst & 7) << 3) | 0x87, ...this.imm32(disp)], comment);
  }
  movssLoadR15(dst, disp, comment) {
    const rex = this._rex(dst, 15);
    this.raw([0xf3, ...rex, 0x0f, 0x10, ((dst & 7) << 3) | 0x87, ...this.imm32(disp)], comment);
  }
  movssLoadRsp(dst, disp, comment) {
    const rex = this._rex(dst, 0);
    this.raw([0xf3, ...rex, 0x0f, 0x10, ((dst & 7) << 3) | 0x84, 0x24, ...this.imm32(disp)], comment);
  }
  movssStoreRsp(disp, src, comment) {
    const rex = this._rex(src, 0);
    this.raw([0xf3, ...rex, 0x0f, 0x11, ((src & 7) << 3) | 0x84, 0x24, ...this.imm32(disp)], comment);
  }
  // Common SSE helpers
  movaps(d, s, c) { this.sseRR([], [0x0f, 0x28], d, s, null, c || `movaps xmm${d}, xmm${s}`); }
  xorps(d, s, c)  { this.sseRR([], [0x0f, 0x57], d, s, null, c || `xorps xmm${d}, xmm${s}`); }
  andps(d, s, c)  { this.sseRR([], [0x0f, 0x54], d, s, null, c || `andps xmm${d}, xmm${s}`); }
  addss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x58], d, s, null, c || `addss xmm${d}, xmm${s}`); }
  subss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x5c], d, s, null, c || `subss xmm${d}, xmm${s}`); }
  mulss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x59], d, s, null, c || `mulss xmm${d}, xmm${s}`); }
  divss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x5e], d, s, null, c || `divss xmm${d}, xmm${s}`); }
  sqrtss(d, s, c) { this.sseRR([0xf3], [0x0f, 0x51], d, s, null, c || `sqrtss xmm${d}, xmm${s}`); }
  maxss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x5f], d, s, null, c || `maxss xmm${d}, xmm${s}`); }
  minss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x5d], d, s, null, c || `minss xmm${d}, xmm${s}`); }
  comiss(d, s, c) { this.sseRR([], [0x0f, 0x2f], d, s, null, c || `comiss xmm${d}, xmm${s}`); }
  addps(d, s, c)  { this.sseRR([], [0x0f, 0x58], d, s, null, c || `addps xmm${d}, xmm${s}`); }
  subps(d, s, c)  { this.sseRR([], [0x0f, 0x5c], d, s, null, c || `subps xmm${d}, xmm${s}`); }
  mulps(d, s, c)  { this.sseRR([], [0x0f, 0x59], d, s, null, c || `mulps xmm${d}, xmm${s}`); }
  maxps(d, s, c)  { this.sseRR([], [0x0f, 0x5f], d, s, null, c || `maxps xmm${d}, xmm${s}`); }
  minps(d, s, c)  { this.sseRR([], [0x0f, 0x5d], d, s, null, c || `minps xmm${d}, xmm${s}`); }
  unpcklps(d, s, c) { this.sseRR([], [0x0f, 0x14], d, s, null, c || `unpcklps xmm${d}, xmm${s}`); }
  shufps(d, s, imm, c) { this.sseRR([], [0x0f, 0xc6], d, s, imm, c || `shufps xmm${d}, xmm${s}, 0x${imm.toString(16)}`); }
  cvtsi2ss(d, gpr, c) {
    const rex = this._rex(d, gpr);
    this.raw([0xf3, ...rex, 0x0f, 0x2a, ...this._modrm(d, gpr)], c || `cvtsi2ss xmm${d}, gpr${gpr}`);
  }
  insertps(d, s, imm, c) {
    const rex = this._rex(d, s);
    this.raw([0x66, ...rex, 0x0f, 0x3a, 0x21, ...this._modrm(d, s), imm & 0xff], c || `insertps xmm${d}, xmm${s}, 0x${imm.toString(16)}`);
  }
  // Broadcast lane 0 of xmm d across all 4 lanes
  splat0(d) { this.shufps(d, d, 0x00, `splat0 xmm${d}`); }

  build(baseVa) {
    let off = 0;
    const labels = new Map();
    for (const op of this.ops) {
      if (op.label) { labels.set(op.label, baseVa + off); continue; }
      off += op.bytes.length;
    }
    const bytes = [];
    const lines = [];
    off = 0;
    for (const op of this.ops) {
      if (op.label) continue;
      const bs = [...op.bytes];
      if (op.rel32 !== undefined) {
        const tgt = typeof op.rel32 === "object" ? op.rel32.abs : labels.get(op.rel32);
        if (tgt === undefined) throw new Error(`Missing label: ${op.rel32}`);
        const disp = tgt - (baseVa + off + bs.length);
        const dv = Buffer.alloc(4); dv.writeInt32LE(disp, 0);
        for (let i = 0; i < 4; i++) bs[bs.length - 4 + i] = dv[i];
      }
      bytes.push(...bs);
      const hex = bs.map((x) => x.toString(16).padStart(2, "0")).join(" ");
      lines.push(`${off.toString(16).padStart(4, "0")}: ${hex.padEnd(28)} ; ${op.comment}`);
      off += bs.length;
    }
    return { bytes: Buffer.from(bytes), hexText: lines.join("\n") + "\n" };
  }
}

function parseHexText(hexText) {
  const out = [];
  for (const line of hexText.split("\n")) {
    const m = line.split(";")[0].match(/^[0-9a-fA-F]+:\s*(.*)$/);
    if (!m) continue;
    for (const tok of m[1].trim().split(/\s+/)) if (tok) out.push(parseInt(tok, 16));
  }
  return Buffer.from(out);
}
const loadHex = (rel) => parseHexText(readFileSync(join(REPO, rel), "utf8"));

// Virtual memory map:
// 0x400000: ELF headers (4KB, R)
// 0x401000: .text (16KB, RX):
//   0x401000..0x402fff: caller.hex
//   0x403000..0x404fff: 8 unchanged verified catalog bundles
// 0x405000: .rodata (4KB, R):
//   0x405000: tonemap_agx rodata (160 B)
//   0x405100: linear_to_srgb rodata (96 B)
//   0x405200: scene constants (16-byte aligned vec4f/f32 table, addressed via r15)
// 0x406000: .bss (RW, 2MB):
//   0x406000: rgba32f buffer (320*180*16 = 921,600 B = 0xe1000)
//   0x4f0000: rgb8 buffer    (320*180*3  = 172,800 B = 0x2a300)
//   0x520000: png buffer     (262,144 B  = 0x40000)

const VA_TEXT = 0x401000;
const VA_RO = 0x405000;
const VA_AGX_RO = 0x405000;
const VA_SRGB_RO = 0x405100;
const VA_SCENE = 0x405200;
const VA_RGBAF = 0x406000;
const VA_RGB8  = 0x2400000;
const VA_PNG   = 0x2a00000;

const routines = [
  { name: "sky_atmosphere",   va: 0x403000, bytes: loadHex("catalog/shade/sky_atmosphere@0.0.0/x86_64/code.hex") },
  { name: "fbm_ridged_2d",    va: 0x403500, bytes: loadHex("catalog/shade/fbm_ridged_2d@0.0.0/x86_64/code.hex") },
  { name: "fresnel_schlick",  va: 0x403a00, bytes: loadHex("catalog/shade/fresnel_schlick@0.0.0/x86_64/code.hex") },
  { name: "tonemap_aces",     va: 0x403a80, bytes: loadHex("catalog/img/tonemap_aces@0.0.0/x86_64/code.hex") },
  { name: "linear_to_srgb",   va: 0x403cc0, bytes: loadHex("catalog/img/linear_to_srgb@0.0.0/x86_64/code.hex") },
  { name: "write_png_stored", va: 0x403e00, bytes: loadHex("catalog/img/write_png_stored@0.0.0/x86_64/code.hex") },
  { name: "write_all",        va: 0x404040, bytes: loadHex("catalog/sys/write_all@0.0.0/x86_64/code.hex") },
  { name: "exit",             va: 0x404080, bytes: loadHex("catalog/sys/exit@0.0.0/x86_64/code.hex") },
];
const R = Object.fromEntries(routines.map((r) => [r.name, r.va]));

// Verify no overlap inside .text
for (let i = 0; i < routines.length - 1; i++) {
  const end = routines[i].va + routines[i].bytes.length;
  if (end > routines[i + 1].va) throw new Error(`Overlap: ${routines[i].name} ends 0x${end.toString(16)} > ${routines[i + 1].name} 0x${routines[i + 1].va.toString(16)}`);
}

// Scene constants (16-byte aligned slots off r15 = VA_SCENE)
const C = {};
const roSlots = [];
const addVec4 = (name, x, y, z, w) => { C[name] = roSlots.length * 16; roSlots.push([x, y, z, w]); };
const addScalar = (name, x) => addVec4(name, x, x, x, x);

// Low dramatic golden-hour sun right down the fjord valley gap!
const sunLen = Math.hypot(0.16, 0.088, 0.983);
addVec4("sun_dir",        0.16 / sunLen, 0.088 / sunLen, 0.983 / sunLen, 0.0);
addVec4("atm_sky",        0.0, 220.0, 0.00014, 1.15);     // crisp twilight Rayleigh + golden Mie sun corona
addVec4("atm_fog",        1.0, 220.0, 0.000048, 0.42);    // delicate golden aerial perspective (no whiteout)
addVec4("cam_pos",        0.0, 0.58, 0.0, 0.0);
addVec4("fbm_style",      0.78, 0.62, 0.0, 0.0);          // razor-sharp ridged multifractal + hydraulic erosion
addVec4("fbm_freq",       0.0, 0.0, 2.09, 0.50);          // lacunarity=2.09, gain=0.50
addVec4("ripple_style",   0.30, 0.0, 0.0, 0.0);
addVec4("ripple_freq",    0.0, 0.0, 2.20, 0.52);
addVec4("fresnel_f0",     0.04, 0.045, 0.06, 0.0);
addVec4("sun_color",      5.20, 2.20, 0.85, 0.0);         // fiery golden-hour sunset key light
addVec4("sky_ambient",    0.18, 0.34, 0.82, 0.0);         // deep cobalt alpine shadow fill
addVec4("rock_col",       0.095, 0.105, 0.145, 0.0);
addVec4("snow_col",       0.92, 0.90, 0.94, 0.0);
addVec4("pine_col",       0.025, 0.065, 0.040, 0.0);
addVec4("lake_deep",      0.008, 0.032, 0.075, 0.0);
addVec4("abs_mask",       NaN, NaN, NaN, NaN);            // filled as 0x7fffffff below
addVec4("neg_zero",       NaN, NaN, NaN, NaN);            // filled as 0x80000000 below
addScalar("zero",         0.0);
addScalar("one",          1.0);
addScalar("two",          2.0);
addScalar("half",         0.5);
addScalar("exposure",     0.18);
addScalar("fov_x",        1.26);
addScalar("fov_y",        0.71);
addScalar("inv_w",        2.0 / W);
addScalar("inv_h",        2.0 / H);
addScalar("cam_pitch",    0.055);
addScalar("t_start",      0.40);
addScalar("dt_base",      0.048);
addScalar("dt_scale",     0.042);
addScalar("t_max",        28.0);
addScalar("fog_scale",    160.0);
addScalar("h_freq",       0.32);
addScalar("h_amp",        3.25);
addScalar("h_bias",       -0.06);
addScalar("valley_w",     0.72);
addScalar("valley_s",     0.46);
addScalar("valley_cap",   1.32);
addScalar("dist_s",       0.12);
addScalar("dist_bias",    -0.08);
addScalar("grad_scale",   1.15);
addScalar("snow_h",       0.92);
addScalar("snow_h_inv",   2.5);
addScalar("snow_ny",      0.46);
addScalar("ripple_freq_s", 2.25);
addScalar("ripple_amp",   0.042);
addScalar("eps_y",        0.014);
addScalar("one_minus",    0.999);
addScalar("refl_tint_r",  0.94);
addScalar("one_pt_five",  1.5);
addScalar("three",        3.0);
addScalar("sky_boost",    1.00);
addScalar("hemi_bias",    0.30);
addScalar("hemi_scale",   0.70);

const roBuf = Buffer.alloc(0x1000);
loadHex("catalog/img/tonemap_aces@0.0.0/x86_64/rodata.hex").copy(roBuf, VA_AGX_RO - VA_RO);
loadHex("catalog/img/linear_to_srgb@0.0.0/x86_64/rodata.hex").copy(roBuf, VA_SRGB_RO - VA_RO);
const sceneBase = VA_SCENE - VA_RO;
for (let i = 0; i < roSlots.length; i++) {
  const [x, y, z, w] = roSlots[i];
  const off = sceneBase + i * 16;
  if (i === C.abs_mask / 16) {
    for (let k = 0; k < 4; k++) roBuf.writeUInt32LE(0x7fffffff, off + k * 4);
  } else if (i === C.neg_zero / 16) {
    for (let k = 0; k < 4; k++) roBuf.writeUInt32LE(0x80000000, off + k * 4);
  } else {
    roBuf.writeFloatLE(x, off); roBuf.writeFloatLE(y, off + 4);
    roBuf.writeFloatLE(z, off + 8); roBuf.writeFloatLE(w, off + 12);
  }
}

// Stack locals (16-byte aligned, sub rsp, 256):
const S = {
  ray:     0x00, // vec4f unit ray direction
  hit_p:   0x10, // vec4f hit point (x, y, z, t)
  fbm_out: 0x20, // vec4f last fbm_ridged_2d result (h, dh/dx, dh/dz, ridge)
  normal:  0x30, // vec4f surface normal
  color:   0x40, // vec4f linear HDR color
  t_cur:   0x50, // f32
  t_prev:  0x54, // f32
  t_water: 0x58, // f32
  mask:    0x5c, // f32 valley*dist mask
  wx:      0x60, // f32
  wz:      0x64, // f32
  height:  0x68, // f32 terrain height
  refl:    0x70, // vec4f reflected ray
  nw:      0x80, // vec4f water normal
  sky_ref: 0x90, // vec4f reflected sky color
  fresnel: 0xa0, // vec4f fresnel
  step:    0xb0, // i32 march counter
};

// Callee-saved regs:
//   r12 = pixel write ptr (advances by 16 per pixel in VA_RGBAF)
//   r13 = py (0..H-1)
//   r14 = px (0..W-1)
//   r15 = VA_SCENE (pinned .rodata scene constants)
//   rbx = march step counter (safe across ALL catalog calls!)
const a = new Asm();
const movImm64 = (op, val, c) => a.raw([...op, ...a.imm64(val)], c);
const movImm32 = (op, val, c) => a.raw([...op, ...a.imm32(val)], c);

// Helper subroutine `eval_terrain(xmm0 = x, xmm1 = z)`:
// Preserves rbx, r12..r15. Returns xmm0 = (H, dhdx, dhdz, ridge) AND stores H in [rsp+S.height] and mask in [rsp+S.mask].
// Uses [rsp+S.wx]/[rsp+S.wz].
// NOTE: `call` pushes 8B return address, so inside helper we `sub rsp, 24` -> total offset 32 (keeps 16B align, locals at rsp+32+S.*)!
const emitCaller = () => {
  a.raw([0x48, 0x81, 0xec, ...a.imm32(0x100)], "sub rsp, 0x100 (16B-aligned locals frame)");
  movImm64([0x49, 0xbc], VA_RGBAF, "mov r12, VA_RGBAF");
  movImm64([0x49, 0xbf], VA_SCENE, "mov r15, VA_SCENE");

  // Outer Y loop: py = 0 .. H-1
  a.raw([0x45, 0x31, 0xed], "xor r13d, r13d (py=0)");
  a.label("loop_y");
  // Inner X loop: px = 0 .. W-1
  a.raw([0x45, 0x31, 0xf6], "xor r14d, r14d (px=0)");
  a.label("loop_x");

  // 1. Compute normalized unit ray direction (dx, dy, dz, 0):
  //   u = (px * inv_w - 1) * fov_x
  //   v = (1 - py * inv_h) * fov_y + cam_pitch
  a.cvtsi2ss(0, 14, "cvtsi2ss xmm0, r14d (px)");
  a.movssLoadR15(1, C.inv_w); a.mulss(0, 1);
  a.movssLoadR15(1, C.one);   a.subss(0, 1);
  a.movssLoadR15(1, C.fov_x); a.mulss(0, 1); // xmm0 = dx

  a.cvtsi2ss(1, 13, "cvtsi2ss xmm1, r13d (py)");
  a.movssLoadR15(2, C.inv_h); a.mulss(1, 2);
  a.movssLoadR15(2, C.one);   a.subss(2, 1); a.movaps(1, 2);
  a.movssLoadR15(2, C.fov_y); a.mulss(1, 2);
  a.movssLoadR15(2, C.cam_pitch); a.addss(1, 2); // xmm1 = dy

  a.movssLoadR15(2, C.one); // xmm2 = dz = 1.0
  // Pack (dx, dy, dz, 0) into xmm3
  a.xorps(3, 3);
  a.insertps(3, 0, 0x00, "ray.x = dx");
  a.insertps(3, 1, 0x10, "ray.y = dy");
  a.insertps(3, 2, 0x20, "ray.z = dz");
  // Normalize: inv_len = 1 / sqrt(dx^2 + dy^2 + dz^2)
  a.mulss(0, 0); a.mulss(1, 1); a.mulss(2, 2);
  a.addss(0, 1); a.addss(0, 2);
  a.sqrtss(0, 0);
  a.movssLoadR15(1, C.one); a.divss(1, 0);
  a.splat0(1);
  a.mulps(3, 1, "normalize ray");
  a.movapsStoreRsp(S.ray, 3, "save ray");

  // 2. Raymarch terrain + water plane (y = 0)
  a.movssLoadR15(0, C.t_start);
  a.movssStoreRsp(S.t_cur, 0, "t = t_start");
  a.movssStoreRsp(S.t_prev, 0, "t_prev = t_start");
  movImm32([0xbb], 56, "mov ebx, 56 (max march steps)");

  a.label("march_loop");
  // p = cam_pos + ray * t
  a.movapsLoadRsp(0, S.ray);
  a.movssLoadRsp(1, S.t_cur); a.splat0(1);
  a.mulps(0, 1);
  a.movapsLoadR15(1, C.cam_pos);
  a.addps(0, 1); // xmm0 = (px, py, pz, 0)
  a.movapsStoreRsp(S.hit_p, 0, "save p");

  // Check if ray went below water plane (py <= 0.0)
  a.movaps(1, 0); a.shufps(1, 1, 0x55, "xmm1 = py");
  a.movssLoadR15(2, C.zero);
  a.comiss(1, 2);
  a.jcc(0x86, "hit_water", "jbe hit_water");

  // Eval terrain(px, pz)
  a.movaps(0, 0); // lane 0 = px
  a.movapsLoadRsp(1, S.hit_p); a.shufps(1, 1, 0xaa, "xmm1 = pz");
  a.callAbs(VA_TEXT + 0x0f00, "call eval_terrain_helper"); // patched by label below!
  // Wait: let's use direct jmp/label via `this.rel32`!
  a.ops.pop();
  a.rel32([0xe8], "eval_terrain", "call eval_terrain");

  // Check if p.y <= terrain_H
  a.movapsLoadRsp(1, S.hit_p); a.shufps(1, 1, 0x55, "xmm1 = py");
  a.movssLoadRsp(2, S.height, "xmm2 = H");
  a.comiss(1, 2);
  a.jcc(0x86, "hit_terrain", "jbe hit_terrain");

  // Advance t: t_prev = t; t += dt_base + dt_scale * t
  a.movssLoadRsp(0, S.t_cur);
  a.movssStoreRsp(S.t_prev, 0);
  a.movssLoadR15(1, C.dt_scale); a.mulss(1, 0);
  a.movssLoadR15(2, C.dt_base);  a.addss(1, 2);
  a.addss(0, 1);
  a.movssStoreRsp(S.t_cur, 0);
  a.movssLoadR15(1, C.t_max);
  a.comiss(0, 1);
  a.jcc(0x83, "miss_sky", "jae miss_sky");
  a.raw([0xff, 0xcb], "dec ebx");
  a.jcc(0x85, "march_loop", "jne march_loop");

  // ------------------------------------------------------------------
  // 3A. SKY MISS — evaluate physical Rayleigh + Mie + sun corona!
  // ------------------------------------------------------------------
  a.label("miss_sky");
  a.movapsLoadRsp(0, S.ray);
  a.movapsLoadR15(1, C.sun_dir);
  a.movapsLoadR15(2, C.atm_sky);
  a.callAbs(R.sky_atmosphere, "call sky_atmosphere (sky dome)");
  a.movssLoadR15(1, C.sky_boost); a.splat0(1); a.mulps(0, 1);
  a.jmp("store_pixel");

  // ------------------------------------------------------------------
  // 3B. WATER HIT — alpine mirror lake with fractal ripples + Fresnel + sky reflection!
  // ------------------------------------------------------------------
  a.label("hit_water");
  // Exact water intersection: t_w = -cam_y / ray.y
  a.movssLoadR15(0, C.cam_pos + 4, "cam_y");
  a.movapsLoadRsp(1, S.ray); a.shufps(1, 1, 0x55, "ray.y");
  a.movssLoadR15(2, C.neg_zero); a.xorps(1, 2, "-ray.y");
  a.movssLoadR15(2, C.eps_y); a.maxss(1, 2);
  a.divss(0, 1);
  a.movssStoreRsp(S.t_water, 0, "save t_water");
  // Water hit point wp = cam_pos + ray * t_w
  a.movapsLoadRsp(1, S.ray); a.splat0(0); a.mulps(1, 0);
  a.movapsLoadR15(2, C.cam_pos); a.addps(1, 2);
  a.movapsStoreRsp(S.hit_p, 1, "save wp");

  // 2-octave fractal ripples via verified fbm_ridged_2d!
  a.movaps(0, 1); a.shufps(1, 1, 0xaa, "wz");
  a.movssLoadR15(2, C.ripple_freq_s);
  a.mulss(0, 2); a.mulss(1, 2);
  a.movapsLoadR15(3, C.ripple_freq);
  a.insertps(3, 0, 0x00, "p.x");
  a.insertps(3, 1, 0x10, "p.y=wz");
  a.movaps(0, 3);
  a.movapsLoadR15(1, C.ripple_style);
  movImm32([0xbf], 2, "mov edi, 2 octaves");
  movImm32([0xbe], 99, "mov esi, 99 seed");
  a.callAbs(R.fbm_ridged_2d, "call fbm_ridged_2d (water ripples)");
  // Build perturbed water normal: Nw = normalize(-dhdx*amp, 1.0, -dhdz*amp)
  a.movaps(1, 0); a.shufps(1, 1, 0x55, "dhdx");
  a.movaps(2, 0); a.shufps(2, 2, 0xaa, "dhdz");
  a.movssLoadR15(3, C.ripple_amp);
  a.movssLoadR15(4, C.neg_zero); a.xorps(3, 4, "-amp");
  a.mulss(1, 3); a.mulss(2, 3);
  a.xorps(0, 0);
  a.insertps(0, 1, 0x00, "nw.x");
  a.movssLoadR15(5, C.one); a.insertps(0, 5, 0x10, "nw.y = 1.0");
  a.insertps(0, 2, 0x20, "nw.z");
  // Normalize Nw
  a.movaps(1, 0); a.mulps(1, 1);
  a.movaps(2, 1); a.shufps(2, 2, 0x55); a.addss(1, 2);
  a.movaps(2, 1); a.shufps(2, 2, 0xaa); a.addss(1, 2);
  a.sqrtss(1, 1);
  a.movssLoadR15(2, C.one); a.divss(2, 1); a.splat0(2); a.mulps(0, 2);
  a.movapsStoreRsp(S.nw, 0, "save water normal Nw");

  // Compute dot(ray, Nw) and reflected ray: refl = ray - 2*dot(ray,Nw)*Nw
  a.movapsLoadRsp(1, S.ray);
  a.movaps(2, 1); a.mulps(2, 0);
  a.movaps(3, 2); a.shufps(3, 3, 0x55); a.addss(2, 3);
  a.movaps(3, 2); a.shufps(3, 3, 0xaa); a.addss(2, 3); // xmm2 = dot(ray, Nw)
  a.movssLoadR15(3, C.two); a.mulss(2, 3); a.splat0(2);
  a.mulps(0, 2);
  a.subps(1, 0); // xmm1 = refl
  // Clamp refl.y >= eps_y
  a.movaps(2, 1); a.shufps(2, 2, 0x55);
  a.movssLoadR15(3, C.eps_y); a.maxss(2, 3);
  a.insertps(1, 2, 0x10, "clamp refl.y");
  a.movapsStoreRsp(S.refl, 1, "save refl");

  // Reflected sky + sun corona via sky_atmosphere!
  a.movaps(0, 1);
  a.movapsLoadR15(1, C.sun_dir);
  a.movapsLoadR15(2, C.atm_sky);
  a.callAbs(R.sky_atmosphere, "call sky_atmosphere (lake reflection)");
  a.movapsStoreRsp(S.sky_ref, 0, "save sky_ref");

  // Compute cos_theta = max(dot(Nw, -ray), 0) and call verified fresnel_schlick!
  a.movapsLoadRsp(0, S.nw);
  a.movapsLoadRsp(1, S.ray);
  a.movapsLoadR15(2, C.neg_zero); a.xorps(1, 2, "-ray");
  a.mulps(0, 1);
  a.movaps(2, 0); a.shufps(2, 2, 0x55); a.addss(0, 2);
  a.movaps(2, 0); a.shufps(2, 2, 0xaa); a.addss(0, 2);
  a.movssLoadR15(2, C.zero); a.maxss(0, 2);
  a.movaps(1, 0, "xmm1 = cos_theta");
  a.movapsLoadR15(0, C.fresnel_f0, "xmm0 = F0");
  a.callAbs(R.fresnel_schlick, "call fresnel_schlick");
  // Blend lake_deep*(1-F) + sky_ref*F*refl_tint
  a.movaps(1, 0); a.splat0(1); // F
  a.movapsLoadR15(2, C.one); a.subps(2, 1); // 1-F
  a.movapsLoadR15(3, C.lake_deep); a.mulps(3, 2);
  a.movapsLoadRsp(4, S.sky_ref); a.mulps(4, 1);
  a.movssLoadR15(5, C.refl_tint_r); a.splat0(5); a.mulps(4, 5);
  a.addps(3, 4);
  a.movapsStoreRsp(S.color, 3, "save lake color");
  // Aerial perspective over water distance t_w
  a.movssLoadRsp(0, S.t_water);
  a.jmp("apply_fog");

  // ------------------------------------------------------------------
  // 3C. TERRAIN HIT — 2-step binary refinement + analytic gradient normal + snow/rock/pine PBR + aerial perspective!
  // ------------------------------------------------------------------
  a.label("hit_terrain");
  // Binary refine 4x between t_prev and t_cur for razor-sharp silhouettes
  movImm32([0xbb], 4, "mov ebx, 4 refinement steps");
  a.label("refine_loop");
  a.movssLoadRsp(0, S.t_prev);
  a.movssLoadRsp(1, S.t_cur);
  a.addss(0, 1);
  a.movssLoadR15(2, C.half); a.mulss(0, 2); // t_mid
  a.movssStoreRsp(S.t_water, 0, "save t_mid");
  a.movapsLoadRsp(1, S.ray); a.splat0(0); a.mulps(1, 0);
  a.movapsLoadR15(2, C.cam_pos); a.addps(1, 2);
  a.movapsStoreRsp(S.hit_p, 1);
  a.movaps(0, 1); a.shufps(1, 1, 0xaa);
  a.rel32([0xe8], "eval_terrain", "call eval_terrain (refine)");
  a.movapsLoadRsp(1, S.hit_p); a.shufps(1, 1, 0x55);
  a.movssLoadRsp(2, S.height);
  a.comiss(1, 2);
  a.jcc(0x86, "ref_hit", "jbe ref_hit");
  a.movssLoadRsp(0, S.t_water); a.movssStoreRsp(S.t_prev, 0);
  a.jmp("ref_next");
  a.label("ref_hit");
  a.movssLoadRsp(0, S.t_water); a.movssStoreRsp(S.t_cur, 0);
  a.label("ref_next");
  a.raw([0xff, 0xcb], "dec ebx");
  a.jcc(0x85, "refine_loop", "jne refine_loop");

  // Compute exact analytical normal from fbm_ridged_2d derivatives scaled by mask * h_amp * h_freq * grad_scale
  a.movapsLoadRsp(0, S.fbm_out);
  a.movaps(1, 0); a.shufps(1, 1, 0x55, "dhdx");
  a.movaps(2, 0); a.shufps(2, 2, 0xaa, "dhdz");
  a.movssLoadRsp(3, S.mask);
  a.movssLoadR15(4, C.h_amp); a.mulss(3, 4);
  a.movssLoadR15(4, C.h_freq); a.mulss(3, 4);
  a.movssLoadR15(4, C.grad_scale); a.mulss(3, 4);
  a.movssLoadR15(4, C.neg_zero); a.xorps(3, 4, "-scale");
  a.mulss(1, 3); a.mulss(2, 3);
  a.xorps(0, 0);
  a.insertps(0, 1, 0x00, "n.x");
  a.movssLoadR15(5, C.one); a.insertps(0, 5, 0x10, "n.y = 1.0");
  a.insertps(0, 2, 0x20, "n.z");
  // Normalize N
  a.movaps(1, 0); a.mulps(1, 1);
  a.movaps(2, 1); a.shufps(2, 2, 0x55); a.addss(1, 2);
  a.movaps(2, 1); a.shufps(2, 2, 0xaa); a.addss(1, 2);
  a.sqrtss(1, 1);
  a.movssLoadR15(2, C.one); a.divss(2, 1); a.splat0(2); a.mulps(0, 2);
  a.movapsStoreRsp(S.normal, 0, "save surface normal N");

  // Material albedo: rock -> snow on high flat slopes, pine near low shoreline
  a.movssLoadRsp(1, S.height);
  a.movapsLoadR15(2, C.rock_col);
  // Pine blend where height < 0.35
  a.movssLoadR15(3, C.half); a.subss(3, 1);
  a.movssLoadR15(4, C.two); a.mulss(3, 4);
  a.movssLoadR15(4, C.zero); a.maxss(3, 4);
  a.movssLoadR15(4, C.one); a.minss(3, 4); // pine_t
  a.splat0(3);
  a.movapsLoadR15(4, C.pine_col); a.subps(4, 2); a.mulps(4, 3); a.addps(2, 4);
  // Snow blend where height > snow_h && N.y > snow_ny
  a.movssLoadR15(3, C.snow_h); a.movaps(4, 1); a.subss(4, 3);
  a.movssLoadR15(5, C.snow_h_inv); a.mulss(4, 5);
  a.movssLoadR15(5, C.zero); a.maxss(4, 5);
  a.movssLoadR15(5, C.one); a.minss(4, 5);
  // slope factor: (N.y - snow_ny) * 3.0 clamped [0,1]
  a.movapsLoadRsp(5, S.normal); a.shufps(5, 5, 0x55, "N.y");
  a.movssLoadR15(6, C.snow_ny); a.subss(5, 6);
  a.movssLoadR15(6, C.three); a.mulss(5, 6);
  a.movssLoadR15(6, C.zero); a.maxss(5, 6);
  a.movssLoadR15(6, C.one); a.minss(5, 6);
  a.mulss(4, 5); a.splat0(4);
  a.movapsLoadR15(5, C.snow_col); a.subps(5, 2); a.mulps(5, 4); a.addps(2, 5);
  // xmm2 = surface albedo

  // Lighting: sun diffuse + blue sky hemisphere ambient
  a.movapsLoadRsp(0, S.normal);
  a.movapsLoadR15(1, C.sun_dir);
  a.mulps(1, 0);
  a.movaps(3, 1); a.shufps(3, 3, 0x55); a.addss(1, 3);
  a.movaps(3, 1); a.shufps(3, 3, 0xaa); a.addss(1, 3);
  a.movssLoadR15(3, C.zero); a.maxss(1, 3); a.splat0(1); // ndl
  a.movapsLoadR15(3, C.sun_color); a.mulps(3, 1);
  // Ambient: (0.35 + 0.65 * max(N.y, 0)) * sky_ambient
  a.movaps(4, 0); a.shufps(4, 4, 0x55);
  a.movssLoadR15(5, C.zero); a.maxss(4, 5);
  a.movssLoadR15(5, C.hemi_scale); a.mulss(4, 5);
  a.movssLoadR15(5, C.hemi_bias); a.addss(4, 5); a.splat0(4);
  a.movapsLoadR15(5, C.sky_ambient); a.mulps(5, 4);
  a.addps(3, 5); // total irradiance
  a.mulps(2, 3); // lit surface color
  a.movapsStoreRsp(S.color, 2, "save terrain color");

  a.movssLoadRsp(0, S.t_cur);

  // ------------------------------------------------------------------
  // 4. PHYSICAL AERIAL PERSPECTIVE (shared by water + terrain!)
  //    Input: xmm0 = hit distance t
  // ------------------------------------------------------------------
  a.label("apply_fog");
  a.movssLoadR15(1, C.fog_scale); a.mulss(0, 1); // dist_m
  a.movapsLoadR15(2, C.atm_fog);
  a.insertps(2, 0, 0x00, "atm_fog.x = dist_m");
  a.movapsLoadRsp(0, S.ray);
  a.movapsLoadR15(1, C.sun_dir);
  a.callAbs(R.sky_atmosphere, "call sky_atmosphere (aerial perspective)");
  // result xmm0 = (inscatter_r, inscatter_g, inscatter_b, transmittance)
  a.movaps(1, 0); a.shufps(1, 1, 0xff, "splat transmittance");
  a.movapsLoadRsp(2, S.color);
  a.mulps(2, 1);
  a.addps(0, 2); // final HDR = inscatter + color * transmittance

  // ------------------------------------------------------------------
  // 5. EXPOSURE + AgX TONE MAPPING + store RGBA32F pixel
  // ------------------------------------------------------------------
  a.label("store_pixel");
  a.movssLoadR15(1, C.exposure); a.splat0(1); a.mulps(0, 1);
  a.movapsLoadR15(1, C.zero); a.maxps(0, 1, "clamp >= 0");
  movImm64([0x48, 0xbf], VA_AGX_RO, "mov rdi, VA_ACES_RO");
  a.callAbs(R.tonemap_aces, "call img/tonemap_aces");
  a.raw([0x41, 0x0f, 0x29, 0x04, 0x24], "movaps [r12], xmm0 (store RGBA32F)");
  a.raw([0x49, 0x83, 0xc4, 0x10], "add r12, 16");

  // Loop increments
  a.raw([0x41, 0xff, 0xc6], "inc r14d (px++)");
  a.raw([0x41, 0x81, 0xfe, ...a.imm32(W)], "cmp r14d, W");
  a.jcc(0x82, "loop_x", "jb loop_x");
  a.raw([0x41, 0xff, 0xc5], "inc r13d (py++)");
  a.raw([0x41, 0x81, 0xfd, ...a.imm32(H)], "cmp r13d, H");
  a.jcc(0x82, "loop_y", "jb loop_y");

  // 6. Convert whole 320x180 RGBA32F frame -> sRGB8 via verified img/linear_to_srgb
  movImm64([0x48, 0xbf], VA_RGBAF, "mov rdi, VA_RGBAF");
  movImm64([0x48, 0xbe], VA_RGB8, "mov rsi, VA_RGB8");
  movImm32([0xba], COUNT, "mov edx, COUNT");
  movImm64([0x48, 0xb9], VA_SRGB_RO, "mov rcx, VA_SRGB_RO");
  a.callAbs(R.linear_to_srgb, "call img/linear_to_srgb");

  // 7. Encode lossless PNG via verified img/write_png_stored
  movImm64([0x48, 0xbf], VA_RGB8, "mov rdi, VA_RGB8");
  movImm32([0xbe], W, "mov esi, W");
  movImm32([0xba], H, "mov edx, H");
  movImm64([0x48, 0xb9], VA_PNG, "mov rcx, VA_PNG");
  a.callAbs(R.write_png_stored, "call img/write_png_stored");
  a.raw([0x48, 0x89, 0xc2], "mov rdx, rax (png_bytes)");

  // 8. Stream PNG to stdout via verified sys/write_all + exit(0)
  movImm32([0xbf], 1, "mov edi, 1 (stdout)");
  movImm64([0x48, 0xbe], VA_PNG, "mov rsi, VA_PNG");
  a.callAbs(R.write_all, "call sys/write_all");
  a.raw([0x31, 0xff], "xor edi, edi");
  a.callAbs(R.exit, "call sys/exit");

  // ------------------------------------------------------------------
  // Helper: eval_terrain(xmm0 = x, xmm1 = z)
  // On entry, caller frame locals live at [rsp + 0x20 + S.*] because call pushed 8B and we sub rsp, 0x18!
  // ------------------------------------------------------------------
  a.label("eval_terrain");
  a.raw([0x48, 0x83, 0xec, 0x18], "sub rsp, 24 (align to 16B)");
  a.movssStoreRsp(0x00, 0, "save x");
  a.movssStoreRsp(0x04, 1, "save z");

  // Compute valley_mask = clamp((|x| - valley_w) * valley_s, 0, valley_cap)
  a.movapsLoadR15(2, C.abs_mask); a.andps(0, 2, "|x|");
  a.movssLoadR15(2, C.valley_w); a.subss(0, 2);
  a.movssLoadR15(2, C.valley_s); a.mulss(0, 2);
  a.movssLoadR15(2, C.zero); a.maxss(0, 2);
  a.movssLoadR15(2, C.valley_cap); a.minss(0, 2);
  // dist_mask = clamp(z * dist_s + dist_bias, 0, 1)
  a.movssLoadRsp(1, 0x04);
  a.movssLoadR15(2, C.dist_s); a.mulss(1, 2);
  a.movssLoadR15(2, C.dist_bias); a.addss(1, 2);
  a.movssLoadR15(2, C.zero); a.maxss(1, 2);
  a.movssLoadR15(2, C.one); a.minss(1, 2);
  // mask = valley_mask * dist_mask
  a.mulss(0, 1);
  a.movssStoreRsp(0x20 + S.mask, 0, "save mask");

  // Call verified shade/fbm_ridged_2d(p=(x*h_freq, z*h_freq, lac, gain), style, 5, 42)
  a.movssLoadRsp(0, 0x00);
  a.movssLoadRsp(1, 0x04);
  a.movssLoadR15(2, C.h_freq);
  a.mulss(0, 2); a.mulss(1, 2);
  a.movapsLoadR15(3, C.fbm_freq);
  a.insertps(3, 0, 0x00);
  a.insertps(3, 1, 0x10);
  a.movaps(0, 3);
  a.movapsLoadR15(1, C.fbm_style);
  movImm32([0xbf], 6, "mov edi, 6 octaves");
  movImm32([0xbe], 42, "mov esi, 42 seed");
  a.callAbs(R.fbm_ridged_2d, "call shade/fbm_ridged_2d");
  a.movapsStoreRsp(0x20 + S.fbm_out, 0, "save fbm_out");

  // H = max(h, 0) * mask * h_amp + h_bias
  a.movssLoadR15(1, C.zero); a.maxss(0, 1);
  a.movssLoadRsp(1, 0x20 + S.mask); a.mulss(0, 1);
  a.movssLoadR15(1, C.h_amp); a.mulss(0, 1);
  a.movssLoadR15(1, C.h_bias); a.addss(0, 1);
  a.movssStoreRsp(0x20 + S.height, 0, "save height");
  a.raw([0x48, 0x83, 0xc4, 0x18], "add rsp, 24");
  a.raw([0xc3], "ret");
};

emitCaller();
const built = a.build(VA_TEXT);
writeFileSync(join(OUT, "caller.hex"), built.hexText, "utf8");

// Assemble strict W^X ELF64
const elf = Buffer.alloc(0x6000);
elf.fill(0xcc, 0x1000, 0x5000);
const writePhdr = (idx, type, flags, off, vaddr, filesz, memsz) => {
  const p = 64 + idx * 56;
  elf.writeUInt32LE(type, p);
  elf.writeUInt32LE(flags, p + 4);
  elf.writeBigUInt64LE(BigInt(off), p + 8);
  elf.writeBigUInt64LE(BigInt(vaddr), p + 16);
  elf.writeBigUInt64LE(BigInt(vaddr), p + 24);
  elf.writeBigUInt64LE(BigInt(filesz), p + 32);
  elf.writeBigUInt64LE(BigInt(memsz), p + 40);
  elf.writeBigUInt64LE(0x1000n, p + 48);
};
Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]).copy(elf, 0);
elf.writeUInt16LE(2, 0x10);
elf.writeUInt16LE(0x3e, 0x12);
elf.writeUInt32LE(1, 0x14);
elf.writeBigUInt64LE(BigInt(VA_TEXT), 0x18);
elf.writeBigUInt64LE(64n, 0x20);
elf.writeUInt16LE(64, 0x34);
elf.writeUInt16LE(56, 0x36);
elf.writeUInt16LE(4, 0x38);
writePhdr(0, 1, 4, 0x0000, 0x400000, 0x1000, 0x1000);
writePhdr(1, 1, 5, 0x1000, 0x401000, 0x4000, 0x4000);
writePhdr(2, 1, 4, 0x5000, 0x405000, 0x1000, 0x1000);
writePhdr(3, 1, 6, 0x6000, 0x406000, 0x0000, 0x2d00000);

if (built.bytes.length > 0x2000) throw new Error(`caller too large: ${built.bytes.length} B`);
built.bytes.copy(elf, 0x1000);
let catalogBytes = 0;
for (const r of routines) {
  r.bytes.copy(elf, 0x1000 + (r.va - VA_TEXT));
  catalogBytes += r.bytes.length;
  console.log(`Placed ${r.name.padEnd(20)} @ 0x${r.va.toString(16)} (${r.bytes.length} B)`);
}
roBuf.copy(elf, 0x5000);

const elfPath = join(OUT, "alpine-sunset.elf");
writeFileSync(elfPath, elf);
console.log(`ELF written: ${elfPath} (${elf.length} B) | authorBytes=${built.bytes.length} | catalogBytes=${catalogBytes}`);

// Run inside WSL2 and capture lossless PNG
const wslElf = "/mnt/c/Users/riyat/Work/ZeroTest/zero-demos/alpine-sunset/alpine-sunset.elf";
const t0 = performance.now();
const png = execFileSync("wsl", ["sh", "-c", `chmod +x '${wslElf}' && '${wslElf}'`], { maxBuffer: 24 * 1024 * 1024 });
const ms = (performance.now() - t0).toFixed(1);
const pngPath = join(OUT, "alpine_sunset.png");
writeFileSync(pngPath, png);
console.log(`RENDERED ${pngPath}: ${png.length} B PNG in ${ms} ms (magic=${png.subarray(0, 8).toString("hex")})`);
