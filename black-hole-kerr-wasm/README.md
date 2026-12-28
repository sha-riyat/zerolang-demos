# `black-hole-kerr-wasm`

Real-time interactive **Schwarzschild/Kerr-inspired black hole** powered by a **`1,356`-byte hand-authored `wasm32-browser` `v128` SIMD** module (`black_hole.wasm`, zero imports, 16-page / `1 MiB` bounded linear memory) paired with a WebGPU geodesic raymarcher (`black_hole.wgsl`).

![black-hole-kerr-wasm live WebGPU render](preview.png)

## Verified WebAssembly Core (`src/wasm32/black_hole.hex`)

- Size: **`1,356` bytes** (`sha256:695b5112645d355e156ab8c5b1c15cc9f79640f1e051354cf2e789f861192d4e`, `gaps: 0`, 5-byte padded LEB128 headers)
- Validation: `zero validate-wasm --wasm black_hole.wasm --target wasm32-browser --require-padded` → **`valid`** (`usesSimd: true`, `allPaddedSizes: true`, `0` imports)
- Static verification: `zero verify-wasm-leaf --wasm black_hole.wasm --target wasm32-browser` → **`verified 7 wasm32 function(s)`**, **`3/3` bounded loops**, **`14` memory ops**, **`552` instructions**, `0` oracle disagreements
- Seamless 10-second loop (`t = 0 ms` vs `t = 10,000 ms`): **`0` differing bytes** across `uniforms` (`64 B`), `tDisk` (`262,144 B`), and `embers` (`384 B`)
- Simulation speed (V8): **`0.0036 ms/frame`** (`15.99 ms` cold init baking the seamless 4-octave `256×256` RGBA8 polar turbulence LUT)

## Run Locally

```sh
python3 -m http.server 8000 --directory black-hole-kerr-wasm
```

Open `http://localhost:8000/` in a WebGPU-capable browser (Chrome, Edge, Safari).

- **`1`** — Default `11.2°` tilted orbit
- **`2`** — Close grazing flyby
- **`3`** — High polar overview
- **`Space`** — Pause / resume the 10-second periodic loop
- Click the bottom-left telemetry pill to expand detailed Wasm/WebGPU metrics
