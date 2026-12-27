// BotArena entrypoint (Node 22, standard library only).
// Copies game/ and screenshots/ into the output directory, then writes
// /output/dossier.json with buildDossier from the kit's game library.
// Runs with no arguments in the grader (output is /output); locally you
// may pass an output directory, or set OUTPUT_DIR.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoRoot = resolve(fileURLToPath(new URL('.', import.meta.url)));
const outDir = resolve(process.argv[2] ?? process.env.OUTPUT_DIR ?? '/output');

const gameDir = join(repoRoot, 'game');
const shotsDir = join(repoRoot, 'screenshots');

if (!existsSync(gameDir)) throw new Error('game/ is missing from the repository');
if (!existsSync(shotsDir)) throw new Error('screenshots/ is missing from the repository');

// Start from a clean output directory so a second run writes the
// exact same bytes as the first.
rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(outDir, 'game'), { recursive: true });
mkdirSync(join(outDir, 'screenshots'), { recursive: true });

cpSync(gameDir, join(outDir, 'game'), { recursive: true, dereference: false });
cpSync(shotsDir, join(outDir, 'screenshots'), { recursive: true, dereference: false });

// The dossier is built from what was just copied, with the gate's caps:
// at most 160 KiB of source text, at most 4 screenshots of 256 KiB each,
// at most 993 game entries totalling 48 MiB, paths at most 1000 bytes.
const dossier = buildDossier(outDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});
writeFileSync(join(outDir, 'dossier.json'), dossier);

console.log('wrote ' + outDir + ' (game/, screenshots/, dossier.json)');
