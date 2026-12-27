// zero-demos/lib/zero_gfx.mjs
// Shared hand-encoded x86-64/SSE4.1 opcode emitter, W^X ELF64 builder, and HDR bilinear bloom post-pass
// for zero-libc, zero-compiler zerolang visual benchmark demos.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const REPO = "C:/Users/riyat/Work/ZeroTest/zerolang";

export class Asm {
  constructor() { this.ops = []; }
  label(name) { this.ops.push({ label: name }); }
  raw(bytes, comment) { this.ops.push({ bytes, comment }); }
  imm32(n) { const b = Buffer.alloc(4); b.writeInt32LE(n | 0, 0); return [...b]; }
  imm64(n) { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n), 0); return [...b]; }
  rel32(opBytes, target, comment) { this.ops.push({ bytes: [...opBytes, 0, 0, 0, 0], rel32: target, comment }); }
  callAbs(addr, comment) { this.rel32([0xe8], { abs: addr }, comment); }
  jmp(target, comment = `jmp ${target}`) { this.rel32([0xe9], target, comment); }
  jcc(cc, target, comment) { this.rel32([0x0f, cc], target, comment); }
  movImm64(op, val, c) { this.raw([...op, ...this.imm64(val)], c); }
  movImm32(op, val, c) { this.raw([...op, ...this.imm32(val)], c); }

  _rex(reg, rm, w = 0) {
    const r = (reg >> 3) & 1, b = (rm >> 3) & 1;
    const v = 0x40 | (w << 3) | (r << 2) | b;
    return v === 0x40 ? [] : [v];
  }
  _modrm(reg, rm, mod = 3) { return [(mod << 6) | ((reg & 7) << 3) | (rm & 7)]; }
  sseRR(prefix, op, dst, src, imm, comment) {
    const rex = this._rex(dst, src);
    const bytes = [...prefix, ...rex, ...op, ...this._modrm(dst, src)];
    if (imm !== undefined && imm !== null) bytes.push(imm & 0xff);
    this.raw(bytes, comment);
  }
  movapsLoadRsp(dst, disp, c) {
    const rex = this._rex(dst, 0);
    this.raw([...rex, 0x0f, 0x28, ((dst & 7) << 3) | 0x84, 0x24, ...this.imm32(disp)], c || `movaps xmm${dst},[rsp+${disp}]`);
  }
  movapsStoreRsp(disp, src, c) {
    const rex = this._rex(src, 0);
    this.raw([...rex, 0x0f, 0x29, ((src & 7) << 3) | 0x84, 0x24, ...this.imm32(disp)], c || `movaps [rsp+${disp}],xmm${src}`);
  }
  movapsLoadR15(dst, disp, c) {
    const rex = this._rex(dst, 15);
    this.raw([...rex, 0x0f, 0x28, ((dst & 7) << 3) | 0x87, ...this.imm32(disp)], c || `movaps xmm${dst},[r15+${disp}]`);
  }
  movssLoadR15(dst, disp, c) {
    const rex = this._rex(dst, 15);
    this.raw([0xf3, ...rex, 0x0f, 0x10, ((dst & 7) << 3) | 0x87, ...this.imm32(disp)], c || `movss xmm${dst},[r15+${disp}]`);
  }
  movssLoadRsp(dst, disp, c) {
    const rex = this._rex(dst, 0);
    this.raw([0xf3, ...rex, 0x0f, 0x10, ((dst & 7) << 3) | 0x84, 0x24, ...this.imm32(disp)], c || `movss xmm${dst},[rsp+${disp}]`);
  }
  movssStoreRsp(disp, src, c) {
    const rex = this._rex(src, 0);
    this.raw([0xf3, ...rex, 0x0f, 0x11, ((src & 7) << 3) | 0x84, 0x24, ...this.imm32(disp)], c || `movss [rsp+${disp}],xmm${src}`);
  }
  movaps(d, s, c) { this.sseRR([], [0x0f, 0x28], d, s, null, c); }
  xorps(d, s, c)  { this.sseRR([], [0x0f, 0x57], d, s, null, c); }
  andps(d, s, c)  { this.sseRR([], [0x0f, 0x54], d, s, null, c); }
  addss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x58], d, s, null, c); }
  subss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x5c], d, s, null, c); }
  mulss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x59], d, s, null, c); }
  divss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x5e], d, s, null, c); }
  sqrtss(d, s, c) { this.sseRR([0xf3], [0x0f, 0x51], d, s, null, c); }
  maxss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x5f], d, s, null, c); }
  minss(d, s, c)  { this.sseRR([0xf3], [0x0f, 0x5d], d, s, null, c); }
  comiss(d, s, c) { this.sseRR([], [0x0f, 0x2f], d, s, null, c); }
  addps(d, s, c)  { this.sseRR([], [0x0f, 0x58], d, s, null, c); }
  subps(d, s, c)  { this.sseRR([], [0x0f, 0x5c], d, s, null, c); }
  mulps(d, s, c)  { this.sseRR([], [0x0f, 0x59], d, s, null, c); }
  divps(d, s, c)  { this.sseRR([], [0x0f, 0x5e], d, s, null, c); }
  maxps(d, s, c)  { this.sseRR([], [0x0f, 0x5f], d, s, null, c); }
  minps(d, s, c)  { this.sseRR([], [0x0f, 0x5d], d, s, null, c); }
  shufps(d, s, imm, c) { this.sseRR([], [0x0f, 0xc6], d, s, imm, c); }
  roundss(d, s, imm, c) {
    const rex = this._rex(d, s);
    this.raw([0x66, ...rex, 0x0f, 0x3a, 0x0a, ...this._modrm(d, s), imm & 0xff], c);
  }
  cvtsi2ss(d, gpr, c) {
    const rex = this._rex(d, gpr);
    this.raw([0xf3, ...rex, 0x0f, 0x2a, ...this._modrm(d, gpr)], c);
  }
  cvttss2si(gpr, s, c) {
    const rex = this._rex(gpr, s);
    this.raw([0xf3, ...rex, 0x0f, 0x2c, ...this._modrm(gpr, s)], c);
  }
  insertps(d, s, imm, c) {
    const rex = this._rex(d, s);
    this.raw([0x66, ...rex, 0x0f, 0x3a, 0x21, ...this._modrm(d, s), imm & 0xff], c);
  }
  splat0(d) { this.shufps(d, d, 0x00, `splat0 xmm${d}`); }
  dot3(d, s, t) {
    this.mulps(d, s);
    this.movaps(t, d); this.shufps(t, t, 0x55); this.addss(d, t);
    this.movaps(t, d); this.shufps(t, t, 0xaa); this.addss(d, t);
  }
  norm3(v, t1, t2, oneOff) {
    this.movaps(t1, v); this.mulps(t1, t1);
    this.movaps(t2, t1); this.shufps(t2, t2, 0x55); this.addss(t1, t2);
    this.movaps(t2, t1); this.shufps(t2, t2, 0xaa); this.addss(t1, t2);
    this.sqrtss(t1, t1);
    this.movssLoadR15(t2, oneOff); this.divss(t2, t1); this.splat0(t2);
    this.mulps(v, t2);
  }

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
      lines.push(`${off.toString(16).padStart(4, "0")}: ${hex.padEnd(28)} ; ${op.comment || ""}`);
      off += bs.length;
    }
    return { bytes: Buffer.from(bytes), hexText: lines.join("\n") + "\n" };
  }
}

export function parseHexText(hexText) {
  const out = [];
  for (const line of hexText.split("\n")) {
    const m = line.split(";")[0].match(/^[0-9a-fA-F]+:\s*(.*)$/);
    if (!m) continue;
    for (const tok of m[1].trim().split(/\s+/)) if (tok) out.push(parseInt(tok, 16));
  }
  return Buffer.from(out);
}
export const loadHex = (rel) => parseHexText(readFileSync(join(REPO, rel), "utf8"));

// Fast pure-SSE fast cosine/sine approximation (max err < 0.002 on [-pi, pi]) using range wrap!
// Input: xmm0 = x (radians), clobbers xmm1..xmm4, uses C.inv_2pi, C.two_pi, C.pi, C.c2, C.c4, C.c6, C.one
export function emitFastCos(a, xReg, C, tmpRegs) {
  const [t1, t2, t3] = tmpRegs;
  // wrap x to [-pi, pi]: x -= round(x / 2pi) * 2pi
  a.movaps(t1, xReg);
  a.movssLoadR15(t2, C.inv_2pi); a.mulss(t1, t2);
  a.roundss(t1, t1, 0x00, "round nearest");
  a.movssLoadR15(t2, C.two_pi); a.mulss(t1, t2);
  a.subss(xReg, t1);
  // x2 = x*x; cos(x) ≈ 1 + x2*(-0.5 + x2*(0.0416667 - 0.0013889*x2))  (wait: fold via |x| <= pi -> accurate up to pi/2, use half-angle identity cos(x)=2*cos^2(x/2)-1 for full [-pi,pi]!)
  a.movssLoadR15(t1, C.half); a.mulss(xReg, t1); // x/2 in [-pi/2, pi/2]
  a.mulss(xReg, xReg); // u = (x/2)^2 in [0, 2.467]
  a.movssLoadR15(t1, C.cos_c6); a.mulss(t1, xReg);
  a.movssLoadR15(t2, C.cos_c4); a.addss(t1, t2); a.mulss(t1, xReg);
  a.movssLoadR15(t2, C.half); a.subss(t1, t2); a.mulss(t1, xReg);
  a.movssLoadR15(t2, C.one); a.addss(t1, t2); // cos(x/2)
  a.mulss(t1, t1);
  a.movssLoadR15(t2, C.two); a.mulss(t1, t2);
  a.movssLoadR15(t3, C.one); a.subss(t1, t3); // cos(x) = 2*cos^2(x/2)-1
  a.movaps(xReg, t1);
}

// Fast exp(-x) for x >= 0 using (1 + x/64)^-64 (actually 2^-x*1.442695 via clamped rational exp approximation: 1 / (1 + x + 0.48*x^2 + 0.235*x^3)!)
// Very smooth, zero branches, exact at 0, decays monotonically to 0!
export function emitFastExpNeg(a, xReg, C, t1, t2) {
  a.movssLoadR15(t1, C.zero); a.maxss(xReg, t1); // clamp x >= 0
  a.movaps(t1, xReg); a.mulss(t1, t1); // x^2
  a.movaps(t2, t1); a.mulss(t2, xReg); // x^3
  a.movssLoadR15(t1, C.exp_c3); a.mulss(t2, t1); // 0.235*x^3
  a.movaps(t1, xReg); a.mulss(t1, xReg);
  a.movssLoadR15(xReg + 0 === t1 ? t1 : t1, C.exp_c2); // noop helper avoided below
  // Actually clean version:
  a.ops.pop();
  a.movaps(t1, xReg); a.mulss(t1, t1);
  a.addss(t2, xReg);
  a.movssLoadR15(xReg, C.exp_c2); a.mulss(t1, xReg);
  a.addss(t2, t1);
  a.movssLoadR15(t1, C.one); a.addss(t2, t1);
  a.divss(t1, t2);
  a.movaps(xReg, t1);
}

// Emits full PASS 2 (1/4-res bright-pass downsample), PASS 3 (separable 5-tap H+V blur),
// PASS 4 (bilinear bloom composite + vignette + film grain + ACES), PASS 5 (sRGB + PNG + write_all + exit).
export function emitPostPipeline(a, { W, H, BW, BH, VA_HDR, VA_BLOOM_A, VA_BLOOM_B, VA_OUT, VA_RGB8, VA_PNG, VA_ACES_RO, VA_SRGB_RO, R, C }) {
  const COUNT = W * H;
  // PASS 2: 4x4 downsample + soft HDR threshold
  a.movImm64([0x49, 0xbc], VA_BLOOM_A, "mov r12, VA_BLOOM_A");
  a.raw([0x45, 0x31, 0xed], "xor r13d, r13d");
  a.label("ds_y");
  a.raw([0x45, 0x31, 0xf6], "xor r14d, r14d");
  a.label("ds_x");
  a.xorps(0, 0);
  a.movImm32([0xbb], 0, "sy=0");
  a.label("ds_sy");
  a.movImm32([0xb9], 0, "sx=0");
  a.label("ds_sx");
  a.raw([0x44, 0x89, 0xe8], "mov eax, r13d"); a.raw([0xc1, 0xe0, 0x02], "shl eax, 2");
  a.raw([0x01, 0xd8], "add eax, ebx"); a.raw([0x69, 0xc0, ...a.imm32(W)], "imul eax, W");
  a.raw([0x45, 0x89, 0xf0], "mov r8d, r14d"); a.raw([0x41, 0xc1, 0xe0, 0x02], "shl r8d, 2");
  a.raw([0x41, 0x01, 0xc8], "add r8d, ecx"); a.raw([0x44, 0x01, 0xc0], "add eax, r8d");
  a.raw([0x48, 0xc1, 0xe0, 0x04], "shl rax, 4");
  a.movImm64([0x48, 0xbe], VA_HDR, "mov rsi, VA_HDR");
  a.raw([0x0f, 0x58, 0x04, 0x06], "addps xmm0, [rsi+rax]");
  a.raw([0xff, 0xc1], "inc ecx"); a.raw([0x83, 0xf9, 0x04], "cmp ecx, 4"); a.jcc(0x82, "ds_sx");
  a.raw([0xff, 0xc3], "inc ebx"); a.raw([0x83, 0xfb, 0x04], "cmp ebx, 4"); a.jcc(0x82, "ds_sy");
  a.movssLoadR15(1, C.inv_16); a.splat0(1); a.mulps(0, 1);
  a.movssLoadR15(1, C.bloom_thr); a.splat0(1); a.subps(0, 1);
  a.movssLoadR15(1, C.zero); a.splat0(1); a.maxps(0, 1);
  a.raw([0x41, 0x0f, 0x29, 0x04, 0x24], "movaps [r12], xmm0");
  a.raw([0x49, 0x83, 0xc4, 0x10], "add r12, 16");
  a.raw([0x41, 0xff, 0xc6], "inc r14d"); a.raw([0x41, 0x81, 0xfe, ...a.imm32(BW)], "cmp r14d, BW"); a.jcc(0x82, "ds_x");
  a.raw([0x41, 0xff, 0xc5], "inc r13d"); a.raw([0x41, 0x81, 0xfd, ...a.imm32(BH)], "cmp r13d, BH"); a.jcc(0x82, "ds_y");

  // PASS 3: Separable 5-tap blur (2 passes: A->B->A)
  const emitBlur = (srcVa, dstVa, isVert, lbl) => {
    a.movImm64([0x48, 0xbe], srcVa); a.movImm64([0x49, 0xbc], dstVa);
    a.raw([0x45, 0x31, 0xed]); a.label(`${lbl}_y`);
    a.raw([0x45, 0x31, 0xf6]); a.label(`${lbl}_x`);
    a.xorps(0, 0);
    for (const [d, k] of [[-2, C.bloom_k2], [-1, C.bloom_k1], [0, C.bloom_k0], [1, C.bloom_k1], [2, C.bloom_k2]]) {
      if (isVert) {
        a.raw([0x44, 0x89, 0xe8]); a.raw([0x05, ...a.imm32(d)]);
        a.raw([0x85, 0xc0]); a.raw([0x79, 0x02]); a.raw([0x31, 0xc0]);
        a.raw([0x3d, ...a.imm32(BH - 1)]); a.raw([0x7e, 0x05]); a.movImm32([0xb8], BH - 1);
        a.raw([0x69, 0xc0, ...a.imm32(BW)]); a.raw([0x44, 0x01, 0xf0]);
      } else {
        a.raw([0x44, 0x89, 0xf0]); a.raw([0x05, ...a.imm32(d)]);
        a.raw([0x85, 0xc0]); a.raw([0x79, 0x02]); a.raw([0x31, 0xc0]);
        a.raw([0x3d, ...a.imm32(BW - 1)]); a.raw([0x7e, 0x05]); a.movImm32([0xb8], BW - 1);
        a.raw([0x44, 0x89, 0xe9]); a.raw([0x69, 0xc9, ...a.imm32(BW)]); a.raw([0x01, 0xc8]);
      }
      a.raw([0x48, 0xc1, 0xe0, 0x04]); a.raw([0x0f, 0x28, 0x0c, 0x06]);
      a.movssLoadR15(2, k); a.splat0(2); a.mulps(1, 2); a.addps(0, 1);
    }
    a.raw([0x41, 0x0f, 0x29, 0x04, 0x24]); a.raw([0x49, 0x83, 0xc4, 0x10]);
    a.raw([0x41, 0xff, 0xc6]); a.raw([0x41, 0x81, 0xfe, ...a.imm32(BW)]); a.jcc(0x82, `${lbl}_x`);
    a.raw([0x41, 0xff, 0xc5]); a.raw([0x41, 0x81, 0xfd, ...a.imm32(BH)]); a.jcc(0x82, `${lbl}_y`);
  };
  emitBlur(VA_BLOOM_A, VA_BLOOM_B, false, "bh");
  emitBlur(VA_BLOOM_B, VA_BLOOM_A, true, "bv");
  emitBlur(VA_BLOOM_A, VA_BLOOM_B, false, "bh2");
  emitBlur(VA_BLOOM_B, VA_BLOOM_A, true, "bv2");

  // PASS 4: Bilinear bloom composite + vignette + exposure + ACES + subtle grain
  a.movImm64([0x49, 0xbc], VA_HDR); a.movImm64([0x48, 0xbb], VA_OUT);
  a.raw([0x45, 0x31, 0xed]); a.label("post_y");
  a.raw([0x45, 0x31, 0xf6]); a.label("post_x");
  a.raw([0x41, 0x0f, 0x28, 0x04, 0x24], "movaps xmm0,[r12]");
  a.raw([0x44, 0x89, 0xe8]); a.raw([0xc1, 0xe8, 0x02]); a.raw([0x41, 0x89, 0xc0]);
  a.raw([0xff, 0xc0]); a.raw([0x3d, ...a.imm32(BH - 1)]); a.raw([0x7e, 0x05]); a.movImm32([0xb8], BH - 1);
  a.raw([0x41, 0x89, 0xc1]);
  a.raw([0x44, 0x89, 0xf1]); a.raw([0xc1, 0xe9, 0x02]); a.raw([0x41, 0x89, 0xca]);
  a.raw([0xff, 0xc1]); a.raw([0x81, 0xf9, ...a.imm32(BW - 1)]); a.raw([0x7e, 0x05]); a.movImm32([0xb9], BW - 1);
  a.raw([0x41, 0x89, 0xcb]);
  a.movImm64([0x48, 0xbe], VA_BLOOM_A);
  const loadB = (rY, rX, dst) => {
    a.raw([0x44, 0x89, rY]); a.raw([0x69, 0xc0, ...a.imm32(BW)]);
    a.raw([0x44, 0x01, rX]); a.raw([0x48, 0xc1, 0xe0, 0x04]);
    a.raw([0x0f, 0x28, dst, 0x06]);
  };
  loadB(0xc0, 0xd0, 0x0c); // r8d, r10d -> xmm1
  loadB(0xc0, 0xd8, 0x14); // r8d, r11d -> xmm2
  loadB(0xc8, 0xd0, 0x1c); // r9d, r10d -> xmm3
  loadB(0xc8, 0xd8, 0x24); // r9d, r11d -> xmm4
  a.movssLoadR15(6, C.half); a.mulss(6, 6); // 0.25
  a.raw([0x44, 0x89, 0xf0]); a.raw([0x83, 0xe0, 0x03]); a.cvtsi2ss(5, 0); a.mulss(5, 6); a.splat0(5);
  a.subps(2, 1); a.mulps(2, 5); a.addps(1, 2);
  a.subps(4, 3); a.mulps(4, 5); a.addps(3, 4);
  a.raw([0x44, 0x89, 0xe8]); a.raw([0x83, 0xe0, 0x03]); a.cvtsi2ss(5, 0); a.mulss(5, 6); a.splat0(5);
  a.subps(3, 1); a.mulps(3, 5); a.addps(1, 3);
  a.movssLoadR15(2, C.bloom_gain); a.splat0(2); a.mulps(1, 2); a.addps(0, 1);

  // Vignette
  a.cvtsi2ss(1, 14); a.movssLoadR15(2, C.inv_w); a.mulss(1, 2); a.movssLoadR15(2, C.one); a.subss(1, 2); a.mulss(1, 1);
  a.cvtsi2ss(2, 13); a.movssLoadR15(3, C.inv_h); a.mulss(2, 3); a.movssLoadR15(3, C.one); a.subss(2, 3); a.mulss(2, 2);
  a.addss(1, 2); a.movssLoadR15(2, C.vig_scale); a.mulss(1, 2);
  a.movssLoadR15(2, C.one); a.subss(2, 1); a.movssLoadR15(3, C.half); a.maxss(2, 3); a.splat0(2); a.mulps(0, 2);

  // Exposure + subtle film grain + ACES
  a.movssLoadR15(1, C.exposure); a.splat0(1); a.mulps(0, 1);
  a.raw([0x44, 0x89, 0xf0]); a.raw([0x69, 0xc0, ...a.imm32(374761393)]);
  a.raw([0x44, 0x89, 0xe9]); a.raw([0x69, 0xc9, ...a.imm32(668265263)]);
  a.raw([0x01, 0xc8]);
  a.raw([0x89, 0xc1]); a.raw([0xc1, 0xe9, 0x0d]); a.raw([0x31, 0xc8]);
  a.raw([0x69, 0xc0, ...a.imm32(1274126177)]);
  a.raw([0x89, 0xc1]); a.raw([0xc1, 0xe9, 0x10]); a.raw([0x31, 0xc8]);
  a.cvtsi2ss(1, 0); a.movssLoadR15(2, C.inv_2p31); a.mulss(1, 2);
  a.movssLoadR15(2, C.grain_amp); a.mulss(1, 2); a.splat0(1); a.addps(0, 1);
  a.movssLoadR15(1, C.zero); a.splat0(1); a.maxps(0, 1);

  a.movImm64([0x48, 0xbf], VA_ACES_RO); a.callAbs(R.tonemap_aces, "call img/tonemap_aces");
  a.raw([0x0f, 0x29, 0x03], "movaps [rbx], xmm0");
  a.raw([0x49, 0x83, 0xc4, 0x10]); a.raw([0x48, 0x83, 0xc3, 0x10]);
  a.raw([0x41, 0xff, 0xc6]); a.raw([0x41, 0x81, 0xfe, ...a.imm32(W)]); a.jcc(0x82, "post_x");
  a.raw([0x41, 0xff, 0xc5]); a.raw([0x41, 0x81, 0xfd, ...a.imm32(H)]); a.jcc(0x82, "post_y");

  // PASS 5: sRGB -> PNG -> stdout -> exit(0)
  a.movImm64([0x48, 0xbf], VA_OUT); a.movImm64([0x48, 0xbe], VA_RGB8);
  a.movImm32([0xba], COUNT); a.movImm64([0x48, 0xb9], VA_SRGB_RO);
  a.callAbs(R.linear_to_srgb, "call img/linear_to_srgb");
  a.movImm64([0x48, 0xbf], VA_RGB8); a.movImm32([0xbe], W); a.movImm32([0xba], H);
  a.movImm64([0x48, 0xb9], VA_PNG); a.callAbs(R.write_png_stored, "call img/write_png_stored");
  a.raw([0x48, 0x89, 0xc2]); a.movImm32([0xbf], 1); a.movImm64([0x48, 0xbe], VA_PNG);
  a.callAbs(R.write_all, "call sys/write_all");
  a.raw([0x31, 0xff]); a.callAbs(R.exit, "call sys/exit");
}

export function buildAndRunElf({ outDir, name, pngName, built, routines, roBuf, bssSize, VA_TEXT = 0x401000, VA_RO = 0x405000, VA_BSS = 0x406000 }) {
  writeFileSync(join(outDir, "caller.hex"), built.hexText, "utf8");
  const elf = Buffer.alloc(0x6000);
  elf.fill(0xcc, 0x1000, 0x5000);
  const writePhdr = (idx, type, flags, off, vaddr, filesz, memsz) => {
    const p = 64 + idx * 56;
    elf.writeUInt32LE(type, p); elf.writeUInt32LE(flags, p + 4);
    elf.writeBigUInt64LE(BigInt(off), p + 8); elf.writeBigUInt64LE(BigInt(vaddr), p + 16);
    elf.writeBigUInt64LE(BigInt(vaddr), p + 24); elf.writeBigUInt64LE(BigInt(filesz), p + 32);
    elf.writeBigUInt64LE(BigInt(memsz), p + 40); elf.writeBigUInt64LE(0x1000n, p + 48);
  };
  Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]).copy(elf, 0);
  elf.writeUInt16LE(2, 0x10); elf.writeUInt16LE(0x3e, 0x12); elf.writeUInt32LE(1, 0x14);
  elf.writeBigUInt64LE(BigInt(VA_TEXT), 0x18); elf.writeBigUInt64LE(64n, 0x20);
  elf.writeUInt16LE(64, 0x34); elf.writeUInt16LE(56, 0x36); elf.writeUInt16LE(4, 0x38);
  writePhdr(0, 1, 4, 0x0000, 0x400000, 0x1000, 0x1000);
  writePhdr(1, 1, 5, 0x1000, VA_TEXT, 0x4000, 0x4000);
  writePhdr(2, 1, 4, 0x5000, VA_RO, 0x1000, 0x1000);
  writePhdr(3, 1, 6, 0x6000, VA_BSS, 0x0000, bssSize);
  if (built.bytes.length > 0x2000) throw new Error(`caller too large: ${built.bytes.length} B`);
  built.bytes.copy(elf, 0x1000);
  let catalogBytes = 0;
  for (let i = 0; i < routines.length; i++) {
    const r = routines[i];
    if (i < routines.length - 1 && r.va + r.bytes.length > routines[i + 1].va) {
      throw new Error(`Overlap: ${r.name} -> ${routines[i + 1].name}`);
    }
    r.bytes.copy(elf, 0x1000 + (r.va - VA_TEXT));
    catalogBytes += r.bytes.length;
  }
  roBuf.copy(elf, 0x5000);
  const elfPath = join(outDir, `${name}.elf`);
  writeFileSync(elfPath, elf);
  const wslElf = elfPath.replace(/^([A-Za-z]):/, (_, d) => `/mnt/${d.toLowerCase()}`).replace(/\\/g, "/");
  const t0 = performance.now();
  const png = execFileSync("wsl", ["sh", "-c", `chmod +x '${wslElf}' && '${wslElf}'`], { maxBuffer: 24 * 1024 * 1024 });
  const ms = (performance.now() - t0).toFixed(1);
  const pngPath = join(outDir, pngName);
  writeFileSync(pngPath, png);
  console.log(`RENDERED ${name} -> ${pngPath} (${png.length} B PNG, ${ms} ms | author=${built.bytes.length}B catalog=${catalogBytes}B elf=${elf.length}B)`);
}
