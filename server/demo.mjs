import { local, inject } from './local.mjs';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const [from, to] = ['.output/chrome-mv3', 'server/public/demo'];
const SAMPLE = { 'wcp|WCP-0783': 8, 'wcp|WCP-2113': 4, 'ctre|21-737785': 1, 'ctre|22-676768': 4, 'rev|REV-11-2158': 4, 'rev|REV-21-1652': 4, 'andymark|am-3399': 2, 'ttb|TTB-NOVA-BUNDLE': 1 };
if (!existsSync('server/demo/sites')) throw new Error('No saved vendor pages yet: run server/demo/save.mjs first');
rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
for (const dir of ['chunks', 'assets']) cpSync(`${from}/${dir}`, `${to}/${dir}`, { recursive: true });
cpSync(`${from}/content-scripts/content.js`, `${to}/content.js`);
cpSync('server/demo/catalog.json', `${to}/catalog.json`);

const sample = JSON.parse(readFileSync('server/demo/catalog.json', 'utf8'))
  .filter((p, n, all) => SAMPLE[`${p.vendor}|${p.sku}`] && all.findIndex((q) => q.vendor === p.vendor && q.sku === p.sku) === n)
  .map(({ kind, spec, twin, ...p }) => ({ ...p, id: p.sku, qty: SAMPLE[`${p.vendor}|${p.sku}`], priority: 'High', notes: '' }));
if (sample.length !== Object.keys(SAMPLE).length) throw new Error('a sample part is missing from the catalog');
const sites = readdirSync('server/demo/sites');
writeFileSync(`${to}/demo.js`, `{\nconst SAMPLE = ${JSON.stringify(sample)};\n${readFileSync('server/demo/demo.js', 'utf8')}}\n`);
writeFileSync(`${to}/index.html`, readFileSync('server/demo/index.html', 'utf8').replace('<script>', `<script>\nconst SITES = ${JSON.stringify(sites)};`));

const panel = readFileSync(`${from}/panel.html`, 'utf8')
  .replaceAll('="/chunks/', '="/demo/chunks/')
  .replaceAll('="/assets/', '="/demo/assets/')
  .replace('<title>Argo Order</title>', '<title>Argo Order</title>\n    <script src="/demo/demo.js"></script>');
if (!panel.includes('/demo/demo.js')) throw new Error('panel.html changed shape, demo.js was not added');
writeFileSync(`${to}/panel.html`, panel);

for (const vendor of sites) {
  const site = JSON.parse(readFileSync(`server/demo/sites/${vendor}/manifest.json`, 'utf8'));
  const others = [...new Set(Object.keys(site.files).filter((k) => k.startsWith('/_m/')).map((k) => k.split('/')[2]))];
  mkdirSync(`${to}/sites/${vendor}/f`, { recursive: true });
  for (const [kind, list] of [['pages', site.pages], ['files', site.files]])
    for (const [name, type] of Object.values(list)) {
      let body = readFileSync(`server/demo/sites/${vendor}/f/${name}`);
      if (/^text\/|javascript|json/.test(type)) {
        body = local(body.toString('utf8'), site.host, others);
        if (kind === 'pages') body = inject(body);
      }
      writeFileSync(`${to}/sites/${vendor}/f/${name}`, body);
    }
  writeFileSync(`${to}/sites/${vendor}/manifest.json`, JSON.stringify({ host: site.host, others, pages: site.pages, files: site.files }));
}
