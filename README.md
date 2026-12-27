# zerolang-demos

High-resolution procedural graphics demos and seamless animations built as **pure hand-authored x86-64 static `W^X` Linux ELF64 binaries** (zero libc, zero compiler, zero assembler) on top of unchanged, cryptographically verified routines from [`vercel-labs/zerolang`](https://github.com/vercel-labs/zerolang).

## Featured Animation — Rotating Schwarzschild/Kerr-style Black Hole

![Rotating Black Hole — Keplerian Differential Spin & Orbiting Plasma Embers](black-hole-kerr/black_hole_kerr.gif)

- **30s seamless H.264 HD MP4** (`640×360 @ 24 fps`, `crf 17`): [`black-hole-kerr/black_hole_kerr_loop.mp4`](black-hole-kerr/black_hole_kerr_loop.mp4)
- **5s seamless GIF preview** (`480×270 @ 12 fps`, `668 KiB`): [`black-hole-kerr/black_hole_kerr.gif`](black-hole-kerr/black_hole_kerr.gif)
- **24 KB `W^X` ELF64** (`5,753 B` hand-authored `caller.hex` + `2,116 B` unchanged verified `zerolang` catalog routines)
- **Rock-steady tilted equatorial camera** (`11.2°`, zero vertical bobbing) inspired by NASA Goddard SVS `#13326` & Sagittarius A\* (JWST)
- **Continuous differential Keplerian rotation** (`ω(r) ∝ r^-3/2`) with exact `C¹` cosine cross-fade (`w = 0.5 - 0.5·cos(2πt)`)
- **24 orbiting plasma embers / flaring knots** (inner orbits whip around `4×` faster than outer orbits, gravitationally lensed over both Einstein arches and Doppler-beamed left vs. right)
- **Loop closure check**: `meanAbsDiff(frame_0, frame_1) = 0.367 / 255` vs `meanAbsDiff(frame_119, frame_0) = 0.370 / 255` (`motion(f0, f30) = 0.946 / 255`)

---

## Gallery — 8 Verified `zerolang` Graphics Demos

| Demo | Preview | Resolution | ELF / Code Accounting | Key Optical / Engine Features |
| --- | :---: | :---: | --- | --- |
| **`black-hole-kerr`** | ![](black-hole-kerr/kerr_frame0.png) | `640×360` | `24 KB` (`5,753 B` caller + `2,116 B` catalog) | 94-step geodesics, differential Keplerian spin, 24 orbiting embers, photon ring, Doppler beaming, bilinear HDR bloom, ACES |
| **`black-hole`** | ![](black-hole/black_hole.png) | `640×360` | `24 KB` (`4,486 B` caller + `2,116 B` catalog) | Schwarzschild double-arch lensing, Einstein pinpoint starfield, asymmetric Doppler beaming ([orbital MP4](black-hole-anim/black_hole_orbit.mp4)) |
| **`fjord-volumetric`** | ![](fjord-volumetric/fjord_volumetric.png) | `640×360` | `24 KB` (`5,581 B` caller + `3,289 B` catalog) | Winding S-curve alpine fjord, volumetric sunset clouds, real secondary mountain reflections in lake, 6-step soft shadows, Rayleigh+Mie sky |
| **`alpine-sunset`** | ![](alpine-sunset/alpine_sunset.png) | `640×360` | `24 KB` (`2,397 B` caller + `3,289 B` catalog) | 56-step raymarched hydraulic-eroded ridged mountains, rippled Fresnel lake, aerial perspective, ACES |
| **`fluid-cosmos`** | ![](fluid-cosmos/fluid_cosmos.png) | `640×360` | `24 KB` (`4,840 B` caller + `3,863 B` catalog) | 2-stage divergence-free curl-noise advection (`noise_grad_2d`), smooth-min (`smin`) obsidian metaball monolith, AA edges, bilinear HDR bloom |
| **`abyss-caustics`** | ![](abyss-caustics/abyss_caustics.png) | `640×360` | `24 KB` (`4,659 B` caller + `2,750 B` catalog) | Per-channel Beer-Lambert absorption, Snell's window, 14-slice volumetric god-rays, chromatic RGB caustics, bioluminescent spores |
| **`ferrofluid`** | ![](ferrofluid/ferrofluid.png) | `640×360` | `24 KB` (`5,351 B` caller + `1,549 B` catalog) | 3D Rosensweig magnetic spikes with rounded tips, zero-diffuse black chrome + softbox strips, optical thin-film interference (`5,234` colors) |
| **`synth-horizon`** | ![](synth-horizon/synth_horizon.png) | `320×180` | `20 KB` (`7,920 B` caller + `1,385 B` catalog) | 100% integer `gfx2d` pipeline using all 7 verified primitives (`fb_clear`, `fb_put_pixel`, `fb_blend`, `fb_hline`, `fb_vline`, `fb_fill_rect`, `fb_stroke_rect`) |

---

## Strict Verification (`verify_demos.mjs`)

Every demo is checked fail-closed by [`verify_demos.mjs`](verify_demos.mjs):
1. **ELF64 `W^X` invariant** — zero `PT_LOAD` segment marked both writable and executable.
2. **Bit-exact SHA-256 verification** — every embedded `zerolang` catalog routine inside each `.elf` matches the source `code.hex` bit for bit.
3. **Strict PNG container check** — signature, `IHDR`, per-chunk CRC32, `IEND`, and full zlib inflate.
4. **HDR image quality telemetry** — luminance percentiles (`p05`, `p50`, `p95`), contrast ratio, saturation, color diversity, clipping.
5. **Exact determinism** — re-running each `.elf` in WSL2 reproduces the exact same PNG SHA-256 digest.

```text
PASS synth-horizon    | 320x180 | W^X=OK | catalog=1385B (10 routines, SHA-verified) | det=true | contrast=182.9 | colors=156
PASS fluid-cosmos     | 640x360 | W^X=OK | catalog=3863B (9 routines, SHA-verified)  | det=true | contrast=140.5 | colors=3985
PASS alpine-sunset    | 640x360 | W^X=OK | catalog=3289B (8 routines, SHA-verified)  | det=true | contrast=173.0 | colors=628
PASS black-hole       | 640x360 | W^X=OK | catalog=2116B (6 routines, SHA-verified)  | det=true | contrast=240.3 | colors=1144
PASS abyss-caustics   | 640x360 | W^X=OK | catalog=2750B (8 routines, SHA-verified)  | det=true | contrast=163.7 | colors=1437
PASS ferrofluid       | 640x360 | W^X=OK | catalog=1549B (7 routines, SHA-verified)  | det=true | contrast=118.6 | colors=5234
PASS fjord-volumetric | 640x360 | W^X=OK | catalog=3289B (8 routines, SHA-verified)  | det=true | contrast=181.3 | colors=970
PASS black-hole-kerr  | 640x360 | W^X=OK | catalog=2116B (6 routines, SHA-verified)  | det=true | contrast=233.0 | colors=783
```

---

## Upstream Contributions to `vercel-labs/zerolang`

### Merged / Integrated
- **#486** → integrated via **#492** (`v0.12.0`)
- **#487** (transparent Windows WSL2 bridge for `guest-exec`) → integrated via **#660** (`v0.14.1`)
- **#817, #818, #819** → integrated via **#828** (`v0.18.2`, `Co-authored-by: sha-riyat`)

### Open Pull Requests
- [**#1202**](https://github.com/vercel-labs/zerolang/pull/1202) — `feat(catalog): add verified SIMD SDF, thin-film iridescence, and HDR bloom threshold bundles` (`shade/sdf_smin`, `shade/sdf_aa_coverage`, `shade/thin_film_irid`, `img/bloom_thresh_vec4`)
- [**#1198**](https://github.com/vercel-labs/zerolang/pull/1198) — `feat(catalog): add paired-ISA gfx2d drawing primitives` (10 x86-64/ARM64 bundles: `fb_blend_u32`, `fb_hline_u32`, `fb_vline_u32`, `fb_fill_rect_u32`, `fb_stroke_rect_u32`)
- [**#1196**](https://github.com/vercel-labs/zerolang/pull/1196) — `Add paired x86-64 and arm64 gfx2d and ui primitive catalog bundles` (8 bundles)
- [**#1191**](https://github.com/vercel-labs/zerolang/pull/1191) — `test: replace new URL(..., import.meta.url).pathname with fileURLToPath`
- [**#1189**](https://github.com/vercel-labs/zerolang/pull/1189) — `fix: resolve GCC -Werror=unused-result warnings and Windows test assertions`
- [**#820**](https://github.com/vercel-labs/zerolang/pull/820) — `feat: add examples/calc (1009-byte zerolang-func-v2 expression calculator)`
- Review contribution on [**#1132**](https://github.com/vercel-labs/zerolang/pull/1132#issuecomment-8117303247) (`native/app-template-win32.c` Windows PE32+ cross-compile & signed payload test)

---

## Reproducing Locally

Requirements: Windows 11 with **WSL2** (for running Linux x86-64 `W^X` ELF64 binaries), **Node.js 22+**, **`ffmpeg`** (for video/GIF encoding), and a checkout of `vercel-labs/zerolang` alongside this repo.

```bash
# Re-render any individual demo
node black-hole-kerr/build_and_run.mjs
node fjord-volumetric/build_and_run.mjs
node fluid-cosmos/build_and_run.mjs

# Re-render the full 120-frame seamless rotating black hole MP4 + GIF
node black-hole-kerr/render_loop.mjs

# Verify all 8 demos (W^X, catalog SHA-256, PNG CRC32, HDR telemetry, determinism)
node verify_demos.mjs
```
