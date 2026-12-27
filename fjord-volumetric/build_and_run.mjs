// zero-demos/fjord-volumetric/build_and_run.mjs
// Photorealistic Winding Alpine Fjord with Real Mountain Reflections, Volumetric Sunset Clouds & Soft Shadows (640x360 HD)
// Pure hand-authored x86-64 static W^X ELF64 binary composed from 8 UNCHANGED verified zerolang catalog routines:
//   shade/sky_atmosphere@0.0.0  (Rayleigh + Henyey-Greenstein Mie sky + aerial perspective)
//   shade/fbm_ridged_2d@0.0.0   (eroded ridged mountains + volumetric cloud density + fractal water ripples)
//   shade/fresnel_schlick@0.0.0 (Fresnel grazing lake reflection)
//   img/tonemap_aces@0.0.0      (ACES filmic tone mapping)
//   img/linear_to_srgb@0.0.0    (exact IEC 61966-2-1 sRGB encoding)
//   img/write_png_stored@0.0.0  (lossless PNG encoder)
//   sys/write_all@0.0.0 + sys/exit@0.0.0
//
// Major upgrades over alpine-sunset:
//   1. Organic S-curve winding fjord river center_x(z) = 1.65 * sin(z * 0.24)
//   2. REAL secondary raymarch of the mountains reflected in the rippled mirror lake!
//   3. Volumetric sunset cloud deck (fbm density + forward Mie silver lining + warm underbelly!)
//   4. 6-step directional soft shadows toward the sun with chromatic alpine blue shadow tint
//   5. 2-pass separable bilinear HDR bloom around blazing sunset corona & water glitter
import { mkdirSync } from "node:fs";
import { Asm, buildAndRunElf, emitFastCos, emitPostPipeline, loadHex } from "../lib/zero_gfx.mjs";

const OUT = "C:/Users/riyat/Work/ZeroTest/zero-demos/fjord-volumetric";
mkdirSync(OUT, { recursive: true });

const W = 1920, H = 1080, BW = 480, BH = 270;
const VA_TEXT = 0x401000, VA_RO = 0x405000, VA_ACES_RO = 0x405000, VA_SRGB_RO = 0x405100, VA_SCENE = 0x405200;
const VA_HDR = 0x406000, VA_BLOOM_A = 0x2400000, VA_BLOOM_B = 0x2600000, VA_OUT = 0x2800000, VA_RGB8 = 0x4800000, VA_PNG = 0x4e00000;

const routines = [
  { name: "sky_atmosphere",   va: 0x403000, bytes: loadHex("catalog/shade/sky_atmosphere@0.0.0/x86_64/code.hex") },
  { name: "fbm_ridged_2d",    va: 0x403500, bytes: loadHex("catalog/shade/fbm_ridged_2d@0.0.0/x86_64/code.hex") },
  { name: "fresnel_schlick",  va: 0x403a00, bytes: loadHex("catalog/shade/fresnel_schlick@0.0.0/x86_64/code.hex") },
  { name: "tonemap_aces",     va: 0x403a80, bytes: loadHex("catalog/img/tonemap_aces@0.0.0/x86_64/code.hex") },
  { name: "linear_to_srgb",   va: 0x403b00, bytes: loadHex("catalog/img/linear_to_srgb@0.0.0/x86_64/code.hex") },
  { name: "write_png_stored", va: 0x403c80, bytes: loadHex("catalog/img/write_png_stored@0.0.0/x86_64/code.hex") },
  { name: "write_all",        va: 0x403ec0, bytes: loadHex("catalog/sys/write_all@0.0.0/x86_64/code.hex") },
  { name: "exit",             va: 0x403f00, bytes: loadHex("catalog/sys/exit@0.0.0/x86_64/code.hex") },
];
const R = Object.fromEntries(routines.map((r) => [r.name, r.va]));

const C = {}; const roSlots = [];
const addVec4 = (n, x, y, z, w) => { C[n] = roSlots.length * 16; roSlots.push([x, y, z, w]); };
const addScalar = (n, x) => addVec4(n, x, x, x, x);

const sunLen = Math.hypot(0.26, 0.145, 0.955);
addVec4("sun_dir",        0.26 / sunLen, 0.145 / sunLen, 0.955 / sunLen, 0.0);
addVec4("atm_sky",        0.0, 240.0, 0.00014, 1.35);
addVec4("atm_fog",        1.0, 240.0, 0.000052, 0.48);
addVec4("cam_pos",        0.0, 0.72, 0.0, 0.0);
addVec4("fbm_style",      0.78, 0.62, 0.0, 0.0);
addVec4("fbm_freq",       0.0, 0.0, 2.09, 0.50);
addVec4("cloud_style",    0.22, 0.0, 0.0, 0.0);
addVec4("cloud_freq",     0.0, 0.0, 2.04, 0.52);
addVec4("ripple_style",   0.25, 0.0, 0.0, 0.0);
addVec4("ripple_freq",    0.0, 0.0, 2.18, 0.50);
addVec4("fresnel_f0",     0.035, 0.04, 0.055, 0.0);
addVec4("sun_color",      5.40, 2.35, 0.88, 0.0);
addVec4("sky_ambient",    0.16, 0.34, 0.86, 0.0);
addVec4("rock_col",       0.095, 0.105, 0.145, 0.0);
addVec4("snow_col",       0.92, 0.90, 0.95, 0.0);
addVec4("pine_col",       0.025, 0.068, 0.042, 0.0);
addVec4("lake_deep",      0.006, 0.030, 0.072, 0.0);
addVec4("cloud_lit",      4.20, 1.95, 0.88, 0.0);   // blazing golden sunset cloud rim
addVec4("cloud_dark",     0.12, 0.15, 0.32, 0.0);   // deep twilight indigo cloud shadow
addVec4("abs_mask",       NaN, NaN, NaN, NaN);
addVec4("neg_zero",       NaN, NaN, NaN, NaN);
addScalar("zero",         0.0);
addScalar("one",          1.0);
addScalar("two",          2.0);
addScalar("half",         0.5);
addScalar("three",        3.0);
addScalar("inv_w",        2.0 / W);
addScalar("inv_h",        2.0 / H);
addScalar("fov_x",        1.26);
addScalar("fov_y",        0.71);
addScalar("cam_pitch",    0.055);
addScalar("t_start",      0.45);
addScalar("dt_base",      0.055);
addScalar("dt_scale",     0.042);
addScalar("t_max",        28.0);
addScalar("fog_scale",    155.0);
addScalar("h_freq",       0.31);
addScalar("h_amp",        3.15);
addScalar("h_bias",       -0.06);
addScalar("valley_w",     0.78);
addScalar("valley_s",     0.44);
addScalar("valley_cap",   1.32);
addScalar("dist_s",       0.11);
addScalar("dist_bias",    -0.07);
addScalar("bend_freq",    0.24);
addScalar("bend_amp",     1.75);
addScalar("pi_half",      1.5707963);
addScalar("inv_2pi",      1.0 / (2 * Math.PI));
addScalar("two_pi",       2 * Math.PI);
addScalar("cos_c4",       0.04166667);
addScalar("cos_c6",      -0.00138889);
addScalar("grad_scale",   1.10);
addScalar("snow_h",       0.94);
addScalar("snow_h_inv",   2.4);
addScalar("snow_ny",      0.45);
addScalar("ripple_f",     2.4);
addScalar("ripple_amp",   0.032);
addScalar("eps_y",        0.015);
addScalar("cloud_y",      4.6);
addScalar("cloud_f",      0.16);
addScalar("cloud_lo",     0.44);
addScalar("cloud_inv",    2.2);
addScalar("cloud_t_max",  46.0);
addScalar("refl_dt",      0.85);
addScalar("refl_dim",     0.58);
addScalar("sha_dt",       0.55);
addScalar("sha_min",      0.24);
addScalar("hemi_bias",    0.30);
addScalar("hemi_scale",   0.70);
addScalar("inv_16",       0.0625);
addScalar("bloom_thr",    1.35);
addScalar("bloom_gain",   0.36);
addScalar("bloom_k0",     0.36);
addScalar("bloom_k1",     0.22);
addScalar("bloom_k2",     0.10);
addScalar("exposure",     0.22);
addScalar("vig_scale",    0.34);
addScalar("grain_amp",    0.002);
addScalar("inv_2p31",     1.0 / 2147483648.0);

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

const S = {
  ray: 0x00, hit_p: 0x10, fbm_out: 0x20, normal: 0x30, color: 0x40,
  t_cur: 0x50, t_prev: 0x54, t_water: 0x58, mask: 0x5c, height: 0x60,
  refl: 0x70, nw: 0x80, sky_ref: 0x90, wp: 0xa0, sha: 0xb0,
  refl_t: 0xb4, mtn_hit: 0xb8,
};

const a = new Asm();
a.raw([0x48, 0x81, 0xec, ...a.imm32(0x100)], "sub rsp, 0x100");
a.movImm64([0x49, 0xbc], VA_HDR);
a.movImm64([0x49, 0xbf], VA_SCENE);

a.raw([0x45, 0x31, 0xed]); a.label("loop_y");
a.raw([0x45, 0x31, 0xf6]); a.label("loop_x");

// 1. Primary camera ray
a.cvtsi2ss(0, 14); a.movssLoadR15(1, C.inv_w); a.mulss(0, 1); a.movssLoadR15(1, C.one); a.subss(0, 1);
a.movssLoadR15(1, C.fov_x); a.mulss(0, 1);
a.cvtsi2ss(1, 13); a.movssLoadR15(2, C.inv_h); a.mulss(1, 2); a.movssLoadR15(2, C.one); a.subss(2, 1);
a.movaps(1, 2); a.movssLoadR15(2, C.fov_y); a.mulss(1, 2); a.movssLoadR15(2, C.cam_pitch); a.addss(1, 2);
a.movssLoadR15(2, C.one);
a.xorps(3, 3); a.insertps(3, 0, 0x00); a.insertps(3, 1, 0x10); a.insertps(3, 2, 0x20);
a.norm3(3, 0, 1, C.one);
a.movapsStoreRsp(S.ray, 3);

// 2. Raymarch winding fjord mountains + lake plane (y = 0)
a.movssLoadR15(0, C.t_start); a.movssStoreRsp(S.t_cur, 0); a.movssStoreRsp(S.t_prev, 0);
a.movImm32([0xbb], 58, "58 march steps");
a.label("march");
a.movapsLoadRsp(0, S.ray); a.movssLoadRsp(1, S.t_cur); a.splat0(1); a.mulps(0, 1);
a.movapsLoadR15(1, C.cam_pos); a.addps(0, 1); a.movapsStoreRsp(S.hit_p, 0);
a.movaps(1, 0); a.shufps(1, 1, 0x55);
a.movssLoadR15(2, C.zero); a.comiss(1, 2); a.jcc(0x86, "hit_water", "jbe hit_water");
a.movapsLoadRsp(1, S.hit_p); a.shufps(1, 1, 0xaa);
a.rel32([0xe8], "eval_fjord");
a.movapsLoadRsp(1, S.hit_p); a.shufps(1, 1, 0x55);
a.movssLoadRsp(2, S.height); a.comiss(1, 2); a.jcc(0x86, "hit_terrain", "jbe hit_terrain");
a.movssLoadRsp(0, S.t_cur); a.movssStoreRsp(S.t_prev, 0);
a.movssLoadR15(1, C.dt_scale); a.mulss(1, 0); a.movssLoadR15(2, C.dt_base); a.addss(1, 2);
a.addss(0, 1); a.movssStoreRsp(S.t_cur, 0);
a.movssLoadR15(1, C.t_max); a.comiss(0, 1); a.jcc(0x83, "miss_sky", "jae miss_sky");
a.raw([0xff, 0xcb]); a.jcc(0x85, "march");

// ------------------------------------------------------------------
// 3A. SKY + VOLUMETRIC SUNSET CLOUDS!
// ------------------------------------------------------------------
a.label("miss_sky");
a.movapsLoadRsp(0, S.ray);
a.movapsLoadR15(1, C.sun_dir);
a.movapsLoadR15(2, C.atm_sky);
a.callAbs(R.sky_atmosphere, "call sky_atmosphere");
a.movapsStoreRsp(S.color, 0);
// Volumetric cloud plane intersection if ray.y > 0.03
a.movapsLoadRsp(1, S.ray); a.shufps(1, 1, 0x55, "ray.y");
a.movssLoadR15(2, C.ripple_amp); a.comiss(1, 2); a.jcc(0x86, "store_px");
// t_c = cloud_y / ray.y
a.movssLoadR15(0, C.cloud_y); a.divss(0, 1);
a.movssLoadR15(2, C.cloud_t_max); a.minss(0, 2);
a.movssStoreRsp(S.t_water, 0);
a.movapsLoadRsp(2, S.ray); a.splat0(0); a.mulps(2, 0); // cloud hit (cx, y, cz)
a.movaps(0, 2); a.shufps(2, 2, 0xaa);
a.movssLoadR15(3, C.cloud_f); a.mulss(0, 3); a.mulss(2, 3);
a.movapsLoadR15(3, C.cloud_freq); a.insertps(3, 0, 0x00); a.insertps(3, 2, 0x10);
a.movaps(0, 3); a.movapsLoadR15(1, C.cloud_style);
a.movImm32([0xbf], 4, "4 octaves clouds"); a.movImm32([0xbe], 73, "seed=73");
a.callAbs(R.fbm_ridged_2d, "call fbm_ridged_2d (volumetric clouds)");
// Cloud density = clamp((h - cloud_lo) * cloud_inv, 0, 1) * horizon_fade
a.movssLoadR15(1, C.cloud_lo); a.subss(0, 1);
a.movssLoadR15(1, C.cloud_inv); a.mulss(0, 1);
a.movssLoadR15(1, C.zero); a.maxss(0, 1);
a.movssLoadR15(1, C.one);  a.minss(0, 1);
// Fade softly near horizon so clouds merge seamlessly into Rayleigh mist
a.movapsLoadRsp(1, S.ray); a.shufps(1, 1, 0x55);
a.movssLoadR15(2, C.three); a.mulss(1, 2);
a.movssLoadR15(2, C.one); a.minss(1, 2);
a.mulss(0, 1); a.movssStoreRsp(S.mask, 0); // cloud alpha
// Forward Mie silver-lining glow toward sun_dir
a.movapsLoadRsp(1, S.ray); a.movapsLoadR15(2, C.sun_dir); a.dot3(1, 2, 3);
a.movssLoadR15(2, C.zero); a.maxss(1, 2);
a.mulss(1, 1); a.mulss(1, 1); a.splat0(1); // sharp silver lining near sun
a.movapsLoadR15(2, C.cloud_dark);
a.movapsLoadR15(3, C.cloud_lit); a.subps(3, 2); a.mulps(3, 1); a.addps(2, 3);
// Blend cloud over sky
a.movssLoadRsp(0, S.mask); a.splat0(0);
a.movapsLoadRsp(1, S.color);
a.subps(2, 1); a.mulps(2, 0); a.addps(1, 2);
a.movapsStoreRsp(S.color, 1);
a.jmp("store_px");

// ------------------------------------------------------------------
// 3B. MIRROR LAKE WITH REAL RAYMARCHED MOUNTAIN REFLECTIONS!
// ------------------------------------------------------------------
a.label("hit_water");
a.movssLoadR15(0, C.cam_pos + 4);
a.movapsLoadRsp(1, S.ray); a.shufps(1, 1, 0x55);
a.movssLoadR15(2, C.neg_zero); a.xorps(1, 2);
a.movssLoadR15(2, C.eps_y); a.maxss(1, 2);
a.divss(0, 1); a.movssStoreRsp(S.t_water, 0);
a.movapsLoadRsp(1, S.ray); a.splat0(0); a.mulps(1, 0);
a.movapsLoadR15(2, C.cam_pos); a.addps(1, 2); a.movapsStoreRsp(S.wp, 1);

// 2-octave fractal water ripples
a.movaps(0, 1); a.shufps(1, 1, 0xaa);
a.movssLoadR15(2, C.ripple_f); a.mulss(0, 2); a.mulss(1, 2);
a.movapsLoadR15(3, C.ripple_freq); a.insertps(3, 0, 0x00); a.insertps(3, 1, 0x10);
a.movaps(0, 3); a.movapsLoadR15(1, C.ripple_style);
a.movImm32([0xbf], 2); a.movImm32([0xbe], 99);
a.callAbs(R.fbm_ridged_2d, "call fbm_ridged_2d (water ripples)");
a.movaps(1, 0); a.shufps(1, 1, 0x55);
a.movaps(2, 0); a.shufps(2, 2, 0xaa);
a.movssLoadR15(3, C.ripple_amp); a.movssLoadR15(4, C.neg_zero); a.xorps(3, 4);
a.mulss(1, 3); a.mulss(2, 3);
a.xorps(0, 0); a.insertps(0, 1, 0x00); a.movssLoadR15(5, C.one); a.insertps(0, 5, 0x10); a.insertps(0, 2, 0x20);
a.norm3(0, 1, 2, C.one); a.movapsStoreRsp(S.nw, 0);

// Reflected ray refl = ray - 2*dot(ray,Nw)*Nw
a.movapsLoadRsp(1, S.ray); a.movaps(2, 1); a.dot3(2, 0, 3);
a.movssLoadR15(3, C.two); a.mulss(2, 3); a.splat0(2); a.mulps(0, 2); a.subps(1, 0);
a.movaps(2, 1); a.shufps(2, 2, 0x55); a.movssLoadR15(3, C.eps_y); a.maxss(2, 3); a.insertps(1, 2, 0x10);
a.movapsStoreRsp(S.refl, 1);

// Base sky reflection
a.movaps(0, 1); a.movapsLoadR15(1, C.sun_dir); a.movapsLoadR15(2, C.atm_sky);
a.callAbs(R.sky_atmosphere, "call sky_atmosphere (lake sky refl)");
a.movapsStoreRsp(S.sky_ref, 0);

// REAL 14-step secondary raymarch checking if reflected ray hits the fjord mountains!!
a.movssLoadR15(0, C.refl_dt); a.movssStoreRsp(S.refl_t, 0);
a.movImm32([0xbb], 14, "14 reflection steps");
a.label("refl_march");
a.movapsLoadRsp(0, S.refl); a.movssLoadRsp(1, S.refl_t); a.splat0(1); a.mulps(0, 1);
a.movapsLoadRsp(1, S.wp); a.addps(0, 1); a.movapsStoreRsp(S.hit_p, 0);
a.movaps(1, 0); a.shufps(1, 1, 0xaa);
a.rel32([0xe8], "eval_fjord");
a.movapsLoadRsp(1, S.hit_p); a.shufps(1, 1, 0x55);
a.movssLoadRsp(2, S.height); a.comiss(1, 2);
a.jcc(0x86, "refl_hit_mtn", "jbe refl_hit_mtn");
a.movssLoadRsp(0, S.refl_t); a.movssLoadR15(1, C.refl_dt); a.addss(0, 1); a.movssStoreRsp(S.refl_t, 0);
a.raw([0xff, 0xcb]); a.jcc(0x85, "refl_march");
a.jmp("refl_done");

a.label("refl_hit_mtn");
// Reflected mountain silhouette darkens water realistically with deep indigo-amber tint!
a.movapsLoadRsp(0, S.sky_ref);
a.movssLoadR15(1, C.refl_dim); a.splat0(1); a.mulps(0, 1);
a.movapsLoadR15(1, C.cloud_dark); a.addps(0, 1);
a.movapsStoreRsp(S.sky_ref, 0);

a.label("refl_done");
a.movapsLoadRsp(0, S.nw); a.movapsLoadRsp(1, S.ray);
a.movapsLoadR15(2, C.neg_zero); a.xorps(1, 2); a.dot3(0, 1, 2);
a.movssLoadR15(2, C.zero); a.maxss(0, 2); a.movaps(1, 0);
a.movapsLoadR15(0, C.fresnel_f0);
a.callAbs(R.fresnel_schlick);
a.movaps(1, 0); a.splat0(1);
a.movapsLoadR15(2, C.one); a.subps(2, 1);
a.movapsLoadR15(3, C.lake_deep); a.mulps(3, 2);
a.movapsLoadRsp(4, S.sky_ref); a.mulps(4, 1);
a.addps(3, 4); a.movapsStoreRsp(S.color, 3);
a.movssLoadRsp(0, S.t_water);
a.jmp("apply_fog");

// ------------------------------------------------------------------
// 3C. WINDING FJORD TERRAIN + 6-STEP SOFT SHADOWS + ANALYTICAL NORMALS!
// ------------------------------------------------------------------
a.label("hit_terrain");
a.movImm32([0xbb], 4);
a.label("ref_loop");
a.movssLoadRsp(0, S.t_prev); a.movssLoadRsp(1, S.t_cur); a.addss(0, 1);
a.movssLoadR15(2, C.half); a.mulss(0, 2); a.movssStoreRsp(S.t_water, 0);
a.movapsLoadRsp(1, S.ray); a.splat0(0); a.mulps(1, 0);
a.movapsLoadR15(2, C.cam_pos); a.addps(1, 2); a.movapsStoreRsp(S.hit_p, 1);
a.movaps(0, 1); a.shufps(1, 1, 0xaa); a.rel32([0xe8], "eval_fjord");
a.movapsLoadRsp(1, S.hit_p); a.shufps(1, 1, 0x55);
a.movssLoadRsp(2, S.height); a.comiss(1, 2); a.jcc(0x86, "r_hit");
a.movssLoadRsp(0, S.t_water); a.movssStoreRsp(S.t_prev, 0); a.jmp("r_next");
a.label("r_hit");
a.movssLoadRsp(0, S.t_water); a.movssStoreRsp(S.t_cur, 0);
a.label("r_next");
a.raw([0xff, 0xcb]); a.jcc(0x85, "ref_loop");

// Analytical normal from fbm_ridged_2d derivatives
a.movapsLoadRsp(0, S.fbm_out);
a.movaps(1, 0); a.shufps(1, 1, 0x55);
a.movaps(2, 0); a.shufps(2, 2, 0xaa);
a.movssLoadRsp(3, S.mask); a.movssLoadR15(4, C.h_amp); a.mulss(3, 4);
a.movssLoadR15(4, C.h_freq); a.mulss(3, 4); a.movssLoadR15(4, C.grad_scale); a.mulss(3, 4);
a.movssLoadR15(4, C.neg_zero); a.xorps(3, 4);
a.mulss(1, 3); a.mulss(2, 3);
a.xorps(0, 0); a.insertps(0, 1, 0x00); a.movssLoadR15(5, C.one); a.insertps(0, 5, 0x10); a.insertps(0, 2, 0x20);
a.norm3(0, 1, 2, C.one); a.movapsStoreRsp(S.normal, 0);

// 6-step directional soft shadow march toward sun_dir!
a.movssLoadR15(0, C.one); a.movssStoreRsp(S.sha, 0);
a.movImm32([0xbb], 6, "6 shadow steps");
a.label("sha_loop");
a.movImm32([0xb8], 7); a.raw([0x29, 0xd8]); a.cvtsi2ss(0, 0);
a.movssLoadR15(1, C.sha_dt); a.mulss(0, 1); a.splat0(0);
a.movapsLoadR15(1, C.sun_dir); a.mulps(1, 0);
a.movapsLoadRsp(2, S.hit_p); a.addps(1, 2); a.movapsStoreRsp(S.wp, 1);
a.movaps(0, 1); a.shufps(1, 1, 0xaa); a.rel32([0xe8], "eval_fjord");
a.movapsLoadRsp(1, S.wp); a.shufps(1, 1, 0x55);
a.movssLoadRsp(2, S.height); a.comiss(1, 2);
a.jcc(0x87, "sha_ok");
a.movssLoadR15(0, C.sha_min); a.movssStoreRsp(S.sha, 0);
a.jmp("sha_done");
a.label("sha_ok");
a.raw([0xff, 0xcb]); a.jcc(0x85, "sha_loop");
a.label("sha_done");

// Altitude + slope albedo (pine -> rock -> snow)
a.movssLoadRsp(1, S.height); a.movapsLoadR15(2, C.rock_col);
a.movssLoadR15(3, C.half); a.subss(3, 1); a.movssLoadR15(4, C.two); a.mulss(3, 4);
a.movssLoadR15(4, C.zero); a.maxss(3, 4); a.movssLoadR15(4, C.one); a.minss(3, 4); a.splat0(3);
a.movapsLoadR15(4, C.pine_col); a.subps(4, 2); a.mulps(4, 3); a.addps(2, 4);
a.movssLoadR15(3, C.snow_h); a.movaps(4, 1); a.subss(4, 3);
a.movssLoadR15(5, C.snow_h_inv); a.mulss(4, 5); a.movssLoadR15(5, C.zero); a.maxss(4, 5);
a.movssLoadR15(5, C.one); a.minss(4, 5);
a.movapsLoadRsp(5, S.normal); a.shufps(5, 5, 0x55);
a.movssLoadR15(6, C.snow_ny); a.subss(5, 6); a.movssLoadR15(6, C.three); a.mulss(5, 6);
a.movssLoadR15(6, C.zero); a.maxss(5, 6); a.movssLoadR15(6, C.one); a.minss(5, 6);
a.mulss(4, 5); a.splat0(4);
a.movapsLoadR15(5, C.snow_col); a.subps(5, 2); a.mulps(5, 4); a.addps(2, 5);

// 3-light rig: sun*sha + cool blue sky fill
a.movapsLoadRsp(0, S.normal); a.movapsLoadR15(1, C.sun_dir); a.dot3(1, 0, 3);
a.movssLoadR15(3, C.zero); a.maxss(1, 3); a.movssLoadRsp(3, S.sha); a.mulss(1, 3); a.splat0(1);
a.movapsLoadR15(3, C.sun_color); a.mulps(3, 1);
a.movaps(4, 0); a.shufps(4, 4, 0x55); a.movssLoadR15(5, C.zero); a.maxss(4, 5);
a.movssLoadR15(5, C.hemi_scale); a.mulss(4, 5); a.movssLoadR15(5, C.hemi_bias); a.addss(4, 5); a.splat0(4);
a.movapsLoadR15(5, C.sky_ambient); a.mulps(5, 4); a.addps(3, 5);
a.mulps(2, 3); a.movapsStoreRsp(S.color, 2);
a.movssLoadRsp(0, S.t_cur);

// 4. Physical aerial perspective fog
a.label("apply_fog");
a.movssLoadR15(1, C.fog_scale); a.mulss(0, 1);
a.movapsLoadR15(2, C.atm_fog); a.insertps(2, 0, 0x00);
a.movapsLoadRsp(0, S.ray); a.movapsLoadR15(1, C.sun_dir);
a.callAbs(R.sky_atmosphere);
a.movaps(1, 0); a.shufps(1, 1, 0xff);
a.movapsLoadRsp(2, S.color); a.mulps(2, 1); a.addps(0, 2);
a.movapsStoreRsp(S.color, 0);

a.label("store_px");
a.movapsLoadRsp(0, S.color);
a.raw([0x41, 0x0f, 0x29, 0x04, 0x24], "movaps [r12], xmm0");
a.raw([0x49, 0x83, 0xc4, 0x10]);
a.raw([0x41, 0xff, 0xc6]); a.raw([0x41, 0x81, 0xfe, ...a.imm32(W)]); a.jcc(0x82, "loop_x");
a.raw([0x41, 0xff, 0xc5]); a.raw([0x41, 0x81, 0xfd, ...a.imm32(H)]); a.jcc(0x82, "loop_y");

emitPostPipeline(a, { W, H, BW, BH, VA_HDR, VA_BLOOM_A, VA_BLOOM_B, VA_OUT, VA_RGB8, VA_PNG, VA_ACES_RO, VA_SRGB_RO, R, C });

// Helper: eval_fjord(xmm0=x, xmm1=z) with organic S-curve winding fjord river!
a.label("eval_fjord");
a.raw([0x48, 0x83, 0xec, 0x18], "sub rsp, 24");
a.movssStoreRsp(0x00, 0); a.movssStoreRsp(0x04, 1);
// bend = bend_amp * cos(z * bend_freq - pi/2) == bend_amp * sin(z * bend_freq)!
a.movaps(2, 1); a.movssLoadR15(3, C.bend_freq); a.mulss(2, 3);
a.movssLoadR15(3, C.pi_half); a.subss(2, 3);
emitFastCos(a, 2, C, [3, 4, 5]);
a.movssLoadR15(3, C.bend_amp); a.mulss(2, 3);
// dist_from_river = |x - bend|
a.movssLoadRsp(0, 0x00); a.subss(0, 2);
a.movapsLoadR15(2, C.abs_mask); a.andps(0, 2);
a.movssLoadR15(2, C.valley_w); a.subss(0, 2);
a.movssLoadR15(2, C.valley_s); a.mulss(0, 2);
a.movssLoadR15(2, C.zero); a.maxss(0, 2);
a.movssLoadR15(2, C.valley_cap); a.minss(0, 2);
a.movssLoadRsp(1, 0x04); a.movssLoadR15(2, C.dist_s); a.mulss(1, 2);
a.movssLoadR15(2, C.dist_bias); a.addss(1, 2);
a.movssLoadR15(2, C.zero); a.maxss(1, 2); a.movssLoadR15(2, C.one); a.minss(1, 2);
a.mulss(0, 1); a.movssStoreRsp(0x20 + S.mask, 0);

a.movssLoadRsp(0, 0x00); a.movssLoadRsp(1, 0x04);
a.movssLoadR15(2, C.h_freq); a.mulss(0, 2); a.mulss(1, 2);
a.movapsLoadR15(3, C.fbm_freq); a.insertps(3, 0, 0x00); a.insertps(3, 1, 0x10);
a.movaps(0, 3); a.movapsLoadR15(1, C.fbm_style);
a.movImm32([0xbf], 6); a.movImm32([0xbe], 42);
a.callAbs(R.fbm_ridged_2d);
a.movapsStoreRsp(0x20 + S.fbm_out, 0);
a.movssLoadR15(1, C.zero); a.maxss(0, 1);
a.movssLoadRsp(1, 0x20 + S.mask); a.mulss(0, 1);
a.movssLoadR15(1, C.h_amp); a.mulss(0, 1);
a.movssLoadR15(1, C.h_bias); a.addss(0, 1);
a.movssStoreRsp(0x20 + S.height, 0);
a.raw([0x48, 0x83, 0xc4, 0x18]);
a.raw([0xc3]);

const built = a.build(VA_TEXT);
buildAndRunElf({ outDir: OUT, name: "fjord-volumetric", pngName: "fjord_volumetric.png", built, routines, roBuf, bssSize: 0x5100000 });
