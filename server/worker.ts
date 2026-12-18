import { inject, local } from './local.mjs';
import { vendorById, vendorName } from '../src/vendors';
import { COLUMNS, itemCount, LAYOUT, money, moneyEach, shownSku, stockKind, stockText, table, thumb, toItem, total, unit, units, type Cart, type Column, type Item, type Layout } from '../src/model';

type View = { cart: Cart; vendors: Record<string, { name: string; cart?: string; sent?: number; steps?: string[]; adds?: Record<string, string> }>; frozen?: number; changed: string };
type Entry = { at: string; lines: string[] };
type Saved = { key: string; view: View; log?: Entry[] };

export function changes(old: View, next: View): string[] {
  const part = (i: Item) => `${i.name}${i.variant ? ` · ${i.variant}` : ''}`;
  const was = new Map(old.cart.items.map((i) => [i.id, i]));
  return [
    ...(old.cart.name !== next.cart.name ? [`Renamed: ${old.cart.name} → ${next.cart.name}`] : []),
    ...(!old.frozen !== !next.frozen ? [next.frozen ? 'Frozen' : 'Unfrozen'] : []),
    ...next.cart.items.flatMap((i) => {
      const o = was.get(i.id);
      if (!o) return [`Added ${part(i)} ×${i.qty}`];
      return [
        ...(o.vendor !== i.vendor || o.sku !== i.sku ? [`Swapped ${part(o)} → ${part(i)}`] : o.variant !== i.variant ? [`${i.name}: ${o.variant || 'None'} → ${i.variant || 'None'}`] : []),
        ...(o.qty !== i.qty ? [`${part(i)}: ×${o.qty} → ×${i.qty}`] : []),
        ...(['subteam', 'priority', 'notes'] as const).flatMap((f) => ((o[f] ?? '') !== (i[f] ?? '') ? [`${part(i)}: ${o[f] || 'None'} → ${i[f] || 'None'}`] : [])),
      ];
    }),
    ...old.cart.items.filter((o) => !next.cart.items.some((i) => i.id === o.id)).map((o) => `Removed ${part(o)} ×${o.qty}`),
  ];
}
export type Env = {
  STORE: { idFromName(id: string): unknown; get(id: unknown): { fetch(url: string, init?: RequestInit): Promise<Response> } };
  WRITES: { limit(o: { key: string }): Promise<{ success: boolean }> };
  ASSETS: { fetch(req: Request | string): Promise<Response> };
  DEMO: Env['WRITES'];
  KEYS: Env['STORE'];
  ADMIN?: string;
};

type Site = { host: string; others: string[]; pages: Record<string, [string, string]>; files: Record<string, [string, string]> };
const NEVER = /^\/(cart|checkout|account|login|customer|\.well-known|api\/|apps\/|a\/|web-pixels|wpm@|_t\/|cdn-cgi\/)|(?<!search)\.php/;
const sites = new Map<string, Promise<Site | null>>();
const OURS = /^\/(demo(\/|$)|c(\/|$)|privacy$|terms$|admin$|clips\/|hero\.webp$|icon\.png$|og\.jpg$)/;
const missing = `<!DOCTYPE html><meta charset="utf-8"><style>body{font:16px system-ui;display:grid;place-items:center;height:80vh;color:#667;text-align:center}</style><p>This page is not part of the demo.<br><a href="javascript:history.back()">Go back</a></p>`;

async function demoSite(req: Request, env: Env, vendor: string) {
  const url = new URL(req.url);
  if (!sites.has(vendor)) sites.set(vendor, env.ASSETS.fetch(`${url.origin}/demo/sites/${vendor}/manifest.json`).then((r) => (r.ok ? (r.json() as Promise<Site>) : null)));
  const site = await sites.get(vendor)!;
  if (!site) return null;
  const framed = req.headers.get('Sec-Fetch-Dest') === 'iframe';
  if (req.headers.get('Sec-Fetch-Dest') === 'document') return Response.redirect(`${url.origin}/demo/#${vendor}${url.pathname}${url.search}`, 302);
  const page = site.pages[url.pathname + url.search] ?? site.pages[url.pathname];
  const hit = (framed && page) || site.files[url.pathname + url.search] || site.files[url.pathname] || page;
  const headers = { Vary: 'Cookie, Sec-Fetch-Dest', 'X-Robots-Tag': 'noindex', 'Content-Security-Policy': "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; img-src * data: blob:; media-src *; font-src * data:; worker-src blob:; frame-ancestors 'self'" };
  const none = () => new Response(framed ? missing : null, { status: framed ? 200 : 404, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
  if (hit && req.method === 'GET') {
    const file = await env.ASSETS.fetch(`${url.origin}/demo/sites/${vendor}/f/${hit[0]}`);
    return new Response(file.body, { headers: { ...headers, 'Content-Type': hit[1] + (/^text\/|javascript|json/.test(hit[1]) ? '; charset=utf-8' : ''), 'Cache-Control': 'public, max-age=3600' } });
  }
  const other = url.pathname.match(/^\/_m\/([^/]+)(\/.*)$/);
  const asked = req.method === 'POST' && other?.[1] === 'node1.itoris.com' && url.searchParams.get('controller') === 'GetOptionConfig' ? await req.text() : '';
  if ((req.method !== 'GET' && !asked) || (other ? !site.others.includes(other[1]!) && !`${other[1]}${other[2]}`.startsWith('docs.google.com/spreadsheets/d/e/') : NEVER.test(url.pathname))) return none();
  if (framed && other) return none();
  const key = new Request(`${url.origin}/demo/live/${vendor}${url.pathname}${url.search}${asked && '&' + asked}`);
  const cache = (caches as unknown as { default: Cache }).default;
  const kept = await cache.match(key);
  if (kept) return kept;
  const real = other ? `https://${other[1]}${other[2]}${url.search}` : `https://${site.host}${url.pathname}${url.search}`;
  if (['image', 'video', 'audio'].includes(req.headers.get('Sec-Fetch-Dest') ?? '')) return Response.redirect(real, 302);
  if (!(await env.DEMO.limit({ key: req.headers.get('CF-Connecting-IP') ?? '' })).success) return none();
  let live: Response | null = null;
  for (let tries = 0; tries < 3 && !live?.ok; tries++) {
    if (tries) await new Promise((r) => setTimeout(r, 800 * tries));
    live = await fetch(real, { ...(asked && { method: 'POST', body: asked }), headers: { ...(asked && { 'Content-Type': 'application/x-www-form-urlencoded' }), 'User-Agent': req.headers.get('User-Agent') ?? '', Accept: req.headers.get('Accept') ?? '*/*', 'Accept-Language': 'en-US,en' } }).catch(() => null);
    if (live && live.status !== 429 && live.status < 500) break;
  }
  if (!live?.ok) return none();
  const type = live.headers.get('Content-Type') ?? 'application/octet-stream';
  const text = /^text\/|javascript|json/.test(type) ? local(await live.text(), site.host, site.others) : null;
  const made = new Response(text === null ? live.body : type.includes('html') ? inject(text) : text, { headers: { ...headers, 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' } });
  await cache.put(key, made.clone());
  return made;
}

const MAX = 1_000_000;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Api-Key' };

const reply = (body: BodyInit | null, status = 200, type = 'application/json') => new Response(body, { status, headers: { ...CORS, 'Content-Type': type } });
const json = (data: unknown, status = 200) => reply(JSON.stringify(data), status);

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');

type Storage = { get(key: string): Promise<string | undefined>; put(key: string, value: string): Promise<void>; deleteAll(): Promise<void> };

export class Store {
  constructor(private state: { storage: Storage }) {}
  async fetch(req: Request) {
    const { storage } = this.state;
    if (req.method === 'PUT') await storage.put('v', await req.text());
    else if (req.method === 'DELETE') await storage.deleteAll();
    else return new Response((await storage.get('v')) ?? null);
    return new Response(null);
  }
}

type Key = { name: string; made: string; revoked?: string; uses: number; last?: string; days: Record<string, number> };

export class Keys {
  constructor(private state: { storage: Storage }) {}
  async fetch(req: Request) {
    const { op, hash, name } = (await req.json()) as { op: 'list' | 'new' | 'revoke' | 'use'; hash: string; name: string };
    const keys = JSON.parse((await this.state.storage.get('v')) ?? '{}') as Record<string, Key>;
    const now = new Date().toISOString();
    const key = keys[hash];
    if (op === 'new') keys[hash] = { name, made: now, uses: 0, days: {} };
    else if (op !== 'list' && (!key || key.revoked)) return new Response(null, { status: 401 });
    else if (op === 'revoke') key!.revoked = now;
    else if (op === 'use') {
      const day = now.slice(0, 10);
      key!.uses++;
      key!.last = now;
      key!.days = Object.fromEntries([...Object.entries(key!.days).filter(([d]) => d !== day), [day, (key!.days[day] ?? 0) + 1]].slice(-7));
    }
    if (op !== 'list') await this.state.storage.put('v', JSON.stringify(keys));
    return Response.json(keys);
  }
}

const sha = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), (b) => b.toString(16).padStart(2, '0')).join('');

const TEXT = ['vendor', 'sku', 'variant', 'variantId', 'url'] as const;
function whole(i: Partial<Item>): Item {
  const text = Object.fromEntries(TEXT.map((k) => [k, String(i[k] ?? '')])) as Record<(typeof TEXT)[number], string>;
  const p = { name: '', price: null, ...i, ...text };
  const qty = Number(i.qty ?? 1);
  return { ...toItem(p), id: [p.vendor, p.sku, p.name, p.variant].join('|'), ...p, qty: qty >= 0 ? qty : 1 };
}

async function readView(req: Request) {
  const text = await req.text();
  if (text.length > MAX) return null;
  try {
    const view = JSON.parse(text) as View;
    if (typeof view.cart?.name !== 'string' || !Array.isArray(view.cart.items) || typeof (view.vendors ??= {}) !== 'object') return null;
    return {
      ...view,
      changed: String(view.changed ?? new Date().toUTCString()).slice(0, 40),
      cart: { ...view.cart, items: view.cart.items.filter((i) => i && typeof i === 'object').map(whole) },
    };
  } catch {
    return null;
  }
}

export default {
  async fetch(req: Request, env: Env) {
    if (req.method === 'OPTIONS') return reply(null, 204);
    const path = new URL(req.url).pathname;
    const vendor = /(?:^|; )demo=([a-z]+)/.exec(req.headers.get('Cookie') ?? '')?.[1];
    if (vendor && !OURS.test(path) && (path !== '/' || req.headers.get('Sec-Fetch-Dest') === 'iframe')) {
      const copy = await demoSite(req, env, vendor);
      if (copy) return copy;
    }
    if (!/^\/(c(\/|$)|privacy$|terms$|admin$)/.test(path)) {
      const file = path.startsWith('/demo/sites/') ? new Response(null, { status: 404 }) : await env.ASSETS.fetch(req);
      return file.status === 404 ? reply(page404, 404, 'text/html; charset=utf-8') : file;
    }
    if (path === '/privacy' || path === '/terms') return reply(path === '/privacy' ? privacy : terms, 200, 'text/html; charset=utf-8');
    const keys = (body: object) => env.KEYS.get(env.KEYS.idFromName('keys')).fetch('https://keys', { method: 'POST', body: JSON.stringify(body) });
    const store = (id: string, init?: RequestInit) => env.STORE.get(env.STORE.idFromName(id)).fetch('https://store', init);
    const given = req.headers.get('X-Api-Key');
    const hash = given && (await sha(given));
    if (req.method !== 'GET' && !(await env.WRITES.limit({ key: (path !== '/admin' && hash) || (req.headers.get('CF-Connecting-IP') ?? '') })).success) return json({ error: 'Too many changes, try again in a minute' }, 429);
    if (path === '/admin') {
      if (!env.ADMIN) return reply(page404, 404, 'text/html; charset=utf-8');
      if (req.method !== 'POST') return reply(admin, 200, 'text/html; charset=utf-8');
      if ((await sha(req.headers.get('Authorization') ?? '')) !== (await sha(env.ADMIN))) return json({ error: 'Wrong password' }, 403);
      const { op, name, hash, link } = (await req.json().catch(() => ({}))) as { op?: string; name?: string; hash?: string; link?: string };
      const gone = op === 'delete' && String(link).match(/\/c\/([a-z2-9]{10})/)?.[1];
      if (gone) await store(gone, { method: 'DELETE' });
      const made = op === 'new' ? 'argo_' + newId() + newId() + newId() : '';
      const list = await keys(op === 'new' ? { op, name: String(name ?? '').slice(0, 60), hash: await sha(made) } : op === 'revoke' ? { op, hash } : { op: 'list' });
      return json({ made, keys: list.ok ? await list.json() : {} });
    }
    if (hash && !(await keys({ op: 'use', hash })).ok) return json({ error: 'Unknown or revoked API key' }, 401);
    if (req.method === 'POST' && !hash && !/^chrome-extension:\/\//.test(req.headers.get('Origin') ?? '')) return json({ error: 'An API key is needed, sent as X-Api-Key' }, 401);
    const [, id, ext] = new URL(req.url).pathname.match(/^\/c(?:\/([a-z2-9]{10})(\.json|\.csv)?)?\/?$/) ?? [];
    if (req.method === 'POST' && !id) {
      const view = await readView(req);
      if (!view) return json({ error: 'Not a cart' }, 400);
      const made = { id: newId(), key: crypto.randomUUID() };
      await store(made.id, { method: 'PUT', body: JSON.stringify({ key: made.key, view }) });
      return json(made, 201);
    }
    const saved = id && (JSON.parse((await (await store(id)).text()) || 'null') as Saved | null);
    if (!saved) return reply(page404, 404, 'text/html; charset=utf-8');
    if (req.method === 'PUT' || req.method === 'DELETE') {
      if (req.headers.get('Authorization') !== saved.key) return json({ error: 'Not yours' }, 403);
      if (req.method === 'DELETE') {
        await store(id, { method: 'DELETE' });
        return reply(null, 204);
      }
      const view = await readView(req);
      if (!view) return json({ error: 'Not a cart' }, 400);
      const lines = changes(saved.view, view);
      if (!lines.length) view.changed = saved.view.changed;
      const log = [...(lines.length ? [{ at: view.changed, lines: lines.slice(0, 200) }] : []), ...(saved.log ?? [])].slice(0, 50);
      await store(id, { method: 'PUT', body: JSON.stringify({ key: saved.key, view, log }) });
      return reply(null, 204);
    }
    if (req.method !== 'GET') return json({ error: 'Not allowed' }, 405);
    if (ext === '.json') return json({ cart: saved.view.cart });
    if (ext === '.csv') return reply(csv(saved.view, new URL(req.url).searchParams, `${new URL(req.url).host}/c/${id}`), 200, 'text/csv; charset=utf-8');
    return reply(page(saved.view, saved.log), 200, 'text/html; charset=utf-8');
  },
};

function csv({ cart, vendors, frozen, changed }: View, q: URLSearchParams, link: string) {
  const layout = q.getAll('c').flatMap((c): Layout => {
    const [key = '', ...label] = c.split(':');
    return Object.hasOwn(COLUMNS, key) ? [{ key: key as Column, label: label.join(':') || COLUMNS[key as Column] }] : key ? [] : [{ key: '', label: label.join(':') }];
  });
  const { items } = cart;
  const cell = (v: unknown) => (/[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const status = typeof frozen === 'number' ? `Frozen ${changed}. “${cart.name}” no longer changes. ${link}` : `Live from Argo Order. “${cart.name}” last changed ${changed}. ${link}`;
  return [...table(items, (v) => vendors[v]?.name ?? vendorName(v), layout.length ? layout : LAYOUT, q.get('h') !== '0'), ...(q.get('s') ? [[''], [status]] : [])].map((r) => r.map(cell).join(',')).join('\n');
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const safe = (url?: string) => (url && /^https:\/\//.test(url) ? esc(url) : '');

function row(i: Item, add?: string) {
  const each = unit(i, i.qty);
  const name = `<b>${esc(i.name)}</b>${i.variant ? `<span>${esc(i.variant)}</span>` : ''}`;
  return `<li>
  ${i.image && safe(i.image) ? `<img src="${safe(thumb(i.image))}" alt="" loading="lazy">` : '<i></i>'}
  <div class="name">${safe(i.url) ? `<a href="${safe(i.url)}" target="_blank" rel="noopener">${name}</a>` : name}<small>${esc(shownSku(i))}${stockText(i) ? `<em class="${stockKind(stockText(i))}">${esc(stockText(i))}</em>` : ''}</small></div>
  <div class="num">${i.qty} × ${moneyEach(each)}<b>${money(each == null ? null : each * i.qty)}</b></div>
  ${safe(add) ? `<a class="send noext" href="${safe(add)}" target="_blank" rel="noopener">Open page</a>` : ''}
</li>`;
}

function page({ cart, vendors, frozen, changed }: View, log: Entry[] = []) {
  const byVendor = Object.entries(Object.groupBy(cart.items, (i) => i.vendor)) as [string, Item[]][];
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(cart.name)} · Argo Order</title>
<link rel="icon" href="/icon.png">
<meta name="robots" content="noindex">
<meta property="og:title" content="${esc(cart.name)}">
<meta property="og:description" content="${itemCount(units(cart.items))} · ${money(total(cart.items))} · ${byVendor.length} vendor${byVendor.length === 1 ? '' : 's'}">
<style>${css}</style>
</head>
<body>
<header>
  <div>
    <small>Argo Order</small>
    <h1>${esc(cart.name)}</h1>
    <p>${itemCount(units(cart.items))} from ${byVendor.length} vendor${byVendor.length === 1 ? '' : 's'} · <b>${money(total(cart.items))}</b></p>
    ${typeof frozen === 'number' ? `<p>Frozen ${esc(changed)}. Edits made after that are not shown here.</p>` : `<p>Last changed ${esc(changed)}</p>`}
  </div>
  <span class="ext acts"><button id="argo-add" class="send">Add to my cart</button><button id="argo-import" class="primary">Import as a new cart</button></span>
  <a class="primary noext" href="/">Get Argo Order</a>
</header>
<p class="hint noext">Argo Order puts every vendor's part of this list into its cart in one click.</p>
${byVendor
  .map(([v, items]) => {
    const info = vendors[v];
    return `<section>
  <h2><span>${esc(info?.name ?? vendorName(v))}</span><small>${money(total(items))}</small>${vendorById(v) ? `<button class="send ext" data-vendor="${esc(v)}" data-name="${esc(vendorName(v))}" data-count="${itemCount(units(items))}">Send to cart</button>` : ''}${safe(info?.cart) ? `<a class="send noext" href="${safe(info?.cart)}" target="_blank" rel="noopener"${info!.steps ? ` data-steps="${esc(JSON.stringify(info!.steps.filter(safe)))}"` : ''}>Add to cart</a>` : ''}</h2>
  <ul>${items.map((i) => row(i, info?.adds?.[i.id])).join('')}</ul>
</section>`;
  })
  .join('\n')}
${log.length ? `<details class="log"><summary>History</summary>${log.map((e) => `<h3>${esc(e.at)}</h3><ul>${e.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`).join('')}</details>` : ''}
<footer><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></footer>
<dialog id="ask" aria-labelledby="ask-title">
  <div>
    <h2 id="ask-title">Your cart at <span class="store"></span> already has <span class="had"></span></h2>
    <p>You're sending <span class="sending"></span> from “${esc(cart.name)}”. What should happen to what's already in your cart at <span class="store"></span>?</p>
    <button class="choice primary" value="replace" autofocus><b>Replace it with this order</b><span>Empties your cart at <span class="store"></span> first, so it matches this order exactly</span></button>
    <button class="choice" value="add"><b>Keep it and add this order</b><span>Your cart at <span class="store"></span> ends up with both</span></button>
    <button class="cancel" value="cancel">Cancel</button>
  </div>
</dialog>
<script>
for (const a of document.querySelectorAll('[data-steps]')) a.addEventListener('click', async (e) => {
  e.preventDefault();
  const tab = open('', '_blank');
  tab.document.write('<body style="font:16px system-ui;display:grid;place-items:center;height:90vh;margin:0">Adding parts to the cart…');
  for (const url of JSON.parse(a.dataset.steps)) await (navigator.userAgentData ? fetch(url, { mode: 'no-cors', credentials: 'include' }).catch(() => {}) : ((tab.location = url), new Promise((r) => setTimeout(r, 3000))));
  tab.location = a.href;
});
</script>
</body>
</html>`;
}

const page404 = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Argo Order</title><style>body{font:16px system-ui;display:grid;place-items:center;height:90vh;color:#888}</style></head><body>There is nothing here. If this was a cart link, the cart has been deleted.</body></html>`;

const css = `
:root { color-scheme: dark; --bg: #090b12; --fg: #f7f8fb; --card: #111620; --muted: #a4adbd; --border: #252d3b; --primary: #2c45c3; --link: #8295ff; --ok: #a4f4cf; --warn: #fee685; --bad: #ffcaca; }
@media (prefers-color-scheme: light) { :root { color-scheme: light; --bg: #f4f6fb; --fg: #1b1f2a; --card: #fff; --muted: #5b6275; --border: #e1e5ef; --link: #2c45c3; --ok: #0f7a45; --warn: #9a6700; --bad: #c62828; } }
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 760px; padding: 40px 20px 80px; background: var(--bg); color: var(--fg); font: 15px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }
header { display: flex; align-items: end; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 28px; }
header small { color: var(--muted); font-weight: 600; }
h1 { margin: 2px 0 4px; font-size: 28px; letter-spacing: -0.01em; }
header p, .hint { margin: 0; color: var(--muted); }
header p b { color: var(--fg); }
.hint { margin: -12px 0 24px; }
.primary { border: 0; border-radius: 10px; padding: 11px 18px; background: var(--primary); color: #fff; font: 600 15px system-ui, sans-serif; text-decoration: none; cursor: pointer; }
.primary:disabled { opacity: 0.7; cursor: default; }
html[data-argo] .noext, html:not([data-argo]) .ext { display: none; }
.acts { display: flex; gap: 8px; align-items: center; }
button.send { background: none; font: inherit; font-weight: 600; cursor: pointer; }
.acts .send { padding: 10px 14px; border-radius: 10px; font-size: 15px; line-height: 20px; }
.acts .primary { line-height: 20px; }
section { background: var(--card); border: 1px solid var(--border); border-radius: 12px; margin-bottom: 16px; overflow: hidden; }
h2 { display: flex; align-items: center; gap: 10px; margin: 0; padding: 12px 16px; font-size: 15px; border-bottom: 1px solid var(--border); }
.missed { margin: 0; padding: 10px 16px; border-bottom: 1px solid var(--border); color: var(--bad); font-size: 13px; white-space: pre-line; }
h2 small { color: var(--muted); font-weight: 500; margin-right: auto; }
.send { color: var(--link); font-weight: 600; text-decoration: none; white-space: nowrap; padding: 4px 10px; border: 1px solid var(--border); border-radius: 8px; }
.send:hover { border-color: var(--link); }
ul { list-style: none; margin: 0; padding: 0; }
li { display: grid; grid-template-columns: 40px 1fr auto auto; gap: 12px; align-items: center; padding: 10px 16px; }
li .send { font-size: 13px; }
li + li { border-top: 1px solid var(--border); }
li img, li i { width: 40px; height: 40px; border-radius: 6px; object-fit: contain; background: #fff; }
li i { background: var(--border); }
.name a { color: inherit; text-decoration: none; }
.name a:hover b { color: var(--link); }
.name span { color: var(--muted); margin-left: 6px; }
.name em { font-style: normal; font-weight: 600; margin-left: 8px; }
.name em::before { content: ''; display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: currentColor; margin-right: 5px; }
.ok { color: var(--ok); } .warn { color: var(--warn); } .bad { color: var(--bad); }
.name small, .num { display: block; color: var(--muted); font-size: 13px; }
.num { text-align: right; white-space: nowrap; }
.num b { display: block; color: var(--fg); font-size: 15px; }
.log { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 12px 16px; }
.log summary { font-weight: 600; cursor: pointer; }
.log h3 { margin: 14px 0 4px; font-size: 13px; color: var(--muted); font-weight: 500; }
.log li { display: block; padding: 3px 0; border: 0; font-size: 14px; }
dialog { width: min(380px, calc(100vw - 32px)); padding: 0; border: 1px solid var(--border); border-radius: 16px; background: var(--card); color: var(--fg); box-shadow: 0 20px 50px rgb(0 0 0 / 0.4); }
dialog::backdrop { background: rgb(0 0 0 / 0.45); }
dialog div { display: grid; gap: 8px; padding: 18px; }
dialog h2 { display: block; padding: 0; border: 0; font-size: 16px; }
dialog p { margin: 0 0 4px; color: var(--muted); font-size: 13px; }
dialog button { font: inherit; cursor: pointer; }
.choice { display: grid; gap: 3px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; background: none; color: var(--fg); text-align: left; line-height: 1.3; }
.choice b { font-size: 13px; }
.choice > span { color: var(--muted); font-size: 12px; font-weight: 400; }
.choice.primary { border-color: var(--primary); background: var(--primary); color: #fff; }
.choice.primary > span { color: rgb(255 255 255 / 0.8); }
.cancel { justify-self: center; border: 0; background: none; color: var(--link); font-size: 13px; }
footer { margin-top: 28px; text-align: center; font-size: 13px; color: var(--muted); }
footer a { color: var(--muted); }
`;

const legal = (title: string, body: string) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Argo Order</title>
<link rel="icon" href="/icon.png">
<style>${css}
.policy h2 { display: block; padding: 0; border: 0; margin: 32px 0 8px; font-size: 19px; }
.policy h3 { margin: 18px 0 6px; font-size: 15px; }
.policy p, .policy li { color: var(--fg); margin: 0 0 10px; }
.policy ul { list-style: disc; padding-left: 22px; margin: 0 0 10px; }
.policy li { display: list-item; padding: 0; border: 0; }
.policy li + li { border: 0; }
.policy a { color: var(--link); }
.policy nav { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 14px 18px; margin: 20px 0 8px; }
.policy nav ol { margin: 0; padding-left: 20px; columns: 2; }
.policy nav li { margin: 0 0 4px; }
</style>
</head>
<body class="policy">
${body}
</body>
</html>`;

const admin = legal(
  'Admin',
  `<header><div><small>Argo Order</small><h1>Admin</h1></div></header>
<form id="unlock"><input type="password" placeholder="Admin password" autocomplete="current-password" required><button class="primary">Unlock</button></form>
<form id="new" hidden><input placeholder="Who is this key for?" maxlength="60" required><button class="primary">New key</button></form>
<form id="cart" hidden><input placeholder="Link of a shared cart to delete" pattern=".*/c/[a-z2-9]{10}.*" required><button class="primary">Delete cart</button></form>
<p id="made" hidden>Copy this key now, it is not shown again: <code></code></p>
<table hidden><thead><tr><th>Name</th><th>Created</th><th>Last used</th><th>7 days</th><th>Total</th><th></th></tr></thead><tbody></tbody></table>
<style>
form { display: flex; gap: 8px; margin: 20px 0; }
[hidden] { display: none !important; }
input { flex: 1; font: inherit; padding: 9px 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--card); color: var(--fg); }
button { cursor: pointer; font: inherit; }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--border); }
th { color: var(--muted); font-weight: 500; font-size: 13px; }
tr.revoked td { color: var(--muted); }
td button { background: none; border: 1px solid var(--border); border-radius: 8px; color: var(--fg); padding: 4px 10px; }
code { user-select: all; word-break: break-all; }
</style>
<script>
const $ = (q) => document.querySelector(q);
let password = '';
const day = (t) => (t ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Never');
async function ask(body) {
  const res = await fetch('/admin', { method: 'POST', headers: { Authorization: password }, body: JSON.stringify(body) });
  $('#unlock').hidden = res.ok;
  $('#new').hidden = $('#cart').hidden = $('table').hidden = !res.ok;
  if (!res.ok) return void (res.status === 403 && ($('#unlock input').value = '', $('#unlock input').placeholder = 'Wrong password'));
  const { made, keys } = await res.json();
  $('#made').hidden = !made;
  $('#made code').textContent = made;
  $('tbody').replaceChildren(...Object.entries(keys).sort((a, b) => b[1].made.localeCompare(a[1].made)).map(([hash, k]) => {
    const tr = document.createElement('tr');
    tr.className = k.revoked ? 'revoked' : '';
    for (const v of [k.name, day(k.made), day(k.last), Object.entries(k.days).reduce((a, [d, n]) => (Date.now() - new Date(d) < 7 * 864e5 ? a + n : a), 0), k.uses]) tr.insertCell().textContent = v;
    const end = tr.insertCell();
    if (k.revoked) end.textContent = 'Revoked ' + day(k.revoked);
    else {
      const b = end.appendChild(document.createElement('button'));
      b.textContent = 'Revoke';
      b.onclick = () => confirm('Revoke the key for ' + k.name + '? It stops working at once.') && ask({ op: 'revoke', hash });
    }
    return tr;
  }));
}
$('#unlock').onsubmit = (e) => { e.preventDefault(); password = $('#unlock input').value; ask({}); };
$('#new').onsubmit = (e) => { e.preventDefault(); ask({ op: 'new', name: $('#new input').value }); e.target.reset(); };
$('#cart').onsubmit = (e) => { e.preventDefault(); if (confirm('Delete this shared cart for good? Its link stops working.')) ask({ op: 'delete', link: $('#cart input').value }); e.target.reset(); };
</script>`,
);

const privacy = legal(
  'Privacy Policy',
  `<header><div><small>Argo Order</small><h1>Privacy Policy</h1><p>Effective and last updated December 17, 2026</p></div></header>

<p>This Privacy Policy explains how Argo Order handles information. It applies to the Argo Order Chrome extension (the "Extension") and to the cart sharing service at order.argofrc.com (the "Share Service"), together the "Service". Argo Order is developed and operated by Nicholas Wight ("we", "us" or "our"). Use of the Service is also governed by our <a href="/terms">Terms of Use</a>. Questions about this policy can be sent to <a href="mailto:argofrc@gmail.com">argofrc@gmail.com</a>.</p>
<p>In short: Argo Order has no accounts, collects no personal information, and keeps your carts on your own computer. The only thing the Extension sends to our server is a cart you choose to share.</p>

<nav aria-label="Contents"><ol>
<li><a href="#collect">Information we collect</a></li>
<li><a href="#use">How we use information</a></li>
<li><a href="#vendors">Vendor websites</a></li>
<li><a href="#share">How information is shared</a></li>
<li><a href="#retention">Data retention and deletion</a></li>
<li><a href="#security">Security</a></li>
<li><a href="#choices">Your choices and rights</a></li>
<li><a href="#children">Children and students</a></li>
<li><a href="#transfer">Where information is processed</a></li>
<li><a href="#chrome">Chrome Web Store User Data Policy</a></li>
<li><a href="#changes">Changes to this policy</a></li>
<li><a href="#contact">Contact us</a></li>
</ol></nav>

<h2 id="collect">1. Information we collect</h2>
<h3>Information stored only on your computer</h3>
<p>The Extension stores your carts, the parts in them, your notes, your settings, the store you selected on homedepot.com and lowes.com and its ZIP code (so prices and stock match it) and a cache of vendor product listings (names, prices and stock) in Chrome's storage on your computer. We do not receive or have access to this information.</p>
<h3>Carts you choose to share</h3>
<p>When you choose Copy link or Email from the Share menu, or copy a Google Sheets formula, the Extension sends that cart to the Share Service so the link works. It then sends later changes to that cart automatically, until you freeze the link or delete the cart. A shared cart contains the cart's name and, for each part, its name, part number, vendor, variant, quantity, price, quantity pricing, fees, stock, subteam, priority, notes, product link and image link. The shared page also shows a history of changes, which can include earlier notes. A shared cart does not contain your name, email address or any account information.</p>
<h3>Technical information</h3>
<p>The Share Service is hosted by Cloudflare. Like any web host, Cloudflare receives the IP address and browser information of anyone who opens a shared link or shares a cart, in order to deliver pages and protect against abuse. We do not keep request logs, and we do not use this information to identify or track anyone. Pictures on a shared page load directly from the vendor, which then receives your IP address like any site you visit.</p>
<p>Other apps can create shared carts through the Share Service with an API key that we issue on request. For each key we keep the name it was issued under, when it was created and last used, and a count of the requests made with it. We do not record what those requests contained beyond the shared carts themselves.</p>
<h3>The demo</h3>
<p>The demo at order.argofrc.com/demo uses one cookie to remember which store is open and keeps its sample cart in your browser. Store pages that are not saved on our server are read from the vendor by our server, and pictures load directly from the vendor, which then receives your IP address like any site you visit.</p>
<h3>Information we do not collect</h3>
<p>Apart from the name on an API key, we do not collect names, email addresses, phone numbers, account credentials, payment or financial information, location, browsing history, keystrokes, analytics or advertising identifiers.</p>

<h2 id="use">2. How we use information</h2>
<p>We use a shared cart only to show it to people who open its link, to let the person who shared it keep it up to date, and to let Argo Order users import it. We do not use any information for advertising, profiling, credit decisions, or training machine learning models, and we never sell it.</p>

<h2 id="vendors">3. Vendor websites</h2>
<p>The Extension runs only on the vendor websites it supports: West Coast Products, REV Robotics, CTR Electronics, AndyMark, The Thrifty Bot, Limelight Vision, SWYFT Robotics, Swerve Drive Specialties, DigiKey, Mouser, Pololu, Powerwerx, McMaster-Carr, Grainger, Home Depot, Lowe's and Amazon, plus shared cart pages at order.argofrc.com and Google Sheets. In a Google Sheet it looks for an Argo Order formula's status line so it can tell you when the shared cart has changed and reload that formula when you ask; it does not send the sheet's contents anywhere. On any other page the Extension does nothing unless you press one of its keyboard shortcuts or click Open here; it then shows your order on that page and reads nothing from the page. On vendor sites it reads product details, prices and stock, and, when you ask, reads or fills your cart there using your own session with that vendor. The Extension also reads product listings from some of these vendors in the background, about once a day, and checks prices and stock when you open your order. All of this happens between your browser and the vendor; none of it is sent to us. The Extension never places orders, opens checkout, or reads payment or account details. Your use of each vendor's site is governed by that vendor's own privacy policy.</p>

<h2 id="share">4. How information is shared</h2>
<p>We do not sell, rent or trade information. A shared cart is disclosed only:</p>
<ul>
<li>To anyone who has its link. Treat a link like the cart itself and share it only with people who should see it.</li>
<li>To Cloudflare, Inc., which hosts and stores the Share Service on our behalf. See <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare's Privacy Policy</a>.</li>
<li>When required by law, such as to comply with a valid legal process.</li>
</ul>

<h2 id="retention">5. Data retention and deletion</h2>
<ul>
<li>Information on your computer stays there until you delete it in Argo Order or remove the Extension, which deletes it from Chrome.</li>
<li>A shared cart is kept on the Share Service even after you delete the cart in Argo Order, so its link and any Google Sheet that uses it keep working. To delete it, email us its link.</li>
</ul>

<h2 id="security">6. Security</h2>
<p>All connections to the Share Service use HTTPS. Each shared cart has a long random identifier that cannot practically be guessed, and only the browser that created it holds the private key needed to change or delete it. No method of storing or transmitting information is completely secure, so please do not put sensitive information in cart names or notes you plan to share.</p>

<h2 id="choices">7. Your choices and rights</h2>
<ul>
<li>You can use Argo Order without ever sharing a cart, in which case nothing about your order is sent to us.</li>
<li>You can have a shared cart deleted at any time by emailing us its link.</li>
<li>Depending on where you live, you may have rights to access, correct or delete information about you. Because we do not collect personal information, there is usually nothing to provide, but you are welcome to contact us.</li>
</ul>

<h2 id="children">8. Children and students</h2>
<p>Argo Order is intended for adult mentors, teachers and staff who purchase parts for robotics teams. It is not directed to children under 13, and we do not knowingly collect personal information from children or from students. It does not collect or store student education records. If you believe a shared cart contains a student's personal information, contact us and we will delete it.</p>

<h2 id="transfer">9. Where information is processed</h2>
<p>Cloudflare operates a global network, so a shared cart may be stored or processed in the United States or other countries where Cloudflare has facilities.</p>

<h2 id="chrome">10. Chrome Web Store User Data Policy</h2>
<p>Argo Order's use of information complies with the <a href="https://developer.chrome.com/docs/webstore/program-policies/user-data-faq">Chrome Web Store User Data Policy</a>, including its Limited Use requirements. Information is used only to provide the Extension's single purpose of building a parts list across vendors and filling each vendor's cart, and is never transferred, sold or used for any other purpose.</p>

<h2 id="changes">11. Changes to this policy</h2>
<p>If we change this policy, we will post the new version on this page and update the date at the top.</p>

<h2 id="contact">12. Contact us</h2>
<p>Nicholas Wight, Argo Order<br><a href="mailto:argofrc@gmail.com">argofrc@gmail.com</a></p>`,
);

const terms = legal(
  'Terms of Use',
  `<header><div><small>Argo Order</small><h1>Terms of Use</h1><p>Effective and last updated December 15, 2026</p></div></header>

<p>These Terms of Use ("Terms") govern your use of the Argo Order Chrome extension (the "Extension") and the cart sharing service at order.argofrc.com (the "Share Service"), together the "Service". The Service is provided by Nicholas Wight ("we", "us" or "our"). By installing the Extension or using the Share Service, you agree to these Terms. If you do not agree, do not use the Service.</p>

<h2>1. The Service</h2>
<p>Argo Order helps you keep one parts list across supported vendors and add items to those vendors' shopping carts. It does not place orders, process payments or complete purchases. Every purchase is made by you, directly with the vendor, under that vendor's own terms.</p>

<h2>2. Your responsibility for orders</h2>
<p>Product names, part numbers, prices, stock, quantity breaks, fees, images and comparisons shown by the Service are read from vendor websites and may be incomplete, out of date or wrong. Vendors can change their sites at any time, which can cause the Service to add the wrong item or quantity, or fail to add an item. Before you buy anything, you are responsible for reviewing your cart at each vendor and confirming every item, quantity and price. We are not responsible for any order you place.</p>

<h2>3. Vendors and trademarks</h2>
<p>Argo Order is an independent tool. It is not affiliated with, endorsed by or sponsored by any vendor it supports, or by FIRST. Vendor names, logos and product information belong to their respective owners and are used only to identify the vendors and products the Service works with. Your use of each vendor's website is subject to that vendor's terms and policies.</p>

<h2>4. Shared carts</h2>
<p>You are responsible for the carts you share and for who you give their links to. Anyone with a link can view the cart. Do not share carts containing personal, confidential or sensitive information, and do not use the Share Service to store or distribute anything unlawful, harmful or unrelated to parts lists. We may remove any shared cart, or limit use of the Share Service, at any time and without notice.</p>

<h2>5. Acceptable use</h2>
<p>You agree not to misuse the Service, including by interfering with or overloading the Share Service, attempting to access or change carts you did not create, using the Service to violate any vendor's terms or any law, or copying, modifying or redistributing the Extension in a way that misrepresents its origin.</p>
<p>Apps other than the Extension may create shared carts only with an API key that we issue. A key is for the person or team it was issued to. Keep it secret and do not share it or publish it. You are responsible for what is done with your key, and we may limit or revoke any key at any time and without notice.</p>

<h2>6. No warranty</h2>
<p>THE SERVICE IS PROVIDED "AS IS" AND "AS AVAILABLE", WITHOUT WARRANTIES OF ANY KIND, WHETHER EXPRESS, IMPLIED OR STATUTORY, INCLUDING ANY WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, ACCURACY, AVAILABILITY OR NON-INFRINGEMENT. WE DO NOT WARRANT THAT THE SERVICE WILL BE ERROR-FREE, UNINTERRUPTED OR SECURE, OR THAT SHARED CARTS WILL REMAIN AVAILABLE.</p>

<h2>7. Limitation of liability</h2>
<p>TO THE FULLEST EXTENT PERMITTED BY LAW, WE WILL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL OR PUNITIVE DAMAGES, OR FOR ANY LOSS OF MONEY, DATA, ORDERS OR OPPORTUNITY, ARISING FROM OR RELATED TO YOUR USE OF THE SERVICE, INCLUDING INCORRECT PRICES, STOCK, ITEMS OR QUANTITIES, EVEN IF WE HAVE BEEN ADVISED OF THE POSSIBILITY OF SUCH DAMAGES. OUR TOTAL LIABILITY FOR ANY CLAIM RELATED TO THE SERVICE WILL NOT EXCEED TEN U.S. DOLLARS (US$10). SOME JURISDICTIONS DO NOT ALLOW THESE LIMITATIONS, SO THEY MAY NOT ALL APPLY TO YOU.</p>

<h2>8. Indemnity</h2>
<p>You agree to indemnify and hold us harmless from any claim, loss or expense, including reasonable attorneys' fees, arising from your misuse of the Service, the carts you share, or your violation of these Terms or any law.</p>

<h2>9. Privacy</h2>
<p>Our <a href="/privacy">Privacy Policy</a> explains how information is handled when you use the Service.</p>

<h2>10. Changes and termination</h2>
<p>We may change, suspend or discontinue any part of the Service at any time. We may update these Terms by posting a new version on this page with a new date; continuing to use the Service after that means you accept the updated Terms. You may stop using the Service at any time by removing the Extension.</p>

<h2>11. General</h2>
<p>If any part of these Terms is found unenforceable, the rest remains in effect. Our not enforcing any part of these Terms is not a waiver. The Extension's source code is licensed under the GNU General Public License v3.0, and nothing in these Terms limits your rights under that license. These Terms, together with the Privacy Policy, are the entire agreement between you and us about the Service.</p>

<h2>12. Contact</h2>
<p>Nicholas Wight, Argo Order<br><a href="mailto:argofrc@gmail.com">argofrc@gmail.com</a></p>`,
);
