# BotArena — a replayable delivery-bidding duel arena

![make.fun](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)
![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/niqiuboom/makefun-botarena/rank.svg)
![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/niqiuboom/makefun-botarena/reward.svg)

Built for the [make.fun bounty](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b).

Two bidding-bot strategies compete for delivery orders. Every duel is
**deterministic**: the same seed and the same two bots always produce the
identical duel log, verified by a short hash shown in the app. That makes
replays exact, leaderboards reproducible, and bot-version comparisons fair —
version X and version Y face the same opponents on the same seeds, and you can
see every individual order whose outcome flipped.

## How to open

Open **`game/index.html`** in desktop Chrome, straight from the local file
system. There is no build step, no server and no network request: the whole
app (engine, CSS, UI) is embedded in that single file.

Alternatively, `main.ts` (Node 22+) materialises the deliverables:

```sh
node main.ts        # writes /output/game/index.html, /output/screenshots/*, /output/dossier.json
```

It also runs a self-check (determinism, 30 orders per leg, capacity never
negative, hash stability) and prints the results.

## The game

- A duel is **30 delivery orders**, played **twice**: once, then again with
  **seats swapped** (capacities reset). Higher total over both legs wins;
  equal totals are a draw.
- Each order needs **1–5 capacity** and has a **price ceiling of 8–28 points**.
- Each bot starts a leg with **24 capacity**. Serving an order costs
  **3 points per capacity unit**.
- For every order both bots see the order size, the ceiling and their own
  remaining capacity, then submit a **hidden integer bid** or **pass**.
- A bid is valid iff `cost < bid ≤ ceiling` and the bot still has enough
  capacity. The **lowest valid bid wins**; on a tie, **fixed seat priority**
  decides (seat 0 wins the tie — which is why the return leg swaps seats).
- The winner spends the capacity and earns `bid − cost` points.

The interesting tension: winning cheaply burns scarce capacity. A bot that
grabs everything at thin margins runs dry, and its opponent then collects the
remaining orders uncontested at full margin. Under capacity scarcity, dear
beats busy — the leaderboard proves it.

## Screens

1. **Arena / live duel** — pick bot A, bot B and a seed; play, pause, step
   forward/back through all 60 rounds. Both bids, the winner, remaining
   capacity and the running score are visible for every order.
2. **Replay** — open a finished duel from its seed alone and step through it
   order by order. Each order explains why it was won or lost (lower bid,
   tie → seat priority, only valid bid, no valid bid). Seed and duel-log hash
   are displayed.
3. **Leaderboard** — round-robin of all built-in bots; every pairing plays
   the chosen seed set (default seeds 1–20) and every duel contains both
   seatings. Wins/draws/losses, league points (3/1/0), average score.
4. **Version comparison** — bot version X vs version Y against the same
   3 opponents on the same seeds (11, 42, 97, 123, 2024): aggregate and
   per-opponent differences, plus every order whose winner changed.
5. **Developer** — the bot interface, the determinism contract, and JSON
   export/import of the complete duel log (import re-verifies the hash
   against the contents and against a fresh run from the seed).

Screenshots of screens 1–4 are in `screenshots/` (seed and duel-log hash are
readable in the live-duel and replay shots).

## Built-in reference bots

| Bot | Strategy | v1 → v2 |
| --- | --- | --- |
| **Sprint** | Low-price volume hunter: bids ~45% of the available margin, tries to win almost everything it can serve | 25% → 45% of margin |
| **Marge** | Margin keeper: bids 80% of the margin, lets cheap orders go, protects capacity | 65% → 80% of margin |
| **Taktik** | Adaptive: prices from remaining capacity vs. remaining orders (42–86% of margin), dearer when capacity is scarce | scarcity pricing −15 pts → tuned |
| **Zufall-fix** | Seeded pseudo-random: bid derived from a hash of (seed, leg, seat, order), in the upper 40–100% of the margin | full margin range → upper range |

All four are deterministic. Zufall-fix looks random in play but is
bit-for-bit reproducible from the duel seed.

Example: seed 42, Marge vs Taktik → **166 : 194**, duel-log hash `9aeb22da`,
every time, on any machine.

## Bot interface

A bot is a plain JavaScript function (or a module exporting one). For every
order the arena calls it with **only the visible state** — it never sees the
opponent's bid, capacity or score:

```js
// my-bot.js — a BotArena bot is one function.
export function bid(state) {
  // state = {
  //   orderIndex:      0..29,   // position in this leg
  //   ordersRemaining: 30..1,   // orders left in this leg, including this one
  //   size:            1..5,    // capacity this order needs
  //   ceiling:         8..28,   // price ceiling in points
  //   cost:            3 * size,// your cost if you win
  //   myCapacity:      0..24,   // your remaining capacity
  //   leg:             0 | 1,   // 0 = first seating, 1 = seats swapped
  //   seat:            0 | 1    // seat 0 wins ties
  // }
  // Return an integer bid, or null to pass.
  // A bid only counts if  cost < bid <= ceiling  and  myCapacity >= size.
  // Lowest valid bid wins; the winner earns bid - cost and spends `size` capacity.
  if (state.myCapacity < state.size) return null;      // cannot serve it
  if (state.ceiling <= state.cost) return null;        // no profit possible
  return state.cost + 1;                                // cheapest possible win
}
```

**Determinism contract:** a bot must be a pure function of the visible state
(and, if it wants randomness, of a seed fixed before the duel — see
Zufall-fix). No `Date.now()`, no `Math.random()`, no network. Orders come
from a seeded PRNG (mulberry32); the duel-log hash is FNV-1a over the
canonical JSON of the log.

## Adding your own bot

Everything lives in `game/index.html`, in the engine block between the
`/*ENGINE_START*/` and `/*ENGINE_END*/` markers:

1. Append an entry to the `BOTS` list: `{ id: "mybot", name: "MyBot", desc: "…" }`.
2. Add a branch in `botBid(botId, version, state, ctx)` returning an integer
   bid or `null`. `version` is `"v1"` or `"v2"` — give both a meaning if you
   want the Version comparison screen to say something interesting.
3. Reload the page. Your bot appears in every picker, the leaderboard and
   the version comparison automatically.

Keep it deterministic (see the contract above) or replays and hashes will —
correctly — expose you.

## Repository layout

```
game/index.html    the complete app (engine + 5 screens, embedded CSS/JS)
screenshots/       4 screenshots with real duel data (seed + hash readable)
dossier.json       structured summary: rules, bots, screens, seed/hash example
main.ts            Node 22+ entry: writes game/, screenshots/, dossier.json to /output + self-check
README.md          this file
LICENSE            MIT
```

## License

MIT — see `LICENSE`.
