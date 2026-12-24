// Encodes the generated PNG surface sets to KTX2/Basis (ETC1S) with full mip chains.
// Usage: node encode.mjs <pngDir> <outDir> [shard/shards]   (needs `ktx2-encoder` and `sharp`)
import fs from 'node:fs';
import path from 'node:path';
import { encodeToKTX2 } from 'ktx2-encoder';
import sharp from 'sharp';

const [, , src, out, shard = '0/1'] = process.argv;
const [index, total] = shard.split('/').map(Number);
const imageDecoder = async (bytes) => {
  const img = await sharp(Buffer.from(bytes))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: img.info.width, height: img.info.height, data: new Uint8Array(img.data) };
};
fs.mkdirSync(out, { recursive: true });
const files = fs
  .readdirSync(src)
  .filter((f) => f.endsWith('.png'))
  .sort();
for (const [i, file] of files.entries()) {
  if (i % total !== index) continue;
  const color = file.endsWith('_a.png');
  const normal = file.endsWith('_n.png');
  const data = await encodeToKTX2(new Uint8Array(fs.readFileSync(path.join(src, file))), {
    isUASTC: false,
    qualityLevel: normal ? 250 : color ? 235 : 200,
    compressionLevel: 2,
    generateMipmap: true,
    isPerceptual: color,
    isSetKTX2SRGBTransferFunc: color,
    isNormalMap: normal,
    imageDecoder,
  });
  fs.writeFileSync(path.join(out, file.replace('.png', '.ktx2')), data);
  console.error(`${file} ${(data.length / 1024) | 0} KB`);
}
