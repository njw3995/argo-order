// @vitest-environment node
import { beforeEach, expect, test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { key, newCart, toItem, type State } from '@/src/model';
import { fetchOptions, listenShared, loadHistory, loadOptions, loadShared, loadState, resolve, setShared, sharedValue, travel, updateState } from '@/src/store';
import { fillCart } from '@/src/send';
import { vendorById } from '@/src/vendors';

const part = { vendor: 'wcp', sku: 'WCP-1', name: 'Part', variant: '', variantId: '1', price: 100, url: '' };
const edit = (fn: (items: State['carts'][0]['items']) => State['carts'][0]['items']) =>
  updateState((s) => ({ ...s, carts: s.carts.map((c) => ({ ...c, items: fn(c.items) })) }));
const qtys = async () => (await loadState()).carts[0]!.items.map((i) => i.qty);

beforeEach(() => {
  (globalThis as { browser?: unknown }).browser = fakeBrowser;
  fakeBrowser.reset();
});

test('undo and redo step through adds, quantity changes and removals, but not price refreshes', async () => {
  await updateState((s) => s);
  await edit(() => [toItem(part, 1)]);
  await edit((items) => items.map((i) => ({ ...i, qty: 4 })));
  await edit((items) => items.map((i) => ({ ...i, price: 250 })));
  await edit(() => []);
  expect((await loadHistory()).past).toBe(3);

  await travel(true);
  expect(await qtys()).toEqual([4]);
  await travel(true);
  expect(await qtys()).toEqual([1]);
  await travel(false);
  expect(await qtys()).toEqual([4]);
  await travel(true);
  await travel(true);
  await travel(true);
  expect(await qtys()).toEqual([]);

  await edit(() => [toItem(part, 2)]);
  expect((await loadHistory()).future).toBe(0);
});

test('undoing a cart delete brings the cart back as the active one', async () => {
  await updateState((s) => ({ ...s, carts: [...s.carts, { id: 'b', name: 'B', items: [toItem(part, 1)] }], activeId: 'b' }));
  await updateState((s) => ({ ...s, carts: s.carts.filter((c) => c.id !== 'b'), activeId: s.carts[0]!.id }));
  await travel(true);
  expect((await loadState()).activeId).toBe('b');
});

test('undo keeps the last 30 steps and a failed write does not block later ones', async () => {
  for (let n = 1; n <= 35; n++) await edit(() => [toItem(part, n)]);
  for (let n = 0; n < 40; n++) await travel(true);
  expect(await qtys()).toEqual([5]);
  expect(await loadHistory()).toMatchObject({ past: 0, future: 30 });
  for (let n = 0; n < 40; n++) await travel(false);
  expect(await qtys()).toEqual([35]);

  await updateState(() => {
    throw new Error('bad edit');
  }).catch(() => {});
  await edit(() => []);
  expect(await qtys()).toEqual([]);
});

test('a link and a SKU that turn out to be one part keep the quantity of both', () => {
  const url = 'https://wcproducts.com/products/wcp-1';
  const byLink = toItem({ ...part, sku: '', name: url, variantId: '', url }, 3);
  const bySku = toItem({ ...part, variantId: '' }, 2);
  const found = { ...part, name: 'Spur Gear', url, qty: 1 };
  for (const rows of [[byLink, bySku], [bySku, byLink]]) {
    const items = resolve(newCart('x', rows.map((i) => ({ ...i, subteam: 'General' }))), new Map(rows.map((i) => [i.id, [key(i), found]]))).items;
    expect(items.map((i) => [i.sku, i.name, i.qty])).toEqual([['WCP-1', 'Spur Gear', 5]]);
  }
});

test('a guessed subteam follows the real name, a chosen one stays', () => {
  const raw = { ...toItem({ ...part, vendor: 'mcmaster', sku: '91251A540', name: '91251A540', variantId: '' }), subteam: 'General' as const };
  const read = (retag?: Set<string>) => resolve(newCart('x', [raw]), new Map([[raw.id, [key(raw), { sku: '91251A540', name: 'Alloy Steel Socket Head Screw' }]]]), retag).items[0]!.subteam;
  expect([read(new Set([raw.id])), read()]).toEqual(['Mechanical', 'General']);
});

test('undoing a quantity keeps what a refresh found out about the parts since', async () => {
  const raw = { ...part, variantId: '', price: null };
  await edit(() => [toItem(raw), toItem({ ...raw, sku: 'WCP-2' })]);
  await edit((items) => items.map((i, n) => (n ? i : { ...i, qty: 4 })));
  await updateState((s) => ({ ...s, carts: s.carts.map((c) => ({ ...c, items: c.items.map((i) => ({ ...i, variantId: `v${i.sku}`, price: 900 })) })) }), false);
  await travel(true);
  expect((await loadState()).carts[0]!.items.map((i) => [i.qty, i.variantId, i.price])).toEqual([[1, 'vWCP-1', 900], [1, 'vWCP-2', 900]]);
});

test('a script inside a web page changes the order only while it holds the lock of the extension', async () => {
  const log: string[] = [];
  let grant = () => {};
  const port = { onMessage: { addListener: (f: () => void) => (grant = f) }, onDisconnect: { addListener() {} }, disconnect: () => log.push('released') };
  (globalThis as { browser?: unknown }).browser = { ...fakeBrowser, runtime: { connect: () => port } };
  vi.stubGlobal('location', { protocol: 'https:' });
  const done = edit(() => [toItem(part, 3)]).then(() => log.push('saved'));
  await new Promise((r) => setTimeout(r, 20));
  expect(await qtys()).toEqual([]);
  grant();
  await done;
  vi.unstubAllGlobals();
  (globalThis as { browser?: unknown }).browser = fakeBrowser;
  expect(await qtys()).toEqual([3]);
  expect(log.sort()).toEqual(['released', 'saved']);
});

test('undo reverts the quantity but keeps later notes, refreshed prices and the cart name', async () => {
  await edit(() => [toItem(part, 1)]);
  await edit((items) => items.map((i) => ({ ...i, qty: 2 })));
  await updateState((s) => ({ ...s, carts: s.carts.map((c) => ({ ...c, name: 'Comp bot', checked: 5, items: c.items.map((i) => ({ ...i, price: 250, notes: 'spare' })) })) }));
  await travel(true);
  const cart = (await loadState()).carts[0]!;
  expect([cart.name, cart.checked, cart.items.map((i) => [i.qty, i.price, i.notes])]).toEqual(['Comp bot', 5, [[1, 250, 'spare']]]);
});

test('the panel place is shared: own writes stick, other tabs win, and echoes of older own writes are ignored', async () => {
  await loadShared();
  let heard = 0;
  listenShared(() => heard++);

  await setShared('query', 'a');
  await setShared('query', 'ab');
  expect(sharedValue('query')).toBe('ab');
  expect((await browser.storage.local.get('ui')).ui).toMatchObject({ query: 'ab' });

  await browser.storage.local.set({ ui: { by: 'other tab', comparing: 'item-1', query: 'gear' } });
  expect(sharedValue('comparing')).toBe('item-1');
  expect(sharedValue('query')).toBe('gear');

  await setShared('comparing', undefined);
  expect(sharedValue('query')).toBe('gear');
  expect(sharedValue('comparing')).toBeUndefined();
  expect(heard).toBe(4);
});

test('options are fetched once per part page, kept for next time, and a failed fetch is not kept', async () => {
  const page = 'https://wcproducts.com/products/hub';
  const hub = { ...part, url: `${page}?variant=1` };
  const variants = [{ id: 1, title: 'Hex', price: 100, available: true }, { id: 2, title: 'Round', price: 200, available: true }];
  const web = vi.fn(async () => new Response(JSON.stringify({ title: 'Hub', variants })));
  vi.stubGlobal('fetch', web);

  expect(await loadOptions([hub, { ...hub, url: `${page}?variant=2` }, { ...part, vendor: 'amazon', url: 'https://www.amazon.com/dp/B1' }])).toEqual({});
  await vi.waitFor(async () => expect((await loadOptions([hub]))[page]?.map((o) => o.variant)).toEqual(['Hex', 'Round']));
  expect(web).toHaveBeenCalledTimes(1);

  vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
  const other = { ...hub, url: 'https://wcproducts.com/products/other' };
  await fetchOptions([other]);
  expect(await loadOptions([other])).toEqual({});
});

test('AndyMark pre-orders stay out of the cart and open in their own tab', async () => {
  const sent: unknown[] = [];
  const made: unknown[] = [];
  (globalThis as { browser?: unknown }).browser = {
    ...fakeBrowser,
    scripting: { executeScript: async ({ args }: { args: unknown[] }) => (sent.push(args[0]), [{ result: [] }]) },
    tabs: { query: async () => [], update: async () => ({ windowId: 1, index: 2 }), get: async () => ({ url: '' }), create: async (t: unknown) => void made.push(t) },
  };
  const am = vendorById('andymark')!;
  const part = (sku: string, name: string) => toItem({ vendor: 'andymark', sku, name, variant: '', variantId: sku, price: 100, url: `https://andymark.com/products/${sku}` }, 1);
  const { failed, open, apart } = await fillCart(am, [part('am-1', 'Bolt'), part('am-5901', 'BIOCORE FRC Scoring Element Pre-Orders')], 7, false);
  await open();
  expect(failed).toEqual([]);
  expect(sent.flat().map((i) => (i as { sku: string }).sku)).toEqual(['am-1']);
  expect(apart).toHaveLength(1);
  expect(made).toEqual([{ windowId: 1, index: 3, url: 'https://andymark.com/products/am-5901', active: false }]);
  expect((await fillCart(am, [part('am-5901', 'BIOCORE FRC Scoring Element Pre-Orders')], 7, false)).apart).toEqual([]);
});
