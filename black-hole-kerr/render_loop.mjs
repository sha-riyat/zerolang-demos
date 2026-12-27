// zero-demos/black-hole-kerr/render_loop.mjs
// Renders 120 unique 640x360 HD frames (24 fps, 5.0s mathematically seamless Keplerian rotation loop!)
// using our pure hand-authored x86-64 W^X ELF64 binary (black-hole-kerr.elf) — zero recompilation per frame!
// Stitches via ffmpeg into:
//   - black_hole_kerr_loop.mp4  (640x360 H.264, crf 17, 6x seamless loop = 30s!)
//   - black_hole_kerr.gif       (480x270 palette-optimized 12fps seamless GIF preview!)
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildKerrElf, writeAnimState } from "./build_and_run.mjs";

const OUT = "C:/Users/riyat/Work/ZeroTest/zero-demos/black-hole-kerr";
const FRAMES_DIR = join(OUT, "frames");
mkdirSync(FRAMES_DIR, { recursive: true });

buildKerrElf();
const baseElf = readFileSync(join(OUT, "black-hole-kerr.elf"));
const tmpElf = join(OUT, "runner.elf");
const wslElf = "/mnt/c/Users/riyat/Work/ZeroTest/zero-demos/black-hole-kerr/runner.elf";

const N_FRAMES = 120; // 5.0s @ 24 fps, mathematically exact integer-orbit seamless loop!
const t0 = performance.now();
for (let f = 0; f < N_FRAMES; f++) {
  const tNorm = f / N_FRAMES;
  const elf = Buffer.from(baseElf);
  writeAnimState(elf, 0x5200, tNorm);
  writeFileSync(tmpElf, elf);
  const png = execFileSync("wsl", ["sh", "-c", `chmod +x '${wslElf}' && '${wslElf}'`], { maxBuffer: 4 * 1024 * 1024 });
  writeFileSync(join(FRAMES_DIR, `frame_${String(f).padStart(3, "0")}.png`), png);
  if ((f + 1) % 20 === 0 || f === 0) {
    const el = ((performance.now() - t0) / 1000).toFixed(1);
    console.log(`Rendered frame ${f + 1}/${N_FRAMES} (t=${tNorm.toFixed(3)}, elapsed=${el}s)`);
  }
}
console.log(`DONE: ${N_FRAMES} unique 640x360 HD frames in ${((performance.now() - t0) / 1000).toFixed(1)}s!`);

const inputPat = join(FRAMES_DIR, "frame_%03d.png");
const mp4Path = join(OUT, "black_hole_kerr_loop.mp4");
const gifPath = join(OUT, "black_hole_kerr.gif");

// 30-second seamless showcase MP4 (6 exact loops x 5s unique cycle, H.264 High@crf17)
execFileSync("ffmpeg", [
  "-y", "-framerate", "24", "-stream_loop", "5", "-i", inputPat,
  "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "17", "-preset", "medium", "-movflags", "+faststart",
  mp4Path,
], { stdio: "inherit" });

// Palette-optimized smooth looping GIF preview (every 2nd frame -> 12fps seamless 5s GIF)
execFileSync("ffmpeg", [
  "-y", "-framerate", "24", "-i", inputPat,
  "-vf", "fps=12,scale=480:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer",
  "-loop", "0",
  gifPath,
], { stdio: "inherit" });

console.log(`VIDEO READY:\n  MP4 (30s seamless 640x360@24fps): ${mp4Path}\n  GIF (5s seamless 480x270@12fps):  ${gifPath}`);
