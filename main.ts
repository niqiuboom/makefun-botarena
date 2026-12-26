// BotArena — entry point (Node 22+, no dependencies, no build step).
//
// Writes the deliverables to /output:
//   /output/game/index.html   the complete playable app (open it in Chrome)
//   /output/screenshots/*.png screenshots with real duel data
//   /output/dossier.json      structured summary of rules/bots/screens
// then self-checks the engine embedded in game/index.html:
// determinism (same seed -> identical duel-log hash), 30 orders per leg,
// capacity never negative, and the documented seed-42 example hash.
//
// Run:  node main.ts            (OUTPUT_DIR env var overrides /output)

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here: string = dirname(fileURLToPath(import.meta.url));
const repoRoot: string = existsSync(join(here, "game", "index.html")) ? here : process.cwd();
const outDir: string = process.env.OUTPUT_DIR || "/output";

function copyInto(relPath: string): number {
  const src: string = join(repoRoot, relPath);
  const dst: string = join(outDir, relPath);
  mkdirSync(dirname(dst), { recursive: true });
  copyFileSync(src, dst);
  const bytes: number = statSync(dst).size;
  console.log(`wrote ${dst} (${bytes} bytes)`);
  return bytes;
}

// ---- 1. materialise the deliverables -------------------------------------
copyInto(join("game", "index.html"));
for (const name of readdirSync(join(repoRoot, "screenshots")).sort()) {
  if (name.endsWith(".png")) copyInto(join("screenshots", name));
}
copyInto("dossier.json");

// ---- 2. self-check the embedded engine ------------------------------------
const html: string = readFileSync(join(repoRoot, "game", "index.html"), "utf8");
const engineSource: string = html.split("/*ENGINE_START*/")[1].split("/*ENGINE_END*/")[0];
const BotArena: any = new Function(`${engineSource}; return BotArena;`)();

let failures = 0;
function check(label: string, ok: boolean, detail: string): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label} — ${detail}`);
  if (!ok) failures++;
}

const duel1: any = BotArena.runDuel(42, "marge", "v2", "taktik", "v2");
const duel2: any = BotArena.runDuel(42, "marge", "v2", "taktik", "v2");
check("determinism: same seed, same duel-log hash",
  duel1.hash === duel2.hash && JSON.stringify(duel1) === JSON.stringify(duel2),
  `seed 42 Marge vs Taktik -> ${duel1.totalA}:${duel1.totalB}, hash ${duel1.hash} (twice)`);
check("documented example hash", duel1.hash === "9aeb22da",
  `expected 9aeb22da, got ${duel1.hash}`);
check("30 orders, 2 legs (seats swapped)",
  duel1.orders.length === 30 && duel1.legs.length === 2 &&
  duel1.legs[0].seat0 === "marge" && duel1.legs[1].seat0 === "taktik" &&
  duel1.legs.every((leg: any) => leg.rounds.length === 30),
  `orders=${duel1.orders.length}, legs=${duel1.legs.length}, rounds/leg=${duel1.legs[0].rounds.length}`);

let capacityOk = true;
let ordersInRange = true;
for (const seed of [1, 7, 42, 123, 2024]) {
  for (const a of BotArena.BOTS) {
    for (const b of BotArena.BOTS) {
      const d: any = BotArena.runDuel(seed, a.id, "v2", b.id, "v2");
      for (const o of d.orders) {
        if (o.size < 1 || o.size > 5 || o.ceiling < 8 || o.ceiling > 28) ordersInRange = false;
      }
      for (const leg of d.legs) {
        for (const r of leg.rounds) {
          if (r.cap0 < 0 || r.cap1 < 0 || r.cap0 > 24 || r.cap1 > 24) capacityOk = false;
        }
      }
    }
  }
}
check("capacity stays within 0..24 in every round", capacityOk,
  "checked 5 seeds x 16 pairings x 60 rounds");
check("orders stay within size 1..5, ceiling 8..28", ordersInRange,
  "checked 5 seeds x 16 pairings");

const board: any[] = BotArena.runLeaderboard(Array.from({ length: 20 }, (_: unknown, i: number) => i + 1));
check("leaderboard round-robin", board.length === 4 && board.every((r: any) => r.played === 60),
  board.map((r: any) => `${r.name} ${r.points}pts avg ${r.avgScore.toFixed(1)}`).join(" | "));

const cmp: any = BotArena.compareVersions("taktik", "v1", "v2",
  ["sprint", "marge", "zufall"], [11, 42, 97, 123, 2024]);
check("version comparison finds changed orders", cmp.changed.length > 0,
  `Taktik v1 avg ${(cmp.agg.xScore / cmp.agg.duels).toFixed(1)} -> v2 avg ${(cmp.agg.yScore / cmp.agg.duels).toFixed(1)}, ${cmp.changed.length} orders changed winner`);

// Every winning bid must have been valid at the moment it was placed:
// integer, cost < bid <= ceiling, and the winner's capacity covered the size.
let bidsOk = true;
for (const seed of [3, 42, 99, 777]) {
  for (const a of BotArena.BOTS) {
    for (const b of BotArena.BOTS) {
      const d: any = BotArena.runDuel(seed, a.id, "v1", b.id, "v2");
      for (const leg of d.legs) {
        let capBefore: number[] = [24, 24];
        for (const r of leg.rounds) {
          if (r.winnerSeat !== null) {
            const bid: number = r.winnerSeat === 0 ? r.bid0 : r.bid1;
            if (!Number.isInteger(bid) || bid <= r.cost || bid > r.ceiling ||
                capBefore[r.winnerSeat] < r.size || r.profit !== bid - r.cost) bidsOk = false;
          }
          capBefore = [r.cap0, r.cap1];
        }
      }
    }
  }
}
check("every winning bid was valid (cost < bid <= ceiling, capacity covered size)",
  bidsOk, "checked 4 seeds x 16 pairings (v1 vs v2) x 60 rounds");

// JSON export/import round-trip, exactly as the Developer screen does it:
// strip the hash, re-hash the contents, and re-run from the seed.
const exported: string = JSON.stringify(duel1, null, 2);
const imported: any = JSON.parse(exported);
const claimedHash: string = imported.hash;
delete imported.hash;
const contentsHash: string = BotArena.fnv1a(JSON.stringify(imported));
const rerun: any = BotArena.runDuel(imported.seed, imported.botA, imported.versionA,
  imported.botB, imported.versionB);
check("duel-log JSON export/import hash round-trip",
  claimedHash === contentsHash && rerun.hash === claimedHash,
  `exported ${exported.length} chars, claimed ${claimedHash}, contents ${contentsHash}, rerun ${rerun.hash}`);

// Screenshots must be real PNG files, not placeholders.
const shotNames: string[] = readdirSync(join(outDir, "screenshots"))
  .filter((n: string) => n.endsWith(".png")).sort();
const shotsOk: boolean = shotNames.length >= 3 && shotNames.every((n: string) => {
  const buf: Buffer = readFileSync(join(outDir, "screenshots", n));
  return buf.length > 10000 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47; // \x89PNG
});
check("screenshots are real PNGs in /output", shotsOk,
  shotNames.map((n: string) => `${n} ${statSync(join(outDir, "screenshots", n)).size}B`).join(", "));

if (failures > 0) {
  console.error(`BotArena self-check: ${failures} failure(s)`);
  process.exit(1);
}
console.log("BotArena self-check: all checks passed. Open /output/game/index.html in desktop Chrome to play.");
