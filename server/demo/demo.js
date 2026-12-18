const KEY = 'argo-demo:';
const heard = new Set();
const needs = () => Promise.reject(new Error('the demo has no real vendor sites, that needs the extension'));
const read = (n) => (localStorage[KEY + n] == null ? undefined : JSON.parse(localStorage[KEY + n]));
const local = {
  async get(keys) {
    const names = keys == null ? Object.keys(localStorage).filter((k) => k.startsWith(KEY)).map((k) => k.slice(KEY.length)) : [keys].flat();
    return Object.fromEntries(names.filter((n) => localStorage[KEY + n] != null).map((n) => [n, read(n)]));
  },
  async set(items) {
    const changes = {};
    for (const [n, newValue] of Object.entries(items)) {
      if (n === 'state') real(newValue);
      changes[n] = { oldValue: read(n), newValue };
      localStorage[KEY + n] = JSON.stringify(newValue);
    }
    for (const f of heard) f(changes, 'local');
  },
  async remove(keys) {
    for (const n of [keys].flat()) delete localStorage[KEY + n];
  },
};
addEventListener('storage', (e) => {
  if (!e.key?.startsWith(KEY)) return;
  for (const f of heard) f({ [e.key.slice(KEY.length)]: { oldValue: e.oldValue && JSON.parse(e.oldValue), newValue: e.newValue && JSON.parse(e.newValue) } }, 'local');
});
if (!localStorage[KEY + 'state']) localStorage[KEY + 'state'] = JSON.stringify({ carts: [{ id: 'bom', name: 'Week 3 drivetrain', items: SAMPLE, checked: Date.now() }], activeId: 'bom', links: [] });

const wait = (r) => new Promise((ok, fail) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => fail(r.error))));
const catalog = async (mode) => {
  const r = indexedDB.open('argo', 1);
  r.onupgradeneeded = () => {
    const store = r.result.createObjectStore('catalog', { keyPath: 'url' });
    for (const [name, multiEntry] of [['kind'], ['vendor'], ['twin', true]]) store.createIndex(name, name, { multiEntry: !!multiEntry });
  };
  return (await wait(r)).transaction('catalog', mode).objectStore('catalog');
};
let filled;
const ready = () =>
  (filled ??= catalog()
    .then((parts) => wait(parts.count()))
    .then(async (n) => {
      if (n) return;
      const all = await (await web('/demo/catalog.json')).json();
      const parts = await catalog('readwrite');
      for (const p of all) parts.put(p);
    }));
async function find(scope) {
  await ready();
  const parts = await catalog();
  if (Array.isArray(scope)) return (await Promise.all(scope.map((k) => wait(parts.index('twin').getAll(k))))).flat();
  return wait(scope === '*' ? parts.getAll() : parts.index('kind').getAll(scope));
}
const page = (url) => url.split(/[?#]/)[0].replace(/\/$/, '').toLowerCase();

const HOME = { wcp: 'https://wcproducts.com', rev: 'https://www.revrobotics.com', ctre: 'https://store.ctr-electronics.com', andymark: 'https://andymark.com', ttb: 'https://www.thethriftybot.com' };
function real(state) {
  for (const i of state.carts.flatMap((c) => c.items)) {
    const at = i.image && HOME[i.vendor] && new URL(i.image, location.href);
    const other = at && at.pathname.match(/^\/_m\/([^/]+)(\/.*)$/);
    if (other) i.image = `https://${other[1]}${other[2]}${at.search}`;
    else if (at && at.origin === location.origin) i.image = HOME[i.vendor] + at.pathname + at.search;
  }
  return state;
}
localStorage[KEY + 'state'] = JSON.stringify(real(read('state')));
const vendor = location.pathname.startsWith('/demo/') ? undefined : /(?:^|; )demo=([a-z]+)/.exec(document.cookie)?.[1];

if (vendor) {
  Object.defineProperty(document, 'cookie', { value: '', writable: true });
  addEventListener('submit', (e) => (e.target.method === 'get' && /search/.test(e.target.action) && new URL(e.target.action).origin === location.origin) || e.preventDefault(), true);
  addEventListener('click', (e) => {
    const a = e.composedPath().find((n) => n.tagName === 'A');
    if (a?.href && new URL(a.href).origin !== location.origin) e.preventDefault();
  }, true);
}

globalThis.argoDemo = {
  read,
  vendor,
  url: () => (vendor ? HOME[vendor] + location.pathname + location.search : location.href),
  async read1(url) {
    await ready();
    const exact = await wait((await catalog()).get(url));
    if (exact) return exact;
    const host = new URL(url).hostname.replace(/^www\./, '');
    const all = await wait((await catalog()).getAll());
    return all.find((p) => p.url.includes(host) && page(p.url) === page(url)) ?? null;
  },
  async send(vendor, items) {
    const sent = read('sent') ?? {};
    const cart = (sent[vendor] ??= []);
    for (const i of items) {
      const hit = cart.find((c) => c.sku === i.sku && c.variantId === i.variantId);
      if (hit) hit.qty += i.qty;
      else cart.push({ vendor, sku: i.sku, variantId: i.variantId, name: i.name, variant: i.variant, qty: i.qty, price: i.price, image: i.image, url: i.url, stock: i.stock });
    }
    await local.set({ sent, sentTo: vendor });
  },
  add: (items) =>
    navigator.locks.request('argo-state', async () => {
      const state = read('state');
      const before = structuredClone(state.carts);
      const cart = state.carts.find((c) => c.id === state.activeId) ?? state.carts[0];
      for (const { qty = 1, ...p } of items) {
        const hit = cart.items.find((i) => i.vendor === p.vendor && i.sku.toUpperCase() === p.sku.toUpperCase() && i.variantId === p.variantId);
        if (hit) hit.qty += qty;
        else cart.items.push({ ...p, id: crypto.randomUUID(), qty, priority: 'High', notes: '' });
      }
      const h = read('history') ?? { at: 0, past: 0, future: 0 };
      await local.set({ state, ['undo' + (h.at % 30)]: before, history: { at: h.at + 1, past: Math.min(h.past + 1, 30), future: 0 } });
      return true;
    }),
};

const web = fetch;
const SHEET = 'https://docs.google.com/spreadsheets/d/e/';
globalThis.fetch = (url, init) => {
  const to = new URL(url instanceof Request ? url.url : url, location.href);
  if (init?.method && /^\/c(\/|$)/.test(to.pathname)) return Promise.reject(new Error('the demo cannot share, that needs the extension'));
  if (to.origin === location.origin) return web(url, init);
  if (vendor && to.origin === HOME[vendor]) return web(to.pathname + to.search, init);
  if (vendor && to.href.startsWith(SHEET)) return web(`/_m/${to.host}${to.pathname}${to.search}`);
  return Promise.reject(new TypeError('The demo does not reach other sites'));
};
globalThis.browser = {
  storage: { local, onChanged: { addListener: (f) => heard.add(f), removeListener: (f) => heard.delete(f) } },
  runtime: { id: 'demo', getURL: (path) => '/demo' + path, sendMessage: async (msg) => (msg.type === 'catalog' ? (msg.scope ? find(msg.scope) : void ready()) : msg.type === 'add' ? argoDemo.add(msg.items) : undefined), onMessage: { addListener() {}, removeListener() {} } },
  tabs: { query: async () => [], getCurrent: async () => undefined, get: needs, create: needs, update: needs, remove: needs, reload: needs, sendMessage: needs },
  scripting: { executeScript: needs },
};
