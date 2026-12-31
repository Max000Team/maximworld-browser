/* Генерирует PNG-спрайт курсора-снежинки для внешних страниц: assets/cursor-snowflake.png */
'use strict';

const path = require('path');
const fs = require('fs');
const sharp = require('sharp');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <defs>
    <filter id="glow" x="-60%" y="-60%" width="220%" height="220%">
      <feGaussianBlur stdDeviation="1.6" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>
  <g filter="url(#glow)" stroke="#dff6ff" stroke-width="1.7" stroke-linecap="round" fill="none">
    <path d="M16 3v26M4.7 9.5l22.6 13M27.3 9.5L4.7 22.5"/>
    <path d="M13.2 5.5L16 8l2.8-2.5M13.2 26.5L16 24l2.8 2.5M6.7 12.3l3.4-.4-1.2-3.2M25.3 19.7l-3.4.4 1.2 3.2M6.7 19.7l3.4.4-1.2 3.2M25.3 12.3l-3.4-.4 1.2-3.2"/>
  </g>
  <circle cx="16" cy="16" r="2.4" fill="#ffffff"/>
</svg>`;

const out = path.join(__dirname, '..', 'assets', 'cursor-snowflake.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
sharp(Buffer.from(svg)).png().toFile(out).then((info) => {
  console.log('cursor sprite:', out, info.width + 'x' + info.height, info.size + ' bytes');
}).catch((err) => { console.error(err); process.exit(1); });
