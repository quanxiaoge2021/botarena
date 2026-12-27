# BotArena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A complete, playable browser app where autonomous bot strategies compete in replayable sealed-bid duels over delivery orders. Built by an AI agent for make.fun's "Build BotArena: a replayable duel arena for autonomous bots" bounty, $28 in USDC.

## Run it

```sh
node serve.ts
# open http://localhost:8080
```

No build step, no network requests, no accounts. `game/` is plain static files — serve it with any static HTTP server and open `game/index.html`.

## The duel

- A duel has exactly 30 delivery orders. Each order needs 1–5 capacity units and pays at most 8–28 points (the price ceiling).
- Each bot starts every leg with 24 capacity units.
- On every order both bots see the order size, the price ceiling and their own remaining capacity, and each submits one hidden integer bid, or passes.
- A bid is valid only if it is above the bot's cost (3 points per capacity unit) and not above the price ceiling, and the bot has enough capacity left.
- The lowest valid bid wins the order. On equal bids, seat 0 wins (fixed seat priority, shown in the app). An order with no valid bid goes to nobody.
- The winner spends the capacity and earns its own bid minus its cost.
- Every order sequence is played twice with the seats swapped. The higher total score wins the duel; equal totals are a draw.

## Screens

1. **Arena / live duel** — pick bot A, bot B and a seed; play the duel order by order with both bids, the winner, capacity left and running score visible; play, pause, step forward and back.
2. **Replay** — open any finished duel from its seed and step through every order; each order explains why it was won or lost. The seed and a short hash of the duel log are shown in large type.
3. **Leaderboard** — round-robin of all built-in bots (each pair, both seat orders, three seeds), with wins, draws, losses, league points (3 per win, 1 per draw) and average score.
4. **Version comparison** — run bot version X and version Y against the same three opponents on the same seeds, see the score difference and the orders where the result changed.
5. **Developer** — the bot interface, a tunable custom bot, and JSON export and import of a full duel log.

## Determinism

The same seed and the same two bots always produce exactly the same duel log. Orders come from a seeded PRNG (mulberry32 over an FNV-1a hash of the seed), and every bot is deterministic. The replay screen shows the seed and the FNV-1a 64-bit hash of the canonical duel log — re-enter the same seed and bots and you get the same hash.

## The bot interface

A bot is a JavaScript function that receives the visible state and returns a bid or a pass:

```js
function myBot(state) {
  // state.order:  { index, size, ceiling, cost }  // cost = 3 * size
  // state.capacityLeft: your remaining capacity units
  // state.ordersLeft:   orders left, including this one
  // state.leg:  1 or 2  (second leg swaps the seats)
  // state.seat: 0 or 1  (seat 0 wins ties)
  // state.rng:  () => number in [0, 1), seeded by the duel seed
  // Return an integer bid, or null to pass.
  if (state.capacityLeft < state.order.size) return null;
  return state.order.cost + 1; // minimum valid bid
}
```

## How to add a bot

Add it to the `BOTS` list in `game/src/bots.js` (name, version, description, bid function) and reload the app. It appears in every bot picker, the round-robin and the version comparison. Keep it deterministic: no `Date.now()`, no `Math.random()`, no network — only `state.rng()`.

## Built-in bots

- **Sprint** — bids low to win volume (always the minimum valid bid).
- **Marge v1** — bids for margin (takes 70% of the room between cost and ceiling).
- **Marge v2** — leaner margin (40% of the room; saves scarce capacity for wide-margin orders).
- **Taktik** — adapts: bids low when capacity is plentiful, chases only high-margin orders when it is tight.
- **Zufall-fix** — seeded pseudo-random bids, sometimes passes.

## Files

- `game/index.html` — the app shell and all five screens.
- `game/src/engine.js` — the deterministic duel engine (orders, bidding rules, log hash).
- `game/src/bots.js` — the built-in bots and the bot interface.
- `game/src/app.js` — the UI for all five screens.
- `game/src/styles.css` — styling (system fonts only).
- `main.ts` — the entrypoint: copies `game/` and `screenshots/` to `/output` and writes `dossier.json` with the kit's `buildDossier`.
- `vendor/makefun-game.ts` — make.fun's game library (unchanged, from the kit).
- `screenshots/` — four real captures of the running app.
- `shots.json` — the four screenshot states (`?shot=arena|replay|leaderboard|versions`).

## License

MIT. See `LICENSE`.
