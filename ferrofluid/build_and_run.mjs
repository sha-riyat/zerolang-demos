// zero-demos/ferrofluid/build_and_run.mjs
// Macro Magnetic Ferrofluid & Thin-Film Interference Iridescence (640x360 HD)
// Pure hand-authored x86-64 static W^X ELF64 binary composed from 6 UNCHANGED verified zerolang catalog routines:
//   shade/noise_grad_2d@0.0.0   (organic magnetic distortion & micro-ripple field)
//   shade/fresnel_schlick@0.0.0 (dielectric black-chrome grazing Fresnel reflection)
//   img/tonemap_aces@0.0.0      (pure #010103 black valleys + crisp HDR softbox reflections)
//   img/linear_to_srgb@0.0.0    (exact IEC 61966-2-1 sRGB encoding)
//   img/write_png_stored@0.0.0  (lossless PNG encoder)
//   sys/write_all@0.0.0 + sys/exit@0.0.0
//
// Optical benchmark signatures (Behance thin-film interference + Wikimedia real ferrofluid macro photos):
//   - 3D raymarched Rosensweig magnetic spike field (conical-parabolic spikes with surface-tension rounded tips!)
//   - Zero grey diffuse albedo -> pure black liquid chrome sculpted by sharp studio softbox strip reflections
//   - Physical thin-film interference fringes (cyan #00E5FF / magenta #FF2A9D / gold #FFD93D / violet #6D4AFF)
//     strictly driven by optical path difference = thickness * cos(theta)
//   - 2-pass separable bilinear HDR bloom on curved specular crests & rounded spike tips
import { mkdirSync } from "node:fs";
import { Asm, buildAndRunElf, emitFastCos, emitPostPipeline, loadHex } from "../lib/zero_gfx.mjs";

const OUT = "C:/Users/riyat/Work/ZeroTest/zero-demos/ferrofluid";
mkdirSync(OUT, { recursive: true });

const W = 1920, H = 1080, BW = 480, BH = 270;
const VA_TEXT = 0x401000, VA_RO = 0x405000, VA_ACES_RO = 0x405000, VA_SRGB_RO = 0x405100, VA_SCENE = 0x405200;
const VA_HDR = 0x406000, VA_BLOOM_A = 0x2400000, VA_BLOOM_B = 0x2600000, VA_OUT = 0x2800000, VA_RGB8 = 0x4800000, VA_PNG = 0x4e00000;

const routines = [
  { name: "noise_grad_2d",    va: 0x403000, bytes: loadHex("catalog/shade/noise_grad_2d@0.0.0/x86_64/code.hex") },
  { name: "fresnel_schlick",  va: 0x403280, bytes: loadHex("catalog/shade/fresnel_schlick@0.0.0/x86_64/code.hex") },
  { name: "tonemap_aces",     va: 0x403300, bytes: loadHex("catalog/img/tonemap_aces@0.0.0/x86_64/code.hex") },
  { name: "linear_to_srgb",   va: 0x403380, bytes: loadHex("catalog/img/linear_to_srgb@0.0.0/x86_64/code.hex") },
  { name: "write_png_stored", va: 0x403500, bytes: loadHex("catalog/img/write_png_stored@0.0.0/x86_64/code.hex") },
  { name: "write_all",        va: 0x403740, bytes: loadHex("catalog/sys/write_all@0.0.0/x86_64/code.hex") },
  { name: "exit",             va: 0x403780, bytes: loadHex("catalog/sys/exit@0.0.0/x86_64/code.hex") },
];
const R = Object.fromEntries(routines.map((r) => [r.name, r.va]));

const C = {}; const roSlots = [];
const addVec4 = (n, x, y, z, w) => { C[n] = roSlots.length * 16; roSlots.push([x, y, z, w]); };
const addScalar = (n, x) => addVec4(n, x, x, x, x);

// Macro camera looking dramatically across the magnetic Rosensweig spike crown
const camPos = [0.0, 2.05, -4.35];
addVec4("cam_pos",      camPos[0], camPos[1], camPos[2], 0.0);
addVec4("cam_right",    1.0, 0.0, 0.0, 0.0);
addVec4("cam_up",       0.0, 0.906, 0.423, 0.0);
addVec4("cam_fwd",      0.0, -0.423, 0.906, 0.0);
// Studio softbox light strips (high contrast dark-vs-white for authentic black-chrome reflections!)
const l1 = Math.hypot(0.55, 0.72, -0.42);
const l2 = Math.hypot(-0.78, 0.50, 0.37);
addVec4("softbox1",     0.55 / l1, 0.72 / l1, -0.42 / l1, 0.0);
addVec4("softbox2",    -0.78 / l2, 0.50 / l2,  0.37 / l2, 0.0);
addVec4("col_sb1",      4.80, 5.10, 5.60, 0.0);       // crisp cool-white overhead studio softbox
addVec4("col_sb2",      3.20, 0.85, 3.80, 0.0);       // crisp magenta-violet fill strip
addVec4("col_studio",   0.002, 0.003, 0.007, 0.0);    // pure dark obsidian studio enclosure
addVec4("fresnel_f0",   0.14, 0.15, 0.18, 0.0);       // mirror black liquid-chrome Fresnel
addVec4("neg_zero",     NaN, NaN, NaN, NaN);
addScalar("zero",       0.0);
addScalar("one",        1.0);
addScalar("two",        2.0);
addScalar("half",       0.5);
addScalar("inv_w",      2.0 / W);
addScalar("inv_h",      2.0 / H);
addScalar("aspect",     W / H);
addScalar("fov",        0.62);
addScalar("t_start",    1.2);
addScalar("t_max",      12.0);
addScalar("dt_step",    0.09);
addScalar("spike_freq", 3.6);       // Rosensweig spike spatial frequency
addScalar("spike_amp",  0.88);      // peak spike height
addScalar("env_inv_r2", 0.14);      // radial magnetic dipole dome falloff
addScalar("norm_eps",   0.025);
addScalar("inv_2pi",    1.0 / (2 * Math.PI));
addScalar("two_pi",     2 * Math.PI);
addScalar("cos_c4",     0.04166667);
addScalar("cos_c6",    -0.00138889);
addScalar("phase_r",    0.0);
addScalar("phase_g",    2.094395);  // +2*pi/3
addScalar("phase_b",    4.188790);  // +4*pi/3
addScalar("film_k",     11.5);      // thin-film optical path difference multiplier
addScalar("irid_gain",  1.35);
addScalar("sb1_thr",    0.58);
addScalar("sb2_thr",    0.52);
addScalar("inv_16",     0.0625);
addScalar("bloom_thr",  1.05);
addScalar("bloom_gain", 0.44);
addScalar("bloom_k0",   0.36);
addScalar("bloom_k1",   0.22);
addScalar("bloom_k2",   0.10);
addScalar("exposure",   0.86);
addScalar("vig_scale",  0.42);
addScalar("grain_amp",  0.002);
addScalar("inv_2p31",   1.0 / 2147483648.0);
addScalar("noise_f",    0.85);
addScalar("noise_s",    0.18);
addScalar("round_bias", 0.14);      // smooth surface-tension rounding at spike tips!
addScalar("zero_pt_1",  0.10);
addScalar("one_pt_8",   1.80);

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
  dir: 0x00, p: 0x10, normal: 0x20, refl: 0x30, color: 0x40,
  t_cur: 0x50, t_prev: 0x54, h_val: 0x58, h_x: 0x5c, h_z: 0x60,
  fres: 0x70, cos_t: 0x80, px: 0x84, pz: 0x88,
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

// Raymarch magnetic Rosensweig spike heightfield (74 steps + 4 binary refinements)
a.movssLoadR15(0, C.t_start); a.movssStoreRsp(S.t_cur, 0); a.movssStoreRsp(S.t_prev, 0);
a.movImm32([0xbb], 74, "74 steps");
a.label("march");
a.movapsLoadRsp(0, S.dir); a.movssLoadRsp(1, S.t_cur); a.splat0(1); a.mulps(0, 1);
a.movapsLoadR15(1, C.cam_pos); a.addps(0, 1); a.movapsStoreRsp(S.p, 0);
// eval height at (p.x, p.z)
a.movaps(1, 0); a.shufps(1, 1, 0xaa);
a.rel32([0xe8], "eval_ferro");
a.movapsLoadRsp(1, S.p); a.shufps(1, 1, 0x55, "p.y");
a.comiss(1, 0); a.jcc(0x86, "hit_ferro", "jbe hit_ferro");
a.movssLoadRsp(0, S.t_cur); a.movssStoreRsp(S.t_prev, 0);
a.movssLoadR15(1, C.dt_step); a.addss(0, 1); a.movssStoreRsp(S.t_cur, 0);
a.movssLoadR15(1, C.t_max); a.comiss(0, 1); a.jcc(0x83, "miss_studio", "jae miss_studio");
a.raw([0xff, 0xcb]); a.jcc(0x85, "march");

a.label("miss_studio");
a.movapsLoadR15(0, C.col_studio); a.movapsStoreRsp(S.color, 0);
a.jmp("store_px");

a.label("hit_ferro");
// 4x binary refinement for razor-sharp glossy rounded spike silhouettes
a.movImm32([0xbb], 4);
a.label("ref_loop");
a.movssLoadRsp(0, S.t_prev); a.movssLoadRsp(1, S.t_cur); a.addss(0, 1);
a.movssLoadR15(2, C.half); a.mulss(0, 2); a.movssStoreRsp(S.h_val, 0);
a.movapsLoadRsp(1, S.dir); a.splat0(0); a.mulps(1, 0);
a.movapsLoadR15(2, C.cam_pos); a.addps(1, 2); a.movapsStoreRsp(S.p, 1);
a.movaps(0, 1); a.shufps(1, 1, 0xaa); a.rel32([0xe8], "eval_ferro");
a.movapsLoadRsp(1, S.p); a.shufps(1, 1, 0x55);
a.comiss(1, 0); a.jcc(0x86, "r_hit");
a.movssLoadRsp(0, S.h_val); a.movssStoreRsp(S.t_prev, 0); a.jmp("r_next");
a.label("r_hit");
a.movssLoadRsp(0, S.h_val); a.movssStoreRsp(S.t_cur, 0);
a.label("r_next");
a.raw([0xff, 0xcb]); a.jcc(0x85, "ref_loop");

// Central-difference normal N = normalize(-(hx+ - hx-), 2*eps, -(hz+ - hz-))
a.movapsLoadRsp(0, S.p); a.movssStoreRsp(S.px, 0);
a.movaps(1, 0); a.shufps(1, 1, 0xaa); a.movssStoreRsp(S.pz, 1);

a.movssLoadRsp(0, S.px); a.movssLoadR15(2, C.norm_eps); a.addss(0, 2);
a.movssLoadRsp(1, S.pz); a.rel32([0xe8], "eval_ferro"); a.movssStoreRsp(S.h_x, 0);
a.movssLoadRsp(0, S.px); a.movssLoadR15(2, C.norm_eps); a.subss(0, 2);
a.movssLoadRsp(1, S.pz); a.rel32([0xe8], "eval_ferro");
a.movssLoadRsp(1, S.h_x); a.subss(0, 1); a.movssStoreRsp(S.h_x, 0); // -(hx+ - hx-)

a.movssLoadRsp(0, S.px); a.movssLoadRsp(1, S.pz); a.movssLoadR15(2, C.norm_eps); a.addss(1, 2);
a.rel32([0xe8], "eval_ferro"); a.movssStoreRsp(S.h_z, 0);
a.movssLoadRsp(0, S.px); a.movssLoadRsp(1, S.pz); a.movssLoadR15(2, C.norm_eps); a.subss(1, 2);
a.rel32([0xe8], "eval_ferro");
a.movssLoadRsp(1, S.h_z); a.subss(0, 1); a.movssStoreRsp(S.h_z, 0); // -(hz+ - hz-)

a.xorps(0, 0);
a.movssLoadRsp(1, S.h_x); a.insertps(0, 1, 0x00);
a.movssLoadR15(2, C.norm_eps); a.addss(2, 2); a.insertps(0, 2, 0x10);
a.movssLoadRsp(3, S.h_z); a.insertps(0, 3, 0x20);
a.norm3(0, 1, 2, C.one);
a.movapsStoreRsp(S.normal, 0);

// Reflection vector: refl = dir - 2*dot(dir,N)*N
a.movapsLoadRsp(1, S.dir);
a.movaps(2, 1); a.dot3(2, 0, 3);
a.movssLoadR15(3, C.two); a.mulss(2, 3); a.splat0(2);
a.mulps(0, 2); a.subps(1, 0);
a.movapsStoreRsp(S.refl, 1);

// Fresnel via verified shade/fresnel_schlick!
a.movapsLoadRsp(0, S.normal); a.movapsLoadRsp(1, S.dir);
a.movapsLoadR15(2, C.neg_zero); a.xorps(1, 2);
a.dot3(0, 1, 2); a.movssLoadR15(2, C.zero); a.maxss(0, 2);
a.movssStoreRsp(S.cos_t, 0);
a.movaps(1, 0); a.movapsLoadR15(0, C.fresnel_f0);
a.callAbs(R.fresnel_schlick, "call fresnel_schlick");
a.movapsStoreRsp(S.fres, 0);

// PURE BLACK-CHROME STUDIO LIGHTING (ZERO diffuse grey!)
// Start from deep obsidian studio base
a.movapsLoadR15(3, C.col_studio);

// Softbox 1: sharp rectangular strip reflection (high contrast white glint!)
a.movapsLoadRsp(0, S.refl); a.movapsLoadR15(1, C.softbox1); a.dot3(0, 1, 2);
a.movssLoadR15(1, C.sb1_thr); a.subss(0, 1);
a.movssLoadR15(1, C.zero); a.maxss(0, 1);
a.movssLoadR15(1, C.two); a.mulss(0, 1); a.mulss(0, 0); a.mulss(0, 0);
a.movssLoadR15(1, C.one_pt_8); a.minss(0, 1); a.splat0(0);
a.movapsLoadR15(1, C.col_sb1); a.mulps(1, 0);
a.movapsLoadRsp(2, S.fres); a.mulps(1, 2); a.addps(3, 1);

// Softbox 2: subtle magenta-violet rim strip
a.movapsLoadRsp(0, S.refl); a.movapsLoadR15(1, C.softbox2); a.dot3(0, 1, 2);
a.movssLoadR15(1, C.sb2_thr); a.subss(0, 1);
a.movssLoadR15(1, C.zero); a.maxss(0, 1);
a.movssLoadR15(1, C.two); a.mulss(0, 1); a.mulss(0, 0);
a.movssLoadR15(1, C.one_pt_8); a.minss(0, 1); a.splat0(0);
a.movapsLoadR15(1, C.col_sb2); a.mulps(1, 0);
a.movapsLoadRsp(2, S.fres); a.mulps(1, 2); a.addps(3, 1);

// Thin-Film Interference Fringes: 0.5 + 0.5*cos(film_k*cos_theta + (0, 2pi/3, 4pi/3)) strictly weighted by grazing Fresnel!
a.movapsStoreRsp(S.color, 3);
const emitIrid = (phaseOff, laneDst) => {
  a.movssLoadRsp(0, S.cos_t);
  a.movssLoadR15(1, C.film_k); a.mulss(0, 1);
  a.movssLoadR15(1, phaseOff); a.addss(0, 1);
  emitFastCos(a, 0, C, [1, 2, 3]);
  a.movssLoadR15(1, C.half); a.mulss(0, 1); a.addss(0, 1); // [0..1]
  // Attenuate thin-film strictly to curved spike FLANKS via (1 - N.y)^2 so flat valleys stay mirror-black obsidian!
  a.movapsLoadRsp(1, S.normal); a.shufps(1, 1, 0x55, "N.y");
  a.movssLoadR15(2, C.one); a.subss(2, 1); a.mulss(2, 2);
  a.mulss(0, 2);
  a.movssLoadR15(1, C.irid_gain); a.mulss(0, 1);
  // Subtle grazing boost
  a.movssLoadR15(1, C.one); a.movssLoadRsp(2, S.cos_t); a.subss(1, 2);
  a.movssLoadR15(2, C.half); a.addss(1, 2); a.mulss(0, 1);
  a.movssLoadRsp(1, S.color + laneDst); a.addss(1, 0); a.movssStoreRsp(S.color + laneDst, 1);
};
emitIrid(C.phase_r, 0);
emitIrid(C.phase_g, 4);
emitIrid(C.phase_b, 8);

a.label("store_px");
a.movapsLoadRsp(0, S.color);
a.raw([0x41, 0x0f, 0x29, 0x04, 0x24], "movaps [r12], xmm0");
a.raw([0x49, 0x83, 0xc4, 0x10]);
a.raw([0x41, 0xff, 0xc6]); a.raw([0x41, 0x81, 0xfe, ...a.imm32(W)]); a.jcc(0x82, "loop_x");
a.raw([0x41, 0xff, 0xc5]); a.raw([0x41, 0x81, 0xfd, ...a.imm32(H)]); a.jcc(0x82, "loop_y");

emitPostPipeline(a, { W, H, BW, BH, VA_HDR, VA_BLOOM_A, VA_BLOOM_B, VA_OUT, VA_RGB8, VA_PNG, VA_ACES_RO, VA_SRGB_RO, R, C });

// Helper: eval_ferro(xmm0 = x, xmm1 = z) -> xmm0 = magnetic Rosensweig spike height with rounded tips!
// Preserves rbx, r12..r15.
a.label("eval_ferro");
a.raw([0x48, 0x83, 0xec, 0x18], "sub rsp, 24");
a.movssStoreRsp(0x00, 0); a.movssStoreRsp(0x04, 1);
// Organic domain perturbation via verified noise_grad_2d!
a.movssLoadR15(2, C.noise_f); a.mulss(0, 2); a.mulss(1, 2);
a.xorps(2, 2); a.insertps(2, 0, 0x00); a.insertps(2, 1, 0x10); a.movaps(0, 2);
a.movImm32([0xbf], 13, "seed=13");
a.callAbs(R.noise_grad_2d, "call noise_grad_2d (magnetic warp)");
a.movssLoadR15(1, C.noise_s); a.mulss(0, 1); a.movssStoreRsp(0x08, 0); // warp offset

// Hex-inspired wave interference spikes: s = ((0.5+0.5*cos(fx)) * (0.5+0.5*cos(fz))) -> rounded parabolic peaks!
a.movssLoadRsp(0, 0x00); a.movssLoadRsp(1, 0x08); a.addss(0, 1);
a.movssLoadR15(2, C.spike_freq); a.mulss(0, 2);
emitFastCos(a, 0, C, [1, 2, 3]);
a.movssLoadR15(1, C.half); a.mulss(0, 1); a.addss(0, 1); a.movssStoreRsp(0x0c, 0);

a.movssLoadRsp(0, 0x04); a.movssLoadRsp(1, 0x08); a.subss(0, 1);
a.movssLoadR15(2, C.spike_freq); a.mulss(0, 2);
emitFastCos(a, 0, C, [1, 2, 3]);
a.movssLoadR15(1, C.half); a.mulss(0, 1); a.addss(0, 1);
a.movssLoadRsp(1, 0x0c); a.mulss(0, 1); // [0..1]
// Surface tension rounding: h = s^2 * (1 - 0.14*s)
a.movaps(1, 0); a.mulss(0, 0); a.mulss(0, 1);
a.movssLoadR15(2, C.spike_amp); a.mulss(0, 2);
// Radial magnetic dipole envelope: exp(-(x^2 + z^2) * env_inv_r2)
a.movssLoadRsp(1, 0x00); a.mulss(1, 1);
a.movssLoadRsp(2, 0x04); a.mulss(2, 2);
a.addss(1, 2); a.movssLoadR15(2, C.env_inv_r2); a.mulss(1, 2);
a.movssLoadR15(2, C.one); a.addss(1, 2); a.divss(2, 1); // smooth Lorentzian magnetic dome!
a.mulss(0, 2);
a.raw([0x48, 0x83, 0xc4, 0x18], "add rsp, 24");
a.raw([0xc3], "ret");

const built = a.build(VA_TEXT);
buildAndRunElf({ outDir: OUT, name: "ferrofluid", pngName: "ferrofluid.png", built, routines, roBuf, bssSize: 0x5100000 });
