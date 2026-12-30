// Makes a plain PNG, and reads the size of a JPEG.
const zlib = require('zlib');
const crc = b => {
  let c = ~0;
  for (const x of b) {
    c ^= x;
    for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return ~c >>> 0;
};
const part = (name, data) => {
  const b = Buffer.concat([Buffer.from(name), data]),
    n = Buffer.alloc(4),
    c = Buffer.alloc(4);
  n.writeUInt32BE(data.length);
  c.writeUInt32BE(crc(b));
  return Buffer.concat([n, b, c]);
};
function png(w, h, colour = [200, 30, 30]) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 2;
  const line = Buffer.concat([Buffer.from([0]), Buffer.concat(Array(w).fill(Buffer.from(colour)))]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    part('IHDR', head),
    part('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(line)))),
    part('IEND', Buffer.alloc(0))
  ]);
}
function size(b) {
  for (let i = 2; i < b.length;) {
    const m = b[i + 1],
      n = b.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + n;
  }
  return [0, 0];
}
module.exports = { png, size };
