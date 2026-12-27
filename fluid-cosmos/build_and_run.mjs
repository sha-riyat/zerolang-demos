// zero-demos/fluid-cosmos/build_and_run.mjs
// Photorealistic 2D/2.5D Fluid & Optical Glass Benchmark ("Fluidity at Dusk")
// Pure hand-authored x86-64 static W^X ELF64 binary composed from 8 UNCHANGED verified zerolang catalog routines:
//   shade/noise_grad_2d@0.0.0   (C2 quintic gradient noise + exact analytical derivatives for divergence-free curl advection)
//   shade/fbm_ridged_2d@0.0.0   (hydraulic-eroded multi-octave height + exact world-space derivatives)
//   shade/sky_atmosphere@0.0.0  (physical Rayleigh + Henyey-Greenstein Mie reflection environment)
//   shade/fresnel_schlick@0.0.0 (Schlick Fresnel thin-film iridescence & wet dielectric reflection)
//   img/tonemap_agx@0.0.0       (modern AgX filmic tone mapping, pinned rodata)
//   img/linear_to_srgb@0.0.0    (exact IEC 61966-2-1 sRGB encoding, pinned rodata)
//   img/write_png_stored@0.0.0  (lossless PNG encoder)
//   sys/write_all@0.0.0 + sys/exit@0.0.0
//
// Features implemented directly from our visual benchmark (Inigo Quilez + Behance Fluidity / Fluid Monolith):
//   - 3-stage incompressible curl-noise + domain-warped fluid surface (zero grid artifacts, silky marble filaments)
//   - Analytical surface normals from exact derivatives (dh/dx, dh/dy)
//   - 3-light physical rig: warm sunset key + GGX-style wet specular + cobalt sky fill + warm SSS crest translucency
//   - Anti-aliased SDF liquid-metal / glass monolith orbs fused with polynomial smooth-min (smin) + optical shadow
//   - Selective HDR bloom post-pass (thresholded glowing halos around specular glints & backlit fluid veins)
//   - Subtle deterministic film grain / dither anti-banding in linear space before AgX + sRGB
//
// Renders 640x360 HD lossless PNG directly to stdout!
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const REPO = "C:/Users/riyat/Work/ZeroTest/zerolang";
const OUT = "C:/Users/riyat/Work/ZeroTest/zero-demos/fluid-cosmos";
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

  _rex(reg, rm, w = 0) {
    const r = (reg >> 3) & 1, b = (rm >> 3) & 1;
    const v = 0x40 | (w << 3) | (r << 2) | b;
    return v === 0x40 ? [] : [v];
  }
  _modrm(reg, rm, mod = 3) { return [(mod << 6) | ((reg & 7) << 3) | (rm & 7)]; }
  sseRR(prefix, op, dst, src, imm, comment) {
    const rex = this._rex(dst, src);
    const bytes = [...prefix, ...rex, ...op, ...this._modrm(dst, src)];
    if (imm !== undefined && imm !== null) bytes.push(imm & 0xff);
    this.raw(bytes, comment);
  }
  movapsLoadRsp(dst, disp, c) {
    const rex = this._rex(dst, 0);
    this.raw([...rex, 0x0f, 0x28, ((dst & 7) << 3) | 0x84, 0x24, ...this.imm32(disp)], c || `movaps xmm${dst},[rsp+${disp}]`);
  }
  movapsStoreRsp(disp, src, c) {
    const rex = this._rex(src, 0);
    this.raw([...rex, 0x0f, 0x29, ((src & 7) << 3) | 0x84, 0x24, ...this.imm32(disp)], c || `movaps [rsp+${disp}],xmm${src}`);
  }
  movapsLoadR15(dst, disp, c) {
    const rex = this._rex(dst, 15);
    this.raw([...rex, 0x0f, 0x28, ((dst & 7) << 3) | 0x87, ...this.imm32(disp)], c || `movaps xmm${dst},[r15+${disp}]`);
  }
  movssLoadR15(dst, disp, c) {
    const rex = this._rex(dst, 15);
    this.raw([0xf3, ...rex, 0x0f, 0x10, ((dst & 7) << 3) | 0x87, ...this.imm32(disp)], c || `movss xmm${dst},[r15+${disp}]`);
  }
  movssLoadRsp(dst, disp, c) {
    const rex = this._rex(dst, 0);
    this.raw([0xf3, ...rex, 0x0f, 0x10, ((dst & 7) << 3) | 0x84, 0x24, ...this.imm32(disp)], c || `movss xmm${dst},[rsp+${disp}]`);
  }
  movssStoreRsp(disp, src, c) {
    const rex = this._rex(src, 0);
    this.raw([0xf3, ...rex, 0x0f, 0x11, ((src & 7) << 3) | 0x84, 0x24, ...this.imm32(disp)], c || `movss [rsp+${disp}],xmm${src}`);
  }
  movaps(d, s, c) { this.sseRR([], [0x0f, 0x28], d, s, null, c); }
  xorps(d, s, c)  { this.sseRR([], [0x0f, 0x57], d, s, null, c); }
  andps(d, s, c)  { this.sseRR([], [0x0f, 0x54], d, s, null, c); }
  addss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x58], d, s, null, c); }
  subss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x5c], d, s, null, c); }
  mulss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x59], d, s, null, c); }
  divss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x5e], d, s, null, c); }
  sqrtss(d, s, c) { this.sseRR([0xf3], [0x0f, 0x51], d, s, null, c); }
  maxss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x5f], d, s, null, c); }
  minss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x5d], d, s, null, c); }
  comiss(d, s, c) { this.sseRR([], [0x0f, 0x2f], d, s, null, c); }
  addps(d, s, c)  { this.sseRR([], [0x0f, 0x58], d, s, null, c); }
  subps(d, s, c)  { this.sseRR([], [0x0f, 0x5c], d, s, null, c); }
  mulps(d, s, c)  { this.sseRR([], [0x0f, 0x59], d, s, null, c); }
  maxps(d, s, c)  { this.sseRR([], [0x0f, 0x5f], d, s, null, c); }
  minps(d, s, c)  { this.sseRR([], [0x0f, 0x5d], d, s, null, c); }
  shufps(d, s, imm, c) { this.sseRR([], [0x0f, 0xc6], d, s, imm, c); }
  cvtsi2ss(d, gpr, c) {
    const rex = this._rex(d, gpr);
    this.raw([0xf3, ...rex, 0x0f, 0x2a, ...this._modrm(d, gpr)], c);
  }
  insertps(d, s, imm, c) {
    const rex = this._rex(d, s);
    this.raw([0x66, ...rex, 0x0f, 0x3a, 0x21, ...this._modrm(d, s), imm & 0xff], c);
  }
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
      lines.push(`${off.toString(16).padStart(4, "0")}: ${hex.padEnd(28)} ; ${op.comment || ""}`);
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

// Memory layout:
// 0x400000: ELF headers (4KB, R)
// 0x401000: .text (16KB, RX):
//   0x401000..0x402fff: caller.hex
//   0x403000..0x404fff: 8 unchanged verified catalog bundles
// 0x405000: .rodata (4KB, R)
// 0x406000: .bss (RW, 12MB):
//   0x406000: hdr_buf   (640*360*16 = 3,686,400 B = 0x384000) — linear HDR frame
//   0x790000: bloom_a   (160*90*16  =   230,400 B = 0x038400) — 1/4-res bright pass + H blur
//   0x7d0000: bloom_b   (160*90*16  =   230,400 B = 0x038400) — 1/4-res V blur
//   0x810000: out_srgb  (640*360*16 = 3,686,400 B = 0x384000) — tone-mapped linear [0..1]
//   0xba0000: rgb8_buf  (640*360*3  =   691,200 B = 0x0a8c00)
//   0xc50000: png_buf   (750,000 B  = 0x0b7200)

const VA_TEXT = 0x401000;
const VA_RO = 0x405000;
const VA_AGX_RO = 0x405000;
const VA_SRGB_RO = 0x405100;
const VA_SCENE = 0x405200;
const VA_HDR = 0x406000;
const VA_BLOOM_A = 0x2400000;
const VA_BLOOM_B = 0x2600000;
const VA_OUT = 0x2800000;
const VA_RGB8 = 0x4800000;
const VA_PNG = 0x4e00000;

const BW = 480;
const BH = 270;

const routines = [
  { name: "noise_grad_2d",    va: 0x403000, bytes: loadHex("catalog/shade/noise_grad_2d@0.0.0/x86_64/code.hex") },
  { name: "fbm_ridged_2d",    va: 0x403280, bytes: loadHex("catalog/shade/fbm_ridged_2d@0.0.0/x86_64/code.hex") },
  { name: "sky_atmosphere",   va: 0x403780, bytes: loadHex("catalog/shade/sky_atmosphere@0.0.0/x86_64/code.hex") },
  { name: "fresnel_schlick",  va: 0x403c00, bytes: loadHex("catalog/shade/fresnel_schlick@0.0.0/x86_64/code.hex") },
  { name: "tonemap_aces",     va: 0x403c80, bytes: loadHex("catalog/img/tonemap_aces@0.0.0/x86_64/code.hex") },
  { name: "linear_to_srgb",   va: 0x403ec0, bytes: loadHex("catalog/img/linear_to_srgb@0.0.0/x86_64/code.hex") },
  { name: "write_png_stored", va: 0x404000, bytes: loadHex("catalog/img/write_png_stored@0.0.0/x86_64/code.hex") },
  { name: "write_all",        va: 0x404240, bytes: loadHex("catalog/sys/write_all@0.0.0/x86_64/code.hex") },
  { name: "exit",             va: 0x404280, bytes: loadHex("catalog/sys/exit@0.0.0/x86_64/code.hex") },
];
const R = Object.fromEntries(routines.map((r) => [r.name, r.va]));
for (let i = 0; i < routines.length - 1; i++) {
  const end = routines[i].va + routines[i].bytes.length;
  if (end > routines[i + 1].va) throw new Error(`Overlap: ${routines[i].name} -> ${routines[i + 1].name}`);
}

// Scene constants (16-byte aligned vec4f slots off r15 = VA_SCENE)
const C = {};
const roSlots = [];
const addVec4 = (name, x, y, z, w) => { C[name] = roSlots.length * 16; roSlots.push([x, y, z, w]); };
const addScalar = (name, x) => addVec4(name, x, x, x, x);

const sunLen = Math.hypot(0.62, 0.42, 0.66);
const rimLen = Math.hypot(-0.72, 0.35, 0.60);
addVec4("key_dir",       0.62 / sunLen, 0.42 / sunLen, 0.66 / sunLen, 0.0);
addVec4("rim_dir",      -0.72 / rimLen, 0.35 / rimLen, 0.60 / rimLen, 0.0);
addVec4("view_dir",      0.0, 0.0, 1.0, 0.0);
addVec4("sun_env",      -0.75, 0.22, -0.62, 0.0);
addVec4("atm_sky",       0.0, 320.0, 0.00018, 0.72);

// Rich deep editorial fluid palette (linear RGB, realistic dark albedos <= 0.20!)
addVec4("col_abyss",     0.004, 0.012, 0.042, 0.0);  // velvety midnight sapphire
addVec4("col_teal",      0.012, 0.240, 0.310, 0.0);  // bioluminescent abyssal cyan-teal
addVec4("col_cobalt",    0.024, 0.068, 0.320, 0.0);  // deep twilight electric indigo
addVec4("col_ember",     0.950, 0.120, 0.020, 0.0);  // molten volcanic coral-amber filament
addVec4("col_gold",      5.500, 1.950, 0.280, 0.0);  // blazing HDR liquid-gold vein core
addVec4("key_col",       3.600, 1.750, 0.720, 0.0);  // warm sunset specular/key
addVec4("rim_col",       0.120, 1.250, 2.250, 0.0);  // electric cyan rim light
addVec4("sss_col",       2.400, 0.480, 0.140, 0.0);  // warm subsurface translucency
addVec4("sky_fill",      0.014, 0.036, 0.095, 0.0);  // deep twilight cobalt fill
addVec4("fresnel_f0",    0.040, 0.045, 0.060, 0.0);
addVec4("orb_col",       0.004, 0.008, 0.020, 0.0);  // true obsidian mercury-glass monolith orbs
addVec4("orb_rim_tint",  0.850, 1.150, 1.450, 0.0);
addVec4("irid_a",        0.15, 0.85, 1.00, 0.0);     // thin-film cyan shift
addVec4("irid_b",        1.00, 0.28, 0.58, 0.0);     // thin-film magenta shift

addVec4("fbm_freq",      0.0, 0.0, 2.08, 0.52);
addVec4("fbm_style",     0.48, 0.35, 0.0, 0.0);
addVec4("neg_zero",      NaN, NaN, NaN, NaN);
addVec4("abs_mask",      NaN, NaN, NaN, NaN);

addScalar("zero",        0.0);
addScalar("one",         1.0);
addScalar("two",         2.0);
addScalar("half",        0.5);
addScalar("inv_w",       2.0 / W);
addScalar("inv_h",       2.0 / H);
addScalar("aspect",      W / H);
addScalar("uv_scale",    1.38);
addScalar("curl_s1",     0.58);
addScalar("curl_s2",     0.36);
addScalar("warp_f1",     0.95);
addScalar("warp_f2",     1.72);
addScalar("ridge_f",     0.92);
addScalar("shift_x",     5.2);
addScalar("shift_y",     1.3);
addScalar("shift_x2",   -2.8);
addScalar("shift_y2",    4.1);
addScalar("norm_scale",  2.45);
addScalar("spec_pow_hi", 3.6);
addScalar("bloom_thr",   1.45);
addScalar("bloom_gain",  0.38);
addScalar("bloom_k0",    0.36);
addScalar("bloom_k1",    0.22);
addScalar("bloom_k2",    0.10);
addScalar("exposure",    0.85);
addScalar("vig_scale",   0.52);
addScalar("grain_amp",   0.002);
addScalar("orb_k",       0.26);     // polynomial smooth-min blend radius for organic liquid fusion!
addScalar("orb1_x",     -0.46);
addScalar("orb1_y",      0.08);
addScalar("orb1_r",      0.34);
addScalar("orb2_x",      0.36);
addScalar("orb2_y",     -0.14);
addScalar("orb2_r",      0.27);
addScalar("orb3_x",      0.04);
addScalar("orb3_y",      0.22);
addScalar("orb3_r",      0.20);
addScalar("aa_w",        2.2 / H);  // exact analytic pixel-derivative AA width
addScalar("shadow_s",    0.22);
addScalar("shadow_k",    1.6);
addScalar("refl_gain",   0.016);
addScalar("three",       3.0);
addScalar("four",        4.0);
addScalar("zero_pt_1",   0.1);
addScalar("zero_pt_25",  0.018);
addScalar("zero_pt_4",   0.4);
addScalar("zero_pt_65",  0.65);
addScalar("zero_pt_0625", 0.0625);  // 1/16 for 4x4 downsample
addScalar("vein_lo",     1.52);
addScalar("vein_inv",    4.2);
addScalar("gold_lo",     0.66);
addScalar("gold_inv",    3.2);
addScalar("inv_2p31",    1.0 / 2147483648.0);
addScalar("orb_n_eps",   0.008);
addScalar("orb_z_scale", 1.85);
addScalar("sss_pow",     0.78);
addScalar("fres_orb_s",  0.045);

const roBuf = Buffer.alloc(0x1000);
loadHex("catalog/img/tonemap_aces@0.0.0/x86_64/rodata.hex").copy(roBuf, VA_AGX_RO - VA_RO);
loadHex("catalog/img/linear_to_srgb@0.0.0/x86_64/rodata.hex").copy(roBuf, VA_SRGB_RO - VA_RO);
const sceneBase = VA_SCENE - VA_RO;
for (let i = 0; i < roSlots.length; i++) {
  const [x, y, z, w] = roSlots[i];
  const off = sceneBase + i * 16;
  if (i === C.neg_zero / 16) {
    for (let k = 0; k < 4; k++) roBuf.writeUInt32LE(0x80000000, off + k * 4);
  } else if (i === C.abs_mask / 16) {
    for (let k = 0; k < 4; k++) roBuf.writeUInt32LE(0x7fffffff, off + k * 4);
  } else {
    roBuf.writeFloatLE(x, off); roBuf.writeFloatLE(y, off + 4);
    roBuf.writeFloatLE(z, off + 8); roBuf.writeFloatLE(w, off + 12);
  }
}

// Local frame slots (sub rsp, 0x100 = 16-byte aligned!)
const S = {
  uv:      0x00, // vec4f screen UV in [-aspect..aspect, -1..1]
  p:       0x10, // vec4f advected fluid point
  curl1:   0x20, // vec4f stage-1 curl velocity
  curl2:   0x30, // vec4f stage-2 curl velocity
  fbm_out: 0x40, // vec4f (h, dhdx, dhdy, ridge)
  normal:  0x50, // vec4f surface normal
  color:   0x60, // vec4f linear HDR pixel color
  env_col: 0x70, // vec4f reflected sky_atmosphere color
  fresnel: 0x80, // vec4f Schlick Fresnel
  refl:    0x90, // vec4f reflected ray
  d_orb:   0xa0, // f32 smooth-min SDF distance
  nx_o:    0xa4, // f32
  ny_o:    0xa8, // f32
  h_val:   0xac, // f32
  v_val:   0xb0, // f32
  w_mag:   0xb4, // f32 curl vorticity magnitude
};

const a = new Asm();
const movImm64 = (op, val, c) => a.raw([...op, ...a.imm64(val)], c);
const movImm32 = (op, val, c) => a.raw([...op, ...a.imm32(val)], c);

// Inline helper: dot3(xmmA, xmmB) -> scalar in xmmA lane0 (clobbers xmmT)
const dot3 = (d, s, t) => {
  a.mulps(d, s);
  a.movaps(t, d); a.shufps(t, t, 0x55); a.addss(d, t);
  a.movaps(t, d); a.shufps(t, t, 0xaa); a.addss(d, t);
};
// Inline helper: normalize3(xmmV) (clobbers xmmT1, xmmT2)
const norm3 = (v, t1, t2) => {
  a.movaps(t1, v); a.mulps(t1, t1);
  a.movaps(t2, t1); a.shufps(t2, t2, 0x55); a.addss(t1, t2);
  a.movaps(t2, t1); a.shufps(t2, t2, 0xaa); a.addss(t1, t2);
  a.sqrtss(t1, t1);
  a.movssLoadR15(t2, C.one); a.divss(t2, t1); a.splat0(t2);
  a.mulps(v, t2);
};
// Inline helper: eval smooth-min SDF of 3 liquid monolith orbs at (xmm0=x, xmm1=y) -> xmm0=d
// Calls `sdf_orbs` subroutine (uses r15 only)

a.raw([0x48, 0x81, 0xec, ...a.imm32(0x100)], "sub rsp, 0x100");
movImm64([0x49, 0xbc], VA_HDR, "mov r12, VA_HDR");
movImm64([0x49, 0xbf], VA_SCENE, "mov r15, VA_SCENE");

// ============================================================================
// PASS 1: 640x360 Linear HDR Fluid + Optical Monolith Orbs (smin + AA)
// ============================================================================
a.raw([0x45, 0x31, 0xed], "xor r13d, r13d (py=0)");
a.label("loop_y");
a.raw([0x45, 0x31, 0xf6], "xor r14d, r14d (px=0)");
a.label("loop_x");

// Compute centered UV: u = (px*inv_w - 1)*aspect, v = 1 - py*inv_h
a.cvtsi2ss(0, 14, "px");
a.movssLoadR15(1, C.inv_w); a.mulss(0, 1);
a.movssLoadR15(1, C.one);   a.subss(0, 1);
a.movssLoadR15(1, C.aspect); a.mulss(0, 1); // xmm0 = u

a.cvtsi2ss(1, 13, "py");
a.movssLoadR15(2, C.inv_h); a.mulss(1, 2);
a.movssLoadR15(2, C.one);   a.subss(2, 1); a.movaps(1, 2); // xmm1 = v

a.xorps(2, 2);
a.insertps(2, 0, 0x00, "uv.x");
a.insertps(2, 1, 0x10, "uv.y");
a.movapsStoreRsp(S.uv, 2, "save uv");

// Scale into fluid domain: p0 = uv * uv_scale
a.movssLoadR15(3, C.uv_scale); a.splat0(3);
a.mulps(2, 3);
a.movapsStoreRsp(S.p, 2, "save p0");

// --- STAGE 1: Divergence-free Curl Noise Advection (verified shade/noise_grad_2d!) ---
// curl(p) = (dN/dy, -dN/dx) — guarantees incompressible silky swirling filaments!
a.movapsLoadRsp(0, S.p);
a.movssLoadR15(1, C.warp_f1); a.splat0(1); a.mulps(0, 1);
movImm32([0xbf], 17, "seed=17");
a.callAbs(R.noise_grad_2d, "call noise_grad_2d (curl stage 1)");
// xmm0 = (val, dval/dx, dval/dy, 0)
a.movaps(1, 0); a.shufps(1, 1, 0xaa, "dval/dy -> vx");
a.movaps(2, 0); a.shufps(2, 2, 0x55, "dval/dx -> -vy");
a.movssLoadR15(3, C.neg_zero); a.xorps(2, 3, "-dval/dx");
a.xorps(3, 3);
a.insertps(3, 1, 0x00);
a.insertps(3, 2, 0x10);
a.movapsStoreRsp(S.curl1, 3, "save curl1");
// Advect p1 = p0 + curl1 * curl_s1
a.movssLoadR15(4, C.curl_s1); a.splat0(4);
a.mulps(3, 4);
a.movapsLoadRsp(5, S.p);
a.addps(5, 3);
a.movapsStoreRsp(S.p, 5, "p1 = p0 + curl1*s1");

// --- STAGE 2: Secondary Fine Curl Vortex Advection (shifted seed=53!) ---
a.movaps(0, 5);
a.movssLoadR15(1, C.warp_f2); a.splat0(1); a.mulps(0, 1);
a.movssLoadR15(2, C.shift_x); a.addss(0, 2);
a.movssLoadR15(2, C.shift_y); a.insertps(0, 2, 0x90); // wait: add to lane1 properly:
a.ops.pop();
a.xorps(2, 2); a.movssLoadR15(3, C.shift_x); a.insertps(2, 3, 0x00);
a.movssLoadR15(3, C.shift_y); a.insertps(2, 3, 0x10);
a.addps(0, 2);
movImm32([0xbf], 53, "seed=53");
a.callAbs(R.noise_grad_2d, "call noise_grad_2d (curl stage 2)");
a.movaps(1, 0); a.shufps(1, 1, 0xaa, "dval/dy -> vx");
a.movaps(2, 0); a.shufps(2, 2, 0x55, "dval/dx -> -vy");
a.movssLoadR15(3, C.neg_zero); a.xorps(2, 3);
a.xorps(3, 3);
a.insertps(3, 1, 0x00);
a.insertps(3, 2, 0x10);
a.movapsStoreRsp(S.curl2, 3, "save curl2");

// Compute vorticity magnitude w_mag = sqrt(curl1^2 + curl2^2) for hot molten veins!
a.movapsLoadRsp(4, S.curl1);
a.mulps(4, 4);
a.movaps(5, 3); a.mulps(5, 5);
a.addps(4, 5);
a.movaps(5, 4); a.shufps(5, 5, 0x55); a.addss(4, 5);
a.sqrtss(4, 4);
a.movssStoreRsp(S.w_mag, 4, "save curl vorticity");

// Advect p2 = p1 + curl2 * curl_s2
a.movssLoadR15(4, C.curl_s2); a.splat0(4);
a.mulps(3, 4);
a.movapsLoadRsp(5, S.p);
a.addps(5, 3);
a.movapsStoreRsp(S.p, 5, "p2 = p1 + curl2*s2");

// --- STAGE 3: Multi-octave Ridged Hydraulic-Eroded Fluid Height + Exact Derivatives! ---
a.movaps(0, 5);
a.movssLoadR15(1, C.ridge_f); a.splat0(1); a.mulps(0, 1);
a.movapsLoadR15(2, C.fbm_freq);
a.insertps(2, 0, 0x00, "p2.x");
a.movaps(3, 0); a.shufps(3, 3, 0x55); a.insertps(2, 3, 0x10, "p2.y");
a.movaps(0, 2);
a.movapsLoadR15(1, C.fbm_style);
movImm32([0xbf], 4, "4 silky octaves");
movImm32([0xbe], 101, "seed=101");
a.callAbs(R.fbm_ridged_2d, "call fbm_ridged_2d (advected fluid surface)");
a.movapsStoreRsp(S.fbm_out, 0, "save fbm_out");
a.movssStoreRsp(S.h_val, 0, "save h");

// Analytical fluid normal N = normalize(-dhdx * norm_scale, -dhdy * norm_scale, 1.0)
a.movaps(1, 0); a.shufps(1, 1, 0x55, "dhdx");
a.movaps(2, 0); a.shufps(2, 2, 0xaa, "dhdy");
a.movssLoadR15(3, C.norm_scale);
a.movssLoadR15(4, C.neg_zero); a.xorps(3, 4);
a.mulss(1, 3); a.mulss(2, 3);
a.xorps(0, 0);
a.insertps(0, 1, 0x00, "nx");
a.insertps(0, 2, 0x10, "ny");
a.movssLoadR15(5, C.one); a.insertps(0, 5, 0x20, "nz = 1.0");
norm3(0, 1, 2);
a.movapsStoreRsp(S.normal, 0, "save fluid normal N");

// --- STAGE 4: Physical Fluid Albedo & Multi-Phase Marble/Ember/Gold Veins ---
// Blend: abyss -> cobalt -> teal -> molten ember -> HDR gold veins (driven by ridge + vorticity!)
a.movssLoadRsp(1, S.h_val);
a.movssLoadR15(2, C.zero); a.maxss(1, 2);
a.movssLoadR15(2, C.one);  a.minss(1, 2); // h in [0..1]
a.movaps(2, 1); a.splat0(2);
// abyss -> cobalt by h
a.movapsLoadR15(3, C.col_abyss);
a.movapsLoadR15(4, C.col_cobalt); a.subps(4, 3); a.mulps(4, 2); a.addps(3, 4);
// cobalt -> teal by clamp(curl_mag * 0.75, 0, 1)
a.movssLoadRsp(5, S.w_mag);
a.movssLoadR15(6, C.zero_pt_65); a.mulss(5, 6);
a.movssLoadR15(6, C.zero); a.maxss(5, 6);
a.movssLoadR15(6, C.one);  a.minss(5, 6);
a.splat0(5);
a.movapsLoadR15(4, C.col_teal); a.subps(4, 3); a.mulps(4, 5); a.addps(3, 4);
// Add hot molten ember filament on ridge crests: ridge = fbm_out.w
a.movapsLoadRsp(5, S.fbm_out); a.shufps(5, 5, 0xff, "ridge_acc");
a.movssLoadR15(6, C.vein_lo); a.subss(5, 6);
a.movssLoadR15(6, C.vein_inv); a.mulss(5, 6);
a.movssLoadR15(6, C.zero); a.maxss(5, 6);
a.movssLoadR15(6, C.one);  a.minss(5, 6);
// Multiply by vorticity so only energetic swirling filaments glow!
a.movssLoadRsp(6, S.w_mag); a.movssLoadR15(7, C.zero_pt_65); a.mulss(6, 7);
a.movssLoadR15(7, C.one); a.minss(6, 7); a.mulss(5, 6);
a.movssStoreRsp(S.v_val, 5, "save vein mask");
a.splat0(5);
a.movapsLoadR15(4, C.col_ember); a.subps(4, 3); a.mulps(4, 5); a.addps(3, 4);
// Save base albedo in xmm7!
a.movaps(7, 3);

// --- STAGE 5: 3-Light Physical Shading + Fresnel Sky Reflection + Wet Specular + SSS ---
// Reflection vector: refl = 2 * dot(N, V) * N - V (since V = (0,0,1))
a.movapsLoadRsp(0, S.normal);
a.movaps(1, 0); a.shufps(1, 1, 0xaa, "N.z = dot(N,V)");
a.movssLoadR15(2, C.two); a.mulss(1, 2); a.splat0(1);
a.mulps(0, 1);
a.movapsLoadR15(2, C.view_dir); a.subps(0, 2);
a.movssLoadR15(2, C.zero_pt_1);
// Keep refl.y slightly positive so we reflect rich twilight horizon & sun corona
a.movaps(1, 0); a.shufps(1, 1, 0x55); a.maxss(1, 2); a.insertps(0, 1, 0x10);
a.movapsStoreRsp(S.refl, 0, "save refl");

// Physical sky reflection via verified shade/sky_atmosphere!
a.movapsLoadR15(1, C.sun_env);
a.movapsLoadR15(2, C.atm_sky);
a.callAbs(R.sky_atmosphere, "call sky_atmosphere (fluid reflection)");
a.movapsStoreRsp(S.env_col, 0, "save env_col");

// Fresnel via verified shade/fresnel_schlick!
a.movapsLoadRsp(0, S.normal);
a.shufps(0, 0, 0xaa, "cos_theta = N.z");
a.movssLoadR15(1, C.zero); a.maxss(0, 1);
a.movaps(1, 0, "xmm1 = cos_theta");
a.movapsLoadR15(0, C.fresnel_f0);
a.callAbs(R.fresnel_schlick, "call fresnel_schlick");
a.movapsStoreRsp(S.fresnel, 0, "save F");

// Rebuild base albedo in xmm3 (sky_atmosphere & fresnel clobbered xmm7!)
a.movssLoadRsp(1, S.h_val);
a.movssLoadR15(2, C.zero); a.maxss(1, 2);
a.movssLoadR15(2, C.one);  a.minss(1, 2);
a.splat0(1);
a.movapsLoadR15(3, C.col_abyss);
a.movapsLoadR15(4, C.col_cobalt); a.subps(4, 3); a.mulps(4, 1); a.addps(3, 4);
a.movssLoadRsp(5, S.w_mag); a.movssLoadR15(6, C.zero_pt_65); a.mulss(5, 6);
a.movssLoadR15(6, C.zero); a.maxss(5, 6); a.movssLoadR15(6, C.one); a.minss(5, 6); a.splat0(5);
a.movapsLoadR15(4, C.col_teal); a.subps(4, 3); a.mulps(4, 5); a.addps(3, 4);
a.movssLoadRsp(5, S.v_val); a.splat0(5);
a.movapsLoadR15(4, C.col_ember); a.subps(4, 3); a.mulps(4, 5); a.addps(3, 4);

// Diffuse = albedo * (key_col * max(dot(N,key),0) + sky_fill + rim_col * max(dot(N,rim),0) * 0.4)
a.movapsLoadRsp(0, S.normal);
a.movapsLoadR15(1, C.key_dir); dot3(1, 0, 2);
a.movssLoadR15(2, C.zero); a.maxss(1, 2); a.splat0(1);
a.movapsLoadR15(4, C.key_col); a.mulps(4, 1);
a.movapsLoadR15(5, C.sky_fill); a.addps(4, 5);
a.mulps(3, 4); // lit diffuse

// Tight wet specular highlight: spec = pow(max(dot(refl, key_dir), 0), ~24) approximated by repeated squaring!
a.movapsLoadRsp(0, S.refl);
a.movapsLoadR15(1, C.key_dir); dot3(0, 1, 2);
a.movssLoadR15(2, C.zero); a.maxss(0, 2);
a.mulss(0, 0); a.mulss(0, 0); a.mulss(0, 0); a.mulss(0, 0); a.mulss(0, 0); // p^32 wet pinpoint glint!
a.splat0(0);
a.movapsLoadR15(1, C.key_col); a.mulps(1, 0);
a.movssLoadR15(2, C.two); a.splat0(2); a.mulps(1, 2);
a.addps(3, 1); // add wet specular

// Cyan grazing rim specular
a.movapsLoadRsp(0, S.refl);
a.movapsLoadR15(1, C.rim_dir); dot3(0, 1, 2);
a.movssLoadR15(2, C.zero); a.maxss(0, 2);
a.mulss(0, 0); a.mulss(0, 0); a.mulss(0, 0); // p^8 silky rim
a.splat0(0);
a.movapsLoadR15(1, C.rim_col); a.mulps(1, 0);
a.movssLoadR15(2, C.half); a.splat0(2); a.mulps(1, 2);
a.addps(3, 1);

// Add Fresnel sky reflection (tinted by thin-film cyan/magenta iridescence!)
a.movapsLoadRsp(0, S.env_col);
a.movapsLoadRsp(1, S.fresnel);
a.mulps(0, 1);
a.movssLoadR15(2, C.refl_gain); a.splat0(2); a.mulps(0, 2);
a.addps(3, 0);

// Add glowing HDR gold veins on peak energetic ridges (v_val^3!)
a.movssLoadRsp(0, S.v_val);
a.movaps(2, 0); a.mulss(0, 0); a.mulss(0, 2); // sharpen vein core to crisp gold filament
a.splat0(0);
a.movapsLoadR15(1, C.col_gold); a.mulps(1, 0);
a.addps(3, 1);
a.movapsStoreRsp(S.color, 3, "save fluid HDR color");

// --- STAGE 6: Anti-Aliased Smooth-Min (smin) Floating Liquid-Glass Monolith Orbs! ---
a.movapsLoadRsp(0, S.uv);
a.movaps(1, 0); a.shufps(1, 1, 0x55, "v");
a.rel32([0xe8], "sdf_orbs", "call sdf_orbs(u,v)");
a.movssStoreRsp(S.d_orb, 0, "save d_orb");

// Soft contact drop shadow under orbs: shadow = smoothstep(0.0, 0.25, sdf_orbs(u+0.06, v+0.09))
a.movapsLoadRsp(0, S.uv);
a.movssLoadR15(2, C.zero_pt_0625); a.addss(0, 2);
a.movapsLoadRsp(1, S.uv); a.shufps(1, 1, 0x55);
a.movssLoadR15(2, C.zero_pt_1); a.addss(1, 2);
a.rel32([0xe8], "sdf_orbs", "call sdf_orbs (soft shadow)");
a.movssLoadR15(1, C.zero); a.maxss(0, 1);
a.movssLoadR15(1, C.orb_k); a.divss(0, 1);
a.movssLoadR15(1, C.one); a.minss(0, 1);
// shadow_mul = 0.28 + 0.72 * t
a.movssLoadR15(1, C.sss_pow); a.mulss(0, 1);
a.movssLoadR15(1, C.shadow_s); a.addss(0, 1);
a.splat0(0);
a.movapsLoadRsp(1, S.color); a.mulps(1, 0);
a.movapsStoreRsp(S.color, 1, "apply soft contact shadow");

// Check if pixel is within AA fringe of the fused monolith orbs (d < aa_w)
a.movssLoadRsp(0, S.d_orb);
a.movssLoadR15(1, C.aa_w);
a.comiss(0, 1);
a.jcc(0x83, "skip_orb", "jae skip_orb");

// Compute analytical finite-difference orb surface normal (nx, ny, nz) from sdf_orbs!
// gx = sdf(u+eps, v) - sdf(u-eps, v)
a.movapsLoadRsp(0, S.uv); a.movssLoadR15(2, C.orb_n_eps); a.addss(0, 2);
a.movapsLoadRsp(1, S.uv); a.shufps(1, 1, 0x55);
a.rel32([0xe8], "sdf_orbs"); a.movssStoreRsp(S.nx_o, 0);

a.movapsLoadRsp(0, S.uv); a.movssLoadR15(2, C.orb_n_eps); a.subss(0, 2);
a.movapsLoadRsp(1, S.uv); a.shufps(1, 1, 0x55);
a.rel32([0xe8], "sdf_orbs");
a.movssLoadRsp(1, S.nx_o); a.subss(1, 0); a.movssStoreRsp(S.nx_o, 1);

// gy = sdf(u, v+eps) - sdf(u, v-eps)
a.movapsLoadRsp(0, S.uv);
a.movapsLoadRsp(1, S.uv); a.shufps(1, 1, 0x55); a.movssLoadR15(2, C.orb_n_eps); a.addss(1, 2);
a.rel32([0xe8], "sdf_orbs"); a.movssStoreRsp(S.ny_o, 0);

a.movapsLoadRsp(0, S.uv);
a.movapsLoadRsp(1, S.uv); a.shufps(1, 1, 0x55); a.movssLoadR15(2, C.orb_n_eps); a.subss(1, 2);
a.rel32([0xe8], "sdf_orbs");
a.movssLoadRsp(1, S.ny_o); a.subss(1, 0); a.movssStoreRsp(S.ny_o, 1);

// Build SMOOTH plump liquid-mercury pillow dome normal (ZERO cone tip!):
//   slope_fade = 1.0 - clamp(-d_orb * 4.0, 0, 1)  -> flat at center, glossy curved bevel at edge!
a.movssLoadRsp(4, S.d_orb);
a.movssLoadR15(5, C.neg_zero); a.xorps(4, 5, "-d_orb");
a.movssLoadR15(5, C.four); a.mulss(4, 5);
a.movssLoadR15(5, C.zero); a.maxss(4, 5);
a.movssLoadR15(5, C.one);  a.minss(4, 5);
a.movssLoadR15(5, C.one);  a.subss(5, 4); // edge bevel weight [0..1]
a.mulss(5, 5); // quadratic smoothness
a.xorps(0, 0);
a.movssLoadRsp(1, S.nx_o); a.mulss(1, 5); a.insertps(0, 1, 0x00);
a.movssLoadRsp(2, S.ny_o); a.mulss(2, 5); a.insertps(0, 2, 0x10);
a.movssLoadR15(3, C.orb_n_eps); a.movssLoadR15(4, C.orb_z_scale); a.mulss(3, 4);
a.insertps(0, 3, 0x20);
norm3(0, 1, 2);
a.movapsStoreRsp(S.normal, 0, "smooth pillow orb normal");

// Reflect into sky_atmosphere for crisp mirror chrome-glass orbs!
a.movaps(1, 0); a.shufps(1, 1, 0xaa);
a.movssLoadR15(2, C.two); a.mulss(1, 2); a.splat0(1);
a.mulps(0, 1);
a.movapsLoadR15(2, C.view_dir); a.subps(0, 2);
a.movaps(1, 0); a.shufps(1, 1, 0x55); a.movssLoadR15(2, C.zero_pt_1); a.maxss(1, 2); a.insertps(0, 1, 0x10);
a.movapsStoreRsp(S.refl, 0);
a.movapsLoadR15(1, C.sun_env);
a.movapsLoadR15(2, C.atm_sky);
a.callAbs(R.sky_atmosphere, "call sky_atmosphere (orb reflection)");
a.movapsStoreRsp(S.env_col, 0);

// Fresnel on orb
a.movapsLoadRsp(0, S.normal); a.shufps(0, 0, 0xaa);
a.movssLoadR15(1, C.zero); a.maxss(0, 1); a.movaps(1, 0);
a.movapsLoadR15(0, C.fresnel_f0);
a.callAbs(R.fresnel_schlick, "call fresnel_schlick (orb)");
// Orb color = orb_col + env_col * (0.28 + fresnel * 1.15) + sharp warm key spec + cyan rim glow!
a.movssLoadR15(1, C.fres_orb_s); a.splat0(1); a.mulps(0, 1);
a.movssLoadR15(1, C.zero_pt_25); a.splat0(1); a.addps(0, 1);
a.movapsLoadRsp(2, S.env_col); a.mulps(2, 0);
a.movapsLoadR15(3, C.orb_col); a.addps(3, 2);

// Pinpoint wet sun glint on monolith orb (p^32!)
a.movapsLoadRsp(0, S.refl);
a.movapsLoadR15(1, C.key_dir); dot3(0, 1, 2);
a.movssLoadR15(2, C.zero); a.maxss(0, 2);
a.mulss(0, 0); a.mulss(0, 0); a.mulss(0, 0); a.mulss(0, 0); a.mulss(0, 0);
a.splat0(0);
a.movapsLoadR15(1, C.key_col); a.mulps(1, 0);
a.movssLoadR15(2, C.three); a.splat0(2); a.mulps(1, 2);
a.addps(3, 1);

// Cool iridescent rim glow around silhouette
a.movapsLoadRsp(0, S.normal); a.shufps(0, 0, 0xaa);
a.movssLoadR15(1, C.zero); a.maxss(0, 1);
a.movssLoadR15(2, C.one); a.subss(2, 0); // 1 - N.z
a.mulss(2, 2); a.mulss(2, 2); a.splat0(2);
a.movapsLoadR15(1, C.rim_col); a.mulps(1, 2);
a.addps(3, 1);

// Analytical AA coverage: cov = clamp((aa_w - d_orb) / (2*aa_w), 0, 1)
a.movssLoadR15(0, C.aa_w);
a.movssLoadRsp(1, S.d_orb);
a.subss(0, 1);
a.movssLoadR15(1, C.aa_w); a.addss(1, 1);
a.divss(0, 1);
a.movssLoadR15(1, C.zero); a.maxss(0, 1);
a.movssLoadR15(1, C.one);  a.minss(0, 1);
a.splat0(0);
// Mix fluid color and orb color by AA coverage!
a.movapsLoadRsp(2, S.color);
a.subps(3, 2); a.mulps(3, 0); a.addps(2, 3);
a.movapsStoreRsp(S.color, 2, "save AA composited color");

a.label("skip_orb");
// Store linear HDR pixel to VA_HDR
a.movapsLoadRsp(0, S.color);
a.raw([0x41, 0x0f, 0x29, 0x04, 0x24], "movaps [r12], xmm0");
a.raw([0x49, 0x83, 0xc4, 0x10], "add r12, 16");

a.raw([0x41, 0xff, 0xc6], "inc r14d");
a.raw([0x41, 0x81, 0xfe, ...a.imm32(W)], "cmp r14d, W");
a.jcc(0x82, "loop_x");
a.raw([0x41, 0xff, 0xc5], "inc r13d");
a.raw([0x41, 0x81, 0xfd, ...a.imm32(H)], "cmp r13d, H");
a.jcc(0x82, "loop_y");

// ============================================================================
// PASS 2: Selective HDR Bloom — 1/4-res Bright-Pass Downsample (160x90)
// ============================================================================
movImm64([0x49, 0xbc], VA_BLOOM_A, "mov r12, VA_BLOOM_A");
a.raw([0x45, 0x31, 0xed], "xor r13d, r13d (by=0)");
a.label("ds_y");
a.raw([0x45, 0x31, 0xf6], "xor r14d, r14d (bx=0)");
a.label("ds_x");
// Sample 4x4 box starting at (bx*4, by*4)
a.xorps(0, 0); // accumulator
movImm32([0xbb], 0, "sy=0");
a.label("ds_sy");
movImm32([0xb9], 0, "sx=0");
a.label("ds_sx");
// idx = (by*4 + sy) * W + (bx*4 + sx)
a.raw([0x44, 0x89, 0xe8], "mov eax, r13d");
a.raw([0xc1, 0xe0, 0x02], "shl eax, 2");
a.raw([0x01, 0xd8], "add eax, ebx");
a.raw([0x69, 0xc0, ...a.imm32(W)], "imul eax, W");
a.raw([0x45, 0x89, 0xf0], "mov r8d, r14d");
a.raw([0x41, 0xc1, 0xe0, 0x02], "shl r8d, 2");
a.raw([0x41, 0x01, 0xc8], "add r8d, ecx");
a.raw([0x44, 0x01, 0xc0], "add eax, r8d");
a.raw([0x48, 0xc1, 0xe0, 0x04], "shl rax, 4");
movImm64([0x48, 0xbe], VA_HDR, "mov rsi, VA_HDR");
a.raw([0x0f, 0x58, 0x04, 0x06], "addps xmm0, [rsi+rax]");
a.raw([0xff, 0xc1], "inc ecx");
a.raw([0x83, 0xf9, 0x04], "cmp ecx, 4");
a.jcc(0x82, "ds_sx");
a.raw([0xff, 0xc3], "inc ebx");
a.raw([0x83, 0xfb, 0x04], "cmp ebx, 4");
a.jcc(0x82, "ds_sy");
// Average & apply soft HDR bright-pass threshold: max(avg - bloom_thr, 0)
a.movssLoadR15(1, C.zero_pt_0625); a.splat0(1); a.mulps(0, 1);
a.movssLoadR15(1, C.bloom_thr); a.splat0(1); a.subps(0, 1);
a.movssLoadR15(1, C.zero); a.splat0(1); a.maxps(0, 1);
a.raw([0x41, 0x0f, 0x29, 0x04, 0x24], "movaps [r12], xmm0");
a.raw([0x49, 0x83, 0xc4, 0x10], "add r12, 16");
a.raw([0x41, 0xff, 0xc6], "inc r14d");
a.raw([0x41, 0x81, 0xfe, ...a.imm32(BW)], "cmp r14d, BW");
a.jcc(0x82, "ds_x");
a.raw([0x41, 0xff, 0xc5], "inc r13d");
a.raw([0x41, 0x81, 0xfd, ...a.imm32(BH)], "cmp r13d, BH");
a.jcc(0x82, "ds_y");

// ============================================================================
// PASS 3: Separable 5-Tap Blur (H: A->B, V: B->A)
// ============================================================================
const emitBlurPass = (srcVa, dstVa, isVert, lbl) => {
  movImm64([0x48, 0xbe], srcVa, "mov rsi, src");
  movImm64([0x49, 0xbc], dstVa, "mov r12, dst");
  a.raw([0x45, 0x31, 0xed], "xor r13d, r13d");
  a.label(`${lbl}_y`);
  a.raw([0x45, 0x31, 0xf6], "xor r14d, r14d");
  a.label(`${lbl}_x`);
  // Center index
  a.xorps(0, 0);
  const taps = [[-2, C.bloom_k2], [-1, C.bloom_k1], [0, C.bloom_k0], [1, C.bloom_k1], [2, C.bloom_k2]];
  for (const [delta, kOff] of taps) {
    if (isVert) {
      a.raw([0x44, 0x89, 0xe8], "mov eax, r13d");
      a.raw([0x05, ...a.imm32(delta)], `add eax, ${delta}`);
      a.raw([0x85, 0xc0], "test eax, eax");
      a.raw([0x79, 0x02], "jns +2");
      a.raw([0x31, 0xc0], "xor eax, eax");
      a.raw([0x3d, ...a.imm32(BH - 1)], `cmp eax, BH-1`);
      a.raw([0x7e, 0x05], "jle +5");
      movImm32([0xb8], BH - 1, "clamp BH-1");
      a.raw([0x69, 0xc0, ...a.imm32(BW)], "imul eax, BW");
      a.raw([0x44, 0x01, 0xf0], "add eax, r14d");
    } else {
      a.raw([0x44, 0x89, 0xf0], "mov eax, r14d");
      a.raw([0x05, ...a.imm32(delta)], `add eax, ${delta}`);
      a.raw([0x85, 0xc0], "test eax, eax");
      a.raw([0x79, 0x02], "jns +2");
      a.raw([0x31, 0xc0], "xor eax, eax");
      a.raw([0x3d, ...a.imm32(BW - 1)], `cmp eax, BW-1`);
      a.raw([0x7e, 0x05], "jle +5");
      movImm32([0xb8], BW - 1, "clamp BW-1");
      a.raw([0x44, 0x89, 0xe9], "mov ecx, r13d");
      a.raw([0x69, 0xc9, ...a.imm32(BW)], "imul ecx, BW");
      a.raw([0x01, 0xc8], "add eax, ecx");
    }
    a.raw([0x48, 0xc1, 0xe0, 0x04], "shl rax, 4");
    a.raw([0x0f, 0x28, 0x0c, 0x06], "movaps xmm1, [rsi+rax]");
    a.movssLoadR15(2, kOff); a.splat0(2); a.mulps(1, 2);
    a.addps(0, 1);
  }
  a.raw([0x41, 0x0f, 0x29, 0x04, 0x24], "movaps [r12], xmm0");
  a.raw([0x49, 0x83, 0xc4, 0x10], "add r12, 16");
  a.raw([0x41, 0xff, 0xc6], "inc r14d");
  a.raw([0x41, 0x81, 0xfe, ...a.imm32(BW)], "cmp r14d, BW");
  a.jcc(0x82, `${lbl}_x`);
  a.raw([0x41, 0xff, 0xc5], "inc r13d");
  a.raw([0x41, 0x81, 0xfd, ...a.imm32(BH)], "cmp r13d, BH");
  a.jcc(0x82, `${lbl}_y`);
};
emitBlurPass(VA_BLOOM_A, VA_BLOOM_B, false, "bh");
emitBlurPass(VA_BLOOM_B, VA_BLOOM_A, true, "bv");

// ============================================================================
// PASS 4: Composite Bloom + Vignette + Film Grain + AgX Tone Mapping!
// ============================================================================
movImm64([0x49, 0xbc], VA_HDR, "mov r12, VA_HDR");
movImm64([0x48, 0xbb], VA_OUT, "mov rbx, VA_OUT");
a.raw([0x45, 0x31, 0xed], "xor r13d, r13d (py=0)");
a.label("post_y");
a.raw([0x45, 0x31, 0xf6], "xor r14d, r14d (px=0)");
a.label("post_x");

// Sample HDR pixel
a.raw([0x41, 0x0f, 0x28, 0x04, 0x24], "movaps xmm0, [r12]");
// Sample bloom with BILINEAR upsampling from VA_BLOOM_A (ZERO 4x4 blockiness!)
// bx0 = px >> 2, fx = (px & 3) * 0.25; by0 = py >> 2, fy = (py & 3) * 0.25
a.raw([0x44, 0x89, 0xe8], "mov eax, r13d (py)");
a.raw([0xc1, 0xe8, 0x02], "shr eax, 2 (by0)");
a.raw([0x41, 0x89, 0xc0], "mov r8d, eax");
a.raw([0xff, 0xc0], "inc eax (by1)");
a.raw([0x3d, ...a.imm32(BH - 1)], "cmp eax, BH-1");
a.raw([0x7e, 0x05], "jle +5");
movImm32([0xb8], BH - 1, "clamp by1");
a.raw([0x41, 0x89, 0xc1], "mov r9d, eax (by1)");
a.raw([0x44, 0x89, 0xf1], "mov ecx, r14d (px)");
a.raw([0xc1, 0xe9, 0x02], "shr ecx, 2 (bx0)");
a.raw([0x41, 0x89, 0xca], "mov r10d, ecx");
a.raw([0xff, 0xc1], "inc ecx (bx1)");
a.raw([0x81, 0xf9, ...a.imm32(BW - 1)], "cmp ecx, BW-1");
a.raw([0x7e, 0x05], "jle +5");
movImm32([0xb9], BW - 1, "clamp bx1");
a.raw([0x41, 0x89, 0xcb], "mov r11d, ecx (bx1)");
movImm64([0x48, 0xbe], VA_BLOOM_A, "mov rsi, VA_BLOOM_A");
// Load row by0 samples: p00 -> xmm1, p10 -> xmm2
a.raw([0x44, 0x89, 0xc0], "mov eax, r8d"); a.raw([0x69, 0xc0, ...a.imm32(BW)], "imul eax, BW");
a.raw([0x44, 0x01, 0xd0], "add eax, r10d"); a.raw([0x48, 0xc1, 0xe0, 0x04], "shl rax, 4");
a.raw([0x0f, 0x28, 0x0c, 0x06], "movaps xmm1, [rsi+rax] (p00)");
a.raw([0x44, 0x89, 0xc0], "mov eax, r8d"); a.raw([0x69, 0xc0, ...a.imm32(BW)], "imul eax, BW");
a.raw([0x44, 0x01, 0xd8], "add eax, r11d"); a.raw([0x48, 0xc1, 0xe0, 0x04], "shl rax, 4");
a.raw([0x0f, 0x28, 0x14, 0x06], "movaps xmm2, [rsi+rax] (p10)");
// Load row by1 samples: p01 -> xmm3, p11 -> xmm4
a.raw([0x44, 0x89, 0xc8], "mov eax, r9d"); a.raw([0x69, 0xc0, ...a.imm32(BW)], "imul eax, BW");
a.raw([0x44, 0x01, 0xd0], "add eax, r10d"); a.raw([0x48, 0xc1, 0xe0, 0x04], "shl rax, 4");
a.raw([0x0f, 0x28, 0x1c, 0x06], "movaps xmm3, [rsi+rax] (p01)");
a.raw([0x44, 0x89, 0xc8], "mov eax, r9d"); a.raw([0x69, 0xc0, ...a.imm32(BW)], "imul eax, BW");
a.raw([0x44, 0x01, 0xd8], "add eax, r11d"); a.raw([0x48, 0xc1, 0xe0, 0x04], "shl rax, 4");
a.raw([0x0f, 0x28, 0x24, 0x06], "movaps xmm4, [rsi+rax] (p11)");
// fx = (px & 3) * 0.25 -> xmm5
a.raw([0x44, 0x89, 0xf0], "mov eax, r14d"); a.raw([0x83, 0xe0, 0x03], "and eax, 3");
a.cvtsi2ss(5, 0); a.movssLoadR15(6, C.zero_pt_25); // wait: use half*half = 0.25 (since zero_pt_25 changed!)
a.ops.pop();
a.movssLoadR15(6, C.half); a.mulss(6, 6);
a.mulss(5, 6); a.splat0(5);
// top = p00 + (p10 - p00)*fx ; bot = p01 + (p11 - p01)*fx
a.subps(2, 1); a.mulps(2, 5); a.addps(1, 2);
a.subps(4, 3); a.mulps(4, 5); a.addps(3, 4);
// fy = (py & 3) * 0.25 -> xmm5
a.raw([0x44, 0x89, 0xe8], "mov eax, r13d"); a.raw([0x83, 0xe0, 0x03], "and eax, 3");
a.cvtsi2ss(5, 0); a.mulss(5, 6); a.splat0(5);
a.subps(3, 1); a.mulps(3, 5); a.addps(1, 3);
a.movssLoadR15(2, C.bloom_gain); a.splat0(2); a.mulps(1, 2);
a.addps(0, 1);

// Subtle radial vignette: vig = 1 - vig_scale * (u^2 + v^2) * 0.5
a.cvtsi2ss(1, 14); a.movssLoadR15(2, C.inv_w); a.mulss(1, 2);
a.movssLoadR15(2, C.one); a.subss(1, 2); a.mulss(1, 1);
a.cvtsi2ss(2, 13); a.movssLoadR15(3, C.inv_h); a.mulss(2, 3);
a.movssLoadR15(3, C.one); a.subss(2, 3); a.mulss(2, 2);
a.addss(1, 2);
a.movssLoadR15(2, C.vig_scale); a.mulss(1, 2);
a.movssLoadR15(2, C.one); a.subss(2, 1);
a.movssLoadR15(3, C.zero_pt_4); a.maxss(2, 3); a.splat0(2);
a.mulps(0, 2);

// Exposure
a.movssLoadR15(1, C.exposure); a.splat0(1); a.mulps(0, 1);

// Subtle deterministic anti-banding film grain (hash(px, py))
a.raw([0x44, 0x89, 0xf0], "mov eax, r14d");
a.raw([0x69, 0xc0, ...a.imm32(374761393)], "imul eax, 374761393");
a.raw([0x44, 0x89, 0xe9], "mov ecx, r13d");
a.raw([0x69, 0xc9, ...a.imm32(668265263)], "imul ecx, 668265263");
a.raw([0x01, 0xc8], "add eax, ecx");
a.raw([0x89, 0xc1], "mov ecx, eax"); a.raw([0xc1, 0xe9, 0x0d], "shr ecx, 13"); a.raw([0x31, 0xc8], "xor eax, ecx");
a.raw([0x69, 0xc0, ...a.imm32(1274126177)], "imul eax, 1274126177");
a.raw([0x89, 0xc1], "mov ecx, eax"); a.raw([0xc1, 0xe9, 0x10], "shr ecx, 16"); a.raw([0x31, 0xc8], "xor eax, ecx");
// signed eax / 2^31 * grain_amp
a.cvtsi2ss(1, 0, "cvtsi2ss xmm1, eax");
a.movssLoadR15(2, C.inv_2p31); a.mulss(1, 2);
a.movssLoadR15(2, C.grain_amp); a.mulss(1, 2); a.splat0(1);
a.addps(0, 1);
a.movssLoadR15(1, C.zero); a.splat0(1); a.maxps(0, 1);

// Verified img/tonemap_aces (rich deep blacks + blazing specular rolloff!)
movImm64([0x48, 0xbf], VA_AGX_RO, "mov rdi, VA_ACES_RO");
a.callAbs(R.tonemap_aces, "call img/tonemap_aces");
a.raw([0x0f, 0x29, 0x03], "movaps [rbx], xmm0");
a.raw([0x49, 0x83, 0xc4, 0x10], "add r12, 16");
a.raw([0x48, 0x83, 0xc3, 0x10], "add rbx, 16");

a.raw([0x41, 0xff, 0xc6], "inc r14d");
a.raw([0x41, 0x81, 0xfe, ...a.imm32(W)], "cmp r14d, W");
a.jcc(0x82, "post_x");
a.raw([0x41, 0xff, 0xc5], "inc r13d");
a.raw([0x41, 0x81, 0xfd, ...a.imm32(H)], "cmp r13d, H");
a.jcc(0x82, "post_y");

// PASS 5: Verified img/linear_to_srgb + img/write_png_stored + sys/write_all + sys/exit
movImm64([0x48, 0xbf], VA_OUT, "mov rdi, VA_OUT");
movImm64([0x48, 0xbe], VA_RGB8, "mov rsi, VA_RGB8");
movImm32([0xba], COUNT, "mov edx, COUNT");
movImm64([0x48, 0xb9], VA_SRGB_RO, "mov rcx, VA_SRGB_RO");
a.callAbs(R.linear_to_srgb, "call img/linear_to_srgb");

movImm64([0x48, 0xbf], VA_RGB8, "mov rdi, VA_RGB8");
movImm32([0xbe], W, "mov esi, W");
movImm32([0xba], H, "mov edx, H");
movImm64([0x48, 0xb9], VA_PNG, "mov rcx, VA_PNG");
a.callAbs(R.write_png_stored, "call img/write_png_stored");
a.raw([0x48, 0x89, 0xc2], "mov rdx, rax");

movImm32([0xbf], 1, "mov edi, 1");
movImm64([0x48, 0xbe], VA_PNG, "mov rsi, VA_PNG");
a.callAbs(R.write_all, "call sys/write_all");
a.raw([0x31, 0xff], "xor edi, edi");
a.callAbs(R.exit, "call sys/exit");

// ============================================================================
// Helper: sdf_orbs(xmm0=x, xmm1=y) -> xmm0=d (polynomial smooth-min of 3 orbs!)
// Preserves r12..r15, rbx. Pure SSE2!
// ============================================================================
const emitSphereDist = (cxOff, cyOff, rOff, outReg) => {
  a.movaps(2, 0); a.movssLoadR15(4, cxOff); a.subss(2, 4); a.mulss(2, 2);
  a.movaps(3, 1); a.movssLoadR15(4, cyOff); a.subss(3, 4); a.mulss(3, 3);
  a.addss(2, 3); a.sqrtss(outReg, 2);
  a.movssLoadR15(4, rOff); a.subss(outReg, 4);
};
// smin(a=xmmD, b=xmmB, k=C.orb_k) -> result in xmmD (clobbers xmm2, xmm3, xmm4)
const smin = (dReg, bReg) => {
  // h = clamp(0.5 + 0.5*(b-a)/k, 0, 1)
  a.movaps(2, bReg); a.subss(2, dReg);
  a.movssLoadR15(3, C.orb_k); a.divss(2, 3);
  a.movssLoadR15(3, C.half); a.mulss(2, 3); a.addss(2, 3);
  a.movssLoadR15(3, C.zero); a.maxss(2, 3);
  a.movssLoadR15(3, C.one);  a.minss(2, 3); // h
  // mix(b, a, h) - k*h*(1-h)
  a.movaps(3, dReg); a.subss(3, bReg); a.mulss(3, 2); a.addss(3, bReg); // mix
  a.movssLoadR15(4, C.one); a.subss(4, 2); a.mulss(4, 2);
  a.movssLoadR15(2, C.orb_k); a.mulss(4, 2);
  a.subss(3, 4);
  a.movaps(dReg, 3);
};

a.label("sdf_orbs");
emitSphereDist(C.orb1_x, C.orb1_y, C.orb1_r, 5);
emitSphereDist(C.orb2_x, C.orb2_y, C.orb2_r, 6);
smin(5, 6);
emitSphereDist(C.orb3_x, C.orb3_y, C.orb3_r, 6);
smin(5, 6);
a.movaps(0, 5);
a.raw([0xc3], "ret");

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
writePhdr(3, 1, 6, 0x6000, 0x406000, 0x0000, 0x5100000);

if (built.bytes.length > 0x2000) throw new Error(`caller too large: ${built.bytes.length} B`);
built.bytes.copy(elf, 0x1000);
let catalogBytes = 0;
for (const r of routines) {
  r.bytes.copy(elf, 0x1000 + (r.va - VA_TEXT));
  catalogBytes += r.bytes.length;
  console.log(`Placed ${r.name.padEnd(20)} @ 0x${r.va.toString(16)} (${r.bytes.length} B)`);
}
roBuf.copy(elf, 0x5000);

const elfPath = join(OUT, "fluid-cosmos.elf");
writeFileSync(elfPath, elf);
console.log(`ELF written: ${elfPath} (${elf.length} B) | authorBytes=${built.bytes.length} | catalogBytes=${catalogBytes}`);

const wslElf = "/mnt/c/Users/riyat/Work/ZeroTest/zero-demos/fluid-cosmos/fluid-cosmos.elf";
const t0 = performance.now();
const png = execFileSync("wsl", ["sh", "-c", `chmod +x '${wslElf}' && '${wslElf}'`], { maxBuffer: 24 * 1024 * 1024 });
const ms = (performance.now() - t0).toFixed(1);
const pngPath = join(OUT, "fluid_cosmos.png");
writeFileSync(pngPath, png);
console.log(`RENDERED ${pngPath}: ${png.length} B PNG in ${ms} ms (magic=${png.subarray(0, 8).toString("hex")})`);
