// zero-demos/verify_demos.mjs
// Comprehensive fail-closed verification & visual-quality test harness for all zerolang graphics demos:
//   1. Strict ELF64 W^X invariant check (zero PT_LOAD segments with both W and X set!)
//   2. Bit-exact SHA-256 verification of embedded verified zerolang catalog bytes inside each ELF
//   3. Strict PNG container check (magic, IHDR, per-chunk CRC32, IEND, zlib inflate)
//   4. Image quality telemetry (dynamic range, luminance p05/p50/p95, contrast, saturation, unique RGB buckets)
//   5. Exact determinism check (re-running the ELF produces the exact same SHA-256 PNG digest!)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";

const REPO = "C:/Users/riyat/Work/ZeroTest/zerolang";
const DEMOS_ROOT = "C:/Users/riyat/Work/ZeroTest/zero-demos";
const sha256 = (b) => createHash("sha256").update(b).digest("hex");

function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c ^= data[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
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
const loadCatalogHex = (rel) => parseHexText(readFileSync(join(REPO, rel), "utf8"));
const loadGitHex = (refPath) => parseHexText(execFileSync("git", ["-C", REPO, "show", refPath], { encoding: "utf8" }));

function verifyElfWx(elfPath, embeddedRoutines) {
  const elf = readFileSync(elfPath);
  assert.deepEqual([...elf.subarray(0, 4)], [0x7f, 0x45, 0x4c, 0x46], "bad ELF magic");
  assert.equal(elf[4], 2, "must be ELF64");
  assert.equal(elf.readUInt16LE(0x12), 0x3e, "must be x86-64");
  const phoff = Number(elf.readBigUInt64LE(0x20));
  const phentsz = elf.readUInt16LE(0x36);
  const phnum = elf.readUInt16LE(0x38);
  let rxSeg = null;
  for (let i = 0; i < phnum; i++) {
    const p = phoff + i * phentsz;
    const type = elf.readUInt32LE(p);
    const flags = elf.readUInt32LE(p + 4);
    const off = Number(elf.readBigUInt64LE(p + 8));
    const vaddr = Number(elf.readBigUInt64LE(p + 16));
    const filesz = Number(elf.readBigUInt64LE(p + 32));
    if (type !== 1) continue; // PT_LOAD
    const isW = (flags & 2) !== 0;
    const isX = (flags & 1) !== 0;
    assert.equal(isW && isX, false, `W^X violation in PT_LOAD[${i}] flags=0x${flags.toString(16)}`);
    if (isX) rxSeg = { off, vaddr, filesz };
  }
  assert.ok(rxSeg, "must have an executable PT_LOAD segment");

  // Verify every declared catalog routine matches byte-for-byte inside the ELF!
  let totalCatalogBytes = 0;
  for (const r of embeddedRoutines) {
    const expected = r.git ? loadGitHex(r.git) : loadCatalogHex(r.file);
    const elfOff = rxSeg.off + (r.va - rxSeg.vaddr);
    const actual = elf.subarray(elfOff, elfOff + expected.length);
    assert.equal(
      sha256(actual),
      sha256(expected),
      `Catalog routine ${r.name} @ 0x${r.va.toString(16)} does NOT match verified source bytes!`,
    );
    totalCatalogBytes += expected.length;
  }
  return { elfBytes: elf.length, phnum, totalCatalogBytes };
}

function verifyPngAndMetrics(pngPath, expectedW, expectedH) {
  const png = readFileSync(pngPath);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], "bad PNG magic");
  let off = 8, w = 0, h = 0, sawIend = false;
  const idat = [];
  while (off + 12 <= png.length) {
    const len = png.readUInt32BE(off);
    const type = png.subarray(off + 4, off + 8).toString("ascii");
    const body = png.subarray(off + 8, off + 8 + len);
    const stored = png.readUInt32BE(off + 8 + len);
    const calc = crc32(png.subarray(off + 4, off + 8 + len));
    assert.equal(stored, calc, `PNG CRC32 mismatch in ${type}`);
    if (type === "IHDR") {
      w = body.readUInt32BE(0); h = body.readUInt32BE(4);
      assert.equal(body[8], 8, "bit depth must be 8");
      assert.equal(body[9], 2, "color type must be RGB");
    } else if (type === "IDAT") idat.push(body);
    else if (type === "IEND") { sawIend = true; break; }
    off += 12 + len;
  }
  assert.equal(sawIend, true, "missing IEND chunk");
  assert.equal(w, expectedW, `width mismatch: ${w} !== ${expectedW}`);
  assert.equal(h, expectedH, `height mismatch: ${h} !== ${expectedH}`);

  const raw = inflateSync(Buffer.concat(idat));
  const rowStride = 1 + w * 3;
  assert.equal(raw.length, h * rowStride, "bad inflated scanline length");

  const lums = [];
  const buckets = new Set();
  let satSum = 0, clipHi = 0, clipLo = 0;
  for (let y = 0; y < h; y++) {
    const base = y * rowStride + 1;
    for (let x = 0; x < w; x++) {
      const r = raw[base + x * 3];
      const g = raw[base + x * 3 + 1];
      const b = raw[base + x * 3 + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      lums.push(lum);
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      satSum += mx > 0 ? (mx - mn) / mx : 0;
      if (mx >= 252) clipHi++;
      if (mx <= 3) clipLo++;
      buckets.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
    }
  }
  lums.sort((a, b) => a - b);
  const n = lums.length;
  const p05 = lums[Math.floor(n * 0.05)];
  const p50 = lums[Math.floor(n * 0.50)];
  const p95 = lums[Math.floor(n * 0.95)];
  const contrast = p95 - p05;
  assert.ok(contrast > 40, `low dynamic range contrast=${contrast.toFixed(1)}`);
  assert.ok(buckets.size > 120, `low color diversity buckets=${buckets.size}`);
  return {
    pngBytes: png.length,
    pngSha: sha256(png).slice(0, 16),
    p05: p05.toFixed(1), p50: p50.toFixed(1), p95: p95.toFixed(1),
    contrast: contrast.toFixed(1),
    avgSat: ((satSum / n) * 100).toFixed(1) + "%",
    clipHiPct: ((clipHi / n) * 100).toFixed(2) + "%",
    clipLoPct: ((clipLo / n) * 100).toFixed(2) + "%",
    buckets: buckets.size,
  };
}

function verifyDeterminism(wslElfPath, expectedShaPrefix) {
  const out = execFileSync("wsl", ["sh", "-c", `'${wslElfPath}'`], { maxBuffer: 24 * 1024 * 1024 });
  const got = sha256(out).slice(0, 16);
  assert.equal(got, expectedShaPrefix, `NON-DETERMINISTIC output: ${got} !== ${expectedShaPrefix}`);
  return true;
}

const DEMOS = [
  {
    name: "synth-horizon",
    w: 320, h: 180,
    elf: join(DEMOS_ROOT, "synth-horizon/synth-horizon.elf"),
    wsl: "/mnt/c/Users/riyat/Work/ZeroTest/zero-demos/synth-horizon/synth-horizon.elf",
    png: join(DEMOS_ROOT, "synth-horizon/synth_horizon.png"),
    routines: [
      { name: "fb_clear_u32",       va: 0x403000, file: "catalog/gfx2d/fb_clear_u32@0.0.0/x86_64/code.hex" },
      { name: "fb_put_pixel_u32",   va: 0x403040, git: "origin/feat/catalog-gfx2d-ui-primitives:catalog/gfx2d/fb_put_pixel_u32@0.0.0/x86_64/code.hex" },
      { name: "fb_blend_u32",       va: 0x403080, git: "origin/feat/catalog-gfx2d-drawing:catalog/gfx2d/fb_blend_u32@0.0.0/x86_64/code.hex" },
      { name: "fb_hline_u32",       va: 0x403140, git: "origin/feat/catalog-gfx2d-drawing:catalog/gfx2d/fb_hline_u32@0.0.0/x86_64/code.hex" },
      { name: "fb_vline_u32",       va: 0x403180, git: "origin/feat/catalog-gfx2d-drawing:catalog/gfx2d/fb_vline_u32@0.0.0/x86_64/code.hex" },
      { name: "fb_fill_rect_u32",   va: 0x4031c0, git: "origin/feat/catalog-gfx2d-drawing:catalog/gfx2d/fb_fill_rect_u32@0.0.0/x86_64/code.hex" },
      { name: "fb_stroke_rect_u32", va: 0x403280, git: "origin/feat/catalog-gfx2d-drawing:catalog/gfx2d/fb_stroke_rect_u32@0.0.0/x86_64/code.hex" },
      { name: "write_png_stored",   va: 0x403400, file: "catalog/img/write_png_stored@0.0.0/x86_64/code.hex" },
      { name: "write_all",          va: 0x403640, file: "catalog/sys/write_all@0.0.0/x86_64/code.hex" },
      { name: "exit",               va: 0x403680, file: "catalog/sys/exit@0.0.0/x86_64/code.hex" },
    ],
  },
  {
    name: "fluid-cosmos",
    w: 1920, h: 1080,
    elf: join(DEMOS_ROOT, "fluid-cosmos/fluid-cosmos.elf"),
    wsl: "/mnt/c/Users/riyat/Work/ZeroTest/zero-demos/fluid-cosmos/fluid-cosmos.elf",
    png: join(DEMOS_ROOT, "fluid-cosmos/fluid_cosmos.png"),
    routines: [
      { name: "noise_grad_2d",    va: 0x403000, file: "catalog/shade/noise_grad_2d@0.0.0/x86_64/code.hex" },
      { name: "fbm_ridged_2d",    va: 0x403280, file: "catalog/shade/fbm_ridged_2d@0.0.0/x86_64/code.hex" },
      { name: "sky_atmosphere",   va: 0x403780, file: "catalog/shade/sky_atmosphere@0.0.0/x86_64/code.hex" },
      { name: "fresnel_schlick",  va: 0x403c00, file: "catalog/shade/fresnel_schlick@0.0.0/x86_64/code.hex" },
      { name: "tonemap_aces",     va: 0x403c80, file: "catalog/img/tonemap_aces@0.0.0/x86_64/code.hex" },
      { name: "linear_to_srgb",   va: 0x403ec0, file: "catalog/img/linear_to_srgb@0.0.0/x86_64/code.hex" },
      { name: "write_png_stored", va: 0x404000, file: "catalog/img/write_png_stored@0.0.0/x86_64/code.hex" },
      { name: "write_all",        va: 0x404240, file: "catalog/sys/write_all@0.0.0/x86_64/code.hex" },
      { name: "exit",             va: 0x404280, file: "catalog/sys/exit@0.0.0/x86_64/code.hex" },
    ],
  },
  {
    name: "alpine-sunset",
    w: 1920, h: 1080,
    elf: join(DEMOS_ROOT, "alpine-sunset/alpine-sunset.elf"),
    wsl: "/mnt/c/Users/riyat/Work/ZeroTest/zero-demos/alpine-sunset/alpine-sunset.elf",
    png: join(DEMOS_ROOT, "alpine-sunset/alpine_sunset.png"),
    routines: [
      { name: "sky_atmosphere",   va: 0x403000, file: "catalog/shade/sky_atmosphere@0.0.0/x86_64/code.hex" },
      { name: "fbm_ridged_2d",    va: 0x403500, file: "catalog/shade/fbm_ridged_2d@0.0.0/x86_64/code.hex" },
      { name: "fresnel_schlick",  va: 0x403a00, file: "catalog/shade/fresnel_schlick@0.0.0/x86_64/code.hex" },
      { name: "tonemap_aces",     va: 0x403a80, file: "catalog/img/tonemap_aces@0.0.0/x86_64/code.hex" },
      { name: "linear_to_srgb",   va: 0x403cc0, file: "catalog/img/linear_to_srgb@0.0.0/x86_64/code.hex" },
      { name: "write_png_stored", va: 0x403e00, file: "catalog/img/write_png_stored@0.0.0/x86_64/code.hex" },
      { name: "write_all",        va: 0x404040, file: "catalog/sys/write_all@0.0.0/x86_64/code.hex" },
      { name: "exit",             va: 0x404080, file: "catalog/sys/exit@0.0.0/x86_64/code.hex" },
    ],
  },
  {
    name: "black-hole",
    w: 1920, h: 1080,
    elf: join(DEMOS_ROOT, "black-hole/black-hole.elf"),
    wsl: "/mnt/c/Users/riyat/Work/ZeroTest/zero-demos/black-hole/black-hole.elf",
    png: join(DEMOS_ROOT, "black-hole/black_hole.png"),
    routines: [
      { name: "fbm_ridged_2d",    va: 0x403000, file: "catalog/shade/fbm_ridged_2d@0.0.0/x86_64/code.hex" },
      { name: "tonemap_aces",     va: 0x403500, file: "catalog/img/tonemap_aces@0.0.0/x86_64/code.hex" },
      { name: "linear_to_srgb",   va: 0x403580, file: "catalog/img/linear_to_srgb@0.0.0/x86_64/code.hex" },
      { name: "write_png_stored", va: 0x403700, file: "catalog/img/write_png_stored@0.0.0/x86_64/code.hex" },
      { name: "write_all",        va: 0x403940, file: "catalog/sys/write_all@0.0.0/x86_64/code.hex" },
      { name: "exit",             va: 0x403980, file: "catalog/sys/exit@0.0.0/x86_64/code.hex" },
    ],
  },
  {
    name: "abyss-caustics",
    w: 1920, h: 1080,
    elf: join(DEMOS_ROOT, "abyss-caustics/abyss-caustics.elf"),
    wsl: "/mnt/c/Users/riyat/Work/ZeroTest/zero-demos/abyss-caustics/abyss-caustics.elf",
    png: join(DEMOS_ROOT, "abyss-caustics/abyss_caustics.png"),
    routines: [
      { name: "noise_grad_2d",    va: 0x403000, file: "catalog/shade/noise_grad_2d@0.0.0/x86_64/code.hex" },
      { name: "fbm_ridged_2d",    va: 0x403280, file: "catalog/shade/fbm_ridged_2d@0.0.0/x86_64/code.hex" },
      { name: "fresnel_schlick",  va: 0x403780, file: "catalog/shade/fresnel_schlick@0.0.0/x86_64/code.hex" },
      { name: "tonemap_aces",     va: 0x403800, file: "catalog/img/tonemap_aces@0.0.0/x86_64/code.hex" },
      { name: "linear_to_srgb",   va: 0x403880, file: "catalog/img/linear_to_srgb@0.0.0/x86_64/code.hex" },
      { name: "write_png_stored", va: 0x403a00, file: "catalog/img/write_png_stored@0.0.0/x86_64/code.hex" },
      { name: "write_all",        va: 0x403c40, file: "catalog/sys/write_all@0.0.0/x86_64/code.hex" },
      { name: "exit",             va: 0x403c80, file: "catalog/sys/exit@0.0.0/x86_64/code.hex" },
    ],
  },
  {
    name: "ferrofluid",
    w: 1920, h: 1080,
    elf: join(DEMOS_ROOT, "ferrofluid/ferrofluid.elf"),
    wsl: "/mnt/c/Users/riyat/Work/ZeroTest/zero-demos/ferrofluid/ferrofluid.elf",
    png: join(DEMOS_ROOT, "ferrofluid/ferrofluid.png"),
    routines: [
      { name: "noise_grad_2d",    va: 0x403000, file: "catalog/shade/noise_grad_2d@0.0.0/x86_64/code.hex" },
      { name: "fresnel_schlick",  va: 0x403280, file: "catalog/shade/fresnel_schlick@0.0.0/x86_64/code.hex" },
      { name: "tonemap_aces",     va: 0x403300, file: "catalog/img/tonemap_aces@0.0.0/x86_64/code.hex" },
      { name: "linear_to_srgb",   va: 0x403380, file: "catalog/img/linear_to_srgb@0.0.0/x86_64/code.hex" },
      { name: "write_png_stored", va: 0x403500, file: "catalog/img/write_png_stored@0.0.0/x86_64/code.hex" },
      { name: "write_all",        va: 0x403740, file: "catalog/sys/write_all@0.0.0/x86_64/code.hex" },
      { name: "exit",             va: 0x403780, file: "catalog/sys/exit@0.0.0/x86_64/code.hex" },
    ],
  },
  {
    name: "fjord-volumetric",
    w: 1920, h: 1080,
    elf: join(DEMOS_ROOT, "fjord-volumetric/fjord-volumetric.elf"),
    wsl: "/mnt/c/Users/riyat/Work/ZeroTest/zero-demos/fjord-volumetric/fjord-volumetric.elf",
    png: join(DEMOS_ROOT, "fjord-volumetric/fjord_volumetric.png"),
    routines: [
      { name: "sky_atmosphere",   va: 0x403000, file: "catalog/shade/sky_atmosphere@0.0.0/x86_64/code.hex" },
      { name: "fbm_ridged_2d",    va: 0x403500, file: "catalog/shade/fbm_ridged_2d@0.0.0/x86_64/code.hex" },
      { name: "fresnel_schlick",  va: 0x403a00, file: "catalog/shade/fresnel_schlick@0.0.0/x86_64/code.hex" },
      { name: "tonemap_aces",     va: 0x403a80, file: "catalog/img/tonemap_aces@0.0.0/x86_64/code.hex" },
      { name: "linear_to_srgb",   va: 0x403b00, file: "catalog/img/linear_to_srgb@0.0.0/x86_64/code.hex" },
      { name: "write_png_stored", va: 0x403c80, file: "catalog/img/write_png_stored@0.0.0/x86_64/code.hex" },
      { name: "write_all",        va: 0x403ec0, file: "catalog/sys/write_all@0.0.0/x86_64/code.hex" },
      { name: "exit",             va: 0x403f00, file: "catalog/sys/exit@0.0.0/x86_64/code.hex" },
    ],
  },
  {
    name: "black-hole-kerr",
    w: 1920, h: 1080,
    elf: join(DEMOS_ROOT, "black-hole-kerr/black-hole-kerr.elf"),
    wsl: "/mnt/c/Users/riyat/Work/ZeroTest/zero-demos/black-hole-kerr/black-hole-kerr.elf",
    png: join(DEMOS_ROOT, "black-hole-kerr/kerr_frame0.png"),
    routines: [
      { name: "fbm_ridged_2d",    va: 0x403000, file: "catalog/shade/fbm_ridged_2d@0.0.0/x86_64/code.hex" },
      { name: "tonemap_aces",     va: 0x403500, file: "catalog/img/tonemap_aces@0.0.0/x86_64/code.hex" },
      { name: "linear_to_srgb",   va: 0x403580, file: "catalog/img/linear_to_srgb@0.0.0/x86_64/code.hex" },
      { name: "write_png_stored", va: 0x403700, file: "catalog/img/write_png_stored@0.0.0/x86_64/code.hex" },
      { name: "write_all",        va: 0x403940, file: "catalog/sys/write_all@0.0.0/x86_64/code.hex" },
      { name: "exit",             va: 0x403980, file: "catalog/sys/exit@0.0.0/x86_64/code.hex" },
    ],
  },
];

// Allow optional dynamic registry extension via JSON file later
const extraFilter = process.argv.slice(2);
const targets = extraFilter.length ? DEMOS.filter((d) => extraFilter.includes(d.name)) : DEMOS;

let pass = 0;
for (const d of targets) {
  const elfInfo = verifyElfWx(d.elf, d.routines);
  const img = verifyPngAndMetrics(d.png, d.w, d.h);
  const det = verifyDeterminism(d.wsl, img.pngSha);
  console.log(
    `PASS ${d.name.padEnd(16)} | ${d.w}x${d.h} | W^X=OK | catalog=${elfInfo.totalCatalogBytes}B (${d.routines.length} routines, SHA-verified) | det=${det} | sha=${img.pngSha} | lum[p05=${img.p05},p50=${img.p50},p95=${img.p95}] contrast=${img.contrast} sat=${img.avgSat} colors=${img.buckets} clipHi=${img.clipHiPct} clipLo=${img.clipLoPct}`,
  );
  pass++;
}
console.log(`\nALL ${pass}/${targets.length} DEMOS PASSED STRICT W^X + CATALOG SHA-256 + PNG CRC32 + DETERMINISM + QUALITY CHECKS.`);
