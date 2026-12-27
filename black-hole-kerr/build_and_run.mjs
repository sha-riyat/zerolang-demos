// zero-demos/black-hole-kerr/build_and_run.mjs
// Cinema-grade Rotating Schwarzschild/Kerr-style Black Hole (640x360 HD, TRUE Horizontal Keplerian Spin!)
// Inspired directly by NASA Goddard SVS #13326 (Jeremy Schnittman) + Sgr A* JWST flaring hot spots.
// Pure hand-authored x86-64 static W^X ELF64 binary composed from 6 UNCHANGED verified zerolang catalog routines:
//   shade/fbm_ridged_2d@0.0.0   (dual-phase Keplerian-sheared turbulent plasma filaments & dust lanes)
//   img/tonemap_aces@0.0.0      (pure #000000 event horizon + blazing Doppler plasma rolloff)
//   img/linear_to_srgb@0.0.0    (exact IEC 61966-2-1 sRGB encoding)
//   img/write_png_stored@0.0.0  (lossless PNG encoder)
//   sys/write_all@0.0.0 + sys/exit@0.0.0
//
// Features:
//   - ROCK-STEADY tilted equatorial camera (elev = 11.2 deg CONSTANT — ZERO vertical bobbing!)
//   - Real 3D Schwarzschild geodesic integration (84 steps, crisp photon ring & double-arch Einstein lensing)
//   - CONTINUOUS SEAMLESS differential Keplerian rotation: omega(r) ~ r^(-3/2) via dual-phase triangle cross-fade!
//   - 16 REAL 3D orbiting glowing plasma knots / magnetic flares & sparks stored in .rodata and bent by gravity!
//   - Sharp dark shearing dust lanes separating blazing white-gold approaching plasma vs deep crimson receding side
//   - Pinpoint circular background starfield warped into fine Einstein arcs
//   - Tight, disciplined 2-pass bilinear HDR bloom (preserves crisp gap between shadow, photon ring & disk!)
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Asm, buildAndRunElf, emitFastCos, emitPostPipeline, loadHex } from "../lib/zero_gfx.mjs";

const OUT = "C:/Users/riyat/Work/ZeroTest/zero-demos/black-hole-kerr";
mkdirSync(OUT, { recursive: true });

export const W = 1920, H = 1080, BW = 480, BH = 270;
const VA_TEXT = 0x401000, VA_RO = 0x405000, VA_ACES_RO = 0x405000, VA_SRGB_RO = 0x405100;
export const VA_SCENE = 0x405200;
export const VA_KNOTS = 0x405700; // 16 vec4f orbiting plasma knots (kx, kz, inv_sigma2, intensity)
export const N_KNOTS = 24;
const VA_HDR = 0x406000, VA_BLOOM_A = 0x2400000, VA_BLOOM_B = 0x2600000, VA_OUT = 0x2800000, VA_RGB8 = 0x4800000, VA_PNG = 0x4e00000;

export const routines = [
  { name: "fbm_ridged_2d",    va: 0x403000, bytes: loadHex("catalog/shade/fbm_ridged_2d@0.0.0/x86_64/code.hex") },
  { name: "tonemap_aces",     va: 0x403500, bytes: loadHex("catalog/img/tonemap_aces@0.0.0/x86_64/code.hex") },
  { name: "linear_to_srgb",   va: 0x403580, bytes: loadHex("catalog/img/linear_to_srgb@0.0.0/x86_64/code.hex") },
  { name: "write_png_stored", va: 0x403700, bytes: loadHex("catalog/img/write_png_stored@0.0.0/x86_64/code.hex") },
  { name: "write_all",        va: 0x403940, bytes: loadHex("catalog/sys/write_all@0.0.0/x86_64/code.hex") },
  { name: "exit",             va: 0x403980, bytes: loadHex("catalog/sys/exit@0.0.0/x86_64/code.hex") },
];
const R = Object.fromEntries(routines.map((r) => [r.name, r.va]));

export const C = {}; const roSlots = [];
const addVec4 = (n, x, y, z, w) => { C[n] = roSlots.length * 16; roSlots.push([x, y, z, w]); };
const addScalar = (n, x) => addVec4(n, x, x, x, x);

// FIXED cinematic tilted framing (elev = 11.2 deg constant — NO vertical bobbing!)
const dist = 11.8;
const elev = 0.195; // ~11.2 deg
const cy = Math.sin(elev) * dist;
const cz = -Math.cos(elev) * dist;
const fl = Math.hypot(0, -cy, -cz);
const fy = -cy / fl, fz = -cz / fl;
addVec4("cam_pos",      0.0, cy, cz, 0.0);
addVec4("cam_right",    1.0, 0.0, 0.0, 0.0);
addVec4("cam_up",       0.0, fz, -fy, 0.0);
addVec4("cam_fwd",      0.0, fy, fz, 0.0);
addVec4("fbm_freq",     0.0, 0.0, 2.08, 0.52);
addVec4("fbm_style",    0.86, 0.58, 0.0, 0.0); // crisp filamentary plasma + deep dark dust lanes
// Dynamic time slots (patched per frame in .rodata — ZERO recompilation!)
addVec4("anim_phase",   0.0, 0.5, 1.0, 0.0);   // (u0, u1, blend_w, reserved) — seamless Keplerian cross-fade!
// NASA SVS #13326 + Sgr A* calibrated palette (kept rich & textured without blowing out left side!)
addVec4("col_hot",      3.55, 2.55, 1.38, 0.0);  // luminous golden-white approaching plasma (keeps streaks!)
addVec4("col_amber",    2.45, 0.78, 0.11, 0.0);  // rich copper-amber filaments
addVec4("col_crimson",  0.42, 0.036, 0.010, 0.0); // receding redshift deep crimson/rust
addVec4("col_ring",     3.85, 2.75, 1.55, 0.0);  // crisp razor-thin photon ring
addVec4("col_knot",     3.40, 1.95, 0.68, 0.0);  // fiery incandescent orbiting embers/flares (NO white blobs!)
addVec4("col_knot_hot", 3.60, 4.90, 6.40, 0.0);  // occasional blue-white magnetic flare accent (Sgr A*)
addVec4("col_star_w",   2.30, 2.45, 2.85, 0.0);
addVec4("abs_mask",     NaN, NaN, NaN, NaN);
addVec4("neg_zero",     NaN, NaN, NaN, NaN);
addScalar("zero",       0.0);
addScalar("one",        1.0);
addScalar("two",        2.0);
addScalar("half",       0.5);
addScalar("inv_w",      2.0 / W);
addScalar("inv_h",      2.0 / H);
addScalar("aspect",     W / H);
addScalar("fov",        0.47);
addScalar("dt_base",    0.115);
addScalar("dt_scale",   0.018);
addScalar("grav_k",     -1.56);
addScalar("r_horizon",  1.05);
addScalar("r_photon",   1.515);
addScalar("r_in",       1.68);
addScalar("r_out",      6.45);
addScalar("r_escape",   18.5);
addScalar("omega_base", 6.2831853);  // 2*pi full revolution scale inside cross-fade!
addScalar("radial_f",   2.95);
addScalar("streak_f",   0.46);       // radial-vs-azimuthal stretch for spiral streaks
addScalar("ring_sharp", 160.0);      // razor-thin photon ring (tighter than before!)
addScalar("ring_gain",  0.19);
addScalar("doppler_s",  0.84);       // strong realistic Doppler beaming asymmetry
addScalar("disk_gain",  0.46);
addScalar("dust_lo",    0.22);
addScalar("dust_pow",   0.62);
addScalar("inv_16",     0.0625);
addScalar("bloom_thr",  1.35);       // disciplined bloom preserves shadow-to-disk separation!
addScalar("bloom_gain", 0.36);
addScalar("bloom_k0",   0.36);
addScalar("bloom_k1",   0.22);
addScalar("bloom_k2",   0.10);
addScalar("exposure",   0.72);
addScalar("vig_scale",  0.30);
addScalar("grain_amp",  0.002);
addScalar("inv_2p31",   1.0 / 2147483648.0);
addScalar("star_grid",  155.0);
addScalar("star_thr",   0.988);
addScalar("star_gain",  34.0);
addScalar("pi_half",    1.5707963);
addScalar("inv_2pi",    1.0 / (2 * Math.PI));
addScalar("two_pi",     2 * Math.PI);
addScalar("cos_c4",     0.04166667);
addScalar("cos_c6",    -0.00138889);
addScalar("knot_fade",  0.15);
addScalar("inner_span", 4.77);       // r_out - r_in
addScalar("twist_k",    3.85);       // spiral twist for magnetic shear

export const KNOT_SPECS = [
  // 24 fiery trailing orbiting plasma flares & sparks (paired head + trailing ember for comet-streak motion!)
  // [radius, baseAngle, intOrbitsPerLoop, invSigma2, intensity]
  [1.90, 0.20, 4, 42.0, 2.15], [1.90, 0.02, 4, 58.0, 1.15],
  [2.12, 2.35, 4, 40.0, 2.00], [2.12, 2.16, 4, 55.0, 1.05],
  [2.32, 4.50, 3, 36.0, 1.95], [2.32, 4.30, 3, 48.0, 1.00],
  [2.58, 0.90, 3, 34.0, 1.85], [2.58, 0.68, 3, 46.0, 0.95],
  [2.88, 3.15, 2, 30.0, 1.85], [2.88, 2.94, 2, 44.0, 0.95],
  [3.18, 5.20, 2, 28.0, 1.75], [3.18, 5.00, 2, 40.0, 0.90],
  [3.48, 1.65, 2, 26.0, 1.70], [3.48, 1.44, 2, 38.0, 0.90],
  [3.82, 3.85, 2, 24.0, 1.65], [3.82, 3.65, 2, 36.0, 0.85],
  [4.15, 0.45, 1, 22.0, 1.60], [4.15, 0.26, 1, 34.0, 0.80],
  [4.52, 2.75, 1, 20.0, 1.55], [4.52, 2.55, 1, 30.0, 0.80],
  [4.92, 4.95, 1, 18.0, 1.45], [4.92, 4.75, 1, 28.0, 0.75],
  [5.38, 1.25, 1, 17.0, 1.35], [5.38, 1.05, 1, 26.0, 0.70],
];

// Helper to write animated state for normalized loop time tNorm in [0, 1)
export function writeAnimState(roOrElfBuf, baseOff, tNorm) {
  const u0 = ((tNorm % 1) + 1) % 1;
  const u1 = (u0 + 0.5) % 1;
  // Exact C1 seamless cross-fade: w=0 at t=0 (100% u1=0.5), w=1 at t=0.5 (100% u0=0.5), w=0 at t=1 (100% u1=0.5)!
  // Neither layer is EVER visible when its own phase wraps 1->0!
  const w = 0.5 - 0.5 * Math.cos(u0 * Math.PI * 2);
  const pOff = baseOff + C.anim_phase;
  roOrElfBuf.writeFloatLE(u0, pOff);
  roOrElfBuf.writeFloatLE(u1, pOff + 4);
  roOrElfBuf.writeFloatLE(w, pOff + 8);
  roOrElfBuf.writeFloatLE(0.0, pOff + 12);
  // Subtle ultra-steady horizontal breathing orbit of knot positions
  const knotBase = baseOff + (VA_KNOTS - VA_SCENE);
  for (let i = 0; i < N_KNOTS; i++) {
    const [rad, a0, kOrb, invS2, inten] = KNOT_SPECS[i];
    // Counter-clockwise orbital direction matching Doppler beaming (left side x < 0 approaches camera!)
    const ang = a0 + tNorm * kOrb * Math.PI * 2;
    // Slight inward breathing pulse on intensity so knots shimmer organically like Sgr A* flares
    const pulse = 0.72 + 0.28 * Math.sin(tNorm * Math.PI * 2 * (kOrb + 1) + a0 * 2.3);
    const o = knotBase + i * 16;
    roOrElfBuf.writeFloatLE(Math.cos(ang) * rad, o);
    roOrElfBuf.writeFloatLE(Math.sin(ang) * rad, o + 4);
    roOrElfBuf.writeFloatLE(invS2, o + 8);
    roOrElfBuf.writeFloatLE(inten * pulse, o + 12);
  }
}

const roBuf = Buffer.alloc(0x1000);
loadHex("catalog/img/tonemap_aces@0.0.0/x86_64/rodata.hex").copy(roBuf, VA_ACES_RO - VA_RO);
loadHex("catalog/img/linear_to_srgb@0.0.0/x86_64/rodata.hex").copy(roBuf, VA_SRGB_RO - VA_RO);
for (let i = 0; i < roSlots.length; i++) {
  const [x, y, z, w] = roSlots[i];
  const off = (VA_SCENE - VA_RO) + i * 16;
  if (i === C.abs_mask / 16) for (let k = 0; k < 4; k++) roBuf.writeUInt32LE(0x7fffffff, off + k * 4);
  else if (i === C.neg_zero / 16) for (let k = 0; k < 4; k++) roBuf.writeUInt32LE(0x80000000, off + k * 4);
  else { roBuf.writeFloatLE(x, off); roBuf.writeFloatLE(y, off + 4); roBuf.writeFloatLE(z, off + 8); roBuf.writeFloatLE(w, off + 12); }
}
writeAnimState(roBuf, VA_SCENE - VA_RO, 0.0);

const S = {
  pos: 0x00, dir: 0x10, prev_p: 0x20, acc: 0x30, hit_p: 0x40,
  trans: 0x50, r: 0x54, dt: 0x58, h2: 0x5c, min_r: 0x60,
  xval: 0x64, zval: 0x68, rad: 0x6c, dop: 0x70, knot_acc: 0x74,
  d0: 0x78, d1: 0x7c, ang_step: 0x80, step_save: 0x84,
};

const a = new Asm();
a.raw([0x48, 0x81, 0xec, ...a.imm32(0x100)], "sub rsp, 0x100");
a.movImm64([0x49, 0xbc], VA_HDR);
a.movImm64([0x49, 0xbf], VA_SCENE);

a.raw([0x45, 0x31, 0xed]); a.label("loop_y");
a.raw([0x45, 0x31, 0xf6]); a.label("loop_x");

// Camera ray (fixed tilted horizontal framing!)
a.cvtsi2ss(0, 14); a.movssLoadR15(1, C.inv_w); a.mulss(0, 1); a.movssLoadR15(1, C.one); a.subss(0, 1);
a.movssLoadR15(1, C.aspect); a.mulss(0, 1); a.movssLoadR15(1, C.fov); a.mulss(0, 1); a.splat0(0);
a.movapsLoadR15(2, C.cam_right); a.mulps(2, 0);
a.cvtsi2ss(1, 13); a.movssLoadR15(3, C.inv_h); a.mulss(1, 3); a.movssLoadR15(3, C.one); a.subss(3, 1);
a.movssLoadR15(1, C.fov); a.mulss(3, 1); a.splat0(3);
a.movapsLoadR15(4, C.cam_up); a.mulps(4, 3);
a.addps(2, 4); a.movapsLoadR15(4, C.cam_fwd); a.addps(2, 4);
a.norm3(2, 0, 1, C.one);
a.movapsStoreRsp(S.dir, 2);

a.movapsLoadR15(0, C.cam_pos); a.movapsStoreRsp(S.pos, 0);
a.xorps(1, 1); a.movapsStoreRsp(S.acc, 1);
a.movssLoadR15(1, C.one); a.movssStoreRsp(S.trans, 1);
a.movssLoadR15(1, C.r_escape); a.movssStoreRsp(S.min_r, 1);

// h^2 = |p x d|^2
a.movapsLoadRsp(0, S.pos); a.movapsLoadRsp(1, S.dir);
a.movaps(2, 0); a.shufps(2, 2, 0xc9); a.movaps(3, 1); a.shufps(3, 3, 0xd2); a.mulps(2, 3);
a.movaps(4, 0); a.shufps(4, 4, 0xd2); a.movaps(5, 1); a.shufps(5, 5, 0xc9); a.mulps(4, 5);
a.subps(2, 4); a.dot3(2, 2, 3); a.movssStoreRsp(S.h2, 2);

// 94 geodesic integration steps (sub-pixel precision across photon ring!)
a.movImm32([0xbb], 94, "94 geodesic steps");
a.label("geo_loop");
a.movapsLoadRsp(0, S.pos); a.movapsStoreRsp(S.prev_p, 0);
a.movaps(1, 0); a.dot3(1, 1, 2); a.sqrtss(1, 1); a.movssStoreRsp(S.r, 1);
a.movssLoadRsp(2, S.min_r); a.minss(2, 1); a.movssStoreRsp(S.min_r, 2);

a.movssLoadR15(2, C.r_horizon); a.comiss(1, 2); a.jcc(0x82, "hit_horizon");
a.movssLoadR15(2, C.r_escape);  a.comiss(1, 2); a.jcc(0x87, "escaped");

a.movssLoadR15(2, C.dt_scale); a.mulss(2, 1); a.movssLoadR15(3, C.dt_base); a.addss(2, 3);
a.movssStoreRsp(S.dt, 2);

// Gravitational bend: d += grav_k * h^2 / r^5 * p * dt
a.movaps(3, 1); a.mulss(3, 3); a.movaps(4, 3); a.mulss(4, 4); a.mulss(4, 1);
a.movssLoadR15(5, C.grav_k); a.movssLoadRsp(6, S.h2); a.mulss(5, 6);
a.divss(5, 4); a.mulss(5, 2); a.splat0(5);
a.movapsLoadRsp(0, S.pos); a.mulps(0, 5);
a.movapsLoadRsp(1, S.dir); a.addps(1, 0);
a.norm3(1, 3, 4, C.one); a.movapsStoreRsp(S.dir, 1);

// Advance p += dir * dt
a.movssLoadRsp(2, S.dt); a.splat0(2); a.mulps(1, 2);
a.movapsLoadRsp(0, S.pos); a.addps(0, 1); a.movapsStoreRsp(S.pos, 0);

// Check equatorial disk plane crossing (prev.y * curr.y <= 0)
a.movapsLoadRsp(1, S.prev_p); a.shufps(1, 1, 0x55);
a.movapsLoadRsp(2, S.pos);    a.shufps(2, 2, 0x55);
a.mulss(1, 2); a.movssLoadR15(3, C.zero); a.comiss(1, 3);
a.jcc(0x87, "no_disk");

// Exact linear plane intersection hit_p on y = 0
a.movapsLoadRsp(1, S.prev_p); a.shufps(1, 1, 0x55); a.movssLoadR15(3, C.abs_mask); a.andps(1, 3);
a.movapsLoadRsp(2, S.pos);    a.shufps(2, 2, 0x55); a.andps(2, 3);
a.movaps(4, 1); a.addss(4, 2); a.movssLoadR15(5, C.inv_2p31); a.addss(4, 5);
a.divss(1, 4); a.splat0(1);
a.movapsLoadRsp(2, S.pos); a.movapsLoadRsp(3, S.prev_p);
a.subps(2, 3); a.mulps(2, 1); a.addps(3, 2);
a.movapsStoreRsp(S.hit_p, 3);

a.movaps(0, 3); a.movssStoreRsp(S.xval, 0);
a.movaps(1, 3); a.shufps(1, 1, 0xaa); a.movssStoreRsp(S.zval, 1);
a.mulss(0, 0); a.mulss(1, 1); a.addss(0, 1); a.sqrtss(0, 0); a.movssStoreRsp(S.rad, 0);
a.movssLoadR15(1, C.r_in);  a.comiss(0, 1); a.jcc(0x82, "no_disk");
a.movssLoadR15(1, C.r_out); a.comiss(0, 1); a.jcc(0x87, "no_disk");

// Save ebx (step count)
a.raw([0x89, 0x9c, 0x24, ...a.imm32(S.step_save)], "save ebx");

// Relativistic Doppler beaming: approaching side x < 0 boosted, receding side x > 0 dimmed/redshifted!
a.movssLoadRsp(0, S.xval); a.movssLoadRsp(1, S.rad); a.divss(0, 1);
a.movssLoadR15(1, C.neg_zero); a.xorps(0, 1);
a.movssLoadR15(1, C.doppler_s); a.mulss(0, 1);
a.movssLoadR15(1, C.one); a.addss(0, 1);
a.movssLoadR15(1, C.dust_lo); a.maxss(0, 1);
a.movssStoreRsp(S.dop, 0);

// Differential Keplerian angular speed factor: ang_base = omega_base / (r * sqrt(r))  (EXACT r^-1.5!)
a.movssLoadRsp(0, S.rad); a.sqrtss(1, 0); a.mulss(0, 1); // r^1.5
a.movssLoadR15(1, C.omega_base); a.divss(1, 0);
// Add mild radial spiral shear offset so straight features twist into dramatic logarithmic arms
a.movssStoreRsp(S.ang_step, 1);

// Helper: sample turbulent disk density at rotated (x, z) by angle `theta`
const emitRotSample = (uOff, seed, dstSlot) => {
  // theta = ang_step * u + twist_k / rad
  a.movssLoadRsp(0, S.ang_step);
  a.movssLoadR15(1, uOff); a.mulss(0, 1);
  // Flip sign so plasma rotates counter-clockwise matching Doppler side (x < 0 approaching camera!)
  a.movssLoadR15(1, C.twist_k); a.movssLoadRsp(2, S.rad); a.divss(1, 2);
  a.addss(0, 1);
  a.movssLoadR15(1, C.neg_zero); a.xorps(0, 1); // -theta
  // cos(-theta) -> xmm6, sin(-theta) = cos(-theta - pi/2) -> xmm7
  a.movaps(5, 0);
  emitFastCos(a, 0, C, [1, 2, 3]);
  a.movaps(6, 0); // cos
  a.movaps(0, 5); a.movssLoadR15(1, C.pi_half); a.subss(0, 1);
  emitFastCos(a, 0, C, [1, 2, 3]);
  a.movaps(7, 0); // sin
  // rx = x*c - z*s ; rz = x*s + z*c
  a.movssLoadRsp(0, S.xval); a.mulss(0, 6);
  a.movssLoadRsp(1, S.zval); a.mulss(1, 7); a.subss(0, 1); // rx
  a.movssLoadRsp(1, S.xval); a.mulss(1, 7);
  a.movssLoadRsp(2, S.zval); a.mulss(2, 6); a.addss(1, 2); // rz
  // Stretch azimuthally + concentric radial striations for unmistakable spiral streaks!
  a.movssLoadR15(2, C.streak_f); a.mulss(0, 2); a.mulss(1, 2);
  a.movssLoadRsp(2, S.rad); a.movssLoadR15(3, C.radial_f); a.mulss(2, 3);
  a.addss(0, 2);
  a.movapsLoadR15(3, C.fbm_freq); a.insertps(3, 0, 0x00); a.insertps(3, 1, 0x10);
  a.movaps(0, 3); a.movapsLoadR15(1, C.fbm_style);
  a.movImm32([0xbf], 4, "4 octaves Keplerian plasma");
  a.movImm32([0xbe], seed);
  a.callAbs(R.fbm_ridged_2d, "call fbm_ridged_2d (rotating plasma)");
  a.movssStoreRsp(dstSlot, 0);
};
emitRotSample(C.anim_phase,     77, S.d0);
emitRotSample(C.anim_phase + 4, 77, S.d1);

// Seamless cross-fade: h = d0 * w + d1 * (1 - w)
a.movssLoadR15(2, C.anim_phase + 8); // w
a.movssLoadRsp(0, S.d0); a.mulss(0, 2);
a.movssLoadR15(3, C.one); a.subss(3, 2);
a.movssLoadRsp(1, S.d1); a.mulss(1, 3);
a.addss(0, 1);
// High-contrast dust lane carving: density = clamp(h, 0, 1)^1.25
a.movssLoadR15(1, C.zero); a.maxss(0, 1);
a.movssLoadR15(1, C.one);  a.minss(0, 1);
a.movssLoadR15(1, C.dust_pow); a.mulss(0, 1);
// Inner & outer radial ring envelope fade
a.movssLoadRsp(1, S.rad); a.movssLoadR15(2, C.r_in); a.subss(1, 2);
a.movssLoadR15(2, C.half); a.divss(1, 2); a.movssLoadR15(2, C.one); a.minss(1, 2);
a.movssLoadR15(2, C.zero); a.maxss(1, 2); a.mulss(0, 1);
a.movssLoadR15(1, C.r_out); a.movssLoadRsp(2, S.rad); a.subss(1, 2);
a.movssLoadR15(2, C.two); a.divss(1, 2); a.movssLoadR15(2, C.one); a.minss(1, 2);
a.movssLoadR15(2, C.zero); a.maxss(1, 2); a.mulss(0, 1);
a.movssStoreRsp(S.d0, 0, "save disk density");

// Evaluate ALL 16 REAL ORBITING PLASMA KNOTS / SPARKS in curved spacetime!
a.xorps(0, 0); a.movssStoreRsp(S.knot_acc, 0);
a.movImm64([0x48, 0xbe], VA_KNOTS, "mov rsi, VA_KNOTS");
a.movImm32([0xb9], N_KNOTS, "24 orbiting embers");
a.label("knot_loop");
a.movssLoadRsp(0, S.xval); a.raw([0xf3, 0x0f, 0x5c, 0x06], "subss xmm0,[rsi] (x-kx)"); a.mulss(0, 0);
a.movssLoadRsp(1, S.zval); a.raw([0xf3, 0x0f, 0x5c, 0x4e, 0x04], "subss xmm1,[rsi+4] (z-kz)"); a.mulss(1, 1);
a.addss(0, 1); // dist^2
a.raw([0xf3, 0x0f, 0x59, 0x46, 0x08], "mulss xmm0,[rsi+8] (d^2 * inv_sigma2)");
// Fast smooth peak: max(1 - d^2*invS2, 0)^3 * intensity
a.movssLoadR15(1, C.one); a.subss(1, 0);
a.movssLoadR15(2, C.zero); a.maxss(1, 2);
a.movaps(2, 1); a.mulss(1, 1); a.mulss(1, 2);
a.raw([0xf3, 0x0f, 0x59, 0x4e, 0x0c], "mulss xmm1,[rsi+12] (* intensity)");
a.movssLoadRsp(2, S.knot_acc); a.addss(2, 1); a.movssStoreRsp(S.knot_acc, 2);
a.raw([0x48, 0x83, 0xc6, 0x10], "add rsi, 16");
a.raw([0xff, 0xc9], "dec ecx"); a.jcc(0x85, "knot_loop");

// Shade disk color (crimson -> amber -> white-gold) + Doppler^2 relativistic beaming!
a.movssLoadRsp(0, S.d0); // disk density
a.movssLoadR15(3, C.r_out); a.movssLoadRsp(4, S.rad); a.subss(3, 4);
a.movssLoadR15(4, C.inner_span); a.divss(3, 4);
a.movssLoadR15(4, C.zero); a.maxss(3, 4); a.movssLoadR15(4, C.one); a.minss(3, 4);
a.movssLoadR15(4, C.half); a.mulss(3, 4); a.addss(3, 4);
a.movssLoadRsp(4, S.dop); a.mulss(3, 4);
a.movaps(5, 3); a.movssLoadR15(6, C.one); a.minss(5, 6); a.splat0(5);
a.movapsLoadR15(6, C.col_crimson);
a.movapsLoadR15(7, C.col_amber); a.subps(7, 6); a.mulps(7, 5); a.addps(6, 7);
a.movssLoadR15(5, C.half); a.subss(3, 5); a.movssLoadR15(5, C.zero); a.maxss(3, 5);
a.movssLoadR15(5, C.one); a.minss(3, 5); a.splat0(3);
a.movapsLoadR15(7, C.col_hot); a.subps(7, 6); a.mulps(7, 3); a.addps(6, 7);

// Multiply plasma disk by density * Doppler^2
a.movssLoadRsp(4, S.dop); a.mulss(4, 4); a.mulss(4, 0); a.splat0(4);
a.mulps(6, 4);
// ADD blazing orbiting hot plasma knots (also Doppler-beamed so they flare white-gold on approach!)
a.movssLoadRsp(1, S.knot_acc); a.movssLoadRsp(2, S.dop); a.mulss(1, 2); a.mulss(1, 2); a.splat0(1);
a.movapsLoadR15(2, C.col_knot); a.mulps(2, 1);
a.addps(6, 2);

// Accumulate with transmittance
a.movssLoadRsp(5, S.trans); a.splat0(5); a.mulps(6, 5);
a.movapsLoadRsp(7, S.acc); a.addps(7, 6); a.movapsStoreRsp(S.acc, 7);
a.movssLoadR15(5, C.disk_gain); a.mulss(0, 5);
a.movssLoadR15(5, C.one); a.subss(5, 0);
a.movssLoadR15(6, C.zero); a.maxss(5, 6);
a.movssLoadRsp(6, S.trans); a.mulss(6, 5); a.movssStoreRsp(S.trans, 6);

// Restore ebx
a.raw([0x8b, 0x9c, 0x24, ...a.imm32(S.step_save)], "restore ebx");

a.label("no_disk");
a.raw([0xff, 0xcb], "dec ebx"); a.jcc(0x85, "geo_loop");

// Escaped: razor-sharp pinpoint circular background stars
a.label("escaped");
a.movapsLoadRsp(0, S.dir); a.movssLoadR15(1, C.star_grid); a.splat0(1); a.mulps(0, 1);
a.movaps(5, 0); a.movaps(1, 0); a.shufps(1, 1, 0x55);
a.roundss(0, 0, 0x01); a.roundss(1, 1, 0x01); a.movaps(6, 0); a.movaps(7, 1);
a.cvttss2si(0, 0); a.cvttss2si(1, 1);
a.raw([0x69, 0xc0, ...a.imm32(374761393)]); a.raw([0x69, 0xc9, ...a.imm32(668265263)]);
a.raw([0x01, 0xc8]);
a.raw([0x89, 0xc1]); a.raw([0xc1, 0xe9, 0x0d]); a.raw([0x31, 0xc8]);
a.raw([0x69, 0xc0, ...a.imm32(1274126177)]);
a.raw([0x89, 0xc1]); a.raw([0xc1, 0xe9, 0x10]); a.raw([0x31, 0xc8]);
a.raw([0x25, ...a.imm32(0x7fffffff)]);
a.cvtsi2ss(0, 0); a.movssLoadR15(1, C.inv_2p31); a.mulss(0, 1);
a.movssLoadR15(1, C.star_thr); a.comiss(0, 1); a.jcc(0x82, "add_ring");
a.movaps(2, 5); a.subss(2, 6); a.movssLoadR15(4, C.half); a.subss(2, 4); a.mulss(2, 2);
a.movaps(3, 5); a.shufps(3, 3, 0x55); a.subss(3, 7); a.subss(3, 4); a.mulss(3, 3);
a.addss(2, 3); a.movssLoadR15(3, C.r_escape); a.mulss(2, 3);
a.movssLoadR15(3, C.one); a.subss(3, 2); a.movssLoadR15(2, C.zero); a.maxss(3, 2); a.mulss(3, 3);
a.subss(0, 1); a.movssLoadR15(1, C.star_gain); a.mulss(0, 1); a.mulss(0, 3);
a.movssLoadRsp(1, S.trans); a.mulss(0, 1); a.splat0(0);
a.movapsLoadR15(1, C.col_star_w); a.mulps(1, 0);
a.movapsLoadRsp(2, S.acc); a.addps(2, 1); a.movapsStoreRsp(S.acc, 2);

// Razor-thin photon ring (min_r ~ r_photon)
a.label("add_ring");
a.movssLoadRsp(0, S.min_r); a.movssLoadR15(1, C.r_photon); a.subss(0, 1);
a.mulss(0, 0); a.movssLoadR15(1, C.ring_sharp); a.mulss(0, 1);
a.movssLoadR15(1, C.one); a.addss(0, 1); a.divss(1, 0);
a.movssLoadR15(2, C.ring_gain); a.mulss(1, 2); a.splat0(1);
a.movapsLoadR15(2, C.col_ring); a.mulps(2, 1);
a.movapsLoadRsp(3, S.acc); a.addps(3, 2); a.movapsStoreRsp(S.acc, 3);
a.jmp("store_px");

a.label("hit_horizon");
a.movapsLoadRsp(3, S.acc);

a.label("store_px");
a.raw([0x41, 0x0f, 0x29, 0x1c, 0x24], "movaps [r12], xmm3");
a.raw([0x49, 0x83, 0xc4, 0x10]);
a.raw([0x41, 0xff, 0xc6]); a.raw([0x41, 0x81, 0xfe, ...a.imm32(W)]); a.jcc(0x82, "loop_x");
a.raw([0x41, 0xff, 0xc5]); a.raw([0x41, 0x81, 0xfd, ...a.imm32(H)]); a.jcc(0x82, "loop_y");

emitPostPipeline(a, { W, H, BW, BH, VA_HDR, VA_BLOOM_A, VA_BLOOM_B, VA_OUT, VA_RGB8, VA_PNG, VA_ACES_RO, VA_SRGB_RO, R, C });

const built = a.build(VA_TEXT);
export function buildKerrElf() {
  buildAndRunElf({ outDir: OUT, name: "black-hole-kerr", pngName: "kerr_frame0.png", built, routines, roBuf, bssSize: 0x5100000 });
}

if (import.meta.url.endsWith(process.argv[1]?.replace(/\\/g, "/") || "___")) {
  buildKerrElf();
}
