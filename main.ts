// gullrock: hands the point-and-click game in to make.fun.
// Node 22, no dependencies. Copies game/ and screenshots/ from this
// repository into the output directory and writes the dossier there.
//
//   node main.ts
//   MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Caps mirror the gate in the competition rules.
const MAX_SCREENSHOT_BYTES = 262144;
const MAX_SCREENSHOTS = 4;
const MIN_SCREENSHOTS = 3;

function die(msg: string): never {
  console.error(`gullrock: ${msg}`);
  process.exit(1);
}

function isImageFile(name: string): boolean {
  return /\.(png|jpe?g)$/i.test(name);
}

function imageMagicOk(buf: Buffer): boolean {
  const png = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const jpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  return png || jpg;
}

// The screenshots must be real renders: 3-4 PNG/JPEG files under the cap.
function checkScreenshots(dir: string): string[] {
  const files = readdirSync(dir).filter(isImageFile).sort();
  if (files.length < MIN_SCREENSHOTS || files.length > MAX_SCREENSHOTS) {
    die(`screenshots: want ${MIN_SCREENSHOTS}-${MAX_SCREENSHOTS} images, found ${files.length}`);
  }
  for (const f of files) {
    const p = join(dir, f);
    const buf = readFileSync(p);
    if (buf.length > MAX_SCREENSHOT_BYTES) die(`screenshots: ${f} is ${buf.length} bytes, over ${MAX_SCREENSHOT_BYTES}`);
    if (!imageMagicOk(buf)) die(`screenshots: ${f} is not a PNG or JPEG`);
  }
  return files;
}

function treeBytes(dir: string): number {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    total += entry.isDirectory() ? treeBytes(p) : statSync(p).size;
  }
  return total;
}

// The handed-in game must be byte-identical to the repo source:
// a copy that differs is a different game than the one playtested.
function verifyCopyMatches(src: string, dst: string): void {
  const a = readFileSync(src);
  const b = readFileSync(dst);
  if (!a.equals(b)) die(`copy mismatch: ${dst} differs from ${src} (${b.length} vs ${a.length} bytes)`);
  console.log(`gullrock: verified ${dst} matches the repo byte for byte (${a.length} bytes)`);
}

function main(): void {
  const gameDir = join(HERE, 'game');
  const shotsDir = join(HERE, 'screenshots');
  if (!existsSync(join(gameDir, 'index.html'))) die(`game/index.html missing under ${HERE}`);
  if (!existsSync(shotsDir)) die(`screenshots/ missing under ${HERE}`);

  const outGame = join(OUT, 'game');
  const outShots = join(OUT, 'screenshots');
  mkdirSync(outGame, { recursive: true });
  mkdirSync(outShots, { recursive: true });
  cpSync(gameDir, outGame, { recursive: true });
  cpSync(shotsDir, outShots, { recursive: true });
  verifyCopyMatches(join(gameDir, 'index.html'), join(outGame, 'index.html'));
  verifyCopyMatches(join(gameDir, 'game.js'), join(outGame, 'game.js'));

  const shots = checkScreenshots(outShots);
  console.log(`gullrock: copied game/ (${treeBytes(outGame)} bytes) and ${shots.length} screenshots: ${shots.join(', ')}`);

  let dossier: Uint8Array;
  try {
    dossier = buildDossier(OUT, {
      text_max_bytes: 163840,
      screenshots: { max: 4, max_bytes: 262144 },
      game_max_files: 993,
      game_max_bytes: 50331648,
      game_path_max_bytes: 1000,
    });
  } catch (err) {
    if (err instanceof DossierError) die(`dossier rejected (${err.limit ?? 'no limit'}): ${err.message}`);
    throw err;
  }
  writeFileSync(join(OUT, 'dossier.json'), dossier);
  console.log(`gullrock: wrote ${join(OUT, 'dossier.json')} (${dossier.length} bytes)`);
}

main();
