// zero-demos/synth-horizon/build_and_run.mjs
// Pure hand-authored x86-64 static W^X ELF64 binary using verified zerolang gfx2d catalog bundles.
// Renders a 320x180 Synthwave Horizon + Editorial Glass HUD poster directly to PNG via stdout.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const REPO = "C:/Users/riyat/Work/ZeroTest/zerolang";
const OUT = "C:/Users/riyat/Work/ZeroTest/zero-demos/synth-horizon";
mkdirSync(OUT, { recursive: true });

const W = 320;
const H = 180;
const COUNT = W * H; // 57600 pixels
const HORIZON_Y = 104;

// Minimal exact hand-encoded x86-64 emitter (zero compiler/assembler)
class Asm {
  constructor() { this.ops = []; }
  label(name) { this.ops.push({ label: name }); }
  raw(bytes, comment) { this.ops.push({ bytes, comment }); }
  imm32(n) { const b = Buffer.alloc(4); b.writeInt32LE(n | 0, 0); return [...b]; }
  imm64(n) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n), 0); return [...b]; }
  rel32(opBytes, target, comment) { this.ops.push({ bytes: [...opBytes, 0, 0, 0, 0], rel32: target, comment }); }
  callAbs(addr, comment) { this.rel32([0xe8], { abs: addr }, comment); }
  jmp(target, comment = `jmp ${target}`) { this.rel32([0xe9], target, comment); }
  jcc(cc, target, comment) { this.rel32([0x0f, cc], target, comment); }
  // 0x84=je, 0x85=jne, 0x82=jb, 0x83=jae, 0x86=jbe, 0x87=ja, 0x8c=jl, 0x8d=jge, 0x8e=jle, 0x8f=jg
  build(baseVa) {
    let off = 0;
    const labels = new Map();
    for (const op of this.ops) {
      if (op.label) { labels.set(op.label, baseVa + off); continue; }
      off += op.bytes.length;
    }
    const bytes = [];
    const lines = [];
    off = 0;
    for (const op of this.ops) {
      if (op.label) continue;
      const bs = [...op.bytes];
      if (op.rel32 !== undefined) {
        const tgt = typeof op.rel32 === "object" ? op.rel32.abs : labels.get(op.rel32);
        if (tgt === undefined) throw new Error(`Missing label: ${op.rel32}`);
        const disp = tgt - (baseVa + off + bs.length);
        const dv = Buffer.alloc(4); dv.writeInt32LE(disp, 0);
        for (let i = 0; i < 4; i++) bs[bs.length - 4 + i] = dv[i];
      }
      bytes.push(...bs);
      const hex = bs.map((x) => x.toString(16).padStart(2, "0")).join(" ");
      lines.push(`${off.toString(16).padStart(4, "0")}: ${hex.padEnd(28)} ; ${op.comment}`);
      off += bs.length;
    }
    return { bytes: Buffer.from(bytes), hexText: lines.join("\n") + "\n" };
  }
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
function loadGitHex(refPath) {
  const txt = execFileSync("git", ["-C", REPO, "show", refPath], { encoding: "utf8" });
  return parseHexText(txt);
}
function loadFileHex(relPath) {
  return parseHexText(readFileSync(join(REPO, relPath), "utf8"));
}

// Memory layout:
// 0x400000: ELF headers (4KB, R)
// 0x401000: .text (caller + verified catalog routines, 4KB, RX)
// 0x402000: .rodata (scene table: stars, buildings, rects, colors, 4KB, R)
// 0x403000: .bss (RW, 1MB):
//   0x403000: fb_u32  (320*180*4 = 230,400 B = 0x38400)
//   0x440000: rgb8    (320*180*3 = 172,800 B = 0x2a300)
//   0x470000: png_buf (262,144 B = 0x40000)

const VA_TEXT = 0x401000;
const VA_RO = 0x404000;
const VA_FB = 0x405000;
const VA_RGB = 0x442000;
const VA_PNG = 0x472000;

// Verified catalog routine placements (strictly unchanged bytes from zerolang + our gfx2d PRs)
const routines = [
  { name: "fb_clear_u32",       va: 0x403000, bytes: loadFileHex("catalog/gfx2d/fb_clear_u32@0.0.0/x86_64/code.hex") },
  { name: "fb_put_pixel_u32",   va: 0x403040, bytes: loadGitHex("origin/feat/catalog-gfx2d-ui-primitives:catalog/gfx2d/fb_put_pixel_u32@0.0.0/x86_64/code.hex") },
  { name: "fb_blend_u32",       va: 0x403080, bytes: loadGitHex("origin/feat/catalog-gfx2d-drawing:catalog/gfx2d/fb_blend_u32@0.0.0/x86_64/code.hex") },
  { name: "fb_hline_u32",       va: 0x403140, bytes: loadGitHex("origin/feat/catalog-gfx2d-drawing:catalog/gfx2d/fb_hline_u32@0.0.0/x86_64/code.hex") },
  { name: "fb_vline_u32",       va: 0x403180, bytes: loadGitHex("origin/feat/catalog-gfx2d-drawing:catalog/gfx2d/fb_vline_u32@0.0.0/x86_64/code.hex") },
  { name: "fb_fill_rect_u32",   va: 0x4031c0, bytes: loadGitHex("origin/feat/catalog-gfx2d-drawing:catalog/gfx2d/fb_fill_rect_u32@0.0.0/x86_64/code.hex") },
  { name: "fb_stroke_rect_u32", va: 0x403280, bytes: loadGitHex("origin/feat/catalog-gfx2d-drawing:catalog/gfx2d/fb_stroke_rect_u32@0.0.0/x86_64/code.hex") },
  { name: "write_png_stored",   va: 0x403400, bytes: loadFileHex("catalog/img/write_png_stored@0.0.0/x86_64/code.hex") },
  { name: "write_all",          va: 0x403640, bytes: loadFileHex("catalog/sys/write_all@0.0.0/x86_64/code.hex") },
  { name: "exit",               va: 0x403680, bytes: loadFileHex("catalog/sys/exit@0.0.0/x86_64/code.hex") },
];
const R = Object.fromEntries(routines.map((r) => [r.name, r.va]));

// Scene data in .rodata (only data tables — all drawing done by verified gfx2d routines!)
const roBuf = Buffer.alloc(0x1000);
// Deterministic stars table: 72 stars {u16 x, u16 y, u32 color}
let rng = 0x1337c0de >>> 0;
const nextRng = () => { rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5; return rng >>> 0; };
const STAR_OFF = 0x000;
const N_STARS = 72;
for (let i = 0; i < N_STARS; i++) {
  const x = nextRng() % W;
  const y = nextRng() % (HORIZON_Y - 14);
  const bright = 135 + (nextRng() % 120);
  const tint = nextRng() % 4;
  const col = tint === 0
    ? ((bright << 16) | (bright << 8) | 255)
    : tint === 1
    ? ((255 << 16) | (Math.min(255, bright + 10) << 8) | bright)
    : ((bright << 16) | (Math.min(255, bright + 25) << 8) | Math.min(255, bright + 30));
  roBuf.writeUInt16LE(x, STAR_OFF + i * 8);
  roBuf.writeUInt16LE(y, STAR_OFF + i * 8 + 2);
  roBuf.writeUInt32LE(col, STAR_OFF + i * 8 + 4);
}
// Skyline buildings table: {u16 x, u16 y, u16 w, u16 h, u32 bodyCol, u32 rimCol}
const BLDG_OFF = 0x300;
const buildings = [
  // Back atmospheric layer (cool indigo-purple)
  [0, 66, 22, 38, 0x15102b, 0x3a2468],
  [20, 56, 18, 48, 0x140e29, 0x452878],
  [36, 72, 26, 32, 0x181130, 0x482a7a],
  [60, 62, 16, 42, 0x150f2b, 0x522e84],
  [74, 78, 22, 26, 0x1a1334, 0x5e3088],
  [222, 74, 24, 30, 0x1a1334, 0x5e3088],
  [244, 58, 18, 46, 0x150f2b, 0x522e84],
  [260, 68, 26, 36, 0x181130, 0x482a7a],
  [284, 52, 20, 52, 0x140e29, 0x452878],
  [302, 64, 18, 40, 0x15102b, 0x3a2468],
  // Foreground dark obsidian towers with neon rims
  [4, 74, 16, 30, 0x0b0816, 0xff2a85],
  [18, 62, 22, 42, 0x090612, 0x00f0ff],
  [42, 82, 18, 22, 0x0c0918, 0xff2a85],
  [58, 70, 14, 34, 0x0a0714, 0x00e5ff],
  [248, 66, 16, 38, 0x0a0714, 0x00e5ff],
  [264, 80, 20, 24, 0x0c0918, 0xff2a85],
  [282, 58, 22, 46, 0x090612, 0x00f0ff],
  [304, 72, 16, 32, 0x0b0816, 0xff2a85],
];
for (let i = 0; i < buildings.length; i++) {
  const [x, y, w, h, bc, rc] = buildings[i];
  const p = BLDG_OFF + i * 16;
  roBuf.writeUInt16LE(x, p); roBuf.writeUInt16LE(y, p + 2);
  roBuf.writeUInt16LE(w, p + 4); roBuf.writeUInt16LE(h, p + 6);
  roBuf.writeUInt32LE(bc, p + 8); roBuf.writeUInt32LE(rc, p + 12);
}

// Hand-encoded x86-64 caller (strictly calling verified gfx2d bundles!)
// Callee-saved regs used safely:
// r12 = VA_FB, r13 = loop row y / counter, r14 = temp / color, r15 = temp / idx
const a = new Asm();
const movRegImm64 = (op, val, c) => a.raw([...op, ...a.imm64(val)], c);
const movRegImm32 = (op, val, c) => a.raw([...op, ...a.imm32(val)], c);

// Prologue: keep rsp 16-byte aligned (entry rsp is 16-aligned on Linux ELF start)
a.raw([0x48, 0x83, 0xec, 0x28], "sub rsp, 40");
movRegImm64([0x49, 0xbc], VA_FB, "mov r12, VA_FB");

// 1. Clear framebuffer to deep void indigo (0x090614)
a.raw([0x4c, 0x89, 0xe7], "mov rdi, r12");
movRegImm32([0xbe], COUNT, "mov esi, COUNT");
movRegImm32([0xba], 0x090614, "mov edx, 0x090614");
a.callAbs(R.fb_clear_u32, "call fb_clear_u32");

// 2. Sky vertical gradient (y = 0 .. HORIZON_Y-1) using fb_blend_u32 + fb_hline_u32
a.raw([0x45, 0x31, 0xed], "xor r13d, r13d (y=0)");
a.label("sky_loop");
// alpha = (y * 255) / HORIZON_Y
a.raw([0x44, 0x89, 0xe8], "mov eax, r13d");
movRegImm32([0xb9], 255, "mov ecx, 255");
a.raw([0x0f, 0xaf, 0xc1], "imul eax, ecx");
a.raw([0x31, 0xd2], "xor edx, edx");
movRegImm32([0xb9], HORIZON_Y, "mov ecx, HORIZON_Y");
a.raw([0xf7, 0xf1], "div ecx");
a.raw([0x89, 0xc2], "mov edx, eax (alpha)");
movRegImm32([0xbf], 0x0b0520, "mov edi, 0x0b0520 (zenith midnight)");
movRegImm32([0xbe], 0xd91f78, "mov esi, 0xd91f78 (horizon magenta glow)");
a.callAbs(R.fb_blend_u32, "call fb_blend_u32");
a.raw([0x41, 0x89, 0xc0], "mov r8d, eax (blended color)");
a.raw([0x4c, 0x89, 0xe7], "mov rdi, r12");
movRegImm32([0xbe], COUNT, "mov esi, COUNT");
a.raw([0x44, 0x89, 0xea], "mov edx, r13d");
a.raw([0x69, 0xd2, ...a.imm32(W)], "imul edx, edx, W");
movRegImm32([0xb9], W, "mov ecx, W");
a.callAbs(R.fb_hline_u32, "call fb_hline_u32");
a.raw([0x41, 0xff, 0xc5], "inc r13d");
a.raw([0x41, 0x81, 0xfd, ...a.imm32(HORIZON_Y)], "cmp r13d, HORIZON_Y");
a.jcc(0x82, "sky_loop", "jb sky_loop");

// Subtle upper violet-to-cyan horizon atmospheric wash band (y=72..103)
a.raw([0x41, 0xbd, ...a.imm32(72)], "mov r13d, 72");
a.label("haze_loop");
a.raw([0x44, 0x89, 0xe8], "mov eax, r13d");
a.raw([0x83, 0xe8, 72], "sub eax, 72");
a.raw([0xc1, 0xe0, 0x02], "shl eax, 2 (0..124)");
a.raw([0x89, 0xc2], "mov edx, eax");
movRegImm32([0xbf], 0x2a0f44, "mov edi, 0x2a0f44");
movRegImm32([0xbe], 0xff5e7e, "mov esi, 0xff5e7e");
a.callAbs(R.fb_blend_u32, "call fb_blend_u32");
// Blend softly over existing row color
a.raw([0x41, 0x89, 0xc6], "mov r14d, eax");
a.raw([0x44, 0x89, 0xe8], "mov eax, r13d");
a.raw([0x69, 0xc0, ...a.imm32(W)], "imul eax, eax, W");
a.raw([0x41, 0x8b, 0x3c, 0x84], "mov edi, [r12+rax*4]");
a.raw([0x44, 0x89, 0xf6], "mov esi, r14d");
movRegImm32([0xba], 110, "mov edx, 110");
a.callAbs(R.fb_blend_u32, "call fb_blend_u32");
a.raw([0x41, 0x89, 0xc0], "mov r8d, eax");
a.raw([0x4c, 0x89, 0xe7], "mov rdi, r12");
movRegImm32([0xbe], COUNT, "mov esi, COUNT");
a.raw([0x44, 0x89, 0xea], "mov edx, r13d");
a.raw([0x69, 0xd2, ...a.imm32(W)], "imul edx, edx, W");
movRegImm32([0xb9], W, "mov ecx, W");
a.callAbs(R.fb_hline_u32, "call fb_hline_u32");
a.raw([0x41, 0xff, 0xc5], "inc r13d");
a.raw([0x41, 0x81, 0xfd, ...a.imm32(HORIZON_Y)], "cmp r13d, HORIZON_Y");
a.jcc(0x82, "haze_loop", "jb haze_loop");

// 3. Draw 72 stars with fb_put_pixel_u32
movRegImm64([0x49, 0xbf], VA_RO + STAR_OFF, "mov r15, stars_ptr");
movRegImm32([0x41, 0xbd], N_STARS, "mov r13d, N_STARS");
a.label("star_loop");
a.raw([0x4c, 0x89, 0xe7], "mov rdi, r12");
movRegImm32([0xbe], COUNT, "mov esi, COUNT");
movRegImm32([0xba], W, "mov edx, W");
a.raw([0x41, 0x0f, 0xb7, 0x0f], "movzx ecx, word [r15] (x)");
a.raw([0x45, 0x0f, 0xb7, 0x47, 0x02], "movzx r8d, word [r15+2] (y)");
a.raw([0x45, 0x8b, 0x4f, 0x04], "mov r9d, dword [r15+4] (color)");
a.callAbs(R.fb_put_pixel_u32, "call fb_put_pixel_u32");
a.raw([0x49, 0x83, 0xc7, 0x08], "add r15, 8");
a.raw([0x41, 0xff, 0xcd], "dec r13d");
a.jcc(0x85, "star_loop", "jne star_loop");

// 4. Giant glowing retro sun disc (center 160, 74, radius 44) with horizontal scan cutouts!
// Outer soft halo glow first (alpha-blended rings)
a.raw([0x41, 0xbd, ...a.imm32(20)], "mov r13d, 20 (y=20..103)");
a.label("halo_loop");
a.raw([0x44, 0x89, 0xe8], "mov eax, r13d");
a.raw([0x83, 0xe8, 74], "sub eax, 74 (dy)");
a.raw([0x0f, 0xaf, 0xc0], "imul eax, eax (dy^2)");
a.raw([0xbb, ...a.imm32(58 * 58)], "mov ebx, 3364 (R_halo^2)");
a.raw([0x29, 0xc3], "sub ebx, eax (dx_max^2)");
a.jcc(0x8e, "halo_next", "jle halo_next");
// Integer sqrt via sse2 sqrtsd -> cvttsd2si
a.raw([0xf2, 0x0f, 0x2a, 0xc3], "cvtsi2sd xmm0, ebx");
a.raw([0xf2, 0x0f, 0x51, 0xc0], "sqrtsd xmm0, xmm0");
a.raw([0xf2, 0x44, 0x0f, 0x2c, 0xf0], "cvttsd2si r14d, xmm0 (half_w)");
a.raw([0x45, 0x85, 0xf6], "test r14d, r14d");
a.jcc(0x8e, "halo_next", "jle halo_next");
// Sample background at (160, y) and blend magenta-orange glow (alpha=48)
a.raw([0x44, 0x89, 0xe8], "mov eax, r13d");
a.raw([0x69, 0xc0, ...a.imm32(W)], "imul eax, eax, W");
a.raw([0x05, ...a.imm32(160)], "add eax, 160");
a.raw([0x41, 0x8b, 0x3c, 0x84], "mov edi, [r12+rax*4]");
movRegImm32([0xbe], 0xff428a, "mov esi, 0xff428a");
movRegImm32([0xba], 46, "mov edx, 46");
a.callAbs(R.fb_blend_u32, "call fb_blend_u32");
a.raw([0x41, 0x89, 0xc0], "mov r8d, eax");
a.raw([0x44, 0x89, 0xea], "mov edx, r13d");
a.raw([0x69, 0xd2, ...a.imm32(W)], "imul edx, edx, W");
a.raw([0x81, 0xc2, ...a.imm32(160)], "add edx, 160");
a.raw([0x44, 0x29, 0xf2], "sub edx, r14d (start_idx)");
a.raw([0x43, 0x8d, 0x0c, 0x36], "lea ecx, [r14+r14] (len=2*half_w)");
a.raw([0x4c, 0x89, 0xe7], "mov rdi, r12");
movRegImm32([0xbe], COUNT, "mov esi, COUNT");
a.callAbs(R.fb_hline_u32, "call fb_hline_u32");
a.label("halo_next");
a.raw([0x41, 0xff, 0xc5], "inc r13d");
a.raw([0x41, 0x81, 0xfd, ...a.imm32(HORIZON_Y)], "cmp r13d, HORIZON_Y");
a.jcc(0x82, "halo_loop", "jb halo_loop");

// Crisp sun disc (center 160, 74, radius 42) with warm gold->coral->magenta ramp & synthwave scanline stripes
a.raw([0x41, 0xbd, ...a.imm32(32)], "mov r13d, 32 (y=32..103)");
a.label("sun_loop");
// Scanline cutouts on lower half of sun (y >= 68): skip thin horizontal bands
a.raw([0x41, 0x83, 0xfd, 68], "cmp r13d, 68");
a.jcc(0x82, "sun_draw", "jb sun_draw");
a.raw([0x44, 0x89, 0xe8], "mov eax, r13d");
a.raw([0x83, 0xe8, 68], "sub eax, 68");
a.raw([0x31, 0xd2], "xor edx, edx");
movRegImm32([0xb9], 7, "mov ecx, 7");
a.raw([0xf7, 0xf1], "div ecx");
// thicker gaps closer to horizon: gap if rem < (quot/2 + 1)
a.raw([0xc1, 0xe8, 0x01], "shr eax, 1");
a.raw([0xff, 0xc0], "inc eax");
a.raw([0x39, 0xc2], "cmp edx, eax");
a.jcc(0x82, "sun_next", "jb sun_next");
a.label("sun_draw");
a.raw([0x44, 0x89, 0xe8], "mov eax, r13d");
a.raw([0x83, 0xe8, 74], "sub eax, 74 (dy)");
a.raw([0x0f, 0xaf, 0xc0], "imul eax, eax");
a.raw([0xbb, ...a.imm32(42 * 42)], "mov ebx, 1764");
a.raw([0x29, 0xc3], "sub ebx, eax");
a.jcc(0x8e, "sun_next", "jle sun_next");
a.raw([0xf2, 0x0f, 0x2a, 0xc3], "cvtsi2sd xmm0, ebx");
a.raw([0xf2, 0x0f, 0x51, 0xc0], "sqrtsd xmm0, xmm0");
a.raw([0xf2, 0x44, 0x0f, 0x2c, 0xf0], "cvttsd2si r14d, xmm0 (half_w)");
// Color gradient: t = (y - 32) * 255 / 72
a.raw([0x44, 0x89, 0xe8], "mov eax, r13d");
a.raw([0x83, 0xe8, 32], "sub eax, 32");
a.raw([0x69, 0xc0, ...a.imm32(255)], "imul eax, 255");
a.raw([0x31, 0xd2], "xor edx, edx");
movRegImm32([0xb9], 72, "mov ecx, 72");
a.raw([0xf7, 0xf1], "div ecx");
a.raw([0x89, 0xc2], "mov edx, eax (alpha)");
movRegImm32([0xbf], 0xffeb57, "mov edi, 0xffeb57 (bright gold top)");
movRegImm32([0xbe], 0xff1e78, "mov esi, 0xff1e78 (hot magenta bottom)");
a.callAbs(R.fb_blend_u32, "call fb_blend_u32");
a.raw([0x41, 0x89, 0xc0], "mov r8d, eax");
a.raw([0x44, 0x89, 0xea], "mov edx, r13d");
a.raw([0x69, 0xd2, ...a.imm32(W)], "imul edx, edx, W");
a.raw([0x81, 0xc2, ...a.imm32(160)], "add edx, 160");
a.raw([0x44, 0x29, 0xf2], "sub edx, r14d");
a.raw([0x43, 0x8d, 0x0c, 0x36], "lea ecx, [r14+r14]");
a.raw([0x4c, 0x89, 0xe7], "mov rdi, r12");
movRegImm32([0xbe], COUNT, "mov esi, COUNT");
a.callAbs(R.fb_hline_u32, "call fb_hline_u32");
a.label("sun_next");
a.raw([0x41, 0xff, 0xc5], "inc r13d");
a.raw([0x41, 0x81, 0xfd, ...a.imm32(HORIZON_Y)], "cmp r13d, HORIZON_Y");
a.jcc(0x82, "sun_loop", "jb sun_loop");

// 5. Lower Synthwave Floor (y = 104 .. 179) — dark plum-to-black gradient + glowing sun reflection column
a.raw([0x41, 0xbd, ...a.imm32(HORIZON_Y)], "mov r13d, HORIZON_Y");
a.label("floor_loop");
a.raw([0x44, 0x89, 0xe8], "mov eax, r13d");
a.raw([0x83, 0xe8, HORIZON_Y], "sub eax, HORIZON_Y");
a.raw([0x69, 0xc0, ...a.imm32(255)], "imul eax, 255");
a.raw([0x31, 0xd2], "xor edx, edx");
movRegImm32([0xb9], H - HORIZON_Y, "mov ecx, 76");
a.raw([0xf7, 0xf1], "div ecx");
a.raw([0x89, 0xc2], "mov edx, eax");
movRegImm32([0xbf], 0x26083b, "mov edi, 0x26083b");
movRegImm32([0xbe], 0x070412, "mov esi, 0x070412");
a.callAbs(R.fb_blend_u32, "call fb_blend_u32");
a.raw([0x41, 0x89, 0xc0], "mov r8d, eax");
a.raw([0x4c, 0x89, 0xe7], "mov rdi, r12");
movRegImm32([0xbe], COUNT, "mov esi, COUNT");
a.raw([0x44, 0x89, 0xea], "mov edx, r13d");
a.raw([0x69, 0xd2, ...a.imm32(W)], "imul edx, edx, W");
movRegImm32([0xb9], W, "mov ecx, W");
a.callAbs(R.fb_hline_u32, "call fb_hline_u32");
a.raw([0x41, 0xff, 0xc5], "inc r13d");
a.raw([0x41, 0x81, 0xfd, ...a.imm32(H)], "cmp r13d, H");
a.jcc(0x82, "floor_loop", "jb floor_loop");

// Sun shimmer reflection strips on the floor (y=105..148)
a.raw([0x41, 0xbd, ...a.imm32(HORIZON_Y + 1)], "mov r13d, 105");
a.label("ref_loop");
a.raw([0x44, 0x89, 0xe8], "mov eax, r13d");
a.raw([0x83, 0xe8, HORIZON_Y], "sub eax, HORIZON_Y");
// only even-ish shimmer rows
a.raw([0xa8, 0x01], "test al, 1");
a.jcc(0x85, "ref_next", "jne ref_next");
a.raw([0x41, 0x89, 0xc6], "mov r14d, eax (dy)");
// half_w = 40 - dy/2
a.raw([0x89, 0xc1], "mov ecx, eax");
a.raw([0xd1, 0xe9], "shr ecx, 1");
a.raw([0xbb, ...a.imm32(42)], "mov ebx, 42");
a.raw([0x29, 0xcb], "sub ebx, ecx");
a.jcc(0x8e, "ref_next", "jle ref_next");
a.raw([0x44, 0x89, 0xf0], "mov eax, r14d");
a.raw([0x6b, 0xc0, 0x04], "imul eax, 4");
a.raw([0xbb, ...a.imm32(190)], "mov ebx, 190");
a.raw([0x29, 0xc3], "sub ebx, eax");
a.jcc(0x8e, "ref_next", "jle ref_next");
a.raw([0x89, 0xda], "mov edx, ebx (alpha)");
movRegImm32([0xbf], 0x180528, "mov edi, 0x180528");
movRegImm32([0xbe], 0xff5a8a, "mov esi, 0xff5a8a");
a.callAbs(R.fb_blend_u32, "call fb_blend_u32");
a.raw([0x41, 0x89, 0xc0], "mov r8d, eax");
a.raw([0x44, 0x89, 0xe8], "mov eax, r13d");
a.raw([0x83, 0xe8, HORIZON_Y], "sub eax, HORIZON_Y");
a.raw([0xd1, 0xe8], "shr eax, 1");
a.raw([0xbb, ...a.imm32(42)], "mov ebx, 42");
a.raw([0x29, 0xc3], "sub ebx, eax (half_w)");
a.raw([0x44, 0x89, 0xea], "mov edx, r13d");
a.raw([0x69, 0xd2, ...a.imm32(W)], "imul edx, edx, W");
a.raw([0x81, 0xc2, ...a.imm32(160)], "add edx, 160");
a.raw([0x29, 0xda], "sub edx, ebx");
a.raw([0x8d, 0x0c, 0x1b], "lea ecx, [rbx+rbx]");
a.raw([0x4c, 0x89, 0xe7], "mov rdi, r12");
movRegImm32([0xbe], COUNT, "mov esi, COUNT");
a.callAbs(R.fb_hline_u32, "call fb_hline_u32");
a.label("ref_next");
a.raw([0x41, 0xff, 0xc5], "inc r13d");
a.raw([0x41, 0x81, 0xfd, ...a.imm32(150)], "cmp r13d, 150");
a.jcc(0x82, "ref_loop", "jb ref_loop");

// 6. Perspective neon horizontal grid lines (accelerating spacing)
const gridYs = [104, 106, 109, 113, 118, 124, 132, 141, 152, 165, 178];
for (let i = 0; i < gridYs.length; i++) {
  const gy = gridYs[i];
  const col = i === 0 ? 0xff4ad8 : i < 4 ? 0x00c8ff : 0x00f0ff;
  a.raw([0x4c, 0x89, 0xe7], "mov rdi, r12");
  movRegImm32([0xbe], COUNT, "mov esi, COUNT");
  movRegImm32([0xba], gy * W, `mov edx, ${gy}*W`);
  movRegImm32([0xb9], W, "mov ecx, W");
  movRegImm32([0x41, 0xb8], col, `mov r8d, 0x${col.toString(16)}`);
  a.callAbs(R.fb_hline_u32, `call fb_hline_u32 (grid y=${gy})`);
}

// 7. Perspective radial grid rays converging at (160, 104) — smooth anti-gap spans via fb_hline_u32
for (let ray = -9; ray <= 9; ray++) {
  a.raw([0x41, 0xbd, ...a.imm32(HORIZON_Y)], "mov r13d, 104");
  a.label(`ray_${ray + 9}`);
  // x0 = 160 + (ray * (y - 104)) / 2, span_w = max(1, |ray|/2 + 1)
  a.raw([0x44, 0x89, 0xe8], "mov eax, r13d");
  a.raw([0x83, 0xe8, HORIZON_Y], "sub eax, 104");
  a.raw([0x69, 0xc0, ...a.imm32(ray)], `imul eax, ${ray}`);
  a.raw([0xc1, 0xf8, 0x01], "sar eax, 1");
  a.raw([0x05, ...a.imm32(160)], "add eax, 160");
  a.raw([0x85, 0xc0], "test eax, eax");
  a.jcc(0x8c, `ray_next_${ray + 9}`, "jl next");
  a.raw([0x3d, ...a.imm32(W - 1)], "cmp eax, W-1");
  a.jcc(0x8f, `ray_next_${ray + 9}`, "jg next");
  a.raw([0x44, 0x89, 0xea], "mov edx, r13d");
  a.raw([0x69, 0xd2, ...a.imm32(W)], "imul edx, W");
  a.raw([0x01, 0xc2], "add edx, eax (start_idx)");
  const segW = Math.min(2, Math.max(1, Math.floor(Math.abs(ray) / 4) + 1));
  a.raw([0x4c, 0x89, 0xe7], "mov rdi, r12");
  movRegImm32([0xbe], COUNT, "mov esi, COUNT");
  movRegImm32([0xb9], segW, `mov ecx, ${segW}`);
  movRegImm32([0x41, 0xb8], ray === 0 ? 0xff4ad8 : 0x00d8ff, "mov r8d, neon cyan");
  a.callAbs(R.fb_hline_u32, "call fb_hline_u32 (ray)");
  a.label(`ray_next_${ray + 9}`);
  a.raw([0x41, 0xff, 0xc5], "inc r13d");
  a.raw([0x41, 0x81, 0xfd, ...a.imm32(H)], "cmp r13d, H");
  a.jcc(0x82, `ray_${ray + 9}`, "jb ray");
}

// 8. Skyline Buildings (fb_fill_rect_u32 + fb_stroke_rect_u32 neon rims + lit windows!)
// Note: use direct unrolled calls for crisp, unmistakable neon outlines on foreground towers!
for (const [bx, by, bw, bh, bc, rc] of buildings) {
  a.raw([0x4c, 0x89, 0xe7], "mov rdi, r12");
  movRegImm32([0xbe], COUNT, "mov esi, COUNT");
  movRegImm32([0xba], W, "mov edx, W");
  movRegImm32([0xb9], by * W + bx, `mov ecx, (${bx},${by})`);
  movRegImm64([0x49, 0xb8], (BigInt(bh) << 32n) | BigInt(bw), `mov r8, ${bw}x${bh}`);
  movRegImm32([0x41, 0xb9], bc, `mov r9d, body`);
  a.callAbs(R.fb_fill_rect_u32, "call fb_fill_rect_u32 (bldg)");
  a.raw([0x4c, 0x89, 0xe7], "mov rdi, r12");
  movRegImm32([0xbe], COUNT, "mov esi, COUNT");
  movRegImm32([0xba], W, "mov edx, W");
  movRegImm32([0xb9], by * W + bx, `mov ecx, (${bx},${by})`);
  movRegImm64([0x49, 0xb8], (BigInt(bh) << 32n) | BigInt(bw), `mov r8, ${bw}x${bh}`);
  movRegImm32([0x41, 0xb9], rc, `mov r9d, rim`);
  a.callAbs(R.fb_stroke_rect_u32, "call fb_stroke_rect_u32 (bldg rim)");
}

// Lit windows on foreground buildings (drawn with fb_fill_rect_u32!)
for (const [bx, by, bw, bh, , rc] of buildings.slice(10)) {
  const wc = rc === 0xff2a85 ? 0xffa6cf : 0x88f8ff;
  for (let wy = by + 5; wy < by + bh - 4; wy += 6) {
    for (let wx = bx + 3; wx < bx + bw - 4; wx += 5) {
      if (((wx * 13 + wy * 7) & 3) === 0) continue;
      a.raw([0x4c, 0x89, 0xe7], "mov rdi, r12");
      movRegImm32([0xbe], COUNT, "mov esi, COUNT");
      movRegImm32([0xba], W, "mov edx, W");
      movRegImm32([0xb9], wy * W + wx, "mov ecx, start_idx");
      movRegImm64([0x49, 0xb8], (3n << 32n) | 2n, "mov r8, 2x3");
      movRegImm32([0x41, 0xb9], wc, "mov r9d, winCol");
      a.callAbs(R.fb_fill_rect_u32, "call fb_fill_rect_u32 (window)");
    }
  }
}

// 9. Editorial Translucent Glass HUD Cards (real per-pixel alpha blend with fb_blend_u32 + fb_stroke_rect_u32!)
const drawGlassCard = (cx, cy, cw, ch, tint, alpha, borderCol) => {
  a.raw([0x41, 0xbd, ...a.imm32(cy)], `mov r13d, ${cy}`);
  const lblY = `gc_y_${cx}_${cy}`;
  const lblX = `gc_x_${cx}_${cy}`;
  a.label(lblY);
  a.raw([0x41, 0xbe, ...a.imm32(cx)], `mov r14d, ${cx}`);
  a.label(lblX);
  a.raw([0x44, 0x89, 0xe8], "mov eax, r13d");
  a.raw([0x69, 0xc0, ...a.imm32(W)], "imul eax, W");
  a.raw([0x44, 0x01, 0xf0], "add eax, r14d");
  a.raw([0x49, 0x89, 0xc7], "mov r15, rax");
  a.raw([0x43, 0x8b, 0x3c, 0xbc], "mov edi, [r12+r15*4]");
  movRegImm32([0xbe], tint, `mov esi, 0x${tint.toString(16)}`);
  movRegImm32([0xba], alpha, `mov edx, ${alpha}`);
  a.callAbs(R.fb_blend_u32, "call fb_blend_u32");
  a.raw([0x43, 0x89, 0x04, 0xbc], "mov [r12+r15*4], eax");
  a.raw([0x41, 0xff, 0xc6], "inc r14d");
  a.raw([0x41, 0x81, 0xfe, ...a.imm32(cx + cw)], `cmp r14d, ${cx + cw}`);
  a.jcc(0x82, lblX, "jb gc_x");
  a.raw([0x41, 0xff, 0xc5], "inc r13d");
  a.raw([0x41, 0x81, 0xfd, ...a.imm32(cy + ch)], `cmp r13d, ${cy + ch}`);
  a.jcc(0x82, lblY, "jb gc_y");
  // Crisp 1px stroke border
  a.raw([0x4c, 0x89, 0xe7], "mov rdi, r12");
  movRegImm32([0xbe], COUNT, "mov esi, COUNT");
  movRegImm32([0xba], W, "mov edx, W");
  movRegImm32([0xb9], cy * W + cx, "mov ecx, start_idx");
  movRegImm64([0x49, 0xb8], (BigInt(ch) << 32n) | BigInt(cw), `mov r8, ${cw}x${ch}`);
  movRegImm32([0x41, 0xb9], borderCol, `mov r9d, 0x${borderCol.toString(16)}`);
  a.callAbs(R.fb_stroke_rect_u32, "call fb_stroke_rect_u32");
};

// Top-left & bottom-right architectural translucent glass cards
drawGlassCard(12, 12, 86, 26, 0x0e0a24, 170, 0x00f0ff);
drawGlassCard(222, 142, 86, 26, 0x240a20, 170, 0xff2a85);

// Telemetry color bars inside top-left glass card (fb_fill_rect_u32)
const bars = [
  [18, 18, 42, 3, 0x00f0ff],
  [18, 24, 62, 3, 0xff2a85],
  [18, 30, 28, 3, 0xffeb57],
  // Bottom-right equalizer bars
  [228, 158, 5, 6, 0x00f0ff],
  [236, 152, 5, 12, 0x00f0ff],
  [244, 148, 5, 16, 0xff2a85],
  [252, 155, 5, 9, 0xffeb57],
  [260, 150, 5, 14, 0xff2a85],
  [268, 146, 5, 18, 0x00f0ff],
  [276, 154, 5, 10, 0xffeb57],
  [284, 159, 5, 5, 0xff2a85],
  [292, 151, 5, 13, 0x00f0ff],
];
for (const [x, y, w, h, col] of bars) {
  a.raw([0x4c, 0x89, 0xe7], "mov rdi, r12");
  movRegImm32([0xbe], COUNT, "mov esi, COUNT");
  movRegImm32([0xba], W, "mov edx, W");
  movRegImm32([0xb9], y * W + x, "mov ecx, start_idx");
  movRegImm64([0x49, 0xb8], (BigInt(h) << 32n) | BigInt(w), `mov r8, ${w}x${h}`);
  movRegImm32([0x41, 0xb9], col, `mov r9d, 0x${col.toString(16)}`);
  a.callAbs(R.fb_fill_rect_u32, "call fb_fill_rect_u32 (hud bar)");
}

// Outer architectural hairline frame + corner registration crosshairs (fb_stroke_rect_u32 + fb_hline + fb_vline)
// (Also draw clean subtle corner ticks)
a.raw([0x4c, 0x89, 0xe7], "mov rdi, r12");
movRegImm32([0xbe], COUNT, "mov esi, COUNT");
movRegImm32([0xba], W, "mov edx, W");
movRegImm32([0xb9], 4 * W + 4, "mov ecx, (4,4)");
movRegImm64([0x49, 0xb8], (BigInt(H - 8) << 32n) | BigInt(W - 8), "mov r8, 312x172");
movRegImm32([0x41, 0xb9], 0x52388f, "mov r9d, frame hairline");
a.callAbs(R.fb_stroke_rect_u32, "call fb_stroke_rect_u32 (frame)");

// Vertical crosshair accents (fb_vline_u32)
for (const [vx, vy, vlen, vcol] of [[160, 14, 14, 0xffeb57], [160, 152, 14, 0x00f0ff], [308, 12, 24, 0x00f0ff], [12, 144, 24, 0xff2a85]]) {
  a.raw([0x4c, 0x89, 0xe7], "mov rdi, r12");
  movRegImm32([0xbe], COUNT, "mov esi, COUNT");
  movRegImm32([0xba], W, "mov edx, W");
  movRegImm32([0xb9], vy * W + vx, "mov ecx, start_idx");
  movRegImm32([0x41, 0xb8], vlen, "mov r8d, len");
  movRegImm32([0x41, 0xb9], vcol, "mov r9d, color");
  a.callAbs(R.fb_vline_u32, "call fb_vline_u32 (crosshair)");
}

// 10. Convert BGRX8888 (0x00RRGGBB in LE u32) -> tightly packed RGB8 at VA_RGB
movRegImm64([0x49, 0xbe], VA_RGB, "mov r14, VA_RGB");
a.raw([0x45, 0x31, 0xed], "xor r13d, r13d (i=0)");
a.label("pack_loop");
a.raw([0x43, 0x8b, 0x04, 0xac], "mov eax, [r12+r13*4]");
a.raw([0x89, 0xc1], "mov ecx, eax");
a.raw([0xc1, 0xe9, 0x10], "shr ecx, 16 (R)");
a.raw([0x41, 0x88, 0x0e], "mov [r14], cl");
a.raw([0x89, 0xc1], "mov ecx, eax");
a.raw([0xc1, 0xe9, 0x08], "shr ecx, 8 (G)");
a.raw([0x41, 0x88, 0x4e, 0x01], "mov [r14+1], cl");
a.raw([0x41, 0x88, 0x46, 0x02], "mov [r14+2], al (B)");
a.raw([0x49, 0x83, 0xc6, 0x03], "add r14, 3");
a.raw([0x41, 0xff, 0xc5], "inc r13d");
a.raw([0x41, 0x81, 0xfd, ...a.imm32(COUNT)], "cmp r13d, COUNT");
a.jcc(0x82, "pack_loop", "jb pack_loop");

// 11. Encode lossless PNG via verified img/write_png_stored
movRegImm64([0x48, 0xbf], VA_RGB, "mov rdi, VA_RGB");
movRegImm32([0xbe], W, "mov esi, W");
movRegImm32([0xba], H, "mov edx, H");
movRegImm64([0x48, 0xb9], VA_PNG, "mov rcx, VA_PNG");
a.callAbs(R.write_png_stored, "call write_png_stored");
a.raw([0x48, 0x89, 0xc2], "mov rdx, rax (png_bytes)");

// 12. Write PNG to stdout via verified sys/write_all
movRegImm32([0xbf], 1, "mov edi, 1 (stdout)");
movRegImm64([0x48, 0xbe], VA_PNG, "mov rsi, VA_PNG");
a.callAbs(R.write_all, "call sys/write_all");

// 13. Exit 0 via verified sys/exit
a.raw([0x31, 0xff], "xor edi, edi");
a.callAbs(R.exit, "call sys/exit");

const built = a.build(VA_TEXT);
writeFileSync(join(OUT, "caller.hex"), built.hexText, "utf8");

// Assemble strict W^X ELF64 (4 PT_LOAD segments: headers R, text RX, rodata R, bss RW)
const elf = Buffer.alloc(0x5000);
elf.fill(0xcc, 0x1000, 0x4000);
const writePhdr = (idx, type, flags, off, vaddr, filesz, memsz) => {
  const p = 64 + idx * 56;
  elf.writeUInt32LE(type, p);
  elf.writeUInt32LE(flags, p + 4);
  elf.writeBigUInt64LE(BigInt(off), p + 8);
  elf.writeBigUInt64LE(BigInt(vaddr), p + 16);
  elf.writeBigUInt64LE(BigInt(vaddr), p + 24);
  elf.writeBigUInt64LE(BigInt(filesz), p + 32);
  elf.writeBigUInt64LE(BigInt(memsz), p + 40);
  elf.writeBigUInt64LE(0x1000n, p + 48);
};
Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]).copy(elf, 0);
elf.writeUInt16LE(2, 0x10);
elf.writeUInt16LE(0x3e, 0x12);
elf.writeUInt32LE(1, 0x14);
elf.writeBigUInt64LE(BigInt(VA_TEXT), 0x18);
elf.writeBigUInt64LE(64n, 0x20);
elf.writeUInt16LE(64, 0x34);
elf.writeUInt16LE(56, 0x36);
elf.writeUInt16LE(4, 0x38);
writePhdr(0, 1, 4, 0x0000, 0x400000, 0x1000, 0x1000);
writePhdr(1, 1, 5, 0x1000, 0x401000, 0x3000, 0x3000);
writePhdr(2, 1, 4, 0x4000, 0x404000, 0x1000, 0x1000);
writePhdr(3, 1, 6, 0x5000, 0x405000, 0x0000, 0x100000);

if (built.bytes.length > 0x2000) throw new Error(`caller too large: ${built.bytes.length} B (max 8192 B)`);
built.bytes.copy(elf, 0x1000);
let catalogBytes = 0;
for (const r of routines) {
  const off = 0x1000 + (r.va - VA_TEXT);
  r.bytes.copy(elf, off);
  catalogBytes += r.bytes.length;
  console.log(`Placed ${r.name.padEnd(20)} @ 0x${r.va.toString(16)} (${r.bytes.length} B)`);
}
roBuf.copy(elf, 0x4000);

const elfPath = join(OUT, "synth-horizon.elf");
writeFileSync(elfPath, elf);
console.log(`ELF written: ${elfPath} (${elf.length} B) | authorBytes=${built.bytes.length} | catalogBytes=${catalogBytes}`);

// Run inside WSL2 and capture PNG
const wslElf = "/mnt/c/Users/riyat/Work/ZeroTest/zero-demos/synth-horizon/synth-horizon.elf";
const t0 = performance.now();
const png = execFileSync("wsl", ["sh", "-c", `chmod +x '${wslElf}' && '${wslElf}'`], { maxBuffer: 4 * 1024 * 1024 });
const ms = (performance.now() - t0).toFixed(1);
const pngPath = join(OUT, "synth_horizon.png");
writeFileSync(pngPath, png);
console.log(`RENDERED ${pngPath}: ${png.length} B PNG in ${ms} ms (magic=${png.subarray(0, 8).toString("hex")})`);
