# CloudMerge

A merge game about AWS architecture. One deterministic engine runs in the browser and in a Lambda verifier,
so a run is fully described by `(seed, mode, action log)` and a score only counts once the log replays cleanly.

```
src/engine.js     pure game engine (no DOM) — the single source of truth for rules
src/ui.html       browser UI; <!--ENGINE--> is replaced by the engine at build time
build.mjs         node build.mjs  ->  dist/cloudmerge.html + lambda/engine.js
lambda/           Node 22 verifier: POST /runs (replay + store), GET /leaderboard?seed=&mode=
infra/            Python CDK: HTTP API + Lambda + DynamoDB
test/run.mjs      bot plays both modes, checks replay, tamper rejection, seed determinism
```

## Play
Open `dist/cloudmerge.html`. Query params:

- `?seed=friday-night` — everyone on the same seed gets the same request queue and spawn sequence per stack
Three preset files are built, and any of them accepts `?mode=` to switch:

| File | Mode | Shape |
|---|---|---|
| `cloudmerge.html` | `energy` | 150 energy, no clock |
| `cloudmerge-lightning.html` | `lightning` | 7 minutes, all seven stacks pre-deployed and auto-deploying every 8s, six open requests in two rows |
| `cloudmerge-extended.html` | `extended` | no clock, four stack levels unlocked in order, higher levels pay bigger delivery bonuses |

- `?mode=energy|time|lightning|extended`
- `?api=https://<id>.execute-api.<region>.amazonaws.com` — enables Submit + leaderboard on the run-complete sheet

Energy never regenerates. Deliveries refund it, energy packs cost coins, agents never spend it.

## Economy
Points come from deliveries, from the first time each chain reaches tier 5 (100, once per chain, recorded in
`state.reached` so it survives delivering or retiring the item), and from Well-Architected. Repeat tier-5 merges pay
nothing, so farming the top of a chain is not a scoring strategy.

A tier-5 service cannot merge further, so it leaves the board by delivery or by `decommission` (+220 coins). Energy
packs cost `60 x (buys + 1)`, and in the untimed modes agents work a finite number of shifts (`maxTicks`), so a run
converges instead of being propped up indefinitely by selling and recycling.

## Stack levels (extended)
`STACK_TIER` groups the seven stacks into four levels — Foundation (net, app), Platform (sec, data),
Experience (edge, ops), Intelligence (ai). A level unlocks only once every earlier level is unlocked,
costs 250 / 600 / 1200 coins, and a delivery pays the bonus of its highest-level service (1× / 1.35× / 1.7× / 2.2×).
The request queue is filtered to blueprints whose services all come from unlocked levels, so it never asks for
something you cannot build.

## Deploy the game to GitHub Pages
The game is a static site, so Pages hosts it as is. `node build.mjs` writes `dist/` (an `index.html` mode picker plus
the three game files); `.github/workflows/pages.yml` runs the tests, builds, and publishes `dist/` on every push to `main`.

1. Push this project to a public GitHub repo (Pages on a free plan needs a public repo).
2. In the repo, open Settings, then Pages, and set Source to **GitHub Actions**. This is the one step the workflow
   cannot do for you; without it the deploy step fails with a 404.
3. Push to `main` (or run the workflow from the Actions tab). The site appears at `https://<user>.github.io/<repo>/`.

Pages hosts the game only. The leaderboard needs the CDK stack below, and the game enables Submit once you open it
with `?api=<ApiUrl>`.

## Verify
Every accepted action is logged with `ts` (ms since match start). The verifier replays the log with the same engine:
non-monotonic timestamps, actions past the time limit, agent ticks closer than 25 s, or any rule violation rejects the run,
and the replayed score must equal the claim.

```
node build.mjs && node test/run.mjs
```

## Deploy the verifier
```
node build.mjs                      # refreshes lambda/engine.js
cd infra
uv pip install -r requirements.txt  # into ~/.venv
cdk bootstrap                        # once per account/region
cdk deploy
```
Take the `ApiUrl` output (drop the trailing slash) and open the game with `?api=<ApiUrl>`.

## Next: live play
The action log already carries timestamps, so live mode is a transport change, not a rules change:
stream accepted actions to a WebSocket API as they happen, have the same Lambda replay incrementally,
and fan out each player's score to the room. Time trial and energy trial both work unchanged.
