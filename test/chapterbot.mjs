import {createRequire} from 'node:module';
const E = createRequire(import.meta.url)('../src/engine.js');
// A focused chapter bot used by the tests: ships what it can, merges toward open requests, spawns from the stack that feeds the biggest gap.
export function chapterBot(mode, opts = {}) {
  const s = E.create('x', mode), log = []; let ts = 0; const m = E.MODES[mode];
  const act = a => { a.ts = ts; const r = E.apply(s, a); if (r.ok) log.push(a); return r.ok; };
  const need = () => { const n = {}; s.orders.forEach(o => o.reqs.forEach(r => { n[r.chain] = Math.max(n[r.chain] ?? -1, r.lvl); })); const g = (opts.hold && s.score < opts.hold) ? {} : (m.goal || {}); (g.reach || []).forEach(([c, l]) => n[c] = Math.max(n[c] ?? -1, l)); return n; };
  for (let i = 0; i < 2000 && !E.isOver(s); i++) {
    ts += opts.step || 1500;
    const b = s.accounts[0].board;
    let did = false;
    // deliver the best-paying deliverable order
    const ready = s.orders.map((o, slot) => ({o, slot})).filter(x => E.canDeliver(s, s.accounts[0], x.o)).sort((a, c) => c.o.coins - a.o.coins);
    // don't spend the only network item needed for a reach goal? keep it simple
    if (ready.length && act({t: 'deliver', acc: 0, slot: ready[0].slot})) continue;
    // decommission tier-5 if allowed and the goal wants it
    const top = b.findIndex(it => it && !it.gen && it.lvl === 4);
    if (top >= 0 && E.allowed(s, 'decommission') && act({t: 'decommission', acc: 0, idx: top})) continue;
    // upgrade net when the goal asks and coins allow
    if (m.goal?.cl && E.maxCl(s) < m.goal.cl) { const gi = b.findIndex(it => it && it.gen === 'net'); if (gi >= 0 && s.coins >= E.CL_COST[2] && act({t: 'upgrade', acc: 0, idx: gi})) continue; }
    // merge a pair that is useful (needed chain, below needed lvl), else any pair
    const n = need();
    for (const useful of [true, false]) { if (did) break;
      for (let x = 0; x < b.length && !did; x++) { const it = b[x]; if (!it || it.gen || it.lvl >= 4) continue;
        if (useful && !(n[it.chain] > it.lvl)) continue;
        if (opts.hold && it.chain === 'network' && it.lvl === 3 && s.score < opts.hold) continue;
        const y = E.findItem(b, it.chain, it.lvl, [x]); if (y >= 0) did = act({t: 'move', acc: 0, from: x, to: y}); } }
    if (did) continue;
    // skip an order that needs things we can't build cheaply (optional)
    if (opts.skip && E.allowed(s, 'skip') && s.coins >= 40) { const hard = s.orders.findIndex(o => o.reqs.some(r => r.lvl >= 3)); if (hard >= 0 && !(m.goal?.reach)) { if (act({t: 'skip', slot: hard})) continue; } }
    if (opts.value && E.allowed(s, 'skip') && s.coins >= 40 + opts.reserve) { const cheap = s.orders.findIndex(o => o.coins < opts.value); if (cheap >= 0 && act({t: 'skip', slot: cheap})) continue; }
    // spawn: pick the stack feeding the biggest gap
    const gens = b.map((it, i) => it && it.gen ? i : -1).filter(i => i >= 0);
    const miss = {}; s.orders.forEach(o => { const used = []; o.reqs.forEach(r => { const k = E.findItem(b, r.chain, r.lvl, used); if (k >= 0) used.push(k); else miss[r.chain] = (miss[r.chain] || 0) + 1 + r.lvl; }); });
    if (!opts.hold || s.score >= opts.hold) (m.goal?.reach || []).forEach(([c, l]) => { if ((s.made[c] ?? -1) < l) miss[c] = (miss[c] || 0) + 5; });
    const score = gi => E.STACKS[b[gi].gen].chains.reduce((t, c) => t + (miss[c] || 0), 0) / E.STACKS[b[gi].gen].chains.length;
    gens.sort((a, c) => score(c) - score(a));
    if (s.energy > 0 && act({t: 'spawn', acc: 0, idx: gens[0]})) continue;
    if (E.allowed(s, 'buy') && act({t: 'buy'})) continue;
    // sell the lowest unneeded item for coins
    const junk = b.findIndex(it => it && !it.gen && !(n[it.chain] >= it.lvl));
    if (E.allowed(s, 'sell') && junk >= 0 && act({t: 'sell', acc: 0, idx: junk})) continue;
    break;
  }
  const rp = E.replay('anything', mode, log);
  return {log, mode, over: E.isOver(s), done: s.done, score: s.score, spent: s.stats.spent, energy: s.energy, coins: s.coins, ts, actions: log.length, delivered: s.stats.delivered, stars: E.starList(s).map(x => x.got ? '*' : '.').join(''), replayOk: rp.ok && rp.score === s.score, goals: E.goalList(s).map(g => `${g.label} ${g.have}/${g.need}`).join('; '), orders: s.orders.map(o => o.name).join(', ')};
}
