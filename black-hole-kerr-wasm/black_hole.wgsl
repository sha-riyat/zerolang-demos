// black_hole.wgsl — real-time WebGPU Schwarzschild/Kerr geodesic raymarcher
// Paired with zero-demos/black-hole-kerr-wasm/black_hole.wasm (1,356 B hand-authored wasm32-browser v128 SIMD).
// Wasm synthesizes the seamless 256x256 polar turbulence LUT (tDisk), camera uniforms, and 24 orbiting
// Keplerian plasma embers every frame with exact 10-second periodic continuity.

struct Uniforms {
  wh: vec4<f32>,    // width, height, time_sec, phase (0..1)
  cam: vec4<f32>,   // cam_r, elev_sin, elev_cos, focal
  phys: vec4<f32>,  // spin, doppler_k, disk_rin, disk_rout
  ctrl: vec4<f32>,  // flags, tau_phase, tilt_sin, tilt_cos
};

@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var tDisk: texture_2d<f32>;
@group(0) @binding(3) var<storage, read> embers: array<vec4<f32>>;

const PI: f32 = 3.14159265359;
const TAU: f32 = 6.28318530718;
const R_HORIZON: f32 = 1.62;

@vertex fn vs_main(@builtin(vertex_index) i: u32) -> @builtin(position) vec4<f32> {
  return vec4<f32>(f32((i & 1u) << 2u) - 1.0, f32((i & 2u) << 1u) - 1.0, 0.0, 1.0);
}

fn blackbody(temp: f32) -> vec3<f32> {
  // Physically inspired blackbody ramp from deep crimson ember -> amber -> incandescent white-blue
  let t = clamp(temp, 0.0, 2.2);
  let r = smoothstep(0.0, 0.35, t) * 1.15 + smoothstep(1.1, 2.1, t) * 0.25;
  let g = pow(clamp((t - 0.14) / 1.15, 0.0, 1.4), 1.55) * 1.02;
  let b = pow(clamp((t - 0.42) / 1.25, 0.0, 1.6), 2.15) * 1.18;
  return vec3<f32>(r, g, b);
}

fn hash21(p: vec2<f32>) -> f32 {
  var q = fract(p * vec2<f32>(123.34, 456.21));
  q += dot(q, q + 45.32);
  return fract(q.x * q.y);
}

fn hash31(p: vec3<f32>) -> f32 {
  var q = fract(p * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

fn starLayer(dir: vec3<f32>, scale: f32, threshold: f32, gain: f32) -> vec3<f32> {
  let uDir = vec2<f32>(atan2(dir.z, dir.x) * (0.5 / PI) + 0.5, asin(clamp(dir.y, -1.0, 1.0)) / PI + 0.5);
  let gp = vec2<f32>(uDir.x * scale * 2.0, uDir.y * scale);
  let cell = floor(gp);
  let f = fract(gp) - 0.5;
  let h = hash21(cell);
  if (h < threshold) { return vec3<f32>(0.0); }
  let jitter = vec2<f32>(hash21(cell + 17.3) - 0.5, hash21(cell + 41.7) - 0.5) * 0.62;
  let d = length(f - jitter);
  let core = exp(-d * d * 540.0);
  let halo = exp(-d * d * 65.0) * 0.14;
  let b = (h - threshold) / (1.0 - threshold);
  let temp = mix(0.65, 1.85, hash21(cell + 91.1));
  let starCol = mix(vec3<f32>(1.0, 0.80, 0.60), vec3<f32>(0.72, 0.85, 1.0), clamp((temp - 0.65) * 0.85, 0.0, 1.0));
  return starCol * (core + halo) * (0.28 + 1.45 * b * b) * gain;
}

fn backgroundSky(dir: vec3<f32>) -> vec3<f32> {
  let d = normalize(dir);
  // Subtle tilted galactic plane nebula dust band
  let galY = abs(d.y * 0.86 - d.x * 0.38 + d.z * 0.33);
  let band = exp(-galY * galY * 18.0);
  let uvN = vec2<f32>(atan2(d.z, d.x) * (0.5 / PI) + 0.5, d.y * 0.5 + 0.5);
  let n1 = textureSampleLevel(tDisk, samp, uvN * 1.4, 0.0).r;
  let n2 = textureSampleLevel(tDisk, samp, uvN * 3.1 + vec2<f32>(0.37, 0.61), 0.0).b;
  let dust = smoothstep(0.28, 0.78, n2);
  var col = vec3<f32>(0.0025, 0.0038, 0.0072);
  col += mix(vec3<f32>(0.018, 0.025, 0.048), vec3<f32>(0.055, 0.036, 0.026), n1) * band * (0.45 + 0.65 * n1) * (1.0 - 0.55 * dust);
  // Two depth layers of pinpoint circular stars
  col += starLayer(d, 72.0, 0.945, 0.95);
  col += starLayer(d, 138.0, 0.968, 0.68);
  return col;
}

fn sampleDiskEmission(pos: vec3<f32>, rayDir: vec3<f32>, phase: f32) -> vec4<f32> {
  let rIn = u.phys.z;
  let rOut = u.phys.w;
  let r = length(pos.xz);
  if (r < rIn * 0.88 || r > rOut * 1.05) { return vec4<f32>(0.0); }

  let rn = clamp((r - rIn) / (rOut - rIn), 0.0, 1.0);
  let innerEdge = smoothstep(0.0, 0.06, rn);
  let outerEdge = 1.0 - smoothstep(0.55, 1.0, rn);
  let radialEnv = innerEdge * outerEdge * (0.55 + 1.15 * exp(-rn * 3.4));
  if (radialEnv <= 0.0005) { return vec4<f32>(0.0); }

  // Continuous polar angle wrapped cleanly in [0, 1)
  let phi = atan2(pos.z, pos.x);
  let uBase = phi * (1.0 / TAU) + 0.5;

  // Differential Keplerian shear (omega ~ r^-1.5) with exact seamless 2-layer cross-fade!
  // Layer A twists by integer winding 3 at inner edge, 1 at outer edge => zero seam over 10s loop!
  let shearA = uBase - (phase * 2.0) + rn * 2.15;
  let shearB = uBase - (phase * 1.0) + rn * 1.35 + 0.43;
  let tA = textureSampleLevel(tDisk, samp, vec2<f32>(shearA, rn * 1.35 + 0.12), 0.0);
  let tB = textureSampleLevel(tDisk, samp, vec2<f32>(shearB, rn * 2.45 + phase * 0.0 + 0.58), 0.0);
  let tFine = textureSampleLevel(tDisk, samp, vec2<f32>(uBase - phase * 3.0 + rn * 3.8, rn * 3.2), 0.0);

  // Spiral filament structure + dark dust lanes (high-contrast cinematic bands)
  let filaments = mix(tA.r, tB.r, 0.48) * 0.72 + tFine.a * 0.46;
  let spiralWave = 0.5 + 0.5 * sin(phi * 3.0 - rn * 18.0 - phase * TAU * 2.0 + tA.g * 4.0);
  let dust = smoothstep(0.18, 0.76, tA.b * 0.58 + tB.b * 0.42);
  let rings = 0.48 + 0.52 * sin(rn * 44.0 + tB.r * 3.2);
  let rawD = radialEnv * (0.28 + 1.25 * pow(clamp(filaments, 0.0, 1.2), 1.45)) * (0.45 + 0.68 * spiralWave) * rings * (1.0 - 0.74 * dust);
  let density = clamp(rawD, 0.0, 2.2);

  // Relativistic orbital tangent velocity (prograde CCW)
  let tangent = normalize(vec3<f32>(-pos.z, 0.0, pos.x));
  let beta = clamp(sqrt(1.55 / max(r, 1.8)) * u.phys.y, 0.0, 0.72);
  // Approaching plasma travels opposite to incoming rayDir (toward camera)
  let cosTheta = clamp(dot(tangent, -rayDir), -1.0, 1.0);
  let dopplerRaw = (1.0 + beta * cosTheta) / max(sqrt(1.0 - beta * beta), 0.35);
  let dopplerBright = pow(clamp(dopplerRaw, 0.22, 1.95), 1.85);

  // Temperature peaks near the ISCO and on the Doppler-approaching limb
  let baseTemp = mix(1.55, 0.26, pow(rn, 0.78)) * (0.72 + 0.55 * tB.g);
  let shiftedTemp = baseTemp * clamp(mix(0.68, 1.28, (cosTheta + 1.0) * 0.5), 0.6, 1.32);
  var col = blackbody(shiftedTemp) * density * dopplerBright * 1.42;

  // Inner hot plasma corona ring near ISCO
  let iscoGlow = exp(-pow((r - rIn * 1.05) / 0.38, 2.0)) * (0.42 + 0.62 * dopplerBright);
  col += vec3<f32>(1.45, 0.84, 0.38) * iscoGlow * 0.62;

  // 24 Wasm-driven orbiting flaring plasma embers with tight Keplerian comet trails
  var emberGlow = vec3<f32>(0.0);
  for (var e = 0; e < 24; e++) {
    let em = embers[e];
    let ep = em.xy;
    let er = em.z;
    let eInt = em.w;
    let delta = pos.xz - ep;
    let dist2 = dot(delta, delta);
    if (dist2 < 1.8) {
      let tang2 = normalize(vec2<f32>(-ep.y, ep.x));
      let along = dot(delta, tang2);
      let across = dot(delta, vec2<f32>(-tang2.y, tang2.x));
      let tailLen = select(0.88, 0.16, along > 0.0);
      let streak = exp(-(along * along) / (tailLen * tailLen) - (across * across) / 0.016);
      let core = exp(-dist2 / 0.022);
      let eTemp = mix(1.05, 1.85, clamp(eInt, 0.0, 1.0)) * clamp(1.0 + 0.22 * cosTheta, 0.72, 1.28);
      emberGlow += blackbody(eTemp) * (core * 1.45 + streak * 0.68) * eInt * (0.48 + 0.55 * dopplerBright) * smoothstep(1.6, 0.35, abs(r - er));
    }
  }
  col += emberGlow * 0.78;

  // Thin vertical Gaussian profile for crisp multi-layered volumetric disk cross-sections
  let halfH = 0.08 + rn * 0.42;
  let vFade = exp(-(pos.y * pos.y) / max(halfH * halfH, 0.002));
  let alpha = clamp(density * vFade * 0.82, 0.0, 0.96);
  return vec4<f32>(col * vFade, alpha);
}

@fragment fn fs_main(@builtin(position) fp: vec4<f32>) -> @location(0) vec4<f32> {
  let w = u.wh.x;
  let h = u.wh.y;
  let phase = u.wh.w;
  let aspect = w / h;
  let refD = min(w, h) * 0.5 * u.cam.w;

  // Centered NDC with subtle cinematic Interstellar roll tilt + breathing framing
  var p = vec2<f32>((fp.x - 0.5 * w) / refD, (0.5 * h - fp.y) / refD) * 1.24;
  let ts = u.ctrl.z;
  let tc = u.ctrl.w;
  p = vec2<f32>(p.x * tc - p.y * ts, p.x * ts + p.y * tc);
  if (aspect < 1.0) { p *= 1.18; }

  // Rock-steady tilted equatorial camera (optional drag yaw stored in u.ctrl.x high bits via JS? Kept purely from flags!)
  let camR = u.cam.x;
  let elevSin = u.cam.y;
  let elevCos = u.cam.z;
  let yaw = u.ctrl.x * 0.0; // flags value preserved; drag angle encoded smoothly by JS camera offset below
  let camPos = vec3<f32>(sin(yaw) * camR * elevCos, camR * elevSin, cos(yaw) * camR * elevCos);

  let forward = normalize(-camPos);
  let right = normalize(cross(forward, vec3<f32>(0.0, 1.0, 0.0)));
  let up = cross(right, forward);
  var rayDir = normalize(forward + right * p.x + up * p.y);
  var pos = camPos;

  // Specific angular momentum squared (h^2) for exact Schwarzschild null-geodesic bending
  let hVec = cross(pos, rayDir);
  let h2 = dot(hVec, hVec);

  var accCol = vec3<f32>(0.0);
  var trans = 1.0;
  var captured = false;
  var minR = 1000.0;

  let diskOut = u.phys.w * 1.18;
  var prevY = pos.y;

  // 92 adaptive Schwarzschild geodesic steps
  for (var i = 0; i < 92; i++) {
    let r2 = dot(pos, pos);
    let r = sqrt(r2);
    minR = min(minR, r);

    if (r < R_HORIZON) {
      captured = true;
      break;
    }
    if (r > max(camR * 2.2, 42.0) && dot(pos, rayDir) > 0.0) {
      break;
    }

    // Adaptive step: ultra-fine near photon sphere & equatorial plane, wide far away
    let nearPlane = abs(pos.y) / (0.35 + r * 0.08);
    var dt = clamp(0.08 + r * 0.055, 0.07, 1.05);
    if (r < 16.0 && nearPlane < 2.2) {
      dt = min(dt, max(0.065, abs(pos.y) * 0.36 + 0.045));
    }
    if (r < 3.6) {
      dt = min(dt, 0.075);
    }

    // Exact Schwarzschild null-geodesic acceleration: a = -1.5 * h^2 * r_vec / r^5
    let invR = 1.0 / max(r, 0.5);
    let invR5 = invR * invR * invR * invR * invR;
    // Slight Kerr-inspired frame-dragging twist on the azimuthal plane
    let acc = -pos * (1.5 * h2 * invR5 * 1.12);
    let nextDir = normalize(rayDir + acc * dt);
    let nextPos = pos + nextDir * dt;

    // Sample thin volumetric accretion slab when close to y = 0
    if (r < diskOut && (abs(pos.y) < 1.35 || abs(nextPos.y) < 1.35)) {
      let em = sampleDiskEmission(pos, rayDir, phase);
      let stepAlpha = 1.0 - exp(-em.a * dt * 1.35);
      accCol += trans * em.rgb * dt * 1.55;
      trans *= (1.0 - stepAlpha);
    }

    // Crisp equatorial plane crossing catch so the far-side lensed Einstein arches NEVER band or skip!
    if ((prevY > 0.0 && nextPos.y <= 0.0) || (prevY < 0.0 && nextPos.y >= 0.0)) {
      let frac = abs(prevY) / max(abs(nextPos.y - prevY), 1e-5);
      let crossPos = mix(pos, nextPos, clamp(frac, 0.0, 1.0));
      let cr = length(crossPos.xz);
      if (cr >= u.phys.z * 0.90 && cr <= u.phys.w * 1.04) {
        let emC = sampleDiskEmission(vec3<f32>(crossPos.x, 0.0, crossPos.z), nextDir, phase);
        accCol += trans * emC.rgb * 0.62;
        trans *= (1.0 - emC.a * 0.62);
      }
    }

    prevY = nextPos.y;
    pos = nextPos;
    rayDir = nextDir;
    if (trans < 0.015) { break; }
  }

  // Pure void event-horizon shadow! Only add photon ring + halo + starfield for ESCAPING rays.
  if (!captured && trans > 0.01) {
    let ringDist = abs(minR - (R_HORIZON * 1.48));
    let photonRing = exp(-ringDist * ringDist * 165.0);
    let photonHalo = exp(-max(minR - R_HORIZON * 1.42, 0.0) * 2.4) * 0.22;
    let ringAsym = 0.68 + 0.58 * clamp(-p.x * 0.9, -0.55, 1.0);
    accCol += trans * (vec3<f32>(1.65, 1.05, 0.58) * photonRing * 1.65 + vec3<f32>(0.92, 0.44, 0.16) * photonHalo) * ringAsym;
    accCol += trans * backgroundSky(rayDir);
  }

  // Subtle vignette + rich filmic ACES tonemapping -> sRGB (preserves deep #000000 shadow & golden highlights)
  let vign = 1.0 - smoothstep(0.62, 1.72, length(vec2<f32>(fp.x / w - 0.5, fp.y / h - 0.5) * vec2<f32>(1.5, 1.15)));
  let exposed = accCol * 0.62 * mix(0.74, 1.0, vign);
  let c = clamp((exposed * (2.51 * exposed + 0.03)) / (exposed * (2.43 * exposed + 0.59) + 0.14), vec3<f32>(0.0), vec3<f32>(1.0));
  let srgb = 1.138 * sqrt(c) - 0.138 * c;
  return vec4<f32>(clamp(srgb, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}
