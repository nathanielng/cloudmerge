// Builds the static site into dist/: one game file per preset mode, an index.html mode picker, a campaign.html
// chapter map, and a copy of the engine in lambda/ so the verifier runs identical code. dist/ is what GitHub Pages serves.
import {readFileSync, writeFileSync, mkdirSync, copyFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const Engine = createRequire(import.meta.url)('./src/engine.js');

mkdirSync('dist', {recursive: true});
const engine = readFileSync('src/engine.js', 'utf8');
const ui = readFileSync('src/ui.html', 'utf8').replace('<!--ENGINE-->', `<script>\n${engine}\n</script>`);

const presets = {energy: 'cloudmerge.html', lightning: 'cloudmerge-lightning.html'};
for (const [mode, file] of Object.entries(presets)) {
  writeFileSync(`dist/${file}`, ui.replace("const DEFAULT_MODE='energy';/*MODE*/", `const DEFAULT_MODE='${mode}';`));
  console.log(`built dist/${file} -> ${mode}`);
}
/* Extended became the Capstone; keep the old address working. */
writeFileSync('dist/cloudmerge-extended.html', `<!DOCTYPE html><meta charset="UTF-8"><title>CloudMerge</title>
<meta http-equiv="refresh" content="0; url=cloudmerge.html?mode=capstone"><a href="cloudmerge.html?mode=capstone">The Extended game is now the Capstone.</a>`);

/* index.html: generated from the engine's mode table so the descriptions never drift. Links are relative
   so the site works under a project path such as /cloudmerge/. */
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const cards = Object.entries(Engine.MODES).filter(([, m]) => !m.chapter && !m.campaign).map(([mode, m]) => {
  const file = presets[mode] || presets.energy, param = presets[mode] ? '' : mode;
  return `<a class="mode" href="${file}" data-file="${file}" data-mode="${param}">
      <span class="name">${esc(m.name)}</span><span class="desc">${esc(m.desc)}</span></a>`;
}).join('\n    ');

writeFileSync('dist/index.html', `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>CloudMerge: an AWS merge game</title>
<meta name="description" content="Merge AWS services, ship architectures for customers, and race friends on a shared seed.">
<style>
  :root{--paper:#EEF2F6;--card:#fff;--grid:#D9E0E8;--ink:#1B2A41;--soft:#5B6B80}
  *{box-sizing:border-box;margin:0}
  body{background:var(--paper);color:var(--ink);font-family:"Avenir Next","Segoe UI Variable","Segoe UI",Roboto,Helvetica,Arial,sans-serif;min-height:100dvh}
  main{max-width:520px;margin:0 auto;padding:36px 16px 28px;display:flex;flex-direction:column;gap:18px}
  h1{font-size:30px;letter-spacing:-.02em}
  .lede{color:var(--soft);font-size:15px;line-height:1.5;margin-top:6px}
  .modes{display:flex;flex-direction:column;gap:10px}
  a.mode{display:flex;flex-direction:column;gap:3px;background:var(--card);border:1px solid var(--grid);border-radius:14px;padding:14px 16px;color:inherit;text-decoration:none}
  a.mode:hover{border-color:var(--ink)}
  a.mode:focus-visible,input:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
  .name{font-weight:700;font-size:16px}
  .desc{color:var(--soft);font-size:13px;line-height:1.4}
  label{display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:600}
  input{font:inherit;font-size:15px;padding:10px 12px;border:1px solid var(--grid);border-radius:10px;background:var(--card)}
  .hint{color:var(--soft);font-size:12px;line-height:1.45;font-weight:400}
  a.mode.start{background:var(--ink);border-color:var(--ink);color:#fff}
  a.mode.start .desc{color:#C9D3E0}
  .tag{font-size:10px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#F1C66B}
  h2{font-size:13px;font-weight:700;color:var(--soft);text-transform:uppercase;letter-spacing:.06em;margin-top:4px}
  footer{color:var(--soft);font-size:12px;line-height:1.5}
</style>
</head>
<body>
<main>
  <header>
    <h1>CloudMerge</h1>
    <p class="lede">Merge AWS services up their chains, ship architectures to customers, and see who scores highest.</p>
  </header>
  <a class="mode start" href="campaign.html"><span class="tag">Start here</span><span class="name">Campaign</span>
    <span class="desc" id="campDesc">Learn one idea per chapter, from your first Subnet to the full estate. Progress is saved in this browser.</span></a>
  <h2>Trials</h2>
  <label>Seed
    <input id="seed" autocomplete="off" spellcheck="false" placeholder="Today's date">
    <span class="hint">Everyone on the same seed gets the same customer requests and the same spawns, so only decisions differ. Share a seed to race a friend.</span>
  </label>
  <nav class="modes" aria-label="Game modes">
    ${cards}
  </nav>
  <footer>Service icons are original drawings, not the official AWS Architecture Icons. Runs are recorded as an action log so a verifier can replay and confirm a score.</footer>
</main>
<script>
  const seed = document.getElementById('seed'), links = [...document.querySelectorAll('a.mode[data-file]')];
  function sync() {
    links.forEach(a => {
      const p = new URLSearchParams();
      if (a.dataset.mode) p.set('mode', a.dataset.mode);
      if (seed.value.trim()) p.set('seed', seed.value.trim());
      const q = p.toString();
      a.href = a.dataset.file + (q ? '?' + q : '');
    });
  }
  seed.addEventListener('input', sync);
  sync();
  /* If a campaign is under way, say where it stands. */
  try {
    const p = JSON.parse(localStorage.getItem('cloudmerge.campaign') || '{}'), ids = ${JSON.stringify(Engine.CHAPTER_IDS)};
    const names = ${JSON.stringify(Object.fromEntries(Engine.CHAPTER_IDS.map(id => [id, Engine.MODES[id].num + ' ' + Engine.MODES[id].name])))};
    const done = ids.filter(id => p[id] && p[id].stars > 0), next = ids.find(id => !(p[id] && p[id].stars > 0));
    if (done.length) document.getElementById('campDesc').textContent = next ? 'Continue with ' + names[next] + '. ' + done.length + ' of ' + ids.length + ' chapters done.' : 'Act 1 complete. More acts are on the way.';
  } catch {}
</script>
</body>
</html>
`);
writeFileSync('dist/campaign.html', campaignPage());
console.log('built dist/campaign.html');
writeFileSync('dist/.nojekyll', '');
console.log('built dist/index.html');
copyFileSync('src/engine.js', 'lambda/engine.js');

/* campaign.html: the chapter map, generated from Engine.CAMPAIGN. Stars and unlocks are read from this browser's
   storage at load; with storage unavailable every chapter simply shows as open with no stars. */
function campaignPage() {
  const star = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2l2.4 5 5.6.8-4 3.9.9 5.5L10 14.6 5.1 17.2l.9-5.5-4-3.9L7.6 7z"/></svg>';
  const acts = Engine.CAMPAIGN.map(a => {
    const chapters = (a.chapters || []).map(id => { const m = Engine.MODES[id];
      return `<a class="ch" data-id="${id}" href="cloudmerge.html?mode=${id}"><span class="num">${m.num}</span>
        <span class="body"><span class="name">${esc(m.name)}</span><span class="desc">${esc(m.desc)}</span></span>
        <span class="stars" aria-label="no stars yet">${star.repeat(3)}</span></a>`; }).join('');
    const planned = (a.planned || []).map((n, i) => `<div class="ch soon"><span class="num">${a.act}.${i + 1}</span>
        <span class="body"><span class="name">${esc(n)}</span><span class="desc">Coming soon</span></span></div>`).join('');
    const cap = a.capstone ? `<a class="ch cap" href="cloudmerge.html?mode=${a.capstone}"><span class="num">★</span>
        <span class="body"><span class="name">${esc(Engine.MODES[a.capstone].name)}</span><span class="desc">${esc(Engine.MODES[a.capstone].desc)} Open now while the later acts are being built.</span></span></a>` : '';
    return `<section><h2>Act ${a.act} · ${esc(a.name)}</h2><p class="blurb">${esc(a.blurb)}</p>${chapters}${planned}${cap}</section>`;
  }).join('\n  ');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>CloudMerge campaign</title>
<meta name="description" content="Learn CloudMerge one idea per chapter.">
<style>
  :root{--paper:#EEF2F6;--card:#fff;--grid:#D9E0E8;--ink:#1B2A41;--soft:#5B6B80;--coin:#C98A12}
  *{box-sizing:border-box;margin:0}
  body{background:var(--paper);color:var(--ink);font-family:"Avenir Next","Segoe UI Variable","Segoe UI",Roboto,Helvetica,Arial,sans-serif;min-height:100dvh}
  main{max-width:520px;margin:0 auto;padding:28px 16px 28px;display:flex;flex-direction:column;gap:18px}
  .top{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
  h1{font-size:28px;letter-spacing:-.02em}
  .top a{color:var(--soft);font-size:13px}
  .lede{color:var(--soft);font-size:14px;line-height:1.5}
  section{display:flex;flex-direction:column;gap:8px}
  h2{font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.06em}
  .blurb{color:var(--soft);font-size:13px;line-height:1.4;margin-bottom:2px}
  .ch{display:flex;align-items:center;gap:12px;background:var(--card);border:1px solid var(--grid);border-radius:14px;padding:12px 14px;color:inherit;text-decoration:none}
  a.ch:hover{border-color:var(--ink)}
  a.ch:focus-visible,button:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
  .num{font-weight:700;font-size:15px;min-width:28px;font-variant-numeric:tabular-nums}
  .body{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
  .name{font-weight:700;font-size:15px}
  .desc{color:var(--soft);font-size:12.5px;line-height:1.35}
  .stars{display:flex;gap:2px}
  .stars svg{width:16px;height:16px;fill:none;stroke:var(--grid);stroke-width:1.6;stroke-linejoin:round}
  .stars svg.on{fill:var(--coin);stroke:var(--coin)}
  .ch.soon{opacity:.55;border-style:dashed;background:transparent}
  .ch.locked{opacity:.55;pointer-events:none}
  .ch.next{border-color:var(--ink);box-shadow:0 0 0 1px var(--ink)}
  .ch.cap .num{color:var(--coin)}
  .tools{display:flex;gap:14px;flex-wrap:wrap}
  .tools button{border:0;background:none;color:var(--soft);font:inherit;font-size:12px;text-decoration:underline;cursor:pointer;padding:0}
</style>
</head>
<body>
<main>
  <div class="top"><h1>Campaign</h1><a href="index.html">All modes</a></div>
  <p class="lede">Each chapter teaches one idea and is a real, scored run. Finish one to open the next; go back any time for three stars. Everyone plays the same chapters, so scores are comparable.</p>
  ${acts}
  <div class="tools"><button id="openAll">I've played merge games before: open every chapter</button><button id="reset">Reset campaign progress</button></div>
</main>
<script>
  const ids = ${JSON.stringify(Engine.CHAPTER_IDS)}, nums = ${JSON.stringify(Object.fromEntries(Engine.CHAPTER_IDS.map(id => [id, Engine.MODES[id].num])))};
  let p = {}, openAll = false;
  try { p = JSON.parse(localStorage.getItem('cloudmerge.campaign') || '{}'); openAll = localStorage.getItem('cloudmerge.openAll') === '1'; } catch { openAll = true; }
  const stars = id => (p[id] && p[id].stars) || 0;
  let nextMarked = false;
  ids.forEach((id, i) => {
    const el = document.querySelector('.ch[data-id="' + id + '"]');
    const n = stars(id), open = openAll || i === 0 || stars(ids[i - 1]) > 0;
    el.querySelectorAll('.stars svg').forEach((s, k) => s.classList.toggle('on', k < n));
    el.querySelector('.stars').setAttribute('aria-label', n + ' of 3 stars');
    if (!open) { el.classList.add('locked'); el.setAttribute('aria-disabled', 'true'); el.removeAttribute('href');
      el.querySelector('.desc').textContent += ' Finish ' + nums[ids[i - 1]] + ' to open.'; }
    else if (!n && !nextMarked) { el.classList.add('next'); nextMarked = true; }
  });
  document.getElementById('openAll').onclick = () => { try { localStorage.setItem('cloudmerge.openAll', '1'); } catch {} location.reload(); };
  const reset = document.getElementById('reset');
  reset.onclick = () => {
    if (reset.dataset.armed) { try { localStorage.removeItem('cloudmerge.campaign'); localStorage.removeItem('cloudmerge.openAll'); } catch {} location.reload(); }
    else { reset.dataset.armed = '1'; reset.textContent = 'Tap again to erase your stars'; }
  };
</script>
</body>
</html>
`;
}
