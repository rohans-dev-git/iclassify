import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const BUILD_DIR = path.resolve('build');
fs.mkdirSync(BUILD_DIR, { recursive: true });

// Pure-JS CRC32 for PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(size, rgba) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter: None
    rgba.copy(raw, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeBmpFrame(size, rgba) {
  // 32-bit BGRA bottom-up DIB + 1-bit AND mask for NSIS makensis compatibility
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); // biSize
  header.writeInt32LE(size, 4); // biWidth
  header.writeInt32LE(size * 2, 8); // biHeight (XOR + AND)
  header.writeUInt16LE(1, 12); // biPlanes
  header.writeUInt16LE(32, 14); // biBitCount
  header.writeUInt32LE(0, 16); // biCompression (BI_RGB)
  const xorSize = size * size * 4;
  const andRowBytes = Math.ceil(size / 32) * 4;
  const andSize = andRowBytes * size;
  header.writeUInt32LE(xorSize + andSize, 20); // biSizeImage

  const xor = Buffer.alloc(xorSize);
  const andMask = Buffer.alloc(andSize); // all 0s (alpha controls transparency)

  for (let y = 0; y < size; y += 1) {
    const dstY = size - 1 - y;
    for (let x = 0; x < size; x += 1) {
      const si = (y * size + x) * 4;
      const di = (dstY * size + x) * 4;
      xor[di] = rgba[si + 2]; // B
      xor[di + 1] = rgba[si + 1]; // G
      xor[di + 2] = rgba[si]; // R
      xor[di + 3] = rgba[si + 3]; // A
    }
  }

  return Buffer.concat([header, xor, andMask]);
}

// 16x16 logical pixel art design: obsidian tile + cyan frame + crisp "iC" glyph
const GLYPH_I = [
  '0110',
  '0000',
  '0110',
  '0110',
  '0110',
  '0110',
  '0110',
  '0110',
];

const GLYPH_C = [
  '011111',
  '110001',
  '110000',
  '110000',
  '110000',
  '110000',
  '110001',
  '011111',
];

function renderIcon(size) {
  const buf = Buffer.alloc(size * size * 4);

  const setPx = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    buf[i] = r;
    buf[i + 1] = g;
    buf[i + 2] = b;
    buf[i + 3] = a;
  };

  const margin = Math.max(0, Math.round(size * 0.04));
  const innerMin = margin;
  const innerMax = size - 1 - margin;
  const borderW = Math.max(1, Math.round(size * 0.055));
  const cornerCut = Math.max(1, Math.round(size * 0.09));

  for (let y = innerMin; y <= innerMax; y += 1) {
    for (let x = innerMin; x <= innerMax; x += 1) {
      const dx = Math.min(x - innerMin, innerMax - x);
      const dy = Math.min(y - innerMin, innerMax - y);
      // Slight chamfered futuristic corners on larger icons
      if (size >= 32 && dx + dy < cornerCut) continue;

      const onBorder =
        x < innerMin + borderW ||
        x > innerMax - borderW ||
        y < innerMin + borderW ||
        y > innerMax - borderW ||
        (size >= 32 && dx + dy < cornerCut + borderW);

      if (onBorder) {
        // Subtle cyan gradient from #22d3ee to #0284c7
        const t = (x + y) / (size * 2);
        const r = Math.round(34 * (1 - t) + 2 * t);
        const g = Math.round(211 * (1 - t) + 132 * t);
        const b = Math.round(238 * (1 - t) + 199 * t);
        setPx(x, y, r, g, b, 255);
      } else {
        // Deep obsidian tile background (#06080b -> #0e141e)
        const t = y / size;
        const r = Math.round(6 + 8 * t);
        const g = Math.round(8 + 12 * t);
        const b = Math.round(11 + 19 * t);
        setPx(x, y, r, g, b, 255);
      }
    }
  }

  // Subtle corner ticks inside tile on 48+ sizes
  if (size >= 48) {
    const pad = innerMin + borderW + Math.round(size * 0.08);
    const len = Math.max(3, Math.round(size * 0.09));
    for (let i = 0; i < len; i += 1) {
      setPx(pad + i, pad, 43, 55, 74, 255);
      setPx(pad, pad + i, 43, 55, 74, 255);
      setPx(size - 1 - pad - i, size - 1 - pad, 43, 55, 74, 255);
      setPx(size - 1 - pad, size - 1 - pad - i, 43, 55, 74, 255);
    }
  }

  // Draw crisp centered "iC" glyph (11 units wide x 8 units tall)
  const scale = Math.max(1, Math.floor((size * 0.56) / 11));
  const totalW = 11 * scale;
  const totalH = 8 * scale;
  const startX = Math.floor((size - totalW) / 2);
  const startY = Math.floor((size - totalH) / 2);

  const drawGlyph = (bitmap, offsetX, r, g, b) => {
    for (let gy = 0; gy < bitmap.length; gy += 1) {
      const row = bitmap[gy];
      for (let gx = 0; gx < row.length; gx += 1) {
        if (row[gx] !== '1') continue;
        for (let sy = 0; sy < scale; sy += 1) {
          for (let sx = 0; sx < scale; sx += 1) {
            setPx(startX + (offsetX + gx) * scale + sx, startY + gy * scale + sy, r, g, b, 255);
          }
        }
      }
    }
  };

  // Bright cyan "i" and crisp slate-white "C"
  drawGlyph(GLYPH_I, 0, 34, 211, 238);
  drawGlyph(GLYPH_C, 5, 226, 232, 240);

  return buf;
}

function buildIco(sizes) {
  const frames = sizes.map((size) => {
    const rgba = renderIcon(size);
    const data = size >= 256 ? encodePng(size, rgba) : encodeBmpFrame(size, rgba);
    return { size, data };
  });

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: ICO
  header.writeUInt16LE(frames.length, 4);

  const dirEntries = [];
  let offset = 6 + frames.length * 16;
  for (const frame of frames) {
    const entry = Buffer.alloc(16);
    entry[0] = frame.size >= 256 ? 0 : frame.size;
    entry[1] = frame.size >= 256 ? 0 : frame.size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(frame.data.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += frame.data.length;
  }

  return Buffer.concat([header, ...dirEntries, ...frames.map((f) => f.data)]);
}

const icoPath = path.join(BUILD_DIR, 'icon.ico');
const pngPath = path.join(BUILD_DIR, 'icon.png');

fs.writeFileSync(icoPath, buildIco([16, 32, 48, 64, 256]));
fs.writeFileSync(pngPath, encodePng(256, renderIcon(256)));

console.log(`Generated ${icoPath} (${fs.statSync(icoPath).size} bytes)`);
console.log(`Generated ${pngPath} (${fs.statSync(pngPath).size} bytes)`);
