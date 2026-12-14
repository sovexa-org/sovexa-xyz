// Renders the /walk/ evaluation views listed in src/walk/QUALITY.md.
// Usage: build (npx vite build), run `npx vite preview --port 4173`, then
//   node scripts/walk-shots.cjs [view,view,...] [outDir] [prefix]
// Software GL (SwiftShader) is slow: allow a few minutes per view.
const { chromium } = require('playwright');
const VIEWS = {
  start: '0.3,4.2,0,4', mid: '0.5,-10,5,6', ramen: '1.2,-15.5,30,10',
  ground: '0.2,-6,-25,-38', poles: '0,-3,0,25', vend: '-0.7,-0.5,-55,-6',
  wall: '0.8,-9,75,8', balc: '-1.6,-20,-60,28', back: '0,0,180,2',
  yaki: '0.6,-17,-65,4', izak: '0.9,-0.5,70,2',
  laundry: '0.6,-27,38,4', end: '0.6,-40,18,5',
};
(async () => {
  const [only, outDir = '.', prefix = 'walk-'] = process.argv.slice(2);
  const names = only ? only.split(',') : Object.keys(VIEWS);
  const port = process.env.PORT || 4173;
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: +(process.env.W || 1280), height: +(process.env.H || 720) } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 400)); });
  for (const name of names) {
    if (!VIEWS[name]) { console.error('unknown view', name); continue; }
    await p.goto(`http://localhost:${port}/walk/?quality=high&view=${VIEWS[name]}`);
    await p.waitForFunction(() => document.querySelector('canvas'), null, { timeout: 300000 });
    await p.addStyleTag({ content: '.intro{display:none!important}' });
    await p.waitForTimeout(9000);
    const path = `${outDir}/${prefix}${name}.png`;
    await p.screenshot({ timeout: 300000, path });
    console.log(path);
  }
  if (errs.length) console.log('errors:\n' + errs.join('\n'));
  await b.close();
})();
