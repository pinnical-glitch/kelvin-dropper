const sharp = require('sharp');
const path = require('path');
const fs = require('fs');

const OUT_DIR = path.resolve(__dirname, '../public/icons');
fs.mkdirSync(OUT_DIR, { recursive: true });

const SIZES = [192, 512];

async function generateIcons() {
  for (const size of SIZES) {
    // Create a dark background circle with a gradient bolt
    const svgIcon = `
      <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
        <defs>
          <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" style="stop-color:#1a1a3e"/>
            <stop offset="100%" style="stop-color:#0a0a1e"/>
          </linearGradient>
          <linearGradient id="bolt" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" style="stop-color:#6a8aff"/>
            <stop offset="100%" style="stop-color:#aa55ff"/>
          </linearGradient>
        </defs>
        <circle cx="256" cy="256" r="248" fill="url(#bg)" stroke="#3a4a6a" stroke-width="4"/>
        <ellipse cx="256" cy="180" rx="40" ry="20" fill="none" stroke="rgba(100,140,255,0.3)" stroke-width="2"/>
        <path d="M 260 120 L 200 240 L 250 240 L 235 390 L 310 250 L 260 250 Z" fill="url(#bolt)"/>
      </svg>`;

    const outPath = path.join(OUT_DIR, `icon-${size}x${size}.png`);
    
    await sharp(Buffer.from(svgIcon))
      .resize(size, size)
      .png()
      .toFile(outPath);
    
    console.log(`✅ Created ${outPath}`);
  }
  console.log('\n✨ All icons generated!');
}

generateIcons().catch(err => {
  console.error('❌ Error generating icons:', err.message);
  // Create minimal fallback PNGs as 1x1 pixel placeholders
  for (const size of SIZES) {
    const outPath = path.join(OUT_DIR, `icon-${size}x${size}.png`);
    sharp({
      create: {
        width: size,
        height: size,
        channels: 4,
        background: { r: 10, g: 10, b: 30, alpha: 1 }
      }
    })
    .png()
    .toFile(outPath)
    .then(() => console.log(`✅ Created fallback ${outPath}`));
  }
});
