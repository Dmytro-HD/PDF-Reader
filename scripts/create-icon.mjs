import { deflateSync } from "node:zlib";
import { writeFile } from "node:fs/promises";
// Original geometric book mark, generated without a graphics dependency.
const size = 1024;
const pixels = Buffer.alloc(size * (size * 4 + 1));
const roundRect = (x, y, left, top, width, height, radius) => {
  const dx = Math.max(left + radius - x, 0, x - (left + width - radius));
  const dy = Math.max(top + radius - y, 0, y - (top + height - radius));
  return (
    x >= left &&
    x <= left + width &&
    y >= top &&
    y <= top + height &&
    dx * dx + dy * dy <= radius * radius
  );
};
for (let y = 0; y < size; y++)
  for (let x = 0; x < size; x++) {
    let color = [27, 49, 87];
    if (roundRect(x, y, 220, 235, 584, 574, 72)) color = [70, 105, 175];
    if (
      roundRect(x, y, 220, 205, 268, 560, 42) ||
      roundRect(x, y, 512, 205, 292, 560, 42)
    )
      color = [245, 248, 255];
    if (
      roundRect(x, y, 548, 273, 182, 28, 14) ||
      roundRect(x, y, 548, 343, 144, 28, 14) ||
      roundRect(x, y, 548, 413, 182, 28, 14)
    )
      color = [151, 181, 238];
    if (roundRect(x, y, 270, 273, 166, 290, 26)) color = [50, 103, 220];
    const offset = y * (size * 4 + 1) + 1 + x * 4;
    pixels[offset] = color[0];
    pixels[offset + 1] = color[1];
    pixels[offset + 2] = color[2];
    pixels[offset + 3] = 255;
  }
function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, crc]);
}
const header = Buffer.alloc(13);
header.writeUInt32BE(size, 0);
header.writeUInt32BE(size, 4);
header[8] = 8;
header[9] = 6;
await writeFile(
  "assets/icon.png",
  Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]),
);
console.log("Created assets/icon.png");
