// Builds the static site into dist/: one game file per preset mode, an index.html mode picker, and a copy of
// the engine in lambda/ so the verifier runs identical code. dist/ is what GitHub Pages serves.
import {readFileSync, writeFileSync, mkdirSync, copyFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const Engine = createRequire(import.meta.url)('./src/engine.js');

mkdirSync('dist', {recursive: true});
const engine = readFileSync('src/engine.js', 'utf8');
const ui = readFileSync('src/ui.html', 'utf8').replace('<!--ENGINE-->', `<script>\n${engine}\n</script>`);

const presets = {energy: 'cloudmerge.html', lightning: 'cloudmerge-lightning.html', extended: 'cloudmerge-extended.html'};
for (const [mode, file] of Object.entries(presets)) {
  writeFileSync(`dist/${file}`, ui.replace("const DEFAULT_MODE='energy';/*MODE*/", `const DEFAULT_MODE='${mode}';`));
  console.log(`built dist/${file} -> ${mode}`);
}

/* index.html: generated from the engine's mode table so the descriptions never drift. Links are relative
   so the site works under a project path such as /cloudmerge/. */
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const cards = Object.entries(Engine.MODES).map(([mode, m]) => {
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
  footer{color:var(--soft);font-size:12px;line-height:1.5}
</style>
</head>
<body>
<main>
  <header>
    <h1>CloudMerge</h1>
    <p class="lede">Merge AWS services up their chains, ship architectures to customers, and see who scores highest.</p>
  </header>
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
  const seed = document.getElementById('seed'), links = [...document.querySelectorAll('a.mode')];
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
</script>
</body>
</html>
`);
writeFileSync('dist/.nojekyll', '');
console.log('built dist/index.html');
copyFileSync('src/engine.js', 'lambda/engine.js');
