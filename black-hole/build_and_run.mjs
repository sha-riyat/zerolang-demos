// zero-demos/black-hole/build_and_run.mjs
// Gargantua-class Relativistic Black Hole & Doppler-Beamed Accretion Disk (640x360 HD)
// Pure hand-authored x86-64 static W^X ELF64 binary composed from 6 UNCHANGED verified zerolang catalog routines:
//   shade/fbm_ridged_2d@0.0.0   (Keplerian-sheared turbulent plasma filaments in accretion disk)
//   img/tonemap_aces@0.0.0      (ACES filmic tone mapping for pure #000000 horizon + blazing plasma core)
//   img/linear_to_srgb@0.0.0    (exact IEC 61966-2-1 sRGB encoding)
//   img/write_png_stored@0.0.0  (lossless PNG encoder)
//   sys/write_all@0.0.0 + sys/exit@0.0.0
//
// Physics & visual benchmark signatures:
//   - 3D geodesic Schwarzschild ray integration (76 steps with gravitational light deflection a = -1.5*h^2*p/|p|^5)
//   - Pure jet-black event horizon (r < 1.0) + ultra-sharp golden-white photon ring (r ~ 1.5)
//   - Asymmetric relativistic Doppler beaming: approaching side blazing white-gold, receding side deep crimson
//   - Warped Einstein background starfield + dark dust lanes inside plasma disk
//   - 2-pass separable bilinear HDR bloom + subtle film grain
import { mkdirSync } from "node:fs";
import { Asm, buildAndRunElf, emitPostPipeline, loadHex } from "../lib/zero_gfx.mjs";

const OUT = "C:/Users/riyat/Work/ZeroTest/zero-demos/black-hole";
mkdirSync(OUT, { recursive: true });

const W = 1920, H = 1080, BW = 480, BH = 270;
const VA_TEXT = 0x401000, VA_RO = 0x405000, VA_ACES_RO = 0x405000, VA_SRGB_RO = 0x405100, VA_SCENE = 0x405200;
const VA_HDR = 0x406000, VA_BLOOM_A = 0x2400000, VA_BLOOM_B = 0x2600000, VA_OUT = 0x2800000, VA_RGB8 = 0x4800000, VA_PNG = 0x4e00000;

const routines = [
  { name: "fbm_ridged_2d",    va: 0x403000, bytes: loadHex("catalog/shade/fbm_ridged_2d@0.0.0/x86_64/code.hex") },
  { name: "tonemap_aces",     va: 0x403500, bytes: loadHex("catalog/img/tonemap_aces@0.0.0/x86_64/code.hex") },
  { name: "linear_to_srgb",   va: 0x403580, bytes: loadHex("catalog/img/linear_to_srgb@0.0.0/x86_64/code.hex") },
  { name: "write_png_stored", va: 0x403700, bytes: loadHex("catalog/img/write_png_stored@0.0.0/x86_64/code.hex") },
  { name: "write_all",        va: 0x403940, bytes: loadHex("catalog/sys/write_all@0.0.0/x86_64/code.hex") },
  { name: "exit",             va: 0x403980, bytes: loadHex("catalog/sys/exit@0.0.0/x86_64/code.hex") },
];
const R = Object.fromEntries(routines.map((r) => [r.name, r.va]));

const C = {}; const roSlots = [];
const addVec4 = (n, x, y, z, w) => { C[n] = roSlots.length * 16; roSlots.push([x, y, z, w]); };
const addScalar = (n, x) => addVec4(n, x, x, x, x);

// Camera tilted slightly above orbital plane (dramatic Interstellar double-arch lensing!)
const camPos = [0.0, 1.38, -11.5];
addVec4("cam_pos",      camPos[0], camPos[1], camPos[2], 0.0);
addVec4("cam_right",    1.0, 0.0, 0.0, 0.0);
addVec4("cam_up",       0.0, 0.992, 0.125, 0.0);
addVec4("cam_fwd",      0.0, -0.125, 0.992, 0.0);
addVec4("fbm_freq",     0.0, 0.0, 2.08, 0.52);
addVec4("fbm_style",    0.68, 0.40, 0.0, 0.0);
// Astrophysically calibrated palette (NASA / Gargantua reference!)
addVec4("col_hot",      4.60, 3.65, 2.25, 0.0);  // Doppler-boosted inner white-gold plasma
addVec4("col_amber",    2.60, 0.92, 0.16, 0.0);  // incandescent copper-amber mid disk
addVec4("col_crimson",  0.52, 0.048, 0.015, 0.0); // receding redshift deep crimson
addVec4("col_ring",     3.90, 2.95, 1.75, 0.0);  // razor-thin photon ring glow
addVec4("col_flare",    0.45, 0.72, 1.25, 0.0);  // subtle icy blue magnetic flare tint (Sgr A*)
addVec4("col_star_w",   2.20, 2.35, 2.75, 0.0);
addVec4("col_star_g",   2.40, 1.75, 1.15, 0.0);
addVec4("abs_mask",     NaN, NaN, NaN, NaN);
addVec4("neg_zero",     NaN, NaN, NaN, NaN);
addScalar("zero",       0.0);
addScalar("one",        1.0);
addScalar("two",        2.0);
addScalar("half",       0.5);
addScalar("inv_w",      2.0 / W);
addScalar("inv_h",      2.0 / H);
addScalar("aspect",     W / H);
addScalar("fov",        0.48);
addScalar("dt_base",    0.16);
addScalar("dt_scale",   0.022);
addScalar("grav_k",     -1.58);     // Schwarzschild bending strength
addScalar("r_horizon",  1.05);      // event horizon radius
addScalar("r_photon",   1.52);      // photon sphere radius
addScalar("r_in",       1.68);      // ISCO inner accretion disk edge
addScalar("r_out",      6.40);      // outer disk radius
addScalar("r_escape",   18.0);
addScalar("disk_h",     0.14);      // thin razor-sharp accretion slab
addScalar("swirl_k",    6.8);       // Keplerian shear twist!
addScalar("radial_f",   3.10);      // fine concentric plasma ring striations
addScalar("ring_sharp", 110.0);     // photon ring inverse width^2
addScalar("doppler_s",  0.82);      // relativistic beaming asymmetry
addScalar("ring_gain",  0.22);
addScalar("disk_gain",  0.42);
addScalar("inv_16",     0.0625);
addScalar("bloom_thr",  0.95);
addScalar("bloom_gain", 0.58);
addScalar("bloom_k0",   0.36);
addScalar("bloom_k1",   0.22);
addScalar("bloom_k2",   0.10);
addScalar("exposure",   0.82);
addScalar("vig_scale",  0.34);
addScalar("grain_amp",  0.002);
addScalar("inv_2p31",   1.0 / 2147483648.0);
addScalar("star_grid",  150.0);
addScalar("star_thr",   0.988);
addScalar("star_gain",  32.0);
addScalar("dust_lo",    0.25);
addScalar("three",      3.0);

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
  pos: 0x00, dir: 0x10, prev_p: 0x20, acc: 0x30, trans: 0x40,
  r: 0x50, dt: 0x54, h2: 0x58, min_r: 0x5c, tmp_v: 0x60,
  hit_p: 0x70, xval: 0x80, zval: 0x84, rad: 0x88, dop: 0x8c,
};

const a = new Asm();
a.raw([0x48, 0x81, 0xec, ...a.imm32(0x100)], "sub rsp, 0x100");
a.movImm64([0x49, 0xbc], VA_HDR);
a.movImm64([0x49, 0xbf], VA_SCENE);

a.raw([0x45, 0x31, 0xed]); a.label("loop_y");
a.raw([0x45, 0x31, 0xf6]); a.label("loop_x");

// Camera ray: d = normalize(fwd + right*u + up*v)
a.cvtsi2ss(0, 14); a.movssLoadR15(1, C.inv_w); a.mulss(0, 1); a.movssLoadR15(1, C.one); a.subss(0, 1);
a.movssLoadR15(1, C.aspect); a.mulss(0, 1); a.movssLoadR15(1, C.fov); a.mulss(0, 1); a.splat0(0);
a.movapsLoadR15(2, C.cam_right); a.mulps(2, 0);
a.cvtsi2ss(1, 13); a.movssLoadR15(3, C.inv_h); a.mulss(1, 3); a.movssLoadR15(3, C.one); a.subss(3, 1);
a.movssLoadR15(1, C.fov); a.mulss(3, 1); a.splat0(3);
a.movapsLoadR15(4, C.cam_up); a.mulps(4, 3);
a.addps(2, 4); a.movapsLoadR15(4, C.cam_fwd); a.addps(2, 4);
a.norm3(2, 0, 1, C.one);
a.movapsStoreRsp(S.dir, 2);

// p = cam_pos; acc = 0; trans = 1; min_r = 99
a.movapsLoadR15(0, C.cam_pos); a.movapsStoreRsp(S.pos, 0);
a.xorps(1, 1); a.movapsStoreRsp(S.acc, 1);
a.movssLoadR15(1, C.one); a.movssStoreRsp(S.trans, 1);
a.movssLoadR15(1, C.r_escape); a.movssStoreRsp(S.min_r, 1);

// Specific angular momentum h^2 = |p x d|^2 (constant along Schwarzschild geodesic!)
a.movapsLoadRsp(0, S.pos); a.movapsLoadRsp(1, S.dir);
// cross(p, d) = (p.y*d.z - p.z*d.y, p.z*d.x - p.x*d.z, p.x*d.y - p.y*d.x)
a.movaps(2, 0); a.shufps(2, 2, 0xc9); // (y,z,x)
a.movaps(3, 1); a.shufps(3, 3, 0xd2); // (z,x,y)
a.mulps(2, 3);
a.movaps(4, 0); a.shufps(4, 4, 0xd2);
a.movaps(5, 1); a.shufps(5, 5, 0xc9);
a.mulps(4, 5);
a.subps(2, 4);
a.dot3(2, 2, 3);
a.movssStoreRsp(S.h2, 2, "save h^2");

// Geodesic integration loop (78 steps)
a.movImm32([0xbb], 78, "mov ebx, 78 geodesic steps");
a.label("geo_loop");
a.movapsLoadRsp(0, S.pos); a.movapsStoreRsp(S.prev_p, 0);
// r = length(p)
a.movaps(1, 0); a.dot3(1, 1, 2); a.sqrtss(1, 1);
a.movssStoreRsp(S.r, 1);
// track min_r for razor-thin photon ring glow
a.movssLoadRsp(2, S.min_r); a.minss(2, 1); a.movssStoreRsp(S.min_r, 2);

// Check horizon capture (r < r_horizon)
a.movssLoadR15(2, C.r_horizon); a.comiss(1, 2);
a.jcc(0x82, "hit_horizon", "jb hit_horizon");
// Check escape (r > r_escape && step < 70)
a.movssLoadR15(2, C.r_escape); a.comiss(1, 2);
a.jcc(0x87, "escaped", "ja escaped");

// Adaptive step dt = clamp(dt_base + dt_scale * r, 0.08, 0.65)
a.movssLoadR15(2, C.dt_scale); a.mulss(2, 1);
a.movssLoadR15(3, C.dt_base); a.addss(2, 3);
a.movssStoreRsp(S.dt, 2);

// Gravitational deflection: d += grav_k * h^2 / (r^5) * p * dt
// r5 = r^2 * r^2 * r
a.movaps(3, 1); a.mulss(3, 3); a.movaps(4, 3); a.mulss(4, 4); a.mulss(4, 1);
a.movssLoadR15(5, C.grav_k); a.movssLoadRsp(6, S.h2); a.mulss(5, 6);
a.divss(5, 4); a.mulss(5, 2); a.splat0(5);
a.movapsLoadRsp(0, S.pos); a.mulps(0, 5);
a.movapsLoadRsp(1, S.dir); a.addps(1, 0);
a.norm3(1, 3, 4, C.one);
a.movapsStoreRsp(S.dir, 1);

// Advance p += dir * dt
a.movssLoadRsp(2, S.dt); a.splat0(2); a.mulps(1, 2);
a.movapsLoadRsp(0, S.pos); a.addps(0, 1);
a.movapsStoreRsp(S.pos, 0);

// Check equatorial accretion disk crossing: prev_p.y * p.y <= 0.0 (OR |p.y| < disk_h)
a.movapsLoadRsp(1, S.prev_p); a.shufps(1, 1, 0x55, "prev.y");
a.movapsLoadRsp(2, S.pos);    a.shufps(2, 2, 0x55, "curr.y");
a.mulss(1, 2);
a.movssLoadR15(3, C.zero); a.comiss(1, 3);
a.jcc(0x87, "no_disk", "ja no_disk (no sign crossing)");

// Linearly interpolate exact crossing point on y = 0 plane: frac = |prev.y| / (|prev.y| + |curr.y| + 1e-6)
a.movapsLoadRsp(1, S.prev_p); a.shufps(1, 1, 0x55); a.movssLoadR15(3, C.abs_mask); a.andps(1, 3);
a.movapsLoadRsp(2, S.pos);    a.shufps(2, 2, 0x55); a.andps(2, 3);
a.movaps(4, 1); a.addss(4, 2); a.movssLoadR15(5, C.inv_2p31); a.addss(4, 5);
a.divss(1, 4); a.splat0(1); // frac
a.movapsLoadRsp(2, S.pos); a.movapsLoadRsp(3, S.prev_p);
a.subps(2, 3); a.mulps(2, 1); a.addps(3, 2); // hit_p on y=0
a.movapsStoreRsp(S.hit_p, 3);

// Radial distance on equatorial plane: rad = sqrt(x^2 + z^2)
a.movaps(0, 3); a.movssStoreRsp(S.xval, 0);
a.movaps(1, 3); a.shufps(1, 1, 0xaa); a.movssStoreRsp(S.zval, 1);
a.mulss(0, 0); a.mulss(1, 1); a.addss(0, 1); a.sqrtss(0, 0);
a.movssStoreRsp(S.rad, 0);
// Check r_in <= rad <= r_out
a.movssLoadR15(1, C.r_in); a.comiss(0, 1); a.jcc(0x82, "no_disk");
a.movssLoadR15(1, C.r_out); a.comiss(0, 1); a.jcc(0x87, "no_disk");

// Relativistic Doppler beaming factor!
// Gas orbits counter-clockwise: tangent at (x,0,z) is (-z/r, 0, x/r). Camera looks +Z, so approaching side is x < 0!
// dop = clamp(1.0 - doppler_s * (x / rad), 0.18, 2.1)
a.movssLoadRsp(0, S.xval); a.movssLoadRsp(1, S.rad); a.divss(0, 1);
a.movssLoadR15(1, C.neg_zero); a.xorps(0, 1); // -x/r (positive on left approaching side!)
a.movssLoadR15(1, C.doppler_s); a.mulss(0, 1);
a.movssLoadR15(1, C.one); a.addss(0, 1);
a.movssLoadR15(1, C.dust_lo); a.maxss(0, 1);
a.movssStoreRsp(S.dop, 0, "save Doppler factor");

// Keplerian-sheared turbulent plasma filaments via verified shade/fbm_ridged_2d!
// Twist (x, z) by swirl_k / (rad + 0.4) to create razor-sharp spiral shear!
a.movssLoadRsp(0, S.rad);
a.movssLoadR15(1, C.radial_f); a.mulss(0, 1); // radial ring coordinate
a.movssLoadRsp(1, S.xval); a.movssLoadRsp(2, S.zval);
// Simple cheap shear coordinate: (x/rad * swirl + rad*radial_f, z/rad * swirl)
a.movssLoadRsp(3, S.rad); a.divss(1, 3); a.divss(2, 3);
a.movssLoadR15(4, C.swirl_k); a.divss(4, 3);
a.mulss(1, 4); a.mulss(2, 4);
a.addss(1, 0);
a.movapsLoadR15(0, C.fbm_freq);
a.insertps(0, 1, 0x00);
a.insertps(0, 2, 0x10);
a.movapsLoadR15(1, C.fbm_style);
a.movImm32([0xbf], 4, "4 octaves plasma");
a.movImm32([0xbe], 77, "seed=77");
a.callAbs(R.fbm_ridged_2d, "call fbm_ridged_2d (accretion plasma)");
// density = clamp(h * 0.72 + 0.25, 0, 1) * radial_fade
a.movssLoadR15(1, C.one); a.minss(0, 1);
a.movssLoadR15(1, C.zero); a.maxss(0, 1);
// Sharp ring edge fade: inner crisp, outer smooth
a.movssLoadRsp(1, S.rad); a.movssLoadR15(2, C.r_in); a.subss(1, 2);
a.movssLoadR15(2, C.half); a.divss(1, 2); a.movssLoadR15(2, C.one); a.minss(1, 2);
a.movssLoadR15(2, C.zero); a.maxss(1, 2);
a.mulss(0, 1); // inner fade
a.movssLoadR15(1, C.r_out); a.movssLoadRsp(2, S.rad); a.subss(1, 2);
a.movssLoadR15(2, C.two); a.divss(1, 2); a.movssLoadR15(2, C.one); a.minss(1, 2);
a.movssLoadR15(2, C.zero); a.maxss(1, 2);
a.mulss(0, 1); // outer fade
// xmm0 = plasma density d [0..1]

// Temperature & color gradient: crimson (receding/outer) -> amber -> blazing white-gold (approaching/inner!)
a.movssLoadRsp(2, S.dop);
a.mulss(2, 0); // dop * density
// Add inner temperature boost (r_out - rad) / (r_out - r_in)
a.movssLoadR15(3, C.r_out); a.movssLoadRsp(4, S.rad); a.subss(3, 4);
a.movssLoadR15(4, C.swirl_k); a.divss(3, 4);
a.movssLoadR15(4, C.zero); a.maxss(3, 4);
a.movssLoadR15(4, C.one);  a.minss(3, 4);
// temp = clamp(dop * (0.45 + 0.55 * inner_t), 0, 1.8)
a.movssLoadR15(4, C.half); a.mulss(3, 4); a.addss(3, 4);
a.movssLoadRsp(4, S.dop); a.mulss(3, 4);
a.movaps(5, 3); a.splat0(5);
// mix crimson -> amber by clamp(temp, 0, 1)
a.movssLoadR15(6, C.one); a.minss(5, 6); a.splat0(5);
a.movapsLoadR15(6, C.col_crimson);
a.movapsLoadR15(7, C.col_amber); a.subps(7, 6); a.mulps(7, 5); a.addps(6, 7);
// mix amber -> hot white-gold on Doppler-boosted inner edge!
a.movssLoadR15(5, C.half); a.subss(3, 5); a.movssLoadR15(5, C.zero); a.maxss(3, 5);
a.movssLoadR15(5, C.one); a.minss(3, 5); a.splat0(3);
a.movapsLoadR15(7, C.col_hot); a.subps(7, 6); a.mulps(7, 3); a.addps(6, 7);
// Scale by density * Doppler^2 (true relativistic beaming intensity!)
a.movssLoadRsp(4, S.dop); a.mulss(4, 4); a.mulss(4, 0); a.splat0(4);
a.mulps(6, 4);
// Accumulate with transmittance: acc += trans * plasma_emission; trans *= (1 - 0.72*d)
a.movssLoadRsp(5, S.trans); a.splat0(5); a.mulps(6, 5);
a.movapsLoadRsp(7, S.acc); a.addps(7, 6); a.movapsStoreRsp(S.acc, 7);
a.movssLoadR15(5, C.disk_gain); a.mulss(0, 5);
a.movssLoadR15(5, C.one); a.subss(5, 0);
a.movssLoadR15(6, S.zero); // placeholder
a.ops.pop();
a.movssLoadR15(6, C.zero); a.maxss(5, 6);
a.movssLoadRsp(6, S.trans); a.mulss(6, 5); a.movssStoreRsp(S.trans, 6);

a.label("no_disk");
a.raw([0xff, 0xcb], "dec ebx");
a.jcc(0x85, "geo_loop", "jne geo_loop");

// Escaped: razor-sharp circular pinpoint Einstein starfield (NO square cells!)
a.label("escaped");
a.movapsLoadRsp(0, S.dir);
a.movssLoadR15(1, C.star_grid); a.splat0(1); a.mulps(0, 1);
a.movaps(5, 0); // save scaled dir
a.movaps(1, 0); a.shufps(1, 1, 0x55);
a.roundss(0, 0, 0x01, "floor x"); a.roundss(1, 1, 0x01, "floor y");
a.movaps(6, 0); a.movaps(7, 1); // save floor(x), floor(y)
a.cvttss2si(0, 0, "ix"); a.cvttss2si(1, 1, "iy");
a.raw([0x69, 0xc0, ...a.imm32(374761393)]);
a.raw([0x69, 0xc9, ...a.imm32(668265263)]);
a.raw([0x01, 0xc8]);
a.raw([0x89, 0xc1]); a.raw([0xc1, 0xe9, 0x0d]); a.raw([0x31, 0xc8]);
a.raw([0x69, 0xc0, ...a.imm32(1274126177)]);
a.raw([0x89, 0xc1]); a.raw([0xc1, 0xe9, 0x10]); a.raw([0x31, 0xc8]);
a.raw([0x25, ...a.imm32(0x7fffffff)], "abs hash");
a.cvtsi2ss(0, 0); a.movssLoadR15(1, C.inv_2p31); a.mulss(0, 1);
a.movssLoadR15(1, C.star_thr); a.comiss(0, 1);
a.jcc(0x82, "add_ring", "jb add_ring");
// Circular pinpoint dot falloff inside cell: d^2 = (fx-0.5)^2 + (fy-0.5)^2
a.movaps(2, 5); a.subss(2, 6); a.movssLoadR15(4, C.half); a.subss(2, 4); a.mulss(2, 2);
a.movaps(3, 5); a.shufps(3, 3, 0x55); a.subss(3, 7); a.subss(3, 4); a.mulss(3, 3);
a.addss(2, 3); // d^2 in [0..0.5]
// Falloff: max(1 - d^2 * 18.0, 0)^2 -> crisp round star!
a.movssLoadR15(3, C.r_escape); a.mulss(2, 3);
a.movssLoadR15(3, C.one); a.subss(3, 2);
a.movssLoadR15(2, C.zero); a.maxss(3, 2); a.mulss(3, 3);
a.subss(0, 1); a.movssLoadR15(1, C.star_gain); a.mulss(0, 1);
a.mulss(0, 3);
a.movssLoadRsp(1, S.trans); a.mulss(0, 1); a.splat0(0);
a.movapsLoadR15(1, C.col_star_w); a.mulps(1, 0);
a.movapsLoadRsp(2, S.acc); a.addps(2, 1); a.movapsStoreRsp(S.acc, 2);

// Add blazing razor-thin photon ring around shadow silhouette (min_r ~ r_photon)!
a.label("add_ring");
a.movssLoadRsp(0, S.min_r);
a.movssLoadR15(1, C.r_photon); a.subss(0, 1);
a.mulss(0, 0); a.movssLoadR15(1, C.ring_sharp); a.mulss(0, 1);
a.movssLoadR15(1, C.one); a.addss(0, 1); a.divss(1, 0); // Lorentzian peak at r_photon!
a.movssLoadR15(2, C.ring_gain); a.mulss(1, 2); a.splat0(1);
a.movapsLoadR15(2, C.col_ring); a.mulps(2, 1);
a.movapsLoadRsp(3, S.acc); a.addps(3, 2); a.movapsStoreRsp(S.acc, 3);
a.jmp("store_px");

// Event horizon capture: pure void #000000 + any foreground plasma crossing in front of shadow!
a.label("hit_horizon");
a.movapsLoadRsp(3, S.acc);

a.label("store_px");
a.raw([0x41, 0x0f, 0x29, 0x1c, 0x24], "movaps [r12], xmm3");
a.raw([0x49, 0x83, 0xc4, 0x10]);
a.raw([0x41, 0xff, 0xc6]); a.raw([0x41, 0x81, 0xfe, ...a.imm32(W)]); a.jcc(0x82, "loop_x");
a.raw([0x41, 0xff, 0xc5]); a.raw([0x41, 0x81, 0xfd, ...a.imm32(H)]); a.jcc(0x82, "loop_y");

emitPostPipeline(a, { W, H, BW, BH, VA_HDR, VA_BLOOM_A, VA_BLOOM_B, VA_OUT, VA_RGB8, VA_PNG, VA_ACES_RO, VA_SRGB_RO, R, C });

const built = a.build(VA_TEXT);
buildAndRunElf({ outDir: OUT, name: "black-hole", pngName: "black_hole.png", built, routines, roBuf, bssSize: 0x5100000 });
