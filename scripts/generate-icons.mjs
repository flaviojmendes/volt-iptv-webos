import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

// Zero-dependency PNG encoder for LG webOS required assets:
// - icon.png (80x80)
// - largeIcon.png (130x130)
// - splash.png (1920x1080)
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) {
    c = (c >>> 8) ^ crcTable[(c ^ buf[i]) & 0xff];
  }
  return (c ^ -1) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodeRGBA(width, height, raw) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function createIconPNG(size) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const border = Math.max(4, Math.round(size * 0.06));
  const innerOffset = Math.round(size * 0.16);
  const shadow = Math.max(4, Math.round(size * 0.07));

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      let r = 13, g = 13, b = 13, a = 255;

      if (x < border || x >= size - border || y < border || y >= size - border) {
        r = 244; g = 244; b = 240;
      }

      const sx1 = innerOffset + shadow;
      const sy1 = innerOffset + shadow;
      const sx2 = size - innerOffset + shadow - border;
      const sy2 = size - innerOffset + shadow - border;
      if (x >= sx1 && x < sx2 && y >= sy1 && y < sy2) {
        r = 255; g = 51; b = 102;
      }

      const bx1 = innerOffset;
      const by1 = innerOffset;
      const bx2 = size - innerOffset - border;
      const by2 = size - innerOffset - border;
      if (x >= bx1 && x < bx2 && y >= by1 && y < by2) {
        r = 204; g = 255; b = 0;
        const nx = (x - bx1) / (bx2 - bx1);
        const ny = (y - by1) / (by2 - by1);
        const inLeftLeg = ny >= 0.22 && ny <= 0.78 && Math.abs(nx - (0.22 + (ny - 0.22) * 0.48)) < 0.11;
        const inRightLeg = ny >= 0.22 && ny <= 0.78 && Math.abs(nx - (0.78 - (ny - 0.22) * 0.48)) < 0.11;
        if (inLeftLeg || inRightLeg) {
          r = 0; g = 0; b = 0;
        }
      }

      const px = rowStart + 1 + x * 4;
      raw[px] = r; raw[px + 1] = g; raw[px + 2] = b; raw[px + 3] = a;
    }
  }

  return encodeRGBA(size, size, raw);
}

function createSplashPNG(width = 1920, height = 1080) {
  const raw = Buffer.alloc(height * (width * 4 + 1));
  const cx = width / 2;
  const cy = height / 2;

  // Center Neo-Brutalist emblem box (280x280) with hard coral shadow + architectural border frame
  const boxHalf = 140;
  const shadowOff = 18;
  const framePad = 48;
  const frameThickness = 6;

  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    const isGridY = y % 60 === 0;

    for (let x = 0; x < width; x++) {
      let r = 13, g = 13, b = 13, a = 255; // #0D0D0D Deep Obsidian

      // Subtle architectural 60px gridlines
      if (isGridY || x % 60 === 0) {
        r = 24; g = 24; b = 22;
      }

      // Outer 10-foot safe-zone brutalist frame
      const inOuterFrame =
        x >= framePad && x < width - framePad && y >= framePad && y < height - framePad &&
        (x < framePad + frameThickness ||
          x >= width - framePad - frameThickness ||
          y < framePad + frameThickness ||
          y >= height - framePad - frameThickness);
      if (inOuterFrame) {
        r = 244; g = 244; b = 240; // #F4F4F0
      }

      // Hard coral offset shadow behind center badge
      const sx1 = cx - boxHalf + shadowOff;
      const sx2 = cx + boxHalf + shadowOff;
      const sy1 = cy - boxHalf + shadowOff;
      const sy2 = cy + boxHalf + shadowOff;
      if (x >= sx1 && x < sx2 && y >= sy1 && y < sy2) {
        r = 255; g = 51; b = 102; // #FF3366
      }

      // Center Acid Volt Emblem
      const bx1 = cx - boxHalf;
      const bx2 = cx + boxHalf;
      const by1 = cy - boxHalf;
      const by2 = cy + boxHalf;
      if (x >= bx1 && x < bx2 && y >= by1 && y < by2) {
        // Thick paper border around volt square
        if (x < bx1 + 8 || x >= bx2 - 8 || y < by1 + 8 || y >= by2 - 8) {
          r = 244; g = 244; b = 240;
        } else {
          r = 204; g = 255; b = 0; // #CCFF00
          const nx = (x - bx1) / (bx2 - bx1);
          const ny = (y - by1) / (by2 - by1);
          const inLeftLeg = ny >= 0.22 && ny <= 0.78 && Math.abs(nx - (0.22 + (ny - 0.22) * 0.48)) < 0.095;
          const inRightLeg = ny >= 0.22 && ny <= 0.78 && Math.abs(nx - (0.78 - (ny - 0.22) * 0.48)) < 0.095;
          if (inLeftLeg || inRightLeg) {
            r = 0; g = 0; b = 0;
          }
        }
      }

      // Crisp horizontal Acid Volt loading accent bar under the emblem
      const barY1 = cy + boxHalf + 56;
      const barY2 = barY1 + 16;
      const barX1 = cx - 220;
      const barX2 = cx + 220;
      if (x >= barX1 && x < barX2 && y >= barY1 && y < barY2) {
        if (x < barX1 + 3 || x >= barX2 - 3 || y < barY1 + 3 || y >= barY2 - 3) {
          r = 244; g = 244; b = 240;
        } else if (x < barX1 + 290) {
          r = 204; g = 255; b = 0;
        } else {
          r = 26; g = 26; b = 26;
        }
      }

      const px = rowStart + 1 + x * 4;
      raw[px] = r; raw[px + 1] = g; raw[px + 2] = b; raw[px + 3] = a;
    }
  }

  return encodeRGBA(width, height, raw);
}

const pubDir = path.resolve(process.cwd(), 'public');
const storeDir = path.resolve(process.cwd(), 'store-assets');
fs.mkdirSync(pubDir, { recursive: true });
fs.mkdirSync(storeDir, { recursive: true });

fs.writeFileSync(path.join(pubDir, 'icon.png'), createIconPNG(80));
fs.writeFileSync(path.join(pubDir, 'largeIcon.png'), createIconPNG(130));
fs.writeFileSync(path.join(pubDir, 'splash.png'), createSplashPNG(1920, 1080));

// LG Seller Lounge Store Listing Assets
fs.writeFileSync(path.join(storeDir, 'store-icon-512x512.png'), createIconPNG(512));
fs.writeFileSync(path.join(storeDir, 'launcher-bg-1920x1080.png'), createSplashPNG(1920, 1080));
console.log(
  'Generated public/ (80, 130, 1920x1080) and store-assets/ (store-icon-512x512.png, launcher-bg-1920x1080.png)'
);
