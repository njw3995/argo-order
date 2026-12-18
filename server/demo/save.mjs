import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';

const CHROME = 'http://127.0.0.1:9222';
const SITES = {
  wcp: ['https://wcproducts.com', '/', '/products/wcp-0783', '/products/wcp-2113', '/products/217-2657', '/products/wcp-0449', '/products/wcp-0998', '/products/wcp-1587', '/products/wcp-2100', '/products/wcp-0940', '/cart'],
  rev: ['https://www.revrobotics.com', '/', '/rev-11-2158/', '/rev-21-1652/', '/10-32-Button-Head-Hex-Drive-Screws/', '/MAXSpline-Brackets/', '/rev-21-3705/', '/rev-41-1163/', '/cart.php'],
  ctre: ['https://store.ctr-electronics.com', '/', '/products/pigeon-2', '/products/cancoder', '/products/1-125-bore-2-c-c-bearing-retention-plate-2-pack', '/products/3-od-x-1-wide-straight-flex-wheel-1-2-hex-30a', '/products/aluminum-gussets-2-pack', '/products/pdp-2-0-hardware-kit', '/cart'],
  andymark: ['https://andymark.com', '/', '/products/1-2-in-churro-different-lengths', '/products/0-1-4-in-tap-wrench', '/products/10-32-x-2-in-socket-head-cap-screw-1', '/products/8-in-plastic-omni-wheel', '/products/frc-bearings-kit-1', '/products/rhino-track-drive-inside-plate', '/cart'],
  ttb: ['https://www.thethriftybot.com', '/', '/products/4-thrifty-novas-and-a-motor-runner', '/products/1-wide-black-3-ply-neoprene-rubber-tread-10-foot-qty', '/products/8mm-shaft-collar-hub', '/products/pulsar-775', '/products/qty-2-thrifty-bearing-megaplate', '/products/thrifty-can-wire-2-0', '/cart'],
};
const CDN = /(^|\.)(cdn\.shopify\.com|shopifycdn\.com|shopifycdn\.net|bigcommerce\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)$/;
const TRACKER = /google|doubleclick|facebook|klaviyo|hotjar|intercom|clarity\.ms|tiktok|bing\.com|pinterest|shop\.app|pay\.shopify|monorail|sentry|segment/;
const EXT = { 'text/html': 'html', 'text/css': 'css', 'application/javascript': 'js', 'text/javascript': 'js', 'application/json': 'json', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/gif': 'gif', 'font/woff2': 'woff2', 'font/woff': 'woff', 'image/avif': 'avif', 'image/x-icon': 'ico' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(url) {
  const tab = await (await fetch(`${CHROME}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json();
  return attach(tab);
}

async function attach(tab) {
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((ok, fail) => ((ws.onopen = ok), (ws.onerror = fail)));
  const waiting = new Map();
  const heard = {};
  let id = 0;
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) (waiting.get(m.id)(m.result), waiting.delete(m.id));
    else heard[m.method]?.(m.params);
  };
  const send = (method, params = {}) => new Promise((ok) => (waiting.set(++id, ok), ws.send(JSON.stringify({ id, method, params }))));
  const run = async (body) => (await send('Runtime.evaluate', { expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true }))?.result?.value;
  return { send, run, on: (name, f) => (heard[name] = f), close: () => (ws.close(), fetch(`${CHROME}/json/close/${tab.id}`)) };
}

for (const [vendor, [origin, ...paths]] of Object.entries(SITES)) {
  const { hostname: host } = new URL(origin);
  const base = host.replace(/^www\./, '');
  const dir = `server/demo/sites/${vendor}`;
  const site = { host, pages: {}, files: {} };
  mkdirSync(`${dir}/f`, { recursive: true });
  for (const path of paths) {
    const page = await open('about:blank');
    const seen = new Map();
    const loaded = [];
    page.on('Network.responseReceived', (e) => seen.set(e.requestId, { ...e.response, kind: e.type }));
    page.on('Network.loadingFinished', (e) => loaded.push(e.requestId));
    await page.send('Network.enable', { maxResourceBufferSize: 100e6, maxTotalBufferSize: 400e6 });
    await page.send('Network.setCacheDisabled', { cacheDisabled: true });
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url: origin + path });
    await sleep(7000);
    await page.run('for (let y = 0; y < document.body.scrollHeight; y += 700) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 250)); }');
    if (path.startsWith('/products/')) await page.run("await fetch(location.pathname + '.js')");
    if (path === '/cart') await page.run("await fetch('/cart.js')");
    await sleep(3500);
    for (const id of loaded) {
      const r = seen.get(id);
      if (r?.status !== 200 || !/^https?:/.test(r.url)) continue;
      const url = new URL(r.url);
      const own = url.hostname === base || url.hostname.endsWith(`.${base}`);
      if (!own && !CDN.test(url.hostname) && (TRACKER.test(url.hostname) || !['Script', 'Stylesheet', 'Font', 'Image'].includes(r.kind))) continue;
      if (/^\/(\.well-known|apps|a|checkouts)\//.test(url.pathname)) continue;
      const got = await page.send('Network.getResponseBody', { requestId: id });
      if (!got) continue;
      const body = Buffer.from(got.body, got.base64Encoded ? 'base64' : 'utf8');
      const isPage = own && r.kind === 'Document';
      const key = isPage ? url.pathname + url.search : (url.hostname.replace(/^www\./, '') === base ? '' : `/_m/${url.hostname}`) + url.pathname + (['XHR', 'Fetch'].includes(r.kind) ? url.search : '');
      const name = `${createHash('sha1').update((isPage ? 'page:' : '') + key).digest('hex').slice(0, 16)}.${EXT[r.mimeType] ?? 'bin'}`;
      writeFileSync(`${dir}/f/${name}`, body);
      (isPage ? site.pages : site.files)[key] = [name, r.mimeType];
    }
    await page.close();
    console.log(vendor, path);
  }
  writeFileSync(`${dir}/manifest.json`, JSON.stringify(site, null, 1));
}

const order = (await (await fetch(`${CHROME}/json/list`)).json()).find((t) => /^chrome-extension:.*\/panel\.html/.test(t.url));
if (!order) throw new Error('The order is not open, so the catalog was not saved');
const parts = await (await attach(order)).run(`
  const wait = (r) => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
  const all = await wait((await wait(indexedDB.open('argo', 1))).transaction('catalog').objectStore('catalog').getAll());
  return JSON.stringify(all.filter((p) => ${JSON.stringify(Object.keys(SITES))}.includes(p.vendor)));`);
writeFileSync('server/demo/catalog.json', parts);
console.log('catalog', JSON.parse(parts).length, 'parts');
process.exit(0);
