// MD5 (RFC 1321) — untuk membandingkan checksum RESMI WordPress
// (api.wordpress.org/core/checksums pakai MD5 per-file). SubtleCrypto tak
// menyediakan MD5, jadi implementasi ringkas sendiri, beroperasi atas byte
// UTF-8 agar cocok dengan MD5 file mentah.

const S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const K = new Int32Array(64);
for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;

function md5Bytes(msg: Uint8Array): string {
  const origLenBits = msg.length * 8;
  let len = msg.length + 1;
  while (len % 64 !== 56) len++;
  const total = len + 8;
  const buf = new Uint8Array(total);
  buf.set(msg);
  buf[msg.length] = 0x80;
  const lo = origLenBits >>> 0;
  const hi = Math.floor(origLenBits / 4294967296) >>> 0;
  buf[len] = lo & 0xff;
  buf[len + 1] = (lo >>> 8) & 0xff;
  buf[len + 2] = (lo >>> 16) & 0xff;
  buf[len + 3] = (lo >>> 24) & 0xff;
  buf[len + 4] = hi & 0xff;
  buf[len + 5] = (hi >>> 8) & 0xff;
  buf[len + 6] = (hi >>> 16) & 0xff;
  buf[len + 7] = (hi >>> 24) & 0xff;

  let a0 = 0x67452301;
  let b0 = 0xefcdab89 | 0;
  let c0 = 0x98badcfe | 0;
  let d0 = 0x10325476;
  const M = new Int32Array(16);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) {
      M[i] = buf[off + i * 4] | (buf[off + i * 4 + 1] << 8) | (buf[off + i * 4 + 2] << 16) | (buf[off + i * 4 + 3] << 24);
    }
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number;
      let g: number;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      F = (F + A + K[i] + M[g]) | 0;
      A = D;
      D = C;
      C = B;
      B = (B + ((F << S[i]) | (F >>> (32 - S[i])))) | 0;
    }
    a0 = (a0 + A) | 0;
    b0 = (b0 + B) | 0;
    c0 = (c0 + C) | 0;
    d0 = (d0 + D) | 0;
  }
  const toHex = (n: number) => {
    let s = '';
    for (let i = 0; i < 4; i++) s += ((n >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
    return s;
  };
  return toHex(a0) + toHex(b0) + toHex(c0) + toHex(d0);
}

/** MD5 hex dari string (di-encode UTF-8 dulu). */
export function md5(input: string): string {
  return md5Bytes(new TextEncoder().encode(input));
}
