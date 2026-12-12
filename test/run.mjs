// Plays a greedy bot for every trial mode, then checks: replay reproduces the score, tampered logs are rejected,
// two players on one seed see identical queues, different seeds differ.
import {createRequire} from 'node:module';
import {chapterBot} from './chapterbot.mjs';
const Engine = createRequire(import.meta.url)('../src/engine.js');

let failures = 0;
const check = (name, cond) => { if (!cond) { failures++; console.log(`  FAIL: ${name}`); } };

function bot(seed, mode, steps = 1500) {
  const s = Engine.create(seed, mode), log = [];
  let ts = 0, rng = Math.random;
  const tryAct = a => { a.ts = ts; const r = Engine.apply(s, a); if (r.ok) log.push(a); return r.ok; };
  for (let i = 0; i < steps && !Engine.isOver(s); i++) {
    ts += 400 + Math.floor(rng() * 600);
    // deliver anything deliverable
    let did = false;
    s.orders.forEach((o, slot) => { if (!did) s.accounts.forEach((a, ai) => { if (!did && Engine.canDeliver(s, a, o)) did = tryAct({t: 'deliver', acc: ai, slot}); }); });
    if (did) continue;
    // merge any pair on any board
    for (let ai = 0; ai < s.accounts.length && !did; ai++) { const b = s.accounts[ai].board;
      for (let x = 0; x < b.length && !did; x++) { const it = b[x]; if (!it || it.gen || it.lvl >= 4) continue;
        const y = Engine.findItem(b, it.chain, it.lvl, [x]); if (y >= 0) did = tryAct({t: 'move', acc: ai, from: x, to: y}); } }
    if (did) continue;
    // occasionally invest
    if (rng() < 0.1 && s.coins >= 120 && !s.hired.kiro) tryAct({t: 'hire', k: 'kiro'});
    if (rng() < 0.05 && s.coins >= Engine.vendCost(s)) tryAct({t: 'vend', ou: rng() < .5 ? 'workloads' : 'infra'});
    if (rng() < 0.08) { const ai = Math.floor(rng() * s.accounts.length); const types = Object.keys(Engine.STACKS); tryAct({t: 'stack', acc: ai, type: types[Math.floor(rng() * types.length)]}); }
    if (Object.keys(s.hired).length && ts - s.lastTick >= Engine.TICK_MS) tryAct({t: 'tick'});
    if (Engine.MODES[mode].autoMs && ts - s.lastAuto >= Engine.MODES[mode].autoMs) tryAct({t: 'auto'});
    if (Engine.MODES[mode].tiers) { const nt = Engine.nextTier(s); if (nt && s.coins >= Engine.TIERS[nt].cost) tryAct({t: 'unlock', lvl: nt}); }
    // spawn from a random stack; if board is full, sell the lowest item
    const ai = Math.floor(rng() * s.accounts.length), b = s.accounts[ai].board;
    const gens = b.map((it, i) => it && it.gen ? i : -1).filter(i => i >= 0);
    if (gens.length && !tryAct({t: 'spawn', acc: ai, idx: gens[Math.floor(rng() * gens.length)]})) {
      const low = b.findIndex(it => it && !it.gen && it.lvl === 0); if (low >= 0) tryAct({t: 'sell', acc: ai, idx: low}); else if (s.coins >= 60) tryAct({t: 'buy'});
    }
  }
  return {score: s.score, level: s.level, log, over: Engine.isOver(s), ts};
}

for (const mode of ['energy', 'time', 'lightning', 'capstone']) {
  const seed0='2026-09-13';
  const r = bot(seed0, mode);
  const rp = Engine.replay(seed0, mode, r.log);
  check(`${mode}: replay accepts the bot's own log`, rp.ok);
  check(`${mode}: replayed score matches`, rp.score === r.score);
  console.log(`${mode}: score ${r.score} L${r.level} actions ${r.log.length} over=${r.over} elapsed=${(r.ts/1000).toFixed(0)}s | replay ok=${rp.ok} score=${rp.score} match=${rp.score === r.score}`);
  // tamper 1: inflate a delivery by inserting a fake spawn with out-of-order ts
  const t1 = [...r.log]; t1.splice(5, 0, {t: 'spawn', acc: 0, idx: 1, ts: 0});
  // tamper 2: extra tick too soon
  const t2 = [...r.log]; t2.push({t: 'tick', ts: r.ts + 1});
  const a = Engine.replay(seed0, mode, t1), b = Engine.replay(seed0, mode, t2);
  check(`${mode}: out-of-order timestamp rejected`, !a.ok);
  check(`${mode}: early agent tick rejected`, !b.ok);
  console.log(`  tamper(ts) rejected=${!a.ok} (${a.rejected[0]?.msg}) | tamper(tick) rejected=${!b.ok} (${b.rejected[0]?.msg})`);
  if (Engine.MODES[mode].tiers) {
    const skip = Engine.replay(seed0, mode, [{t:'unlock',lvl:3,ts:1}]);
    const gated = Engine.replay(seed0, mode, [{t:'stack',acc:0,type:'ai',ts:1}]);
    check(`${mode}: level-skipping rejected`, !skip.ok);
    check(`${mode}: locked stack rejected`, !gated.ok);
    console.log(`  tier order enforced=${!skip.ok} (${skip.rejected[0]?.msg}) | locked stack blocked=${!gated.ok} (${gated.rejected[0]?.msg})`);
    const s0 = Engine.create(seed0, mode);
    const asks = new Set(); for (let i=0;i<40;i++){ s0.coins+=40; Engine.apply(s0,{t:'skip',ts:i,slot:0}); s0.orders.forEach(o=>o.reqs.forEach(r=>asks.add(Engine.chainTier(r.chain)))); }
    check(`${mode}: queue never asks for locked-level services`, [...asks].every(t=>t===1));
    console.log(`  locked-level services never requested=${[...asks].every(t=>t===1)} (tiers seen: ${[...asks].join(',')})`);
  }
}
// --- new economy rules ---
{
  console.log('\n=== economy rules ===');
  const s = Engine.create('rules', 'energy');
  // build two Subnets up to a tier-5 is slow; instead assert the rule surface directly
  const bad = Engine.replay('rules', 'energy', [{t:'decommission', acc:0, idx:1, ts:1}]);
  check('decommission refuses a stack', !bad.ok);
  console.log(`  decommission refuses a stack: ${!bad.ok} (${bad.rejected[0]?.msg})`);
  const noAgents = Engine.replay('rules', 'energy', [{t:'tick', ts:1}]);
  check('tick refuses with no agents', !noAgents.ok);
  console.log(`  tick refuses with no agents hired: ${!noAgents.ok} (${noAgents.rejected[0]?.msg})`);
  // escalating energy packs
  const s2 = Engine.create('rules', 'energy'); s2.coins = 10000;
  const prices = []; for (let i = 0; i < 4; i++) { prices.push(Engine.packPrice(s2)); Engine.apply(s2, {t:'buy', ts:i*10}); }
  check('energy packs strictly escalate', prices.every((p,i)=>i===0||p>prices[i-1]));
  console.log(`  energy packs escalate: ${prices.join(' -> ')} (strictly rising: ${prices.every((p,i)=>i===0||p>prices[i-1])})`);
  // first tier-5 in a chain pays once
  const s3 = Engine.create('rules', 'energy');
  const b = s3.accounts[0].board;
  const put = (i, chain, lvl) => { b[i] = {chain, lvl}; };
  put(20,'network',3); put(21,'network',3);
  let before = s3.score; Engine.apply(s3, {t:'move', acc:0, from:20, to:21, ts:1});
  const first = s3.score - before;
  put(30,'network',3); put(31,'network',3);
  before = s3.score; Engine.apply(s3, {t:'move', acc:0, from:30, to:31, ts:2});
  const second = s3.score - before;
  check('first tier-5 in a chain pays 100', first === 100);
  check('repeat tier-5 pays nothing', second === 0);
  console.log(`  first tier-5 in a chain pays ${first}, a repeat pays ${second} (farming closed: ${second === 0})`);
  // milestone survives delivering or retiring the item
  const reachedBefore = !!s3.reached.network;
  Engine.apply(s3, {t:'decommission', acc:0, idx:21, ts:3});
  check('milestone survives decommission', reachedBefore && !!s3.reached.network);
  console.log(`  milestone survives decommission: ${reachedBefore && !!s3.reached.network}`);
  // agent shifts are finite in untimed modes
  console.log(`  untimed agent-shift caps: energy ${Engine.MODES.energy.maxTicks}, capstone ${Engine.MODES.capstone.maxTicks}`);
}

// --- campaign chapters ---
{
  console.log('\n=== campaign chapters ===');
  for (const id of Engine.CHAPTER_IDS) {
    const m = Engine.MODES[id];
    const r = chapterBot(id);
    check(`${id}: bot completes the chapter`, r.done && r.over === 'goal');
    check(`${id}: replay reproduces the run`, r.replayOk);
    console.log(`  ${m.num} ${m.name}: done=${r.done} score=${r.score} spent=${r.spent} stars=${r.stars} replay=${r.replayOk}`);
    // fixed seed: whatever seed the client sends, everyone plays the same chapter
    const a = Engine.create('alice', id), b = Engine.create('bob', id);
    check(`${id}: chapter ignores the client seed`, JSON.stringify(a.orders) === JSON.stringify(b.orders) && a.seed === m.seed);
    // scripted opening requests come first
    check(`${id}: opening requests follow the script`, m.orders.slice(0, m.orderSlots).every((n, i) => a.orders[i].name === n));
    // verbs outside the chapter are rejected
    const banned = Engine.ALL_VERBS.filter(v => !m.verbs.includes(v));
    const tries = banned.map(t => Engine.replay(m.seed, id, [{t, acc: 0, idx: 1, slot: 0, ou: 'workloads', type: 'sec', k: 'kiro', lvl: 2, ts: 1}]));
    check(`${id}: locked actions rejected (${banned.join(',')})`, tries.every(x => !x.ok && x.rejected[0].msg === 'Not available in this chapter'));
    // nothing is accepted after the goal is met
    check(`${id}: three stars defined`, Engine.starList(a).length === 3);
  }
  // scripted spawns: chapter 1.2's App stack opens EC2, EC2, EBS, EBS
  const s = Engine.create('x', 'ch1-2'); const appIdx = s.accounts[0].board.findIndex(it => it && it.gen === 'app'); const got = [];
  for (let i = 0; i < 4; i++) { const before = s.accounts[0].board.map(x => x); Engine.apply(s, {t: 'spawn', acc: 0, idx: appIdx, ts: i}); const k = s.accounts[0].board.findIndex((x, j) => x && !before[j]); got.push(Engine.itemDef(s.accounts[0].board[k])[0]); }
  check('ch1-2: scripted App spawns', got.join(',') === 'EC2,EC2,EBS,EBS');
  console.log(`  1.2 opening App spawns: ${got.join(', ')}`);
  // once the goal is met, the run is closed
  const done = Engine.create('x', 'ch1-1'); done.done = true;
  check('finished chapter rejects further actions', !Engine.apply(done, {t: 'spawn', acc: 0, idx: 1, ts: 1}).ok);
  // trials have no verb restrictions or goals
  check('trials have no goal', Engine.goalList(Engine.create('x', 'energy')).length === 0 && !Engine.isOver(Engine.create('x', 'energy')));
}

const q = seed => { const s = Engine.create(seed, 'energy'); const names = s.orders.map(o => o.name); for (let i = 0; i < 6; i++) { Engine.apply(s, {t: 'skip', ts: i, slot: 0}); s.coins += 40; } return names.join(', '); };
const s1 = Engine.create('abc', 'energy'), s2 = Engine.create('abc', 'energy');
console.log('same seed same queue:', JSON.stringify(s1.orders) === JSON.stringify(s2.orders), '| different seeds differ:', q('abc') !== q('xyz'));
check('same seed gives the same queue', JSON.stringify(s1.orders) === JSON.stringify(s2.orders));
check('different seeds give different queues', q('abc') !== q('xyz'));

if (failures) { console.log(`\n${failures} check(s) failed`); process.exit(1); }
console.log('\nall checks passed');
