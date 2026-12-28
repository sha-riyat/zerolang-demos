# zerolang-demos

Full HD (`1920×1080`) procedural graphics demos and seamless animations built as **pure hand-authored x86-64 static `W^X` Linux ELF64 binaries** (zero libc, zero compiler, zero assembler) on top of unchanged, cryptographically verified routines from [`vercel-labs/zerolang`](https://github.com/vercel-labs/zerolang).

> Every image below renders at full README width (`838×471 px`, HiDPI downsampled from native **`1920×1080` Full HD**). Click any image to open the full `1920×1080` lossless PNG.

---

## Real-Time WebAssembly + WebGPU — `black-hole-kerr-wasm`

[![black-hole-kerr-wasm live WebGPU render](black-hole-kerr-wasm/preview.png)](black-hole-kerr-wasm/)

Interactive **Schwarzschild/Kerr-inspired black hole** driven by a **`1,356`-byte hand-authored `wasm32-browser` `v128` SIMD** module ([`black-hole-kerr-wasm/black_hole.wasm`](black-hole-kerr-wasm/black_hole.wasm), zero imports, 16-page / `1 MiB` linear memory) paired with a WebGPU geodesic raymarcher ([`black-hole-kerr-wasm/black_hole.wgsl`](black-hole-kerr-wasm/black_hole.wgsl)).

- **Verified by `zero`**: `validate-wasm --require-padded` ✅, `verify-wasm-leaf` (`7/7` functions, `3/3` bounded loops, `552` instructions, `0` disagreements) ✅
- **Seamless 10-second loop**: `0` differing bytes (`t = 0 ms` vs `t = 10,000 ms`) across `uniforms`, `tDisk` (`256×256` RGBA8 LUT), and `24` orbiting Keplerian plasma embers
- **Simulation cost**: **`0.0036 ms/frame`** in V8 (`15.99 ms` cold LUT bake) · Controls: **`1`** Orbit, **`2`** Grazing, **`3`** Polar, **`Space`** Pause · [README](black-hole-kerr-wasm/README.md)

---

## Featured Animation — Rotating Schwarzschild/Kerr-style Black Hole

[![Rotating Black Hole — Keplerian Differential Spin & Orbiting Plasma Embers](black-hole-kerr/black_hole_kerr.gif)](black-hole-kerr/black_hole_kerr_loop.mp4)

**Rock-steady tilted equatorial camera (`11.2°`, zero vertical bobbing)** inspired by NASA Goddard SVS `#13326` & Sagittarius A\* (JWST). Features continuous differential Keplerian spin (`ω(r) ∝ r^-3/2`) with exact `C¹` cosine cross-fade, **24 orbiting plasma embers** lensed over both Einstein arches, Doppler beaming (white-gold approaching vs deep crimson receding), and a crisp photon ring.

- **30s seamless H.264 MP4** (`640×360 @ 24 fps`, `crf 17`): [`black-hole-kerr/black_hole_kerr_loop.mp4`](black-hole-kerr/black_hole_kerr_loop.mp4)
- **Full-width seamless GIF preview** (`840×472 @ 12 fps`): [`black-hole-kerr/black_hole_kerr.gif`](black-hole-kerr/black_hole_kerr.gif)
- **Loop closure check**: `meanAbsDiff(frame_0, frame_1) = 0.367 / 255` vs `meanAbsDiff(frame_119, frame_0) = 0.370 / 255`

---

## Full HD `1920×1080` Gallery

| Demo | Native Resolution | ELF / Code | Quick Jump |
| --- | --- | --- | --- |
| `black-hole-kerr` | `1920×1080` | `24 KB` (`5,753 B` caller + `2,116 B` catalog) | [View](#black-hole-kerr) |
| `black-hole` | `1920×1080` | `24 KB` (`4,486 B` caller + `2,116 B` catalog) | [View](#black-hole) · [Orbital MP4](black-hole-anim/black_hole_orbit.mp4) |
| `fjord-volumetric` | `1920×1080` | `24 KB` (`5,581 B` caller + `3,289 B` catalog) | [View](#fjord-volumetric) |
| `alpine-sunset` | `1920×1080` | `24 KB` (`2,397 B` caller + `3,289 B` catalog) | [View](#alpine-sunset) |
| `fluid-cosmos` | `1920×1080` | `24 KB` (`4,840 B` caller + `3,863 B` catalog) | [View](#fluid-cosmos) |
| `abyss-caustics` | `1920×1080` | `24 KB` (`4,659 B` caller + `2,750 B` catalog) | [View](#abyss-caustics) |
| `ferrofluid` | `1920×1080` | `24 KB` (`5,351 B` caller + `1,549 B` catalog) | [View](#ferrofluid) |
| `synth-horizon` | `320×180` (`1920×1080` 6× nearest) | `20 KB` (`7,920 B` caller + `1,385 B` catalog) | [View](#synth-horizon) |

---

### `black-hole-kerr`

[![black-hole-kerr 1920x1080](black-hole-kerr/kerr_frame0.png)](black-hole-kerr/kerr_frame0.png)

Native **`1920×1080`** still from the **`24 KB` `W^X` ELF64** rotating black hole engine (`94` geodesic steps, differential Keplerian spin, `24` trailing plasma embers, `480×270` bilinear HDR bloom, ACES + sRGB).

---

### `fjord-volumetric`

[![fjord-volumetric 1920x1080](fjord-volumetric/fjord_volumetric.png)](fjord-volumetric/fjord_volumetric.png)

Native **`1920×1080`** winding S-curve alpine fjord with volumetric sunset clouds (Mie silver lining), **real secondary raymarched mountain reflections in the lake**, `6`-step directional soft shadows, Rayleigh+Mie atmosphere, and `ACES` tone mapping.

---

### `fluid-cosmos`

[![fluid-cosmos 1920x1080](fluid-cosmos/fluid_cosmos.png)](fluid-cosmos/fluid_cosmos.png)

Native **`1920×1080`** 2-stage divergence-free curl-noise fluid (`shade/noise_grad_2d` + `shade/fbm_ridged_2d`) with molten gold specular veins, smooth-min (`smin`) obsidian liquid-mercury monolith orbs, analytic AA edges, bilinear HDR bloom, and ACES.

---

### `black-hole`

[![black-hole 1920x1080](black-hole/black_hole.png)](black-hole/black_hole.png)

Native **`1920×1080`** Schwarzschild gravitational lensing with double Einstein arches, pinpoint circular background starfield, asymmetric Doppler beaming, and 2-pass bilinear HDR bloom.

---

### `abyss-caustics`

[![abyss-caustics 1920x1080](abyss-caustics/abyss_caustics.png)](abyss-caustics/abyss_caustics.png)

Native **`1920×1080`** underwater scene featuring per-channel Beer-Lambert spectral absorption, rippled overhead Snell's window, `14`-slice volumetric god-rays, chromatic-dispersed RGB caustic web, and circular bioluminescent micro-spores.

---

### `ferrofluid`

[![ferrofluid 1920x1080](ferrofluid/ferrofluid.png)](ferrofluid/ferrofluid.png)

Native **`1920×1080`** 3D raymarched Rosensweig magnetic spike crown with surface-tension rounded tips, zero-diffuse black chrome sculpted by studio softbox strips, and optical thin-film interference fringes driven by `(1 - N.y)²` and `fresnel_schlick`.

---

### `alpine-sunset`

[![alpine-sunset 1920x1080](alpine-sunset/alpine_sunset.png)](alpine-sunset/alpine_sunset.png)

Native **`1920×1080`** raymarched hydraulic-eroded ridged mountain valley (`56` steps + `4×` binary refinement), rippled Fresnel mirror lake, physical Rayleigh+Mie sky, and delicate golden-hour aerial perspective.

---

### `synth-horizon`

[![synth-horizon 1920x1080 nearest-neighbor](synth-horizon/synth_horizon_1080p.png)](synth-horizon/synth_horizon_1080p.png)

Pure integer `gfx2d` retro-futuristic poster rendered natively at `320×180` (displayed `6×` nearest-neighbor at `1920×1080` to keep crisp pixel-art edges) using all **7** verified `gfx2d` primitives (`fb_clear_u32`, `fb_put_pixel_u32`, `fb_blend_u32`, `fb_hline_u32`, `fb_vline_u32`, `fb_fill_rect_u32`, `fb_stroke_rect_u32`).

---

## Strict Verification (`verify_demos.mjs`)

Every ELF64 binary is verified fail-closed by [`verify_demos.mjs`](verify_demos.mjs):
1. **ELF64 `W^X` invariant** — zero `PT_LOAD` segment marked both writable and executable.
2. **Bit-exact SHA-256 verification** — every embedded `zerolang` catalog routine matches source `code.hex` bit for bit.
3. **Strict PNG container check** — signature, `IHDR`, per-chunk CRC32, `IEND`, and full zlib inflate.
4. **HDR image quality telemetry** — luminance percentiles (`p05`, `p50`, `p95`), contrast, saturation, color diversity, clipping.
5. **Exact determinism** — re-running each `.elf` in WSL2 reproduces the exact same PNG SHA-256 digest.

---

## Upstream Contributions to `vercel-labs/zerolang`

### Merged / Integrated
- **#486** → integrated via **#492** (`v0.12.0`)
- **#487** (transparent Windows WSL2 bridge for `guest-exec`) → integrated via **#660** (`v0.14.1`)
- **#817, #818, #819** → integrated via **#828** (`v0.18.2`, `Co-authored-by: sha-riyat`)

### Open Pull Requests
- [**#1400**](https://github.com/vercel-labs/zerolang/pull/1400) — `feat(catalog): add hand-authored gfx2d-wasm, shade-wasm, and img-wasm bundles` (6 verified Wasm32 routines, including `v128` SIMD `bloom_thresh_vec4`, 27 cases)
- [**#1399**](https://github.com/vercel-labs/zerolang/pull/1399) — `feat(wasm): forward simd, memory64, threads, and feature flags in evaluateWasmLifecycleGate`
- [**#1398**](https://github.com/vercel-labs/zerolang/pull/1398) — `fix(wasm): provision imported linear memory in zero profile --wasm`
- [**#1204**](https://github.com/vercel-labs/zerolang/pull/1204) — `feat(catalog): add verified SIMD optics and post-processing bundles` (`shade/beer_lambert`, `shade/doppler_beaming`, `shade/blackbody_ramp`, `img/film_grain_hash`)
- [**#1202**](https://github.com/vercel-labs/zerolang/pull/1202) — `feat(catalog): add verified SIMD SDF, thin-film iridescence, and HDR bloom threshold bundles`
- [**#1198**](https://github.com/vercel-labs/zerolang/pull/1198) — `feat(catalog): add paired-ISA gfx2d drawing primitives` (10 x86-64/ARM64 bundles)
- [**#1196**](https://github.com/vercel-labs/zerolang/pull/1196) — `Add paired x86-64 and arm64 gfx2d and ui primitive catalog bundles` (8 bundles)
- [**#1191**](https://github.com/vercel-labs/zerolang/pull/1191) — `test: replace new URL(..., import.meta.url).pathname with fileURLToPath`
- [**#1189**](https://github.com/vercel-labs/zerolang/pull/1189) — `fix: resolve GCC -Werror=unused-result warnings and Windows test assertions`
- [**#820**](https://github.com/vercel-labs/zerolang/pull/820) — `feat: add examples/calc (1009-byte zerolang-func-v2 expression calculator)`
- Review contribution on [**#1132**](https://github.com/vercel-labs/zerolang/pull/1132#issuecomment-8117303247) (`native/app-template-win32.c` Windows PE32+ cross-compile & signed payload test)

---

## Reproducing Locally

Requirements: Windows 11 with **WSL2**, **Node.js 22+**, **`ffmpeg`**, and a checkout of `vercel-labs/zerolang` alongside this repo.

```bash
# Re-render any individual Full HD 1920x1080 demo
node black-hole-kerr/build_and_run.mjs
node fjord-volumetric/build_and_run.mjs
node fluid-cosmos/build_and_run.mjs

# Verify all 8 demos (W^X, catalog SHA-256, PNG CRC32, HDR telemetry, determinism)
node verify_demos.mjs
```
