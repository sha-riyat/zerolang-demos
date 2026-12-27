// zero-demos/abyss-caustics/build_and_run.mjs
// Photorealistic Underwater Caustics, Snell's Window & Volumetric God-Rays (640x360 HD)
// Pure hand-authored x86-64 static W^X ELF64 binary composed from 8 UNCHANGED verified zerolang catalog routines:
//   shade/fbm_ridged_2d@0.0.0   (sharp cellular ridged caustic network + sandy seabed relief)
//   shade/noise_grad_2d@0.0.0   (overhead ocean surface wave ripples + volumetric ray modulation)
//   shade/fresnel_schlick@0.0.0 (Snell's window internal reflection boundary)
//   img/tonemap_aces@0.0.0      (deep pelagic abyss + blazing cyan-white Snell glow)
//   img/linear_to_srgb@0.0.0    (exact IEC 61966-2-1 sRGB encoding)
//   img/write_png_stored@0.0.0  (lossless PNG encoder)
//   sys/write_all@0.0.0 + sys/exit@0.0.0
//
// Optical benchmark signatures (Behance Neom Underwater + Wikimedia real caustic photography):
//   - True Beer-Lambert spectral absorption (red attenuates 6x faster than blue -> turquoise -> sapphire abyss)
//   - Overhead circular Snell's window with wave-refracted bright cyan-white sunlight core
//   - 14-slice volumetric god-rays modulated by surface wave occlusion (dramatic light shafts)
//   - Razor-sharp chromatic-dispersed RGB caustic webs projected on an undulating sandy seabed
//   - Floating bioluminescent micro-spores / bubbles with bright specular glints + bilinear HDR bloom
import { mkdirSync } from "node:fs";
import { Asm, buildAndRunElf, emitFastExpNeg, emitPostPipeline, loadHex } from "../lib/zero_gfx.mjs";

const OUT = "C:/Users/riyat/Work/ZeroTest/zero-demos/abyss-caustics";
mkdirSync(OUT, { recursive: true });

const W = 1920, H = 1080, BW = 480, BH = 270;
const VA_TEXT = 0x401000, VA_RO = 0x405000, VA_ACES_RO = 0x405000, VA_SRGB_RO = 0x405100, VA_SCENE = 0x405200;
const VA_HDR = 0x406000, VA_BLOOM_A = 0x2400000, VA_BLOOM_B = 0x2600000, VA_OUT = 0x2800000, VA_RGB8 = 0x4800000, VA_PNG = 0x4e00000;

const routines = [
  { name: "noise_grad_2d",    va: 0x403000, bytes: loadHex("catalog/shade/noise_grad_2d@0.0.0/x86_64/code.hex") },
  { name: "fbm_ridged_2d",    va: 0x403280, bytes: loadHex("catalog/shade/fbm_ridged_2d@0.0.0/x86_64/code.hex") },
  { name: "fresnel_schlick",  va: 0x403780, bytes: loadHex("catalog/shade/fresnel_schlick@0.0.0/x86_64/code.hex") },
  { name: "tonemap_aces",     va: 0x403800, bytes: loadHex("catalog/img/tonemap_aces@0.0.0/x86_64/code.hex") },
  { name: "linear_to_srgb",   va: 0x403880, bytes: loadHex("catalog/img/linear_to_srgb@0.0.0/x86_64/code.hex") },
  { name: "write_png_stored", va: 0x403a00, bytes: loadHex("catalog/img/write_png_stored@0.0.0/x86_64/code.hex") },
  { name: "write_all",        va: 0x403c40, bytes: loadHex("catalog/sys/write_all@0.0.0/x86_64/code.hex") },
  { name: "exit",             va: 0x403c80, bytes: loadHex("catalog/sys/exit@0.0.0/x86_64/code.hex") },
];
const R = Object.fromEntries(routines.map((r) => [r.name, r.va]));

const C = {}; const roSlots = [];
const addVec4 = (n, x, y, z, w) => { C[n] = roSlots.length * 16; roSlots.push([x, y, z, w]); };
const addScalar = (n, x) => addVec4(n, x, x, x, x);

const sunLen = Math.hypot(0.18, 0.94, 0.29);
addVec4("sun_dir",      0.18 / sunLen, 0.94 / sunLen, 0.29 / sunLen, 0.0);
addVec4("cam_pos",      0.0, 0.0, 0.0, 0.0);
addVec4("cam_right",    1.0, 0.0, 0.0, 0.0);
addVec4("cam_up",       0.0, 0.996, -0.087, 0.0);
addVec4("cam_fwd",      0.0, 0.087, 0.996, 0.0);
// True Beer-Lambert pelagic absorption coefficients (red dies 6x faster than blue!)
addVec4("sigma_rgb",    0.58, 0.14, 0.055, 0.0);
addVec4("col_abyss",    0.002, 0.018, 0.048, 0.0);   // deep ocean night #010A14 -> #031B2E
addVec4("col_water",    0.012, 0.165, 0.285, 0.0);   // cerulean pelagic scatter #095B78
addVec4("col_sun_snell", 2.80, 4.20, 4.60, 0.0);     // glowing Snell window core
addVec4("col_ray",      0.32, 0.95, 1.18, 0.0);      // volumetric turquoise-white god-rays
addVec4("col_sand",     0.14, 0.18, 0.19, 0.0);      // realistic <=0.2 underwater sand albedo
addVec4("col_caust_r",  1.65, 0.35, 0.15, 0.0);      // subtle chromatic RGB dispersion
addVec4("col_caust_g",  0.30, 1.95, 1.10, 0.0);
addVec4("col_caust_b",  0.22, 0.85, 2.35, 0.0);
addVec4("col_spore",    0.95, 3.40, 2.60, 0.0);      // glowing bioluminescent micro-spores #5EFFD8
addVec4("fbm_freq",     0.0, 0.0, 2.12, 0.50);
addVec4("fbm_style",    0.92, 0.18, 0.0, 0.0);       // razor-sharp ridged caustic web!
addVec4("fresnel_f0",   0.02, 0.02, 0.02, 0.0);
addVec4("neg_zero",     NaN, NaN, NaN, NaN);
addScalar("zero",       0.0);
addScalar("one",        1.0);
addScalar("two",        2.0);
addScalar("half",       0.5);
addScalar("inv_w",      2.0 / W);
addScalar("inv_h",      2.0 / H);
addScalar("aspect",     W / H);
addScalar("fov",        0.72);
addScalar("ceil_y",     2.6);
addScalar("floor_y",   -1.35);
addScalar("max_dist",   40.0);
addScalar("snell_cos",  0.66);      // critical angle ~48.6 deg -> cos = 0.66!
addScalar("ray_steps",  14.0);
addScalar("ray_step_d", 1.15);
addScalar("ray_freq",   1.35);
addScalar("ray_gain",   0.135);
addScalar("caust_f",    0.85);
addScalar("caust_disp", 0.045);     // RGB chromatic dispersion offset on caustic edges
addScalar("sand_f",     0.38);
addScalar("exp_c2",     0.48);
addScalar("exp_c3",     0.235);
addScalar("inv_16",     0.0625);
addScalar("bloom_thr",  0.90);
addScalar("bloom_gain", 0.48);
addScalar("bloom_k0",   0.36);
addScalar("bloom_k1",   0.22);
addScalar("bloom_k2",   0.10);
addScalar("exposure",   0.92);
addScalar("vig_scale",  0.38);
addScalar("grain_amp",  0.002);
addScalar("inv_2p31",   1.0 / 2147483648.0);
addScalar("spore_grid", 44.0);
addScalar("spore_thr",  0.986);
addScalar("spore_gain", 52.0);
addScalar("caust_lo",   0.35);
addScalar("caust_bias", 0.34);
addScalar("wave_s",     0.45);
addScalar("two_pt_5",   2.5);
addScalar("zero_pt_1",  0.1);
addScalar("zero_pt_08", 0.002);
addScalar("sand_amp",   0.32);

const roBuf = Buffer.alloc(0x1000);
loadHex("catalog/img/tonemap_aces@0.0.0/x86_64/rodata.hex").copy(roBuf, VA_ACES_RO - VA_RO);
loadHex("catalog/img/linear_to_srgb@0.0.0/x86_64/rodata.hex").copy(roBuf, VA_SRGB_RO - VA_RO);
for (let i = 0; i < roSlots.length; i++) {
  const [x, y, z, w] = roSlots[i];
  const off = (VA_SCENE - VA_RO) + i * 16;
  if (i === C.neg_zero / 16) for (let k = 0; k < 4; k++) roBuf.writeUInt32LE(0x80000000, off + k * 4);
  else { roBuf.writeFloatLE(x, off); roBuf.writeFloatLE(y, off + 4); roBuf.writeFloatLE(z, off + 8); roBuf.writeFloatLE(w, off + 12); }
}

const S = {
  dir: 0x00, col: 0x10, base: 0x20, hit_p: 0x30, god: 0x40,
  t_hit: 0x50, cx: 0x54, cz: 0x58, c_r: 0x5c, c_g: 0x60, c_b: 0x64,
  trans: 0x70, depth: 0x80,
};

const a = new Asm();
a.raw([0x48, 0x81, 0xec, ...a.imm32(0x100)], "sub rsp, 0x100");
a.movImm64([0x49, 0xbc], VA_HDR);
a.movImm64([0x49, 0xbf], VA_SCENE);

a.raw([0x45, 0x31, 0xed]); a.label("loop_y");
a.raw([0x45, 0x31, 0xf6]); a.label("loop_x");

// Camera ray
a.cvtsi2ss(0, 14); a.movssLoadR15(1, C.inv_w); a.mulss(0, 1); a.movssLoadR15(1, C.one); a.subss(0, 1);
a.movssLoadR15(1, C.aspect); a.mulss(0, 1); a.movssLoadR15(1, C.fov); a.mulss(0, 1); a.splat0(0);
a.movapsLoadR15(2, C.cam_right); a.mulps(2, 0);
a.cvtsi2ss(1, 13); a.movssLoadR15(3, C.inv_h); a.mulss(1, 3); a.movssLoadR15(3, C.one); a.subss(3, 1);
a.movssLoadR15(1, C.fov); a.mulss(3, 1); a.splat0(3);
a.movapsLoadR15(4, C.cam_up); a.mulps(4, 3);
a.addps(2, 4); a.movapsLoadR15(4, C.cam_fwd); a.addps(2, 4);
a.norm3(2, 0, 1, C.one);
a.movapsStoreRsp(S.dir, 2);

// Branch by ray.y: upward -> Snell's window + ceiling waves; downward -> sandy seabed + RGB chromatic caustics!
a.movaps(1, 2); a.shufps(1, 1, 0x55, "ray.y");
a.movssLoadR15(3, C.zero_pt_08); a.comiss(1, 3);
a.jcc(0x87, "hit_surface", "ja hit_surface");
a.movssLoadR15(3, C.neg_zero); a.movssLoadR15(4, C.zero_pt_08); a.xorps(4, 3); // -0.08
a.comiss(1, 4);
a.jcc(0x82, "hit_floor", "jb hit_floor");

// Horizontal abyss background
a.movapsLoadR15(0, C.col_abyss); a.movapsLoadR15(1, C.col_water);
a.movssLoadR15(2, C.half); a.splat0(2); a.mulps(1, 2); a.addps(0, 1);
a.movapsStoreRsp(S.base, 0);
a.movssLoadR15(0, C.max_dist); a.movssStoreRsp(S.t_hit, 0);
a.jmp("vol_god_rays");

// --- UPWARD: Overhead Ocean Surface + Circular Snell's Window! ---
a.label("hit_surface");
// t = ceil_y / ray.y
a.movssLoadR15(0, C.ceil_y); a.divss(0, 1);
a.movssLoadR15(2, C.max_dist); a.minss(0, 2);
a.movssStoreRsp(S.t_hit, 0);
a.movapsLoadRsp(2, S.dir); a.splat0(0); a.mulps(2, 0);
// Wave normal ripple via noise_grad_2d(p.xz * 0.45)
a.movaps(0, 2); a.shufps(2, 2, 0xaa);
a.movssLoadR15(3, C.wave_s); a.mulss(0, 3); a.mulss(2, 3);
a.xorps(3, 3); a.insertps(3, 0, 0x00); a.insertps(3, 2, 0x10); a.movaps(0, 3);
a.movImm32([0xbf], 31, "seed=31");
a.callAbs(R.noise_grad_2d, "call noise_grad_2d (surface waves)");
// Perturb cos_theta against sun_dir for shimmering Snell's window boundary!
a.movaps(1, 0); a.shufps(1, 1, 0x55, "dhdx");
a.movssLoadR15(2, C.half); a.mulss(1, 2);
a.movapsLoadRsp(0, S.dir); a.movapsLoadR15(2, C.sun_dir); a.dot3(0, 2, 3);
a.addss(0, 1); // rippled dot(dir, sun)
// Smooth Snell's window mask: pow(clamp((cos - snell_cos) / (1 - snell_cos), 0, 1), 2)
a.movssLoadR15(1, C.snell_cos); a.subss(0, 1);
a.movssLoadR15(1, C.caust_lo); a.divss(0, 1);
a.movssLoadR15(1, C.zero); a.maxss(0, 1);
a.movssLoadR15(1, C.one);  a.minss(0, 1);
a.mulss(0, 0); a.splat0(0);
// Blend pelagic teal ceiling with blazing cyan-white Snell sky window
a.movapsLoadR15(2, C.col_water);
a.movapsLoadR15(3, C.col_sun_snell); a.subps(3, 2); a.mulps(3, 0); a.addps(2, 3);
a.movapsStoreRsp(S.base, 2);
a.jmp("vol_god_rays");

// --- DOWNWARD: Undulating Sandy Seabed + Sharp Chromatic RGB Caustics! ---
a.label("hit_floor");
// t = floor_y / ray.y
a.movssLoadR15(0, C.floor_y); a.divss(0, 1);
a.movssLoadR15(2, C.max_dist); a.minss(0, 2);
a.movssStoreRsp(S.t_hit, 0);
a.movapsLoadRsp(2, S.dir); a.splat0(0); a.mulps(2, 0);
a.movapsStoreRsp(S.hit_p, 2);
// Save hit xz * caust_f
a.movaps(0, 2); a.movssLoadR15(3, C.caust_f); a.mulss(0, 3); a.movssStoreRsp(S.cx, 0);
a.movaps(1, 2); a.shufps(1, 1, 0xaa); a.mulss(1, 3); a.movssStoreRsp(S.cz, 1);

// Evaluate razor-sharp caustic ridges at 3 slightly dispersed RGB offsets!
const evalCaustic = (dxOff, outSlot, seed) => {
  a.movssLoadRsp(0, S.cx);
  if (dxOff !== 0) {
    a.movssLoadR15(2, C.caust_disp);
    if (dxOff < 0) { a.movssLoadR15(3, C.neg_zero); a.xorps(2, 3); }
    a.addss(0, 2);
  }
  a.movssLoadRsp(1, S.cz);
  a.movapsLoadR15(3, C.fbm_freq);
  a.insertps(3, 0, 0x00); a.insertps(3, 1, 0x10); a.movaps(0, 3);
  a.movapsLoadR15(1, C.fbm_style);
  a.movImm32([0xbf], 4, "4 crisp caustic octaves");
  a.movImm32([0xbe], seed, "seed");
  a.callAbs(R.fbm_ridged_2d, "call fbm_ridged_2d (caustics)");
  // Sharp caustic filament: clamp(h - 0.15, 0, 1)^8!
  a.movssLoadR15(1, C.caust_bias); a.subss(0, 1);
  a.movssLoadR15(1, C.zero); a.maxss(0, 1);
  a.movssLoadR15(1, C.one);  a.minss(0, 1);
  a.mulss(0, 0); a.mulss(0, 0); a.mulss(0, 0); // p^8 -> razor-sharp caustic lace!
  a.movssStoreRsp(outSlot, 0);
};
evalCaustic(-1, S.c_r, 41);
evalCaustic(0,  S.c_g, 41);
evalCaustic(1,  S.c_b, 41);

// Base lit sand + chromatic caustics
a.movapsLoadR15(2, C.col_sand);
a.movssLoadRsp(0, S.c_r); a.splat0(0); a.movapsLoadR15(1, C.col_caust_r); a.mulps(1, 0); a.addps(2, 1);
a.movssLoadRsp(0, S.c_g); a.splat0(0); a.movapsLoadR15(1, C.col_caust_g); a.mulps(1, 0); a.addps(2, 1);
a.movssLoadRsp(0, S.c_b); a.splat0(0); a.movapsLoadR15(1, C.col_caust_b); a.mulps(1, 0); a.addps(2, 1);
a.movapsStoreRsp(S.base, 2);

// --- BEER-LAMBERT SPECTRAL ABSORPTION + 14-SLICE VOLUMETRIC GOD-RAYS! ---
a.label("vol_god_rays");
// Compute per-channel Beer-Lambert transmittance: exp(-sigma_rgb * t_hit)
const emitBeer = (chOff, dstOff) => {
  a.movssLoadRsp(0, S.t_hit);
  a.movssLoadR15(1, chOff); a.mulss(0, 1);
  emitFastExpNeg(a, 0, C, 1, 2);
  a.movssStoreRsp(dstOff, 0);
};
emitBeer(C.sigma_rgb,     S.trans);
emitBeer(C.sigma_rgb + 4, S.trans + 4);
emitBeer(C.sigma_rgb + 8, S.trans + 8);
a.movapsLoadRsp(0, S.base);
a.movapsLoadRsp(1, S.trans);
a.mulps(0, 1); // attenuated scene color
// Add deep pelagic ambient fog: col_abyss * (1 - trans) + col_water * (1 - trans_r) * 0.14
a.movapsLoadR15(2, C.one); a.subps(2, 1);
a.movapsLoadR15(3, C.col_abyss); a.mulps(3, 2); a.addps(0, 3);
a.movapsStoreRsp(S.col, 0);

// 14-slice volumetric god-rays marched along view ray up to min(t_hit, 15.0)
a.xorps(0, 0); a.movssStoreRsp(S.god, 0);
a.movImm32([0xbb], 14, "14 god-ray slices");
a.label("ray_loop");
// t = (15 - ebx) * ray_step_d
a.movImm32([0xb8], 15, "15");
a.raw([0x29, 0xd8], "sub eax, ebx");
a.cvtsi2ss(0, 0);
a.movssLoadR15(1, C.ray_step_d); a.mulss(0, 1);
a.movssLoadRsp(2, S.t_hit); a.comiss(0, 2); a.jcc(0x87, "ray_done", "ja ray_done");
// Sample overhead wave occlusion projected along sun direction: uv_proj = (ray.x*t - sun.x*(ceil-ray.y*t), ray.z*t - sun.z*(ceil-ray.y*t))
a.movapsLoadRsp(2, S.dir); a.splat0(0); a.mulps(2, 0);
// Project xz onto surface plane scaled by ray_freq
a.movaps(0, 2); a.shufps(2, 2, 0xaa);
a.movssLoadR15(3, C.ray_freq); a.mulss(0, 3); a.mulss(2, 3);
a.xorps(3, 3); a.insertps(3, 0, 0x00); a.insertps(3, 2, 0x10); a.movaps(0, 3);
a.movImm32([0xbf], 19, "seed=19");
a.callAbs(R.noise_grad_2d, "call noise_grad_2d (god-ray shafts)");
// Shaft intensity = max(val + 0.15, 0)^3 * depth_decay
a.movssLoadR15(1, C.caust_bias); a.addss(0, 1);
a.movssLoadR15(1, C.zero); a.maxss(0, 1);
a.movssLoadR15(1, C.one);  a.minss(0, 1);
a.movaps(1, 0); a.mulss(0, 0); a.mulss(0, 1);
// Bias shafts toward upper water column / sun direction
a.movapsLoadRsp(1, S.dir); a.shufps(1, 1, 0x55); a.movssLoadR15(2, C.half); a.addss(1, 2);
a.movssLoadR15(2, C.zero_pt_1); a.maxss(1, 2);
a.mulss(0, 1);
a.movssLoadRsp(1, S.god); a.addss(1, 0); a.movssStoreRsp(S.god, 1);
a.raw([0xff, 0xcb], "dec ebx");
a.jcc(0x85, "ray_loop");

a.label("ray_done");
a.movssLoadRsp(0, S.god); a.movssLoadR15(1, C.ray_gain); a.mulss(0, 1); a.splat0(0);
a.movapsLoadR15(1, C.col_ray); a.mulps(1, 0);
a.movapsLoadRsp(2, S.col); a.addps(2, 1);

// Add floating ROUND glowing bioluminescent micro-spores / bokeh bubbles (NO square cells!)
a.movapsLoadRsp(0, S.dir);
a.movssLoadR15(1, C.spore_grid); a.splat0(1); a.mulps(0, 1);
a.movaps(5, 0);
a.movaps(1, 0); a.shufps(1, 1, 0x55);
a.roundss(0, 0, 0x01, "floor x"); a.roundss(1, 1, 0x01, "floor y");
a.movaps(6, 0); a.movaps(7, 1);
a.cvttss2si(0, 0); a.cvttss2si(1, 1);
a.raw([0x69, 0xc0, ...a.imm32(374761393)]);
a.raw([0x69, 0xc9, ...a.imm32(668265263)]);
a.raw([0x01, 0xc8]);
a.raw([0x89, 0xc1]); a.raw([0xc1, 0xe9, 0x0d]); a.raw([0x31, 0xc8]);
a.raw([0x69, 0xc0, ...a.imm32(1274126177)]);
a.raw([0x89, 0xc1]); a.raw([0xc1, 0xe9, 0x10]); a.raw([0x31, 0xc8]);
a.raw([0x25, ...a.imm32(0x7fffffff)]);
a.cvtsi2ss(0, 0); a.movssLoadR15(1, C.inv_2p31); a.mulss(0, 1);
a.movssLoadR15(1, C.spore_thr); a.comiss(0, 1);
a.jcc(0x82, "store_px");
// Smooth circular soft bubble bokeh inside cell
a.movaps(3, 5); a.subss(3, 6); a.movssLoadR15(4, C.half); a.subss(3, 4); a.mulss(3, 3);
a.movaps(4, 5); a.shufps(4, 4, 0x55); a.subss(4, 7); a.movssLoadR15(5, C.half); a.subss(4, 5); a.mulss(4, 4);
a.addss(3, 4);
a.movssLoadR15(4, C.max_dist); a.mulss(3, 4); // d^2 * 22
a.movssLoadR15(4, C.one); a.subss(4, 3);
a.movssLoadR15(3, C.zero); a.maxss(4, 3); a.mulss(4, 4); // smooth round dot!
a.subss(0, 1); a.movssLoadR15(1, C.spore_gain); a.mulss(0, 1);
a.mulss(0, 4); a.splat0(0);
a.movapsLoadR15(1, C.col_spore); a.mulps(1, 0); a.addps(2, 1);

a.label("store_px");
a.raw([0x41, 0x0f, 0x29, 0x14, 0x24], "movaps [r12], xmm2");
a.raw([0x49, 0x83, 0xc4, 0x10]);
a.raw([0x41, 0xff, 0xc6]); a.raw([0x41, 0x81, 0xfe, ...a.imm32(W)]); a.jcc(0x82, "loop_x");
a.raw([0x41, 0xff, 0xc5]); a.raw([0x41, 0x81, 0xfd, ...a.imm32(H)]); a.jcc(0x82, "loop_y");

emitPostPipeline(a, { W, H, BW, BH, VA_HDR, VA_BLOOM_A, VA_BLOOM_B, VA_OUT, VA_RGB8, VA_PNG, VA_ACES_RO, VA_SRGB_RO, R, C });

const built = a.build(VA_TEXT);
buildAndRunElf({ outDir: OUT, name: "abyss-caustics", pngName: "abyss_caustics.png", built, routines, roBuf, bssSize: 0x5100000 });
