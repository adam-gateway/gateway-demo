// The little of CBOR (RFC 8949) that adam-beacon's frames and the chat's streams use.
export function encode(v) {
  const head = (major, n) => {
    if (n < 24) return Buffer.from([(major << 5) | n]);
    if (n < 256) return Buffer.from([(major << 5) | 24, n]);
    if (n < 65536) return Buffer.from([(major << 5) | 25, n >> 8, n & 255]);
    const b = Buffer.alloc(9);
    b[0] = (major << 5) | 27;
    b.writeBigUInt64BE(BigInt(n), 1);
    return n < 4294967296 ? Buffer.concat([Buffer.from([(major << 5) | 26]), b.subarray(5)]) : b;
  };
  if (v === null) return Buffer.from([0xf6]);
  if (typeof v === "number") return head(0, v);
  if (typeof v === "string") return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)]);
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  if (Array.isArray(v)) return Buffer.concat([head(4, v.length), ...v.map(encode)]);
  throw new Error(`cannot encode ${typeof v}`);
}

export const decode = (buffer) => decodeAll(buffer)[0];

/** Every item of a CBOR sequence (RFC 8742). */
export function decodeAll(buffer) {
  let at = 0;
  const item = () => {
    const first = buffer[at++];
    const major = first >> 5;
    let n = first & 31;
    if (major === 7 && n === 27) return buffer.readDoubleBE((at += 8) - 8);
    if (n >= 24 && n <= 27) {
      const size = 1 << (n - 24);
      n = size === 8 ? Number(buffer.readBigUInt64BE(at)) : buffer.readUIntBE(at, size);
      at += size;
    } else if (n > 27) throw new Error("not a frame this demo reads");
    if (major === 0) return n;
    if (major === 1) return -1 - n;
    if (major === 2 || major === 3) {
      const b = buffer.subarray(at, (at += n));
      return major === 2 ? b : b.toString();
    }
    if (major === 4) return Array.from({ length: n }, item);
    if (major === 5) return Object.fromEntries(Array.from({ length: n }, () => [item(), item()]));
    if (major === 6) return item(); // a tag: its value is enough here
    if (major === 7 && n >= 20 && n <= 22) return [false, true, null][n - 20];
    throw new Error("not a frame this demo reads");
  };
  const items = [];
  while (at < buffer.length) items.push(item());
  return items;
}
