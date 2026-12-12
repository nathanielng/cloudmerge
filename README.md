# CloudMerge

A merge game about AWS architecture. One deterministic engine runs in the browser and in a Lambda verifier,
so a run is fully described by `(seed, mode, action log)` and a score only counts once the log replays cleanly.

```
src/engine.js     pure game engine (no DOM) — the single source of truth for rules
src/ui.html       browser UI; <!--ENGINE--> is replaced by the engine at build time
build.mjs         node build.mjs  ->  dist/ (game files, index.html, campaign.html) + lambda/engine.js
lambda/           Node 22 verifier: POST /runs (replay + store), GET /leaderboard?seed=&mode=
infra/            Python CDK: HTTP API + Lambda + DynamoDB
test/run.mjs      bots play every mode and chapter; checks replay, tamper rejection, chapter rules, determinism
test/chapterbot.mjs  the focused bot that clears each campaign chapter
```

## Play
Open `dist/index.html` for the mode picker, or `dist/campaign.html` for the chapter map. Query params:

- `?seed=friday-night` — everyone on the same seed gets the same request queue and spawn sequence per stack
Three preset files are built, and any of them accepts `?mode=` to switch:

| File | Mode | Shape |
|---|---|---|
| `cloudmerge.html` | `energy` | 150 energy, no clock |
| `cloudmerge-lightning.html` | `lightning` | 7 minutes, all seven stacks pre-deployed and auto-deploying every 8s, six open requests in two rows |
| `cloudmerge.html?mode=capstone` | `capstone` | the end of the campaign: no clock, four stack levels unlocked in order, higher levels pay bigger delivery bonuses (`cloudmerge-extended.html` redirects here) |
| `cloudmerge.html?mode=ch1-1` … `ch1-4` | chapters | the campaign; see below |

- `?mode=energy|time|lightning|capstone|ch1-1|…`
- `?api=https://<id>.execute-api.<region>.amazonaws.com` — enables Submit + leaderboard on the run-complete sheet

Energy never regenerates. Deliveries refund it, energy packs cost coins, agents never spend it.

## Economy
Points come from deliveries, from the first time each chain reaches tier 5 (100, once per chain, recorded in
`state.reached` so it survives delivering or retiring the item), and from Well-Architected. Repeat tier-5 merges pay
nothing, so farming the top of a chain is not a scoring strategy.

A tier-5 service cannot merge further, so it leaves the board by delivery or by `decommission` (+220 coins). Energy
packs cost `60 x (buys + 1)`, and in the untimed modes agents work a finite number of shifts (`maxTicks`), so a run
converges instead of being propped up indefinitely by selling and recycling.

## Campaign
The campaign replaces the old Extended mode. It runs in four acts that follow the four stack levels; Act 1 is the
tutorial, and the Capstone (the old Extended game) closes Act 4. Acts 2 to 4 are listed on the map as coming soon.

Each chapter is a mode in `MODES` with `chapter: true`, so the verifier and leaderboard handle it with no special case:

- `seed` is pinned, so everyone plays the same chapter whatever the URL says (the verifier keys the leaderboard on it).
- `verbs` lists the only actions allowed; anything else is rejected by the engine, so a log can't use a mechanic the
  chapter hasn't taught yet. The UI hides those controls.
- `script` fixes the first spawns from a stack and `orders` fixes the opening requests, so the lesson always appears
  on cue; after that the seeded streams take over and it is a normal scored run.
- `goal` is a checklist (`deliveries`, `cl`, `reach`, `decoms`); the run ends the moment every item holds.
  `stars` adds two more (`maxSpent`, `minScore`, `maxMs`). Chapters give no energy on level-up, so budgets stay exact.

| Chapter | Teaches | Goal |
|---|---|---|
| 1.1 Hello, Subnet | spawn, merge, deliver (Network stack only) | ship 2 requests |
| 1.2 Lift and shift | one stack, two chains; inspecting services | ship 3 requests |
| 1.3 Running lean | energy refunds, skip, sell, energy packs | ship 5 requests on 20 energy |
| 1.4 Infrastructure as code | CDK L2 upgrade, tier 5, decommission | upgrade, build a Transit Gateway, decommission it |

Coaching lives only in the UI (`COACH` in `src/ui.html`): a tip banner and a pulsing highlight that advance as the
board changes. Tips are never logged and never affect the score. Stars, the tips switch and the run in progress are
kept in the browser's localStorage (prefix `cloudmerge.`), so a refresh resumes the run; a timed run's clock keeps
running while you're away.

## Stack levels (Capstone)
`STACK_TIER` groups the seven stacks into four levels — Foundation (net, app), Platform (sec, data),
Experience (edge, ops), Intelligence (ai). A level unlocks only once every earlier level is unlocked,
costs 250 / 600 / 1200 coins, and a delivery pays the bonus of its highest-level service (1× / 1.35× / 1.7× / 2.2×).
The request queue is filtered to blueprints whose services all come from unlocked levels, so it never asks for
something you cannot build.

## Deploy the game to GitHub Pages
The game is a static site, so Pages hosts it as is. `node build.mjs` writes `dist/` (an `index.html` mode picker,
a `campaign.html` chapter map and the game files); `.github/workflows/pages.yml` runs the tests, builds, and publishes `dist/` on every push to `main`.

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
