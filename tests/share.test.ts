import { expect, test } from 'vitest';
import { addItems, newCart, toItem, type Product } from '@/src/model';
import { names, vendors } from '@/src/vendors';
import worker, { Keys, Store, type Env } from '@/server/worker';

const store = new Map<string, string>();
let allowed = true;
const holder = (Kind: typeof Store | typeof Keys): Env['STORE'] => ({ idFromName: (id) => id, get: (id) => ({ fetch: (url, init) => new Kind({ storage: { get: async () => store.get(id as string), put: async (_, v) => void store.set(id as string, v), deleteAll: async () => void store.delete(id as string) } }).fetch(new Request(url, init)) }) });
const env: Env = {
  STORE: holder(Store),
  KEYS: holder(Keys),
  ADMIN: 'letmein',
  WRITES: { limit: async () => ({ success: allowed }) },
  DEMO: { limit: async () => ({ success: allowed }) },
  ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
};
let origin = 'chrome-extension://abc';
function call(path: string, init?: RequestInit) {
  const req = new Request(`https://share.test${path}`, init);
  const get = req.headers.get.bind(req.headers);
  req.headers.get = (name) => (name === 'Origin' ? origin : get(name));
  return worker.fetch(req, env);
}
const p = (vendor: string, sku: string, extra: Partial<Product> = {}): Product => ({ vendor, sku, name: `Part ${sku}`, variant: '', variantId: '1', price: 1000, url: `https://x.test/${sku}`, ...extra });

test('a shared cart can be read, and only its owner can change or delete it', async () => {
  const cart = addItems(newCart('Comp bot'), [toItem(p('wcp', 'WCP-1'), 2)]);
  const made = await call('/c', { method: 'POST', body: JSON.stringify({ cart, vendors: { wcp: { name: 'West Coast Products', cart: 'https://wcproducts.com/cart/add?items[][id]=1&items[][quantity]=2' } } }) });
  expect(made.status).toBe(201);
  const { id, key } = await made.json();
  expect((await (await call(`/c/${id}.json`)).json()).cart).toEqual(cart);

  const changed = { ...cart, name: 'Practice bot' };
  expect((await call(`/c/${id}`, { method: 'PUT', headers: { Authorization: 'nope' }, body: JSON.stringify({ cart: changed, vendors: {} }) })).status).toBe(403);
  expect((await call(`/c/${id}`, { method: 'PUT', headers: { Authorization: key }, body: JSON.stringify({ cart: changed, vendors: {} }) })).status).toBe(204);
  expect((await (await call(`/c/${id}.json`)).json()).cart.name).toBe('Practice bot');

  expect((await call(`/c/${id}`, { method: 'DELETE', headers: { Authorization: 'nope' } })).status).toBe(403);
  expect((await call(`/c/${id}`, { method: 'DELETE', headers: { Authorization: key } })).status).toBe(204);
  expect((await call(`/c/${id}.json`)).status).toBe(404);
});

test('the cart page escapes text and drops links that are not https', async () => {
  const cart = addItems(newCart('<script>x</script>'), [toItem(p('wcp', 'WCP-1', { url: 'javascript:alert(1)' }), 1)]);
  const { id } = await (await call('/c', { method: 'POST', body: JSON.stringify({ cart, vendors: { wcp: { name: 'WCP', cart: 'javascript:alert(2)' } } }) })).json();
  const html = await (await call(`/c/${id}`)).text();
  expect(html).not.toContain('<script>x');
  expect(html).not.toContain('javascript:');
  expect(html).toContain('$10.00');
});

test('bad input and unknown links are refused', async () => {
  expect((await call('/c', { method: 'POST', body: 'nope' })).status).toBe(400);
  expect((await call('/c', { method: 'POST', body: JSON.stringify({ cart: { name: 'x' } }) })).status).toBe(400);
  expect((await call('/c/abcdefghjk')).status).toBe(404);
  expect(await (await call('/privacy')).text()).toContain('Privacy Policy');
  expect(await (await call('/terms')).text()).toContain('Terms of Use');
});

test('too many changes from one address are refused, reading still works', async () => {
  const { id } = await (await call('/c', { method: 'POST', body: JSON.stringify({ cart: newCart('x'), vendors: {} }) })).json();
  allowed = false;
  expect((await call('/c', { method: 'POST', body: JSON.stringify({ cart: newCart('y'), vendors: {} }) })).status).toBe(429);
  expect((await call(`/c/${id}.json`)).status).toBe(200);
  allowed = true;
});

test('carts can be filled without the extension where the vendor has a link for it', () => {
  const by = (id: string) => vendors.find((v) => v.id === id)!;
  const link = (id: string, items: Product[]) => vendors.find((v) => v.id === id)!.link!(items.map((i) => toItem(i, 3)));
  expect(link('andymark', [p('andymark', 'am-1', { variantId: '11' }), p('andymark', 'am-2', { variantId: '22' })])).toBe(
    'https://andymark.com/cart/add?items[][id]=11&items[][quantity]=3&items[][id]=22&items[][quantity]=3',
  );
  expect(by('andymark').linked!(toItem(p('andymark', 'am-1', { variantId: '' })))).toBe(false);
  expect(by('andymark').linked!(toItem(p('andymark', 'am-5901', { variantId: '5', name: 'BIOCORE FRC Scoring Element Pre-Orders' })))).toBe(false);
  expect(by('andymark').linked!(toItem(p('andymark', 'am-1', { variantId: '5' })))).toBe(true);
  expect(link('digikey', [p('digikey', '311-4.99HRCT-ND')])).toBe('https://www.digikey.com/classic/ordering/fastadd.aspx?part1=311-4.99HRCT-ND&qty1=3');
  expect(by('rev').link1!(toItem(p('rev', 'REV-11-2158', { variantId: '' }), 2))).toBe('https://www.revrobotics.com/cart.php?action=add&sku=REV-11-2158&qty=2');
  expect(by('rev').link1!(toItem(p('rev', 'REV-21-2190', { variantId: '736:1178', url: 'https://www.revrobotics.com/rev-21-2190/?attribute%5B304%5D=1178' })))).toBe('https://www.revrobotics.com/cart.php?action=add&product_id=736&attribute%5B304%5D=1178&qty=1');
  expect(by('rev').link1!(toItem(p('rev', 'made up sku', { variantId: '' })))).toBeUndefined();
  expect(by('andymark').link!([toItem(p('andymark', 'am-1', { variantId: '11' }), 3)])).toBe(
    'https://andymark.com/cart/add?items[][id]=11&items[][quantity]=3',
  );
  expect(by('swyft').link).toBeUndefined();
  expect(by('amazon').link).toBeUndefined();
});

test('loose items from another app are made whole, and saved vendor pages are not served on their own', async () => {
  const { id } = await (await call('/c', { method: 'POST', body: JSON.stringify({ cart: { name: 'x', items: [{ vendor: 'pololu', sku: 3081, name: 'Motor', qty: 2 }, { name: 'Bracket', sku: null, qty: null }] } }) })).json();
  const { cart } = await (await call(`/c/${id}.json`)).json();
  expect(addItems(newCart('y'), cart.items).items.map((i) => [i.sku, i.qty])).toEqual([['3081', 2], ['', 1]]);
  env.ASSETS.fetch = async () => new Response('page');
  expect((await call('/demo/sites/wcp/manifest.json')).status).toBe(404);
  expect((await call('/demo/')).status).toBe(200);
});

test('a shared cart can be read as CSV for spreadsheets', async () => {
  const cart = addItems(newCart('Comp bot'), [toItem(p('wcp', 'WCP-1', { name: 'Bolt, 1/4"' }), 3)]);
  const { id } = await (await call('/c', { method: 'POST', body: JSON.stringify({ cart, vendors: { wcp: { name: 'West Coast Products' } } }) })).json();
  const res = await call(`/c/${id}.csv`);
  expect(res.headers.get('Content-Type')).toContain('text/csv');
  const [head, row] = (await res.text()).split('\n');
  expect(head).toBe('Vendor,SKU,Name,Variant,Qty,Unit Price,Total,Subteam,Priority,Notes,URL');
  expect(row).toMatch(/^West Coast Products,WCP-1,"Bolt, 1\/4""",,3,10,30,/);
  expect(await (await call(`/c/${id}.csv?c=qty:Count&c=sku&c=toString&h=0`)).text()).toBe('3,WCP-1');
  expect(await (await call(`/c/${id}.csv?c=:Line&c=sku&h=0`)).text()).toBe(',WCP-1');
  expect((await (await call(`/c/${id}.csv?s=1`)).text()).split('\n')).toEqual([head, row, '', expect.stringMatching(new RegExp(`^"Live from Argo Order\\. “Comp bot” last changed .+ GMT\\. .+/c/${id}"$`))]);
});

test('a list another app sends again unchanged adds nothing to the history', async () => {
  const body = JSON.stringify({ cart: { name: 'Need', items: [{ vendor: 'wcp', sku: 'WCP-0783', name: 'Flanged bearing', qty: 6 }] } });
  const { id, key } = await (await call('/c', { method: 'POST', body })).json();
  const put = (b: string) => call(`/c/${id}`, { method: 'PUT', headers: { Authorization: key }, body: b });
  await put(body);
  expect(await (await call(`/c/${id}`)).text()).not.toContain('History');
  await put(body.replace('"qty":6', '"qty":8'));
  const page = await (await call(`/c/${id}`)).text();
  expect(page).toContain('×6 → ×8');
  expect(page).toContain('<span>West Coast Products</span>');
});

test('another app can post a bare list of parts and gets whole items back', async () => {
  const { id } = await (await call('/c', { method: 'POST', body: JSON.stringify({ cart: { name: 'Need', items: [{ vendor: 'wcp', sku: 'WCP-0783', name: 'Flanged bearing', qty: 6 }, { name: 'Mystery bracket' }, 'junk'] } }) })).json();
  const { items } = (await (await call(`/c/${id}.json`)).json()).cart;
  expect(items).toMatchObject([
    { vendor: 'wcp', sku: 'WCP-0783', qty: 6, priority: 'High', notes: '', url: '', price: null },
    { vendor: '', sku: '', name: 'Mystery bracket', qty: 1 },
  ]);
  expect(items[0].id).toBeTruthy();
  expect(await (await call(`/c/${id}.csv`)).text()).not.toContain('undefined');
  expect(await (await call(`/c/${id}`)).text()).not.toContain('undefined');
});

test('another app needs an API key to make a cart, and a revoked key stops working', async () => {
  const body = JSON.stringify({ cart: { name: 'Inventory', items: [{ name: 'Bearing' }] } });
  const post = (headers: Record<string, string>) => call('/c', { method: 'POST', headers, body });
  const admin = async (ask: object, password = 'letmein') => call('/admin', { method: 'POST', headers: { Authorization: password }, body: JSON.stringify(ask) });
  origin = '';
  expect((await post({})).status).toBe(401);
  expect((await post({ 'X-Api-Key': 'argo_made_up' })).status).toBe(401);
  expect((await admin({ op: 'new', name: 'x' }, 'guess')).status).toBe(403);

  const { made, keys } = await (await admin({ op: 'new', name: 'Team 1234 inventory' })).json();
  expect(made).toMatch(/^argo_[a-z2-9]{30}$/);
  expect(JSON.stringify(keys)).not.toContain(made);
  expect((await post({ 'X-Api-Key': made })).status).toBe(201);
  expect((await post({ 'X-Api-Key': made })).status).toBe(201);

  const [hash, used] = (Object.entries((await (await admin({})).json()).keys) as [string, { name: string; uses: number }][])[0]!;
  expect(used).toMatchObject({ name: 'Team 1234 inventory', uses: 2 });
  await admin({ op: 'revoke', hash });
  expect((await post({ 'X-Api-Key': made })).status).toBe(401);
  expect((await (await admin({})).json()).keys[hash].uses).toBe(2);

  origin = 'chrome-extension://x';
  const { id } = await (await post({})).json();
  await admin({ op: 'delete', link: `https://order.argofrc.com/c/${id}` }, 'guess');
  expect((await call(`/c/${id}`)).status).toBe(200);
  await admin({ op: 'delete', link: `https://order.argofrc.com/c/${id}` });
  expect((await call(`/c/${id}`)).status).toBe(404);
});

test('a row that names one variant in its own words picks that variant', () => {
  const said = 'MK4i/4n V3 (SDS configuration) Mk4i V3 bearing kit 4x of V3 intermediate-shaft bearing kit.';
  expect(names('V3', said)).toBe(true);
  expect(names('V1-V2', said)).toBe(false);
  expect(names('V1', 'fits V1-V2 modules')).toBe(false);
  expect(names('', said)).toBe(false);
  expect(names('2" Hex', '1/2" Hex shaft')).toBe(false);
  expect(names('5" wheel', '1.5" wheel')).toBe(false);
});

test('the history names every kind of change', async () => {
  const { changes } = await import('../server/worker');
  const item = (id: string, over = {}) => ({ id, vendor: 'wcp', sku: 'WCP-1', name: 'Gear', variant: '', variantId: '1', qty: 2, price: 100, url: '', subteam: 'Mechanical', priority: 'High', notes: '', ...over });
  const view = (items: unknown[], frozen?: number) => ({ cart: { id: 'c', name: 'Bot', items }, vendors: {}, frozen }) as never;
  expect(changes(view([item('a'), item('b'), item('c')]), view([item('a', { qty: 5 }), item('b', { vendor: 'rev', sku: 'REV-1', name: 'Other gear' }), item('d', { name: 'Belt' })], 1))).toEqual([
    'Frozen',
    'Gear: ×2 → ×5',
    'Swapped Gear → Other gear',
    'Added Belt ×2',
    'Removed Gear ×2',
  ]);
});

test('a republish that changes no parts keeps the last-changed time', async () => {
  origin = 'chrome-extension://abc';
  const cart = addItems(newCart('Bot'), [toItem(p('wcp', 'WCP-1'), 2)]);
  const send = (path: string, method: string, view: object, key = '') => call(path, { method, headers: { Authorization: key }, body: JSON.stringify(view) });
  const made = (await (await send('/c', 'POST', { cart, vendors: {}, changed: 'Dec 15, 8:12:14 PM' })).json()) as { id: string; key: string };
  await send(`/c/${made.id}`, 'PUT', { cart: { ...cart, items: cart.items.map((i) => ({ ...i, stock: 'Out Of Stock', price: 5 })) }, vendors: {}, changed: 'Dec 15, 8:47:44 PM' }, made.key);
  expect(await (await call(`/c/${made.id}`)).text()).toContain('Last changed Dec 15, 8:12:14 PM');
  await send(`/c/${made.id}`, 'PUT', { cart: { ...cart, items: cart.items.map((i) => ({ ...i, qty: 3 })) }, vendors: {}, changed: 'Dec 15, 9:00:00 PM' }, made.key);
  expect(await (await call(`/c/${made.id}`)).text()).toContain('Last changed Dec 15, 9:00:00 PM');
});
