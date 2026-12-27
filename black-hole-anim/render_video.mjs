// zero-demos/black-hole-anim/render_video.mjs
// Renders a smooth 24-frame cinematic orbit animation of our pure hand-authored x86-64 Schwarzschild black hole
// by patching ONLY camera & plasma-phase floats inside the verified W^X ELF64's .rodata per frame (ZERO recompilation!),
// then stitches all 24 lossless PNG frames into H.264 MP4 + palette-optimized animated GIF via ffmpeg.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = "C:/Users/riyat/Work/ZeroTest/zero-demos/black-hole-anim";
const FRAMES_DIR = join(OUT, "frames");
mkdirSync(FRAMES_DIR, { recursive: true });

const SRC_ELF = "C:/Users/riyat/Work/ZeroTest/zero-demos/black-hole/black-hole.elf";
const baseElf = readFileSync(SRC_ELF);

// Exact .rodata slot offsets in black-hole.elf (file offset 0x5200 = VA_SCENE 0x405200):
const SCENE_OFF = 0x5200;
// Slot 0: cam_pos, Slot 1: cam_right, Slot 2: cam_up, Slot 3: cam_fwd
// Slot 24: swirl_k, Slot 25: radial_f
const N_FRAMES = 24;
const writeVec4 = (buf, slot, x, y, z, w = 0) => {
  const o = SCENE_OFF + slot * 16;
  buf.writeFloatLE(x, o); buf.writeFloatLE(y, o + 4);
  buf.writeFloatLE(z, o + 8); buf.writeFloatLE(w, o + 12);
};
const writeScalar = (buf, slot, v) => writeVec4(buf, slot, v, v, v, v);

const t0 = performance.now();
for (let f = 0; f < N_FRAMES; f++) {
  const phase = (f / N_FRAMES) * Math.PI * 2;
  // Gentle cinematic pitch oscillation + subtle orbital drift around the black hole!
  const radius = 11.4 + 0.55 * Math.sin(phase);
  const elev = 0.08 + 0.14 * Math.sin(phase); // sweeps smoothly across the orbital plane!
  const az = 0.12 * Math.sin(phase);
  const cy = Math.sin(elev) * radius;
  const cx = Math.sin(az) * Math.cos(elev) * radius;
  const cz = -Math.cos(az) * Math.cos(elev) * radius;
  // Orthonormal camera basis looking straight at origin (0,0,0)
  const fl = Math.hypot(-cx, -cy, -cz);
  const fx = -cx / fl, fy = -cy / fl, fz = -cz / fl;
  const rl = Math.hypot(fz, 0, -fx);
  const rx = fz / rl, ry = 0, rz = -fx / rl;
  const ux = fy * rz - fz * ry;
  const uy = fz * rx - fx * rz;
  const uz = fx * ry - fy * rx;

  const elf = Buffer.from(baseElf);
  writeVec4(elf, 0, cx, cy, cz, 0);
  writeVec4(elf, 1, rx, ry, rz, 0);
  writeVec4(elf, 2, ux, uy, uz, 0);
  writeVec4(elf, 3, fx, fy, fz, 0);
  // Subtle plasma pulsation / swirl drift (slot 32 = swirl_k, slot 33 = radial_f)
  writeScalar(elf, 32, 6.8 + 0.85 * Math.cos(phase));
  writeScalar(elf, 33, 3.10 + 0.35 * Math.sin(phase));

  const tmpElf = join(OUT, "frame_runner.elf");
  writeFileSync(tmpElf, elf);
  const wslElf = "/mnt/c/Users/riyat/Work/ZeroTest/zero-demos/black-hole-anim/frame_runner.elf";
  const png = execFileSync("wsl", ["sh", "-c", `chmod +x '${wslElf}' && '${wslElf}'`], { maxBuffer: 4 * 1024 * 1024 });
  const framePath = join(FRAMES_DIR, `frame_${String(f).padStart(3, "0")}.png`);
  writeFileSync(framePath, png);
  if ((f + 1) % 6 === 0 || f === 0) console.log(`Rendered frame ${f + 1}/${N_FRAMES} (elev=${elev.toFixed(3)}, dist=${radius.toFixed(2)})`);
}
const renderSec = ((performance.now() - t0) / 1000).toFixed(1);
console.log(`All ${N_FRAMES} 640x360 HD frames rendered in ${renderSec}s!`);

// Stitch into silky H.264 MP4 (12fps seamless loop x2) + palette-optimized animated GIF via ffmpeg
const mp4Path = join(OUT, "black_hole_orbit.mp4");
const gifPath = join(OUT, "black_hole_orbit.gif");
const inputPat = join(FRAMES_DIR, "frame_%03d.png");
execFileSync("ffmpeg", [
  "-y", "-framerate", "12", "-stream_loop", "1", "-i", inputPat,
  "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "medium", "-movflags", "+faststart",
  mp4Path,
], { stdio: "inherit" });
execFileSync("ffmpeg", [
  "-y", "-framerate", "12", "-i", inputPat,
  "-vf", "fps=12,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer",
  "-loop", "0",
  gifPath,
], { stdio: "inherit" });
console.log(`VIDEO READY:\n  MP4: ${mp4Path}\n  GIF: ${gifPath}`);
