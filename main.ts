// BotArena entrypoint (Node 22, standard library only).
// Copies game/ and screenshots/ into the output directory, then writes
// /output/dossier.json with buildDossier from the kit's game library.
// Runs with no arguments in the grader (output is /output); locally you
// may pass an output directory, or set OUTPUT_DIR.
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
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
// exact same bytes as the first. Clear only the entries inside the
// output directory, never the directory itself: in the grader it is
// a mount point the program may write inside but may not remove,
// rename, recreate or chmod.
for (const name of ['game', 'screenshots', 'dossier.json']) {
  rmSync(join(outDir, name), { recursive: true, force: true });
}
mkdirSync(join(outDir, 'game'), { recursive: true });
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
chmodSync(join(outDir, 'game'), 0o755);
chmodSync(join(outDir, 'screenshots'), 0o755);

cpSync(gameDir, join(outDir, 'game'), { recursive: true, dereference: false });
cpSync(shotsDir, join(outDir, 'screenshots'), { recursive: true, dereference: false });

// The grader runs as another user and reads /output after we exit, so
// every copied file must be readable by any user (0644) and every
// directory readable and enterable by any user (0755), whatever mode
// the read-only repository copy gave them.
function fixModes(dir: string): void {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      chmodSync(p, 0o755);
      fixModes(p);
    } else {
      chmodSync(p, 0o644);
    }
  }
}
fixModes(join(outDir, 'game'));
fixModes(join(outDir, 'screenshots'));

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
chmodSync(join(outDir, 'dossier.json'), 0o644);

console.log('wrote ' + outDir + ' (game/, screenshots/, dossier.json)');
