/*
 * Сборка иконок MaximWorld Browser из исходного логотипа.
 * Исходник: assets/logo-source.jpg (приложенное изображение 1024×1024).
 * Скрипт вырезает круглый значок, делает фон прозрачным и собирает icon.ico
 * (16, 32, 48, 64, 128, 256) + PNG-версии для интерфейса и промо-сайта.
 */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = path.join(ROOT, 'assets', 'logo-source.jpg');
const BUILD = path.join(ROOT, 'build');
const APP_ASSETS = path.join(ROOT, 'assets', 'icons');
const SITE_ASSETS = path.join(ROOT, 'site', 'assets');
const ICO_SIZES = [16, 32, 48, 64, 128, 256];
const PNG_SIZES = [16, 32, 48, 64, 128, 256, 512, 1024];

// Круг логотипа на исходнике: центр (512, 502), радиус ~342 px.
// Кроп 696×696 с центром в (512, 502); маска чуть меньше радиуса, чтобы срезать тень.
const CROP = 696;
const LEFT = 164;
const TOP = 154;
const MASK_RADIUS = 338;

function buildIco(pngFiles) {
  const count = pngFiles.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);
  const entries = [];
  let offset = 6 + count * 16;
  for (const { size, data } of pngFiles) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += data.length;
  }
  return Buffer.concat([header, ...entries, ...pngFiles.map((f) => f.data)]);
}

async function main() {
  if (!fs.existsSync(SOURCE)) throw new Error(`Не найден исходник логотипа: ${SOURCE}`);
  for (const dir of [BUILD, APP_ASSETS, SITE_ASSETS]) fs.mkdirSync(dir, { recursive: true });

  const maskSvg = Buffer.from(
    `<svg width="${CROP}" height="${CROP}" xmlns="http://www.w3.org/2000/svg">` +
      `<circle cx="${CROP / 2}" cy="${CROP / 2}" r="${MASK_RADIUS}" fill="#fff"/></svg>`
  );

  const master = await sharp(SOURCE)
    .extract({ left: LEFT, top: TOP, width: CROP, height: CROP })
    .composite([{ input: maskSvg, blend: 'dest-in' }])
    .resize(1024, 1024, { kernel: 'lanczos3' })
    .png({ compressionLevel: 9 })
    .toBuffer();

  fs.writeFileSync(path.join(BUILD, 'icon-master.png'), master);

  const icoBuffers = [];
  for (const size of PNG_SIZES) {
    const buf = await sharp(master).resize(size, size, { kernel: 'lanczos3' }).png().toBuffer();
    if (ICO_SIZES.includes(size)) icoBuffers.push({ size, data: buf });
    if ([16, 32, 48, 64, 128, 256, 512].includes(size)) {
      fs.writeFileSync(path.join(APP_ASSETS, `icon-${size}.png`), buf);
    }
    if ([16, 32, 48, 64, 128, 256, 512, 1024].includes(size)) {
      fs.writeFileSync(path.join(SITE_ASSETS, `icon-${size}.png`), buf);
    }
  }
  const icon512 = await sharp(master).resize(512, 512).png().toBuffer();
  fs.writeFileSync(path.join(BUILD, 'icon.png'), icon512);
  fs.writeFileSync(path.join(APP_ASSETS, 'icon.png'), icon512);
  fs.writeFileSync(path.join(ROOT, 'assets', 'icon.png'), icon512);

  const ico = buildIco(icoBuffers);
  fs.writeFileSync(path.join(BUILD, 'icon.ico'), ico);
  fs.writeFileSync(path.join(APP_ASSETS, 'icon.ico'), ico);
  fs.writeFileSync(path.join(SITE_ASSETS, 'favicon.ico'), ico);

  console.log(`Готово: build/icon.ico (${ICO_SIZES.join(', ')}), PNG-версии 16–1024 px.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
