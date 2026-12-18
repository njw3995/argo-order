import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { guessVendor, mcmasterCart, mcmasterPart, readUrl, splitQty, vendorById, vendorForHost } from '@/src/vendors';

const page = (name: string) => new DOMParser().parseFromString(readFileSync(`tests/fixtures/${name}`, 'utf8'), 'text/html');

afterEach(() => (vi.unstubAllGlobals(), vi.restoreAllMocks()));

const shown = () => vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
  return this.closest('[hidden]') ? 0 : 100;
});

test('detects vendors by host', () => {
  expect(vendorForHost('store.ctr-electronics.com')?.id).toBe('ctre');
  expect(vendorForHost('www.revrobotics.com')?.id).toBe('rev');
  expect(vendorForHost('wcproducts.com')?.id).toBe('wcp');
  expect(vendorForHost('example.com')).toBeUndefined();
});

test('reads a REV product page and its stock', async () => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ data: { sku: 'REV-21-1650', purchasable: false } })));
  const p = await vendorById('rev')!.read(page('rev.html'), new URL('https://www.revrobotics.com/rev-21-1650/'));
  expect(p).toMatchObject({ vendor: 'rev', sku: 'REV-21-1650', name: 'NEO Brushless Motor V1.1', price: 4250, variantId: '752:', stock: 'Out Of Stock' });
});

test('reads a Pololu product page', async () => {
  const p = await vendorById('pololu')!.read(page('pololu.html'), new URL('https://www.pololu.com/product/2135'));
  expect(p).toMatchObject({ sku: '2135', name: 'DRV8835 Dual Motor Driver Carrier', price: 695, stock: 'In Stock', qty: 1 });
});

test('reads SWYFT variants from the page payload', async () => {
  const p = await vendorById('swyft')!.read(page('swyft.html'), new URL('https://www.swyftrobotics.com/electrical/swyft-mini-servos'));
  expect(p).toMatchObject({ sku: 'SR-SERVO-05', name: 'SWYFT Mini Servos', variant: 'SWYFT Nano Servo', price: 3999, variantId: '50800423665958' });
});

test('reads the selected Shopify variant', async () => {
  const json = JSON.parse(readFileSync('tests/fixtures/ttb.js', 'utf8'));
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(json)));
  const second = json.variants[1];
  const url = new URL(`https://www.thethriftybot.com/products/${json.handle}?variant=${second.id}`);
  const p = await vendorById('ttb')!.read(new DOMParser().parseFromString('', 'text/html'), url);
  expect(p).toMatchObject({ sku: second.sku, variant: second.title, variantId: String(second.id), price: second.price });
});

test('a Shopify page is read as the options on it, and adds nothing when they are not sold together', async () => {
  const variants = [{ id: 1, title: 'Kraken / L1', options: ['Kraken', 'L1'], price: 30000, available: true }, { id: 2, title: 'Falcon / L4', options: ['Falcon', 'L4'], price: 22000, available: false }];
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ title: 'Module', variants, options: [{ values: ['Kraken', 'Falcon'] }, { values: ['L1', 'L4'] }], description: '' })));
  const page = (id: string, button: string, q = '') =>
    vendorById('sds')!.read(html(`<form action="/cart/add">${id}<button type="submit">${button}</button></form>`), new URL(`https://www.swervedrivespecialties.com/products/module${q}`));
  expect(await page('<input name="id" value="">', 'Add to cart')).toBeNull();
  expect(await page('<input name="id" value="1">', 'Unavailable', '?variant=1')).toBeNull();
  expect(await page('<select name="id"><option value="1">a<option selected disabled value="">b</select>', 'Sold out', '?variant=2')).toMatchObject({ variantId: '2', stock: 'Out Of Stock' });
  expect(await page('<input name="id" value="1">', 'Add to cart')).toMatchObject({ variantId: '1', variant: 'Kraken / L1' });
  const menus = (motor: string, gear: string) => `<input name="id" value="1"><select><option>${motor}</select><select><option>${gear}</select>`;
  expect(await page(menus('Falcon', 'L4'), 'Add to cart', '?variant=1')).toMatchObject({ variantId: '2' });
  expect(await page(menus('Falcon', 'L1'), 'Add to cart', '?variant=1')).toBeNull();
});

test('an imported row gets a Shopify variant only when its words name one', async () => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ title: 'Module kit', options: [{ values: ['V1', 'V2'] }], variants: [{ id: 1, title: 'V1', price: 100, available: true }, { id: 2, title: 'V2', sku: 'SDS-9', price: 200, available: true }], description: '' })));
  const read = (words: string) => readUrl('https://www.swervedrivespecialties.com/products/module-kit', false, words);
  expect(await read('Module kit V2')).toMatchObject({ variantId: '2', price: 200 });
  expect(await read('SDS-9 kit')).toMatchObject({ variantId: '2' });
  expect(await read('Module kit, the new one')).toMatchObject({ name: 'Module kit', variantId: '', variant: '', price: null });
});

test('a Shopify collection card adds from the page data without a fetch', () => {
  document.body.innerHTML = readFileSync('tests/fixtures/ctre-card.html', 'utf8');
  expect(vendorById('ctre')!.cardItem!(document.querySelector('[name="add"]')!)).toMatchObject({
    vendor: 'ctre',
    sku: '21-737785',
    name: 'Pigeon® 2.0 IMU',
    variant: '',
    variantId: '43631135981741',
    price: 18999,
    url: `${location.origin}/products/pigeon-2?variant=43631135981741`,
    image: expect.stringContaining('/cdn/shop/files/Pigeon-2.0-9-Degrees-of-Freedom-IMU'),
  });
  const script = [...document.scripts].find((s) => s.textContent!.includes('var meta = '))!;
  const meta = JSON.parse(script.textContent!.match(/var meta = (\{.*\});/)![1]!);
  meta.products.forEach((p: any) => p.variants.push({ ...p.variants[0], id: 1 }));
  const text = script.textContent!;
  script.textContent = `var meta = ${JSON.stringify(meta)};`;
  expect(vendorById('ctre')!.cardItem!(document.querySelector('[name="add"]')!)).toBeNull();
  script.textContent = text;
  document.querySelectorAll('img').forEach((i) => i.remove());
  document.body.insertAdjacentHTML('beforeend', '<form><input name="id" value="1"></form><img src="https://cdn/other.png">');
  expect(vendorById('ctre')!.cardItem!(document.querySelector('[name="add"]')!)).toBeNull();
  document.body.innerHTML = '';
});

const breaks = JSON.parse(readFileSync('tests/fixtures/breaks.json', 'utf8'));
const html = (s: string) => new DOMParser().parseFromString(s, 'text/html');

test('reads quantity price breaks from Pololu, Mouser, DigiKey and Powerwerx pages', async () => {
  const read = (id: string, url: string, doc = html(breaks[id])) => vendorById(id)!.read(doc, new URL(url));
  expect(await read('pololu', 'https://www.pololu.com/product/2836')).toMatchObject({ sku: '2836', price: 695, breaks: [[1, 695], [5, 639], [25, 588], [100, 541]] });
  expect((await read('mouser', 'https://www.mouser.com/en/ProductDetail/WAGO/221-412-K007-0000'))!.breaks!.slice(0, 3)).toEqual([[1, 767], [10, 634], [30, 603]]);
  expect((await read('digikey', 'https://www.digikey.com/en/products/detail/wago-corporation/221-412/13175703'))!.breaks!.slice(0, 3)).toEqual([[1, 62], [10, 52.6], [25, 49.28]]);
  expect(await read('powerwerx', 'https://powerwerx.com/anderson-1327-powerpole-housing-red')).toMatchObject({ sku: '1327', price: 55, breaks: [[1, 55], [50, 52], [100, 48], [250, 44], [500, 42], [10000, 32], [25000, 27]] });
});

test('DigiKey follows the chosen packaging: part number, price and breaks', async () => {
  const url = 'https://www.digikey.com/en/products/detail/yageo/RC0805FR-07158KL/727618';
  const dk = vendorById('digikey')!;
  const chosen = (pack: string, price: string) => {
    const doc = page('digikey.html');
    doc.body.insertAdjacentHTML('beforeend', `<table data-testid="price-selection-table"><tbody><tr><td data-testid="packaging-col">${pack}</td><td>1</td><td>${price}</td><td>${price}</td></tr></tbody></table>`);
    return dk.read(doc, new URL(url));
  };
  expect(await dk.read(page('digikey.html'), new URL(url))).toMatchObject({ sku: '311-158KCRCT-ND', variant: 'Cut Tape (CT)', name: 'YAGEO RC0805FR-07158KL 158 kOhms ±1% 0.125W, 1/8W Chip Resistor 0805 (2012 Metric) Moisture Resistant Thick Film', price: 10, breaks: [[1, 10], [10, 3.8], [25, 2.84], [50, 2.32], [100, 1.92], [250, 1.516], [500, 1.288], [1000, 1.108]] });
  expect(await chosen('Cut Tape', '$0.02840')).toMatchObject({ sku: '311-158KCRCT-ND', price: 2.84 });
  expect(await chosen('Digi-Reel®', '$7.10000')).toMatchObject({ sku: '311-158KCRDKR-ND', variant: 'Digi-Reel®', price: 10, fee: 700, breaks: expect.arrayContaining([[10, 3.8]]) });
  expect(await chosen('Tape & Reel', '$0.00824')).toMatchObject({ sku: '311-158KCRTR-ND', variant: 'Tape & Reel (TR)', price: 0.824, breaks: [[5000, 0.824], [10000, 0.741], [15000, 0.701], [25000, 0.658], [35000, 0.633], [50000, 0.61]] });
  vi.stubGlobal('browser', {});
  vi.stubGlobal('fetch', async () => new Response(readFileSync('tests/fixtures/digikey.html', 'utf8')));
  expect(await dk.recheck!({ variantId: '', url, sku: '311-158KCRDKR-ND' })).toMatchObject({ sku: '311-158KCRDKR-ND', price: 10, fee: 700 });
  expect(await dk.recheck!({ variantId: '', url, sku: '311-158KCRTR-ND' })).toMatchObject({ price: 0.824, breaks: [[5000, 0.824], [10000, 0.741], [15000, 0.701], [25000, 0.658], [35000, 0.633], [50000, 0.61]] });
  expect(await dk.recheck!({ variantId: '', url, sku: 'GONE-ND' })).toEqual({});
  expect(await dk.recheck!({ variantId: '', url, sku: 'RC0805FR-07158KL' })).toMatchObject({ sku: '311-158KCRCT-ND' });
});

test('DigiKey cart import keeps maker, packaging, image and stock', async () => {
  const f = (k: string, v: string) => `<input name="Details[0].${k}" value='${v}'>`;
  document.body.innerHTML = `<table><tr><td><a href="/en/products/detail/yageo/RC0805FR-07158KL/727618">311-158KCRDKR-ND</a>${f('PartNumber', '311-158KCRDKR-ND')}${f('ManufacturerPartNumber', 'RC0805FR-07158KL')}${f('Description', 'RES 158K OHM 1% 1/8W 0805')}${f('Quantity', '4')}${f('BackorderQuantity', '0')}${f('UnitPrice', '1.85')}${f('FriendlyPackTypeCode', 'Digi-Reel®')}${f('LargeImageUrl', '//mm.digikey.com/a.jpg')}${f('GTMDetailTag', '{"item_brand_name":"YAGEO"}')}</td></tr></table>`;
  expect(await vendorById('digikey')!.readCart!()).toEqual([expect.objectContaining({ sku: '311-158KCRDKR-ND', name: 'YAGEO RC0805FR-07158KL RES 158K OHM 1% 1/8W 0805', variant: 'Digi-Reel®', price: 10, fee: 700, qty: 4, image: 'https://mm.digikey.com/a.jpg', stock: 'In Stock' })]);
});

test('Powerwerx grouped rows carry their own volume pricing', async () => {
  shown();
  document.body.innerHTML = `<h1>Colored Housings</h1>${breaks['powerwerx-row']}`;
  document.querySelector<HTMLInputElement>('.add-to-cart-panel[data-prodid] input.qty-input')!.value = '60';
  const [pick] = vendorById('powerwerx')!.picks!(document);
  expect(await pick!.load()).toMatchObject({ sku: '1327', qty: 60, price: 55, breaks: [[1, 55], [50, 52], [100, 48], [250, 44], [500, 42], [10000, 32], [25000, 27]] });
});

test('AndyMark reads the tier table of the chosen variant and imports the discounted cart price', async () => {
  vi.stubGlobal('fetch', async (url: string) =>
    new Response(JSON.stringify(url === '/cart.js'
      ? { items: [{ sku: 'am-2986', variant_id: 44495449292972, product_title: 'Bearing', variant_title: null, price: 400, final_price: 380, url: '/products/b', quantity: 12 }] }
      : { title: 'Bearing', description: '', featured_image: '//cdn/main.jpg', variants: [{ id: 44495449292972, title: 'Default Title', sku: 'am-2986', price: 400, available: true, featured_image: null }] })),
  );
  const doc = html(`<form action="/cart/add"><button type="submit">Add to cart</button></form>${breaks.andymark}`);
  const andymark = vendorById('andymark')!;
  expect(await andymark.read(doc, new URL('https://andymark.com/products/b'))).toMatchObject({ price: 400, breaks: [[1, 400], [10, 380], [20, 360]], image: 'https://cdn/main.jpg' });
  expect(await andymark.readCart!()).toMatchObject([{ price: 380, qty: 12 }]);
});

test('Shopify reads nothing until the options or the link name a real variant', async () => {
  const json = JSON.parse(readFileSync('tests/fixtures/ttb.js', 'utf8'));
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(json)));
  const read = (doc: Document, q = '') => vendorById('andymark')!.read(doc, new URL(`https://andymark.com/products/churro${q}`), true);
  expect(await read(html('<form action="/cart/add"><select name="id"><option value="not-selected" selected></option></select></form>'))).toBeNull();
  expect(await read(html(''), '?variant=')).toBeNull();
  expect(await read(html(''))).toBeNull();
  expect(await read(html(''), `?variant=${json.variants[1].id}`)).toMatchObject({ variantId: String(json.variants[1].id), price: json.variants[1].price });
});

test('Shopify cart import takes each line\'s typed qty, and the cart\'s qty when the page is stale', async () => {
  const line = { sku: '20-08080', variant_id: 43915647647917, product_title: 'CANrange', variant_title: null, price: 4999, url: '/products/canrange' };
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ items: [{ ...line, quantity: 4 }, { ...line, quantity: 1 }] })));
  document.body.innerHTML = [9, 1].map((v, n) => `<input data-quantity-variant-id="43915647647917" value="${v}" data-index="${n + 1}">`).join('');
  document.querySelector<HTMLInputElement>('[data-index="2"]')!.value = '3';
  expect(await vendorById('ctre')!.readCart!()).toMatchObject([{ qty: 4 }, { qty: 3 }]);
  document.body.innerHTML = '';
});

test('Shopify variants keep their own picture', async () => {
  const json = JSON.parse(readFileSync('tests/fixtures/ttb.js', 'utf8'));
  const v = { ...json.variants[1], featured_image: { src: '//cdn.shopify.com/variant.jpg' } };
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ...json, variants: [json.variants[0], v] })));
  const p = await vendorById('ttb')!.read(html(''), new URL(`https://www.thethriftybot.com/products/pulleys?variant=${v.id}`), true);
  expect(p!.image).toBe('https://cdn.shopify.com/variant.jpg');
});

test('Grainger card buttons read the item from the card without a page fetch', () => {
  document.body.innerHTML = `<a title="Standard Socket Head Cap Screw: #0-80, 1/16 in Lg, 100 PK" href="/product/Standard-Socket-Head-Cap-Screw-22TW37"><img alt="22TW37" src="https://static.grainger.com/rp/s/is/image/Grainger/22TW37-R0020-1_v1?$adapimg$&hei=160"></a>
    <span data-testid="pricing-component-22TW37">$57.17</span><form><input data-testid="input-qty-22TW37" value="1"><button type="submit">Add to Cart</button><button id="argo">Add to Argo Order</button></form>`;
  expect(vendorById('grainger')!.cardItem!(document.getElementById('argo')!)).toMatchObject({
    sku: '22TW37',
    name: 'Standard Socket Head Cap Screw: #0-80, 1/16 in Lg, 100 PK',
    price: 5717,
    url: 'http://localhost:3000/product/Standard-Socket-Head-Cap-Screw-22TW37',
    image: 'https://static.grainger.com/rp/s/is/image/Grainger/22TW37-R0020-1_v1',
  });
});

test('Grainger tells a tile on a product page from the page itself, with its pack size', () => {
  history.replaceState(null, '', '/product/ANDERSON-POWER-PRODUCTS-Power-Connector-Two-Pole-3BY20');
  const form = (sku: string) => `<form><input data-testid="input-qty-${sku}"><button id="b${sku}"></button></form>`;
  document.body.innerHTML = `${form('3BY20')}<div><a href="/product/WESTWARD-Lug-23YZ13?opr=x">WESTWARD Lug: Straight, PK</a><p><span data-testid="pricing-component-23YZ13">$24.31</span>/ pkg. of 25</p>${form('23YZ13')}</div>`;
  const v = vendorById('grainger')!;
  expect(v.cardUrl!(document.getElementById('b3BY20')!)).toBeUndefined();
  expect(v.cardUrl!(document.getElementById('b23YZ13')!)).toMatch(/\/product\/WESTWARD-Lug-23YZ13$/);
  expect(v.cardItem!(document.getElementById('b23YZ13')!)).toMatchObject({ sku: '23YZ13', name: 'WESTWARD Lug: Straight, PK', variant: '25-pack', price: 2431 });
  history.replaceState(null, '', '/');
});

test('Amazon card buttons read the offer from the result or recommendation card, product pages name the chosen options, and the cart page imports each line with its stock', async () => {
  document.body.innerHTML = `<div data-asin="B071SG8Y6T" data-component-type="s-search-result"><img class="s-image" src="https://m.media-amazon.com/images/I/51EuWuqvQQL._AC_UL320_.jpg">
    <div class="a-row"><h2 class="a-size-mini"><span>Valley Enterprises</span></h2></div>
    <a class="a-link-normal" href="/sspa/click?url=%2Fdp%2FB071SG8Y6T"><h2 aria-label="Sponsored Ad - Anderson Powerpole 45 Amp Contact 261G2 Bulk Pack of 10"><span>Anderson Powerpole 45 Amp Contact 261G2 Bulk Pack of 10</span></h2></a>
    <div class="a-section atc-faceout-container" data-asin="B071SG8Y6T"><form><div data-csa-c-item-id="B071SG8Y6T" data-csa-c-price-to-pay="7.99"><div class="a-button-stack"><span class="a-button puis-atcb-button" id="buy"><input type="submit" name="submit.addToCart"></span></div></div></form></div></div>`;
  expect(vendorById('amazon')!.cardItem!(document.getElementById('buy')!)).toMatchObject({
    sku: 'B071SG8Y6T',
    name: 'Valley Enterprises Anderson Powerpole 45 Amp Contact 261G2 Bulk Pack of 10',
    price: 799,
    url: 'https://www.amazon.com/dp/B071SG8Y6T',
    image: 'https://m.media-amazon.com/images/I/51EuWuqvQQL._AC_UL320_.jpg',
    stock: 'In Stock',
  });
  document.body.innerHTML = `<div class="a-fixed-left-grid"><img alt="Knoweasy Ratcheting Powerpole Crimper" src="https://images-na.ssl-images-amazon.com/images/I/51+WxGzArKL._AC_UL200_SR200,200_.jpg">
    <a href="/dp/B08G8CQBL8"><span><div class="_cDEzb_p13n-sc-css-line-clamp-1_1Fn1y">Knoweasy Ratcheting Powerpole Crimper, 15/30/45A Contacts</div></span></a><span class="a-price"><span class="a-offscreen">$25.99</span></span>
    <form class="add-to-cart-data"><input type="hidden" name="items[0.base][asin]" value="B08G8CQBL8"><span class="a-button a-button-primary" id="side"><input type="submit"></span></form></div>`;
  expect(vendorById('amazon')!.cardItem!(document.getElementById('side')!)).toMatchObject({
    sku: 'B08G8CQBL8',
    name: 'Knoweasy Ratcheting Powerpole Crimper, 15/30/45A Contacts',
    price: 2599,
    url: 'https://www.amazon.com/dp/B08G8CQBL8',
    image: 'https://images-na.ssl-images-amazon.com/images/I/51+WxGzArKL._AC_UL200_SR200,200_.jpg',
  });
  const doc = html(`<span id="productTitle">10AWG 6FT Anderson Extension Cable</span><input id="ASIN" value="B0CN8Y1JLW"><div id="corePrice_feature_div"><span class="a-offscreen">$16.88</span></div>
    <div id="inline-twister-dim-title-size_name">Size: <span id="inline-twister-expanded-dimension-text-size_name">6FT</span></div>
    <div id="inline-twister-dim-title-color_name">Color: <span id="inline-twister-expanded-dimension-text-color_name">10AWG Anderson Extension Cable</span></div>`);
  expect(await vendorById('amazon')!.read(doc, new URL('https://www.amazon.com/dp/B0CN8Y1JLW?th=1'))).toMatchObject({ sku: 'B0CN8Y1JLW', variant: '6FT, 10AWG Anderson Extension Cable', price: 1688 });
  document.body.innerHTML = `<div id="sc-active-cart"><div data-asin="B071SG8Y6T" data-quantity="2" data-price="7.99" class="sc-list-item"><img src="https://m.media-amazon.com/images/I/51EuWuqvQQL._AC_AA180_.jpg" class="sc-product-image">
    <a class="sc-product-link sc-product-title" href="/gp/product/B071SG8Y6T"><span class="sc-product-title"><h3><span class="a-truncate-full">Valley Enterprises Anderson Powerpole 45 Amp Contact 261G2 Bulk Pack of 10</span></h3></span></a>
    <span class="a-color-success sc-product-availability">Only 3 left in stock - order soon.</span></div></div>`;
  expect(await vendorById('amazon')!.readCart!()).toMatchObject([{ sku: 'B071SG8Y6T', name: 'Valley Enterprises Anderson Powerpole 45 Amp Contact 261G2 Bulk Pack of 10', price: 799, qty: 2, stock: 'Only 3 left in stock - order soon.' }]);
});

test('Grainger product pages carry stock from the page data, discontinued parts are out of stock', async () => {
  const pages = JSON.parse(readFileSync('tests/fixtures/grainger.json', 'utf8'));
  const read = (path: string) => vendorById('grainger')!.read(new DOMParser().parseFromString(pages[path], 'text/html'), new URL(`https://www.grainger.com/product/${path}`));
  expect(await read('ANDERSON-POWER-PRODUCTS-Power-Connector-Two-Pole-3BY20')).toMatchObject({ sku: '3BY20', price: 765, stock: 'In Stock', image: 'https://static.grainger.com/rp/s/is/image/Grainger/3BY20_AS02' });
  expect(await read('2LZK9')).toMatchObject({ sku: '2LZK9', stock: 'Out Of Stock' });
});

test('Grainger cart import keeps the full-size image and the brand', async () => {
  document.body.innerHTML = `<div class="checkout-products__product"><p class="checkout-product-detail__brand"> ANDERSON POWER PRODUCTS </p><a class="checkout-product-detail__name" href="/product/ANDERSON-POWER-PRODUCTS-Power-Connector-Two-Pole-3BY20?opr=ILOF"><img alt="Power Connector: Two Pole, Gray, 6 ga, 10,000, 0.221 in Max Wire Dia, 49010" src="https://static.grainger.com/rp/s/is/image/Grainger/3BY20_AS02?hei=72&amp;wid=72&amp;$adapimg$="></a>
    <input name="qty" type="number" value="2"><span class="pricing__price"> $7.65 </span></div>`;
  expect(await vendorById('grainger')!.readCart!()).toEqual([expect.objectContaining({ sku: '3BY20', name: 'ANDERSON POWER PRODUCTS Power Connector: Two Pole, Gray, 6 ga, 10,000, 0.221 in Max Wire Dia, 49010', qty: 2, price: 765, image: 'https://static.grainger.com/rp/s/is/image/Grainger/3BY20_AS02', url: 'http://localhost:3000/product/ANDERSON-POWER-PRODUCTS-Power-Connector-Two-Pole-3BY20' })]);
});

test('guesses vendors from SKU prefixes', () => {
  expect(guessVendor('WCP-1381')).toBe('wcp');
  expect(guessVendor('REV-21-1650')).toBe('rev');
  expect(guessVendor('91251A540')).toBe('mcmaster');
  expect(guessVendor('x', 'https://www.digikey.com/en/products/detail/a/b/1')).toBe('digikey');
  expect(guessVendor('WCP-1381', 'https://example.com/part')).toBe('');
});

test('reads SWYFT variants whose labels contain inch marks, and names them from the same record', async () => {
  const payload = JSON.stringify({ product: { id: 'swyft-axles', name: 'SWYFT Axles', variants: [{ label: '1/2" Hex', sku: 'SR-AX-01', priceCents: 999, availableForSale: true, shopifyVariantId: 'gid://shopify/ProductVariant/7', image: 'v7.png' }] } });
  const html = `<meta property="og:title" content="SWYFT Ascend FRC Elevator V2"><script>self.__next_f.push([1,${JSON.stringify(payload)}])</script>`;
  const p = await vendorById('swyft')!.read(new DOMParser().parseFromString(html, 'text/html'), new URL('https://swyftrobotics.com/structure/swyft-axles'));
  expect(p).toMatchObject({ name: 'SWYFT Axles', sku: 'SR-AX-01', variantId: '7', price: 999, image: 'v7.png' });
});

test('a pressed SWYFT option is not mistaken for one whose name is part of it', async () => {
  const at = (label: string, id: number) => ({ label, sku: `S${id}`, priceCents: 100, availableForSale: true, shopifyVariantId: `gid://shopify/ProductVariant/${id}` });
  const payload = JSON.stringify({ product: { id: 'box', name: 'Gearbox', variants: [at('3.7:1 Ratio', 1), at('13.7:1 Ratio', 2)] } });
  const read = (pressed: string) => vendorById('swyft')!.read(html(`<button data-variant-state aria-pressed="true">${pressed}</button><script>self.__next_f.push([1,${JSON.stringify(payload)}])</script>`), new URL('https://swyftrobotics.com/motion/box'));
  expect((await read('13.7:1 Ratio Sold out'))?.variantId).toBe('2');
  expect((await read('3.7:1 Ratio'))?.variantId).toBe('1');
});

test('a SWYFT variant without a SKU uses its variant id, not the "$undefined" placeholder', async () => {
  const payload = JSON.stringify({ product: { id: 'gift-cards', name: 'SWYFT Robotics Gift Cards', variants: [{ label: '$$10.00', sku: '$undefined', priceCents: 1000, availableForSale: true, shopifyVariantId: 'gid://shopify/ProductVariant/8' }] } });
  const html = `<meta property="og:title" content="SWYFT Robotics Gift Cards"><script>self.__next_f.push([1,${JSON.stringify(payload)}])</script>`;
  const p = await vendorById('swyft')!.read(new DOMParser().parseFromString(html, 'text/html'), new URL('https://swyftrobotics.com/kits/gift-cards'));
  expect(p).toMatchObject({ sku: '8', variantId: '8' });
});

test('a single-variant SWYFT product reads its own SKU and price, not a related product variant', async () => {
  const p = await vendorById('swyft')!.read(page('swyft-ranger.html'), new URL('https://swyftrobotics.com/electrical/swyft-ranger-distance-sensor'));
  expect(p).toMatchObject({ sku: 'SR-RANGER-02', name: 'SWYFT Ranger Distance Sensor', variant: '', price: 3999, variantId: '49309806723366', stock: 'In Stock' });
});

test('reads the SWYFT variant named in the URL', async () => {
  const url = new URL('https://www.swyftrobotics.com/electrical/swyft-mini-servos?variant=50800423698726');
  const p = await vendorById('swyft')!.read(page('swyft.html'), url);
  expect(p).toMatchObject({ variantId: '50800423698726', url: 'https://www.swyftrobotics.com/electrical/swyft-mini-servos?variant=50800423698726' });
});

const mc = JSON.parse(readFileSync('tests/fixtures/mcmaster.json', 'utf8'));

test('McMaster reads part, pack, price breaks, stock and image from its order info, and nothing until options are chosen', () => {
  expect(mcmasterPart(mc.info['91251A540'], mc.content.displayImage.sourcePath)).toMatchObject({
    sku: '91251A540',
    name: 'Black-Oxide Alloy Steel Socket Head Screw, US Origin, 1/4"-20 Thread Size, 3/4" Long',
    variant: 'per pack of 50',
    price: 1242,
    stock: 'In Stock',
    url: 'https://www.mcmaster.com/91251A540/',
    image: expect.stringMatching(/^https:\/\/www\.mcmaster\.com\/mvD\/Contents\/gfx\/ImageCache\/912\/91251A540_/),
  });
  expect(mcmasterPart(mc.info['47065T101'], undefined, true)).toBeNull();
  expect(mcmasterPart(mc.info['47065T101'])).toMatchObject({ sku: '47065T101', price: null, stock: 'Needs options' });
  expect(mcmasterPart(mc.info['47065T209'])).toMatchObject({ sku: '47065T209', name: expect.stringContaining(`2' Long`), variant: '', price: 1382 });
  expect(mcmasterPart(mc.info['9452K11'])).toMatchObject({ price: 316, breaks: [[1, 316], [10, 268], [50, 253]] });
  expect(mcmasterPart(mc.info['60355K503'])?.stock).toBe('Out Of Stock');
});

test('McMaster reads every order line with its choices, quantity, price and image', () => {
  expect(mcmasterCart(mc.order)).toMatchObject([
    { sku: '5233K52', name: 'Soft Masterkleer PVC Tubing for Air and Water, 1/8" ID, 1/4" OD', variant: '100', price: 2500, qty: 3, stock: 'In Stock', url: 'https://www.mcmaster.com/5233K52/?choice=100', image: expect.stringMatching(/^https:\/\/www\.mcmaster\.com\/mvD\//) },
    { sku: '5648K74', variant: 'Clear Red, 100', price: 8600, qty: 2, url: 'https://www.mcmaster.com/5648K74/?choice=Clear+Red&choice=100' },
    { sku: '4012N11', variant: '15 1/2"', price: 341, qty: 2, stock: 'Next week' },
    { sku: '8974K33', variant: '', price: 1375, qty: 1 },
    { sku: '91251A540', variant: 'per pack of 50', price: 1242, qty: 1 },
    { sku: '5236K83', variant: 'Blue, per ft.', price: 185, qty: 1 },
  ]);
});

test('McMaster keeps the chosen length and color, prices them, and adds nothing while one is missing', async () => {
  vi.spyOn(document, 'scripts', 'get').mockReturnValue([{ src: 'https://www.mcmaster.com/mv123/x.js' }] as never);
  vi.stubGlobal('fetch', async (url: string) => {
    const u = new URL(url, 'https://x');
    if (url.includes('ProductContent')) return new Response(JSON.stringify(u.searchParams.get('partNumber') === '5648K386' ? {} : mc.content));
    if (url.includes('WebSrchEng')) return new Response(JSON.stringify([{ Response: { PartNbr: '5648K74', ComponentPartNumber: '5648K386' } }]));
    const [part, ...choices] = JSON.parse(u.searchParams.get('clientNavigationEvents')!).map((e: any) => e.values);
    if (part.entities === '5648K74') return new Response(JSON.stringify(part.preselectedComponentPartNumber === '5648K386' ? mc.tubing : mc.tubingOpen));
    if (part.entities === '5648K386') return new Response(JSON.stringify({ ...mc.tubing, easyToOrderModel: null, unitOfMeasure: 'Ft.' }));
    return new Response(JSON.stringify(choices[0]?.entities[0] === '10000001610323' ? mc.rangeChosen : mc.range));
  });
  const v = vendorById('mcmaster')!;
  const rod = { sku: '4012N11', variant: '15 1/2"', variantId: '10000001610323', price: 341, url: 'https://www.mcmaster.com/4012N11/?choice=15+1%2F2%22' };
  const onPage = (picked: string) => html(`<div data-detail-container="true"><div class="_specChoice_1f2d6_5"><div class="_parameter_1s87k_5 ${picked}"><span>15 </span><span>1/2</span><span>"</span></div></div></div>`);
  expect(await v.read(onPage('_isSelected_1s87k_25'), new URL('https://www.mcmaster.com/4012N11/'))).toMatchObject(rod);
  expect(await v.read(onPage(''), new URL('https://www.mcmaster.com/4012N11/'))).toBeNull();
  expect(await readUrl(rod.url)).toMatchObject(rod);
  expect(await readUrl('https://www.mcmaster.com/4012N11/')).toMatchObject({ sku: '4012N11', name: 'Multipurpose 6061 Aluminum Rod, 3/16" Diameter', price: null, stock: 'Needs options' });
  const tubing = { sku: '5648K386', variant: 'Clear Red, 100 ft.', variantId: '', price: 8600, url: 'https://www.mcmaster.com/5648K74-5648K386/' };
  expect(await readUrl(tubing.url)).toMatchObject(tubing);
  expect(await readUrl('https://www.mcmaster.com/5648K386')).toMatchObject(tubing);
});

test('McMaster renews its catalog token once when the order info is refused', async () => {
  vi.spyOn(document, 'scripts', 'get').mockReturnValue([{ src: 'https://www.mcmaster.com/mv123/x.js' }] as never);
  const sent: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    sent.push(`${init?.method ?? 'GET'} ${url.split('?')[0]}`);
    if (url.includes('TokenAuthorization')) return new Response('');
    if (url.includes('ProductContent')) return new Response(JSON.stringify(mc.content));
    return sent.filter((s) => s.includes('ProductOrderInfo')).length === 1 ? new Response('', { status: 403 }) : new Response(JSON.stringify(mc.info['91251A540']));
  });
  expect(await readUrl('https://www.mcmaster.com/91251A540/')).toMatchObject({ sku: '91251A540', price: 1242 });
  expect(sent).toContain('POST /mv123/TokenAuthorization.aspx');
});

test('reads ticked WCP section options with their own quantities', async () => {
  document.body.innerHTML = `
    <div class="field choice"><input id="o_1" class="product-custom-option" type="checkbox" checked product-sku="WCP-0940" price="217.99"><label><span>Kraken X60</span><span class="price-notice">+$217.99</span><span>BackOrdered</span></label><input id="o_1_qty" value="3"></div>
    <div class="field choice"><input id="o_2" class="product-custom-option" type="checkbox" product-sku="WCP-1380" price="24.99"><label><span>Adapter</span></label></div>
    <div class="tt-input-counter"><input name="quantity" value="2"></div>`;
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ title: 'Kraken X60', variants: [{ id: 7, title: 'Default Title', sku: 'WCP-0940', price: 21799, available: true }] })));
  const [pick, ...rest] = vendorById('wcp')!.picks!(document);
  expect(rest).toHaveLength(0);
  expect(pick).toMatchObject({ sku: 'WCP-0940', name: 'Kraken X60', price: 21799 });
  expect(pick!.qty()).toBe(6);
  expect(await pick!.load()).toMatchObject({ sku: 'WCP-0940', variantId: '7', price: 21799, stock: 'Backordered' });
});

test('reads backordered stock from a Shopify page whose button says preorder', async () => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ title: 'Belt in Tube Block', description: '', variants: [{ id: 9, title: '0.5 in. / Belt', sku: 'WCP-2113', price: 1999, available: true }] })));
  const page = (button: string) => new DOMParser().parseFromString(`<button class="btn-addtocart"><span>${button}</span></button>`, 'text/html');
  const url = new URL('https://wcproducts.com/products/wcp-2113');
  expect(await vendorById('wcp')!.read(page('PREORDER'), url)).toMatchObject({ stock: 'Backordered' });
  expect(await vendorById('wcp')!.read(page('Add to cart'), url)).toMatchObject({ stock: 'In Stock' });
});

test('Limelight finds its product-form button in the server markup, not the sticky bar or the quick-buy template', () => {
  const doc = new DOMParser().parseFromString(
    '<form action="/cart/add"><buy-buttons class="buy-buttons buy-buttons--has-dynamic"><button type="submit" class="button button--outline w-full">Sold out</button></buy-buttons></form>' +
      '<product-sticky-bar><buy-buttons class="buy-buttons"><button type="submit" class="button">Add to cart</button></buy-buttons></product-sticky-bar>' +
      '<template><buy-buttons class="buy-buttons buy-buttons--has-dynamic"><button type="submit">Add to cart</button></buy-buttons></template>',
    'text/html',
  );
  expect([...doc.querySelectorAll(vendorById('limelight')!.buyButton!)].map((b) => b.textContent)).toEqual(['Sold out']);
});

test('pulls the pack size out of Thrifty Bot titles', () => {
  expect(splitQty('QTY 10 - Oversized 36 Inch Long 1/2" Rounded Hex Shaft')).toEqual({ name: 'Oversized 36 Inch Long 1/2" Rounded Hex Shaft', pack: '10-pack' });
  expect(splitQty('QTY 1  - 10mm Carbide Single Flute Endmill')).toEqual({ name: '10mm Carbide Single Flute Endmill', pack: '' });
  expect(splitQty('Thrifty Robot Lift Point (4-Pack)')).toEqual({ name: 'Thrifty Robot Lift Point (4-Pack)', pack: '' });
  expect(splitQty('10-32 Female Threaded  2 in. Hex Standoff ')).toEqual({ name: '10-32 Female Threaded 2 in. Hex Standoff', pack: '' });
});

test('REV catalog lists each option of a product and reads one back', async () => {
  const card = (href: string, button: string) =>
    `<article class="card"><h4 class="card-title"><a href="${href}">Part</a></h4><span data-product-price-without-tax>$5.00</span>${button}</article>`;
  const listing = card('/rev-21-1000/', '<a class="button card-figcaption-button">Add to Cart</a>') + card('/sprockets/', '');
  const option = (id: number, label: string) => `<input type="radio" name="attribute[4]" value="${id}" required><label data-product-attribute-value="${id}">${label}</label>`;
  const page = `<h1>Sprockets</h1><form data-cart-item-add><input name="product_id" value="9"><div data-product-attribute="set-radio">${option(11, '15 Tooth Sprocket (REV-41-1717)')}${option(12, '20 Tooth Sprocket (REV-41-1720)')}</div></form><script>var BCData = {"in_stock_attributes":[11]}</script>`;
  const posted: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') posted.push((init.body as FormData).get('attribute[4]') as string);
    return new Response(init?.method === 'POST' ? JSON.stringify({ data: { sku: 'REV-41-1720', v3_variant_id: 77, instock: true } }) : String(url).includes('search.php') ? listing : page);
  });
  const found = await vendorById('rev')!.catalog!([]);
  expect(found.map((p) => [p.sku, p.variant, p.stock, new URL(p.url).pathname + new URL(p.url).search])).toEqual([
    ['REV-21-1000', '', 'In Stock', '/rev-21-1000/'],
    ['REV-41-1717', '15 Tooth Sprocket', 'In Stock', '/sprockets/?attribute%5B4%5D=11'],
    ['REV-41-1720', '20 Tooth Sprocket', 'Out Of Stock', '/sprockets/?attribute%5B4%5D=12'],
  ]);
  expect(await readUrl(found[2]!.url)).toMatchObject({ sku: 'REV-41-1720', variantId: '9:12', url: found[2]!.url });
  expect(posted).toEqual(['12']);
});

test('a size sold as its own product is not added under the size chosen in the menu', async () => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ title: 'Wheel', variants: [{ id: 1, title: '3in', options: ['3in'], price: 500, available: true }], options: [{ values: ['2in', '3in'] }], description: '' })));
  const read = (size: string) => vendorById('ctre')!.read(html(`<form action="/cart/add"><input name="id" value="1"><select><option>${size}</select><button type="submit">Add to cart</button></form>`), new URL(`https://store.ctr-electronics.com/products/wheel-${size}`));
  expect(await read('2in')).toBeNull();
  expect(await read('3in')).toMatchObject({ variantId: '1' });
});

test('Shopify send puts a restocked part in even when another has no option chosen', async () => {
  const cart: { variant_id: number; quantity: number }[] = [];
  vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => {
    if (!init?.method) return new Response(JSON.stringify({ items: cart }));
    const { items } = JSON.parse(init.body as string);
    if (items.some((i: { id: number }) => !i.id)) return new Response('{}', { status: 422 });
    cart.push(...items.map((i: { id: number; quantity: number }) => ({ variant_id: i.id, quantity: i.quantity })));
    return new Response('{}');
  });
  expect(await fillOf('andymark').run([{ id: 'a', variantId: '', qty: 1 }, { id: 'b', variantId: '9', qty: 2 }] as never, true, true)).toEqual([{ id: 'a', got: 0, why: undefined }]);
  expect(cart).toEqual([{ variant_id: 9, quantity: 2 }]);
});

test('a KIT number is WCP only in its own form', () => {
  expect(['WCP-0783', 'KIT-0045', 'BND-0012', 'KIT-15267'].map((s) => guessVendor(s, ''))).toEqual(['wcp', 'wcp', 'wcp', '']);
});

test('Shopify send tops up only what a short-stock batch left out', async () => {
  const cart = new Map([[1, 2]]);
  const stock = new Map([[1, 99], [2, 3]]);
  vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => {
    if (!init?.method) return new Response(JSON.stringify({ items: [...cart].map(([variant_id, quantity]) => ({ variant_id, quantity })) }));
    let ok = true;
    for (const { id, quantity } of JSON.parse(init.body as string).items) {
      const got = Math.min(quantity, stock.get(id)! - (cart.get(id) ?? 0));
      cart.set(id, (cart.get(id) ?? 0) + got);
      ok &&= got === quantity;
    }
    return new Response('{}', { status: ok ? 200 : 422 });
  });
  const fill = fillOf('ttb');
  expect(await fill.run([{ sku: 'A', variantId: '1', qty: 1 }, { sku: 'B', variantId: '2', qty: 5 }] as never)).toEqual([{ id: 'B', got: 3, why: '' }]);
  expect([...cart]).toEqual([[1, 3], [2, 3]]);
  cart.clear();
  expect(await fill.run([{ sku: 'B', variantId: '2', qty: 2 }, { sku: 'B', variantId: '2', qty: 2 }] as never, true)).toEqual([{ id: 'B', got: 1, why: '' }]);
  expect([...cart]).toEqual([[2, 3]]);
});

test('Shopify send finds the one refused part in few requests, gives the reason, and stops when the store is busy', async () => {
  const cart = new Map<number, number>();
  let [posts, busy] = [0, false];
  vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => {
    if (!init?.method) return new Response(JSON.stringify({ items: [...cart].map(([variant_id, quantity]) => ({ variant_id, quantity })) }));
    posts++;
    const { items } = JSON.parse(init.body as string) as { items: { id: number; quantity: number }[] };
    if (busy) return new Response(JSON.stringify({ description: 'Too many attempts' }), { status: 429 });
    if (items.some((i) => i.id === 5)) return new Response(JSON.stringify({ description: 'Cannot mix' }), { status: 422 });
    for (const { id, quantity } of items) cart.set(id, (cart.get(id) ?? 0) + quantity);
    return new Response('{}');
  });
  const parts = Array.from({ length: 16 }, (_, n) => ({ id: `${n}`, variantId: `${n}`, qty: 1 })) as never;
  expect(await fillOf('andymark').run(parts)).toEqual([{ id: '5', got: 0, why: 'Cannot mix' }]);
  expect(cart.size).toBe(15);
  expect(posts).toBeLessThan(10);
  cart.clear();
  [posts, busy] = [0, true];
  expect(await fillOf('andymark').run(parts)).toHaveLength(16);
  expect(posts).toBe(1);
  [posts, busy] = [0, false];
  const twice = [...parts, { id: '5', variantId: '5', qty: 2, props: { Team: '1' } }, ...parts] as never;
  expect(await fillOf('andymark').run(twice)).toHaveLength(3);
  cart.clear();
  posts = 0;
  expect(await fillOf('andymark').run(parts, true, true)).toHaveLength(16);
  expect(posts).toBe(1);
});

test('REV re-checks price and stock with one small request', async () => {
  const sent: [string, string[]][] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    sent.push([String(url), [...(init!.body as FormData)].map(([k, v]) => `${k}=${v}`)]);
    return new Response(JSON.stringify({ data: { price: { without_tax: { value: 11 } }, instock: false } }));
  });
  expect(await vendorById('rev')!.recheck!({ variantId: '867:2204', url: 'https://www.revrobotics.com/ION-35-Sprockets/?attribute%5B452%5D=1811' })).toEqual({ price: 1100, stock: 'Out Of Stock' });
  expect(sent).toEqual([['https://www.revrobotics.com/remote/v1/product-attributes/867', ['product_id=867', 'attribute[452]=1811']]]);
});

test('SWYFT catalog reads every variant from the listing pages', async () => {
  const data = { products: [{ id: 'belts', slug: 'belts', name: 'HTD Belts', variants: [{ label: '65 Tooth / 9mm Width', sku: '325-5M-9', priceCents: 249, shopifyVariantId: 'gid://shopify/ProductVariant/42', availableForSale: false }] }, { id: 'ranger', slug: 'ranger', name: 'Ranger', sku: 'SR-RANGER-02', priceCents: 3999, variants: '$undefined', shopifyVariantId: 'gid://shopify/ProductVariant/43', availableForSale: true, image: 'r.png' }] };
  vi.stubGlobal('fetch', async () => new Response(`<loc>https://swyftrobotics.com/motion/belts</loc><loc>https://swyftrobotics.com/electrical/ranger</loc><script>self.__next_f.push([1,${JSON.stringify(JSON.stringify(data))}])</script>`));
  expect(await vendorById('swyft')!.catalog!([])).toEqual([
    { vendor: 'swyft', sku: '325-5M-9', name: 'HTD Belts', variant: '', variantId: '42', price: 249, url: 'https://swyftrobotics.com/motion/belts?variant=42', stock: 'Out Of Stock' },
    { vendor: 'swyft', sku: 'SR-RANGER-02', name: 'Ranger', variant: '', variantId: '43', price: 3999, url: 'https://swyftrobotics.com/electrical/ranger?variant=43', image: 'r.png', stock: 'In Stock' },
  ]);
});

test('SWYFT catalog reads sheet goods from their machines pages when the listing has no variant ids or no sitemap page', async () => {
  const push = (data: unknown) => `<script>self.__next_f.push([1,${JSON.stringify(JSON.stringify(data))}])</script>`;
  const listing = { products: [{ id: 'pc', slug: 'polycarbonate-sheets', name: 'Polycarbonate', variants: [{ label: '6mm', sku: 'SR-PC-SHEET-6', priceCents: 4999 }] }, { id: 'sc', slug: 'swyft-super-composite', name: 'Composite', variants: [{ label: '1/4"', sku: 'SR-SRPP-1', priceCents: 999, shopifyVariantId: 'gid://shopify/ProductVariant/61' }] }, { id: 'c', slug: 'swyft-composite', name: 'Composite', variants: [] }, { id: 'abs', slug: 'abs-grid-sheets', name: 'ABS Grid', sku: 'SR-ABS-GRID-1.5', priceCents: 1999, variants: '$undefined', shopifyVariantId: '$undefined' }] };
  const pages: Record<string, [string, unknown]> = {
    'polycarbonate-sheets': ['https://swyftrobotics.com/machines/polycarbonate-sheets', { product: { id: 'pc', variants: [{ label: '3mm', sku: 'SR-PC-SHEET-3', priceCents: 3499, shopifyVariantId: 'gid://shopify/ProductVariant/50', availableForSale: true }, { label: '6mm', sku: 'SR-PC-SHEET-6', priceCents: 4499, shopifyVariantId: 'gid://shopify/ProductVariant/51', availableForSale: true }] } }],
    'abs-grid-sheets': ['https://swyftrobotics.com/machines/abs-grid-sheets', { product: { id: 'abs', sku: 'SR-ABS-GRID-1.5', priceCents: 1999, variants: '$undefined', shopifyVariantId: 'gid://shopify/ProductVariant/70', availableForSale: true } }],
    'swyft-super-composite': ['https://swyftrobotics.com/machines/swyft-composite', { product: { id: 'c', variants: [{ label: '1/4"', sku: 'SR-SRPP-1', priceCents: 1099, shopifyVariantId: 'gid://shopify/ProductVariant/61', availableForSale: true }] } }],
  };
  pages['swyft-composite'] = pages['swyft-super-composite']!;
  vi.stubGlobal('fetch', async (url: string) => {
    const slug = url.match(/\/machines\/(.+)$/)?.[1];
    if (!slug) return new Response(`<loc>https://swyftrobotics.com/machines/polycarbonate-sheets</loc><loc>https://swyftrobotics.com/machines/abs-grid-sheets</loc>${push(listing)}`);
    const [at, data] = pages[slug]!;
    return Object.defineProperty(new Response(push(data)), 'url', { value: at });
  });
  expect((await vendorById('swyft')!.catalog!([])).map((r) => [r.sku, r.price, r.url])).toEqual([
    ['SR-PC-SHEET-3', 3499, 'https://swyftrobotics.com/machines/polycarbonate-sheets?variant=50'],
    ['SR-PC-SHEET-6', 4499, 'https://swyftrobotics.com/machines/polycarbonate-sheets?variant=51'],
    ['SR-SRPP-1', 1099, 'https://swyftrobotics.com/machines/swyft-composite?variant=61'],
    ['SR-ABS-GRID-1.5', 1999, 'https://swyftrobotics.com/machines/abs-grid-sheets?variant=70'],
  ]);
});

const pwxRow = (sku: string, id: number, qty: number) => `
  <div class="product-variant-line">
    <div style="display:none" class="_addToCart"><div class="add-to-cart-panel"><input class="qty-input atcQty" value="1"></div></div>
    <div class="sku"><a class="groupedAssocProdPdpAnchor" href="https://powerwerx.com/${sku.toLowerCase()}" data-sku="${sku}" data-name="SB50 Kit (${sku})">${sku}</a></div>
    <span class="_availability">In Stock</span><div class="_productPrice">$6.22</div>
    <div class="add-to-cart-panel" data-prodid="${id}"><div class="pwx-qty"><input class="qty-input" value="${qty}"></div></div>
  </div>`;

test('Powerwerx picks only the grouped rows the user entered, and the popup imports the cart lines it shows', async () => {
  shown();
  document.body.innerHTML = `<h1>SB50 Kit</h1>${pwxRow('SB50-10-RED', 798, 2)}${pwxRow('SB50-10-BLU', 792, 0)}<div hidden>${pwxRow('SB50-06-BLK', 808, 1)}</div>`;
  const powerwerx = vendorById('powerwerx')!;
  const [pick, ...rest] = powerwerx.picks!(document);
  expect(rest).toHaveLength(0);
  expect(pick!.qty()).toBe(2);
  expect(await pick!.load()).toMatchObject({ sku: 'SB50-10-RED', name: 'SB50 Kit (SB50-10-RED)', variantId: '798', price: 622, qty: 2 });
  document.querySelector<HTMLInputElement>('[data-prodid="798"] input')!.value = '0';
  document.body.insertAdjacentHTML('beforeend', '<div class="productAddedToCartWindow"><div class="productAddedToCartItem" data-productid="798"><a href="https://powerwerx.com/anderson-sb-connectors-sb50-50amp">SB50 Kit</a></div></div>');
  const row = (pid: number, id: number, sku: string, qty: number) => `<tr class="apt-row" data-productid="${pid}" data-cartitemid="${id}"><td><a class="apt-row-name" href="/${sku}">${sku}</a><span class="apt-row-sku">SKU: ${sku}</span></td><td><input class="apt-qty-input" value="${qty}"></td></tr>`;
  vi.stubGlobal('fetch', async () => new Response(`<table>${row(164, 1, 'TRIcrimp', 1)}${row(798, 2, 'SB50-10-RED', 2)}</table>`));
  expect(await powerwerx.readCart!()).toMatchObject([{ sku: 'SB50-10-RED', variantId: '798', qty: 2 }]);
  document.querySelector('.productAddedToCartItem')!.setAttribute('data-productid', '2966');
  vi.stubGlobal('fetch', async (url: string) => new Response(url === '/customcable/load' ? '{}' : `<table>${row(164, 1, 'TRIcrimp', 1)}${row(2966, 2, 'CableA', 1)}${row(2966, 5, 'CableB', 3)}</table>`));
  expect((await powerwerx.readCart!()).map((l) => l.sku)).toEqual(['CableB']);
});

test('Powerwerx reads ticked upsells and search cards', () => {
  document.body.innerHTML = `
    <form id="product-details-form"><ul><li><label><span><input type="checkbox" name="upsells_2" checked data-sku="RT-1" data-price="9.99"><span>Add the Insertion &amp; Removal Tool</span></span><div class="upsellImgwrapper"><a href="/rt-1">x</a></div></label></li></ul></form>
    <div class="product-item"><img src="https://cdn/x_300.jpg"><a class="pwx-sr-name" href="https://powerwerx.com/sb50-pp45">SB50 to PP45</a><span class="apt-chip">In Stock</span>
      <button class="pwx-sr-add" data-productid="3597" data-sku="SB50-PP45" data-name="SB50 to PP45" data-price="$16.99">Add to cart</button></div>`;
  const powerwerx = vendorById('powerwerx')!;
  expect(powerwerx.extras!(document)).toMatchObject([{ sku: 'RT-1', name: 'Insertion & Removal Tool', price: 999 }]);
  expect(powerwerx.cardItem!(document.querySelector('.pwx-sr-add')!)).toMatchObject({ sku: 'SB50-PP45', variantId: '3597', price: 1699, stock: 'In Stock', url: 'https://powerwerx.com/sb50-pp45' });
});

test('Powerwerx cart import keeps product ids and full-size pictures', async () => {
  vi.stubGlobal('fetch', async () => new Response(`<table><tr class="apt-row" data-cartitemid="1" data-productid="164"><td><img src="https://cdn/tricrimp__5240_50.gif"></td>
    <td><a class="apt-row-name" href="/tricrimp">TRIcrimp</a><span class="apt-chip-ok">In Stock</span><span class="apt-row-sku">SKU: TRIcrimp</span></td>
    <td><span class="product-unit-price">$39.99</span></td><td><input class="apt-qty-input" value="3"></td></tr></table>`));
  document.body.innerHTML = '';
  expect(await vendorById('powerwerx')!.readCart!()).toMatchObject([{ sku: 'TRIcrimp', variantId: '164', price: 3999, qty: 3, image: 'https://cdn/tricrimp__5240_580.jpg' }]);
});

test('Powerwerx send posts product ids in one request, retries what the cart did not take, and reports it with the reason', async () => {
  const sent: unknown[] = [];
  vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => {
    sent.push(JSON.parse(init!.body as string));
    return new Response(JSON.stringify({ items: [{ productId: 164, quantity: 1 }], success: true }));
  });
  const fill = fillOf('powerwerx');
  expect(await fill.run([{ sku: 'TRIcrimp', variantId: '164', qty: 1 }, { sku: 'BOGUS', variantId: '9', qty: 2 }] as never)).toEqual([{ id: 'BOGUS' }]);
  expect(sent).toEqual([{ items: [{ ProductId: 164, Quantity: 1 }, { ProductId: 9, Quantity: 2 }], shoppingCartTypeId: 1 }, { items: [{ ProductId: 9, Quantity: 2 }], shoppingCartTypeId: 1 }]);
  expect(await fill.run([{ id: 'legacy', sku: 'DualCustomCable', variantId: '2966', qty: 1 }, { id: 'tri', sku: 'TRIcrimp', variantId: '164', qty: 1 }] as never)).toEqual([{ id: 'legacy' }]);
});

test('Powerwerx table rows belong to the table Add To Cart, and the cart count reads the header', async () => {
  document.body.innerHTML = `<div class="product-essential"><div class="add-to-cart-panel"><input type="button" class="add-to-cart-button atcButton" data-sku="SB50-10-RED"></div></div>
    <div class="groupAddtocart"><input type="button" value="Add To Cart" class="button-1 add-to-cart-button"></div>`;
  const powerwerx = vendorById('powerwerx')!;
  const [main, table] = document.querySelectorAll('input');
  expect([main!.matches(powerwerx.picksButton!), table!.matches(powerwerx.picksButton!)]).toEqual([false, true]);
  vi.stubGlobal('fetch', async () => new Response('<a href="/cart"><span class="cart-label">Cart</span> <span class="cart-qty">(62)</span></a>'));
  expect(await powerwerx.fill.count()).toBe(62);
});

test('Powerwerx cart import keeps a custom cable configuration so it can be sent back', async () => {
  document.body.innerHTML = '';
  const cart = `<table><tr class="apt-row apt-has-attrs" data-productid="2966" data-cartitemid="2661525" data-cablerefid="298080"><td><a href="/dual-conductor-custom-cable" class="apt-row-name">Design Your Own Dual Conductor Custom DC Power Cable</a><span class="apt-row-sku">SKU: DualCustomCable</span></td><td><span class="product-unit-price">$40.67</span></td><td><input class="apt-qty-input" value="2"></td></tr>
    <tr class="apt-row-attrs"><td><div class="attributes"><span class="apt-attr-name">Left Connector:</span> <span class="apt-attr-value">1/2" Lug</span><br><span class="apt-attr-name">Cable Type:</span> <span class="apt-attr-value">4/0 gauge, 1 ft.</span></div></td></tr>
    <tr class="apt-row" data-productid="164" data-cartitemid="2"><td><a href="/tricrimp" class="apt-row-name">TRIcrimp</a><span class="apt-row-sku">SKU: TRIcrimp</span></td><td><input class="apt-qty-input" value="1"></td></tr></table>`;
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/customcable/load') return asked.push(String(init!.body)), new Response(JSON.stringify({ AttributeValueIds: [1394, 1393, 1208], CableFeet: 1, CableInches: 0, ReferenceId: '298080' }));
    return new Response(cart);
  });
  const lines = await vendorById('powerwerx')!.readCart!();
  expect(lines.map((l) => [l.sku, l.variant, l.variantId, l.qty])).toEqual([
    ['DualCustomCable', 'Left Connector: 1/2" Lug; Cable Type: 4/0 gauge, 1 ft.', '2966:1208,1393,1394:12', 2],
    ['TRIcrimp', '', '164', 1],
  ]);
  expect(asked).toEqual(['referenceId=298080&productId=2966']);
});

test('Grainger counts the units in its cart, not the lines', async () => {
  vi.stubGlobal('fetch', async () => new Response('<div class="checkout-products__product"><input name="qty" value="9"></div><div class="checkout-products__product"><input name="qty" value="2"></div>'));
  expect(await vendorById('grainger')!.fill.count()).toBe(11);
});

const fillOf = (id: string) => {
  const fill = vendorById(id)!.fill as any;
  return { ...fill, run: (items: any[], ...rest: unknown[]) => fill.run(items.map((i) => ({ id: i.sku, ...i })), ...rest) };
};

test('Pololu adds one line at a time and reports lines the cart refused', async () => {
  document.body.innerHTML = '<input name="session_id" value="S1">';
  const sent: string[] = [];
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    const body = init.body as FormData;
    sent.push(`${body.get('session_id')} ${body.get('product[id]')} ${body.get('product[quantity]')}`);
    return new Response(body.get('product[id]') === '1240' ? '<h1>Unable to add item to your cart.</h1>' : '<h1>Added this item to your cart:</h1>');
  });
  expect(await fillOf('pololu').add({ sku: '2130', qty: 2 })).toBe(2);
  expect(await fillOf('pololu').add({ sku: '1240', qty: 1 })).toBe(0);
  expect(sent).toEqual(['S1 2130 2', 'S1 1240 1']);
});

test('Grainger sends every line in one request and reports the lines with errors', async () => {
  let body = '';
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    body = String(init.body);
    return new Response(JSON.stringify({ addToCartData: { addToCartEntries: [{ hasError: true, cartItem: { resource: 'ZZZ99Q' } }, { hasError: false, cartItem: { resource: '5MYL1' } }] } }));
  });
  expect(await fillOf('grainger').run([{ sku: '5myl1', qty: 2 }, { sku: 'ZZZ99Q', qty: 1 }])).toEqual(['ZZZ99Q']);
  expect(decodeURIComponent(body)).toBe('cartEntries[0].sku=5myl1&cartEntries[0].quantity=2&cartEntries[1].sku=ZZZ99Q&cartEntries[1].quantity=1');
});

test('Powerwerx custom cables add the configured cable and send it through the cable configurator', async () => {
  const doc = html(`<h1>Design Your Own Dual Conductor Custom DC Power Cable</h1><div data-productid="2966"><div class="product-essential" id="prodEssential_2966"></div></div><input type="hidden" class="atcQty" value="5">
    <div class="item-wrap active-item" data-id="1393"></div><div class="item-wrap active-item" data-id="1207"></div><div class="item-wrap active-item" data-id="1232"></div>
    <input data-bind="value: $root.selectedConfiguration().cableFeet" value="2"><input data-bind="value: $root.selectedConfiguration().cableInches" value="6">
    <div class="review-add-to-cart"><span class="stepTotalCost">Total $41.57</span><div class="ccc-review-list"><ul><li>Left Connector: 1/2" Lug<span style="display: none;"></span><ul><li>Dust Cover</li><li>Red Handle</li></ul></li><li>Cable: 4/0 gauge, 2 ft. 6 in.</li><li>Right Connector: 5/16" Lug</li><li style="display: none;"></li></ul></div>
    <div class="stock"><span class="value">Components In Stock</span></div><input class="qty-input" value="3"></div>`);
  const p = await vendorById('powerwerx')!.read(doc, new URL('https://powerwerx.com/dual-conductor-custom-cable'));
  expect(p).toMatchObject({ name: 'Design Your Own Dual Conductor Custom DC Power Cable', variant: 'Left Connector: 1/2" Lug, Dust Cover, Red Handle; Cable: 4/0 gauge, 2 ft. 6 in.; Right Connector: 5/16" Lug', variantId: '2966:1207,1232,1393:30', price: 4157, stock: 'In Stock', qty: 3 });
  doc.querySelector('.active-item')!.remove();
  expect(await vendorById('powerwerx')!.read(doc, new URL('https://powerwerx.com/dual-conductor-custom-cable'))).toBeNull();
  const sent: [string, string][] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => (sent.push([url, String(init.body)]), new Response(JSON.stringify({ success: true, items: [{ productId: 889 }] }))));
  expect(await fillOf('powerwerx').run([{ sku: 'DualCustomCable', variantId: p!.variantId, qty: 2 }, { sku: '1327', variantId: '889', qty: 4 }])).toEqual([]);
  expect(sent).toEqual([
    ['/customcable/add', JSON.stringify({ attributeValueIds: [1207, 1232, 1393], length: 30, productId: 2966, qty: 2 })],
    ['/CustomShoppingCart/AddToCart', JSON.stringify({ items: [{ ProductId: 889, Quantity: 4 }], shoppingCartTypeId: 1 })],
  ]);
});

test('DigiKey sends all lines at once, asks for the quantity as typed, and names what it did not take', async () => {
  document.body.innerHTML = '<input name="__RequestVerificationToken" value="T">';
  let body = new URLSearchParams();
  const line = (RequestSeq: number, ReturnValue: number, price: number, ErrorMessage = '') => ({ RequestSeq, ReturnValue, ErrorMessage, GTMDetailTag: JSON.stringify({ price }) });
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    body = init.body as URLSearchParams;
    return new Response(JSON.stringify({ partResults: [line(0, 1, 0.1), line(1, 3, 0, 'Not a multiple.'), line(2, 1, 0), line(3, 1, 0.74)] }));
  });
  expect(await fillOf('digikey').run([{ sku: 'A-ND', qty: 7 }, { sku: 'REEL-ND', qty: 3 }, { sku: 'DEAD-ND', qty: 1 }, { sku: 'RENAMED-ND', qty: 1 }])).toEqual([{ id: 'REEL-ND', why: 'Not a multiple.' }, { id: 'DEAD-ND', why: 'no longer sold' }]);
  expect([body.get('details[1][partNumber]'), body.get('details[1][quantity]')]).toEqual(['REEL-ND', '3']);
  expect([...body.keys()].at(-1)).toBe('overrideUpsell');
});

test('DigiKey reads a discontinued part from the page alone, and a split quantity as two parts', async () => {
  const dk = vendorById('digikey')!;
  const group = (name: string, from: string, price: string) => `<span data-testid="pricing-group"><div>${name}</div><table><tbody><tr><td>${from}</td><td>${price}</td></tr></tbody></table></span>`;
  const part = (s: string) => `<div track-data="ref_page_event=Copy Report Part Number">${s}</div>`;
  const last = html(`<meta property="og:image" content="//mm.digikey.com/a.jpg"><h1>0008500113-10-W2</h1>${part('0008500113-10-W2-ND')}<a track-data="ref_page_event=Copy Manufacturer">Molex</a><b track-data="ref_page_event=Copy Short Description">10" PRE-CRIMP</b><div data-testid="price-procurement">In-Stock: 200</div>${group('Bulk', '10', '$0.634')}<input id="quantity-input" value="">`);
  expect(await dk.read(last, new URL('https://www.digikey.com/en/products/detail/molex/x/5987643'))).toMatchObject({ sku: '0008500113-10-W2-ND', name: 'Molex 0008500113-10-W2 10" PRE-CRIMP', price: 63.4, stock: 'In Stock', image: 'https://mm.digikey.com/a.jpg' });
  expect(dk.qty!(last)).toBe(10);
  const split = html(`<h1>R1</h1>${part('R1TR-ND - Tape & Reel (TR)')}${part('R1CT-ND - Cut Tape (CT)')}${group('Cut Tape (CT)', '1', '$0.10')}${group('Tape & Reel (TR)', '5,000', '$0.00824')}
    <table data-testid="price-selection-table"><tbody><tr><td>Tape & Reel</td><td>5,000</td><td>$0.00824</td></tr><tr><td>Cut Tape</td><td>500</td><td>$0.01288</td></tr></tbody></table>`);
  expect(await dk.read(split, new URL('https://www.digikey.com/en/products/detail/y/r1/1'))).toMatchObject({ sku: 'R1TR-ND', stock: 'Backordered' });
  expect(dk.qty!(split)).toBe(5000);
  expect(dk.extras!(split).map((p) => [p.sku, p.qty(), p.price])).toEqual([['R1CT-ND', 500, 1.288]]);
});

test('add-ons ticked or chosen on a store page are found, unless the page has hidden them', () => {
  const doc = html(`<div class="field choice"><input type="checkbox" class="product-custom-option" id="a" product-sku="am-0995" price="108.00" checked><div class="label"><span class="product-title-checkbox-wrapper">Battery Beak</span></div></div>
    <div class="label"><select class="product-custom-option" id="b"><option value="">Pick<option selected product-sku="am-0009" price="18.00">Stiff PVC +$18.00</select></div>
    <div class="ihidden"><select class="product-custom-option" id="c"><option selected product-sku="KIT-0021" price="9">Kit</select></div>`);
  expect(vendorById('andymark')!.extras!(doc).map((p) => [p.sku, p.name, p.price, p.qty()])).toEqual([['am-0995', 'Battery Beak', 10800, 1], ['am-0009', 'Stiff PVC', 1800, 1]]);
  expect(vendorById('wcp')!.picks!(doc).map((p) => p.sku)).toEqual(['am-0995', 'am-0009']);
});

test('Shopify cart import leaves out free gifts and takes a quantity typed in any store\'s box', async () => {
  const line = (id: number, final_price: number) => ({ variant_id: id, key: `${id}:k`, sku: `S${id}`, product_title: `P${id}`, quantity: 2, price: 500, final_price, url: '/products/p', image: null });
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ items: [line(1, 500), line(2, 0), line(3, 500)] })));
  document.body.innerHTML = '<input id="updates_1:k\n" value="2"><input name="updates[3:k]" value="2">';
  for (const [n, e] of [...document.querySelectorAll('input')].entries()) e.value = String(n + 5);
  expect((await vendorById('wcp')!.readCart()).map((p) => [p.sku, p.qty])).toEqual([['S1', 5], ['S3', 6]]);
});

test('Shopify finds a part number behind the store\'s first result', async () => {
  vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url.includes('/search/') ? { resources: { results: { products: [{ url: '/products/one?x=1' }, { url: '/products/two' }] } } } : { variants: [{ id: url.includes('two') ? 22 : 11, sku: url.includes('two') ? 'am-3528' : 'am-1' }] })));
  expect(await vendorById('andymark')!.find!('AM-3528')).toBe('https://andymark.com/products/two?variant=22');
});

test('REV send halves a refused batch and gives the reason for the bad part', async () => {
  let calls = 0;
  vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => {
    if (!init) return new Response('[{"id":"c"}]');
    calls++;
    const bad = JSON.parse(String(init.body)).lineItems.some((l: { quantity: number }) => l.quantity === 500);
    return new Response(JSON.stringify(bad ? { title: 'Not enough stock' } : {}), { status: bad ? 422 : 200 });
  });
  const items = Array.from({ length: 16 }, (_, n) => ({ sku: `P${n}`, variantId: `${n}:`, url: 'https://www.revrobotics.com/x/', qty: n === 5 ? 500 : 1 }));
  expect(await fillOf('rev').run(items)).toEqual([{ id: 'P5', why: 'Not enough stock' }]);
  expect(calls).toBeLessThan(12);
});

test('REV lists the options of a family link, and names the row while none is chosen', async () => {
  const option = (id: number, label: string) => `<label data-product-attribute-value="${id}"><input type="radio" name="attribute[453]" value="${id}" required>${label}</label>`;
  const body = `<h1 class="productView-title">15mm Pillow Blocks</h1><form data-cart-item-add><input name="product_id" value="9"><div data-product-attribute="set-radio">${option(1, '(REV-41-1317-PK8) - 15mm Bearing Pillow Block - 8 Pack')}${option(2, 'Other (REV-41-1316)')}</div></form><script>{"in_stock_attributes":[1]}</script>`;
  vi.stubGlobal('fetch', async () => new Response(body));
  const rev = vendorById('rev')!;
  expect(await rev.options!('https://www.revrobotics.com/15mm-Pillow-Blocks/')).toMatchObject([{ sku: 'REV-41-1317-PK8', variant: '15mm Bearing Pillow Block - 8 Pack', variantId: '9:1', stock: 'In Stock' }, { sku: 'REV-41-1316', stock: 'Out Of Stock' }]);
  expect(await readUrl('https://www.revrobotics.com/15mm-Pillow-Blocks/', false, 'blocks')).toMatchObject({ sku: '', name: '15mm Pillow Blocks', price: null });
  expect(await readUrl('https://www.revrobotics.com/15mm-Pillow-Blocks/')).toBeNull();
});

test('Powerwerx reads a part whose page data only describes its group', async () => {
  const p = await vendorById('powerwerx')!.read(html('<h1>Connectors (Sets: 10)</h1><div class="product-essential"><div class="stock"><span class="value">In Stock</span></div><input class="add-to-cart-button" data-productid="765" data-sku="PP30-10" data-price="$12.99"></div>'), new URL('https://powerwerx.com/30-amp'));
  expect(p).toMatchObject({ sku: 'PP30-10', name: 'Connectors (Sets: 10)', price: 1299, stock: 'In Stock', variantId: '765' });
});

test('Pololu says how many went in when it cut the number', async () => {
  document.body.innerHTML = '<input name="session_id" value="S1">';
  vi.stubGlobal('fetch', async () => new Response('Added this item to your cart. Item #2291 exceeded our stock and has been reduced to the currently available quantity in your cart. You currently have 1 in your cart.'));
  expect(await (vendorById('pololu')!.fill as any).add({ sku: '2291', qty: 5 })).toBe(1);
});

test('Mouser reads the cart once, then posts each line with the token from the last response', async () => {
  const cart = (token: string, rows: string) =>
    `<form action="/en/Cart/Cart/AddCartItem"><input name="__RequestVerificationToken" value="${token}"><input name="PartNumber"><input name="Qty"></form><table>${rows}</table>`;
  const sent: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!init?.method) return new Response(cart('t0', ''));
    const body = init.body as FormData;
    sent.push(`${url} ${body.get('__RequestVerificationToken')} ${body.get('PartNumber')} ${body.get('Qty')}`);
    return new Response(cart(`t${sent.length}`, sent.length === 1 ? '<tr data-partnumber="603-RC0603FR-0710KL"></tr>' : '<tr data-partnumber="603-RC0603FR-0710KL"></tr><tr data-partnumber="700-PART&amp;amp;R"></tr><tr class="row-error" data-partnumber="999-BAD"></tr><tr><td>Minimum Order of 50.</td></tr>'));
  });
  expect(await fillOf('mouser').run([{ sku: '603-RC0603FR-0710KL', qty: 10 }, { sku: '700-PART&R', qty: 3 }, { sku: '999-BAD', qty: 1 }])).toEqual([{ id: '999-BAD', why: 'Minimum Order of 50.' }]);
  expect(sent).toEqual(['/en/Cart/Cart/AddCartItem t0 603-RC0603FR-0710KL 10', '/en/Cart/Cart/AddCartItem t1 700-PART&R 3', '/en/Cart/Cart/AddCartItem t2 999-BAD 1']);
});

test('Mouser keeps MouseReel as its own line with the reel fee, and sends it with that packaging', async () => {
  const mouser = vendorById('mouser')!;
  const product = `<h1>RC0603FR-0710KL</h1><span id="spnMouserPartNumFormattedForProdInfo">603-RC0603FR-0710KL</span><meta property="og:image" content="https://www.mouser.com/images/x.jpg">
    <form action="/Product/Product/AddToCartNoJs"><input name="__RequestVerificationToken" value="P"><input name="BuyQty"><input type="radio" id="BuyPackOptionCutTape" name="BuyPackOptionChoice" value="CutTape"><input type="radio" id="BuyPackMouseReel" name="BuyPackOptionChoice" value="MouseReel" checked><label for="BuyPackMouseReel">MouseReel™ (+$7.00)</label></form>`;
  const reel = await mouser.read(html(product), new URL('https://www.mouser.com/en/ProductDetail/YAGEO/RC0603FR-0710KL?qs=x'));
  expect(reel).toMatchObject({ sku: '603-RC0603FR-0710KL', variant: 'MouseReel', variantId: 'MouseReel', fee: 700 });
  expect(await mouser.read(html(product.replace(' checked>', '>')), new URL('https://www.mouser.com/en/ProductDetail/YAGEO/RC0603FR-0710KL?qs=x'))).toMatchObject({ variantId: '' });
  vi.stubGlobal('fetch', async () => new Response(`<table><tr data-partnumber="603-RC0603FR-0710KL"><td><input name="CartItems[0].Quantity" value="100"><select name="CartItems[0].SelecteMouseReelID"><option value="Cut_Tape">Cut Tape</option><option value="MouseReel" selected>MouseReel</option></select></td><td data-name="UnitPrice"><div class="col-sm-12">$0.082</div></td></tr></table>`));
  const [line] = await mouser.readCart!();
  expect(line).toMatchObject({ variantId: 'MouseReel', fee: 700, qty: 100 });
  expect(line!.price).toBeCloseTo(1.2);
  const page = (pack: string) => `<form id="cart-form" action="/en/Cart/Cart/AddCartItem"><input name="__RequestVerificationToken" value="T"><input name="PartNumber"><input name="Qty"></form><table><tr data-partnumber="603-RC0603FR-0710KL" data-itemid="77"><td><input name="CartItems[0].Quantity" value="100"><select name="CartItems[0].SelecteMouseReelID"><option value="Cut_Tape">Cut Tape</option><option value="MouseReel"${pack === 'MouseReel' ? ' selected' : ''}>MouseReel</option></select></td></tr></table>`;
  const sent: string[] = [];
  let pack = 'Cut_Tape';
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method) sent.push(url);
    if (url.includes('UpdateCartItem')) pack = 'MouseReel';
    return new Response(page(pack));
  });
  expect(await fillOf('mouser').run([{ sku: '603-RC0603FR-0710KL', variantId: 'MouseReel', qty: 100 }])).toEqual([]);
  expect(sent).toEqual(['/en/Cart/Cart/AddCartItem', '/Cart/Cart/UpdateCartItem?cartItemId=77&quantity=100&isPartialReelChecked=false&updateMouseReelOption=true&custPartNum=']);
});

const mouserPages = JSON.parse(readFileSync('tests/fixtures/mouser.json', 'utf8'));

test('Mouser names parts with their description, keeps orderable non-stocked parts as backordered and drops the no-image placeholder', async () => {
  const mouser = vendorById('mouser')!;
  const read = (key: string, drop = '') => mouser.read(html(mouserPages[key].replace(drop, '')), new URL('https://www.mouser.com/en/ProductDetail/x/y'));
  expect(await read('nonstocked')).toMatchObject({ sku: '1089-221-412995-016', price: 151, stock: 'Backordered', name: expect.stringMatching(/^WAGO 221-412\/995-016 Terminal Block Tools & Accessories Splicing connector/) });
  expect(await read('nonstocked', '<button id="btnBuy">Buy</button>')).toMatchObject({ stock: 'Out Of Stock' });
  expect(await read('noimage')).toMatchObject({ sku: '576-02400108P', name: 'Littelfuse 02400108P Automotive Fuses 5100 Ohm 0.25W MINI', image: undefined, stock: 'In Stock' });
});

test('Mouser imports the live cart lines with their Mouser numbers, quantities and unit prices, skipping refused lines', async () => {
  vi.stubGlobal('fetch', async () => new Response(mouserPages.cart));
  const lines = await vendorById('mouser')!.readCart!();
  expect(lines.map((l) => [l.sku, l.qty, l.price])).toEqual([['1089-221412K007-0000', 36, 603], ['603-RC0603FR-0710KL', 10, 1.7]]);
  expect(lines[0]).toMatchObject({ name: 'WAGO 221-412/K007-0000 Terminal Block Tools & Accessories LEVER-NUTS splicing connector; 2-conductor with operating levers; 24-12 AWG; transparent housing; Bag of 10 pieces', image: expect.stringMatching(/\/images\/wago\/lrg\/221-412_SPL\.JPG$/), url: expect.stringMatching(/\/en\/ProductDetail\/WAGO\/221-412-K007-0000\?qs=/) });
});

test('Mouser drops cart images the live page failed to load', async () => {
  vi.stubGlobal('fetch', async () => new Response(mouserPages.cart));
  document.body.innerHTML = '<img src="/images/yageo/sm/RC_series_SPL_G.jpg">';
  vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
  const lines = await vendorById('mouser')!.readCart!();
  expect(lines.map((l) => l.image)).toEqual([expect.stringMatching(/221-412_SPL\.JPG$/), undefined]);
});

test('Mouser adds the ticked search rows with their quantities', () => {
  document.body.innerHTML = mouserPages.search;
  const boxes = document.querySelectorAll<HTMLInputElement>('input[id$="_chkSelect"]');
  boxes[1]!.checked = true;
  boxes[0]!.checked = true;
  document.querySelectorAll<HTMLInputElement>('input.buy-input')[1]!.value = '5';
  document.querySelectorAll<HTMLInputElement>('input.buy-input')[0]!.value = '30';
  const picks = vendorById('mouser')!.bought!(document);
  expect(picks.map((p) => [p.sku, p.qty()])).toEqual([[document.querySelectorAll<HTMLElement>('tr[data-partnumber]')[0]!.dataset.partnumber, 30], ['1089-221412K007-0000', 5]]);
});

test('Mouser counts only accepted cart lines and removes the lines it could not add', async () => {
  const sent: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    sent.push(`${url} ${init?.body instanceof URLSearchParams ? init.body.get('__RequestVerificationToken') : ''}`);
    return new Response(mouserPages.cart.replace('<form id="cart-form">', '<form id="cart-form" action="/en/Cart/Cart/AddCartItem"><input name="PartNumber"><input name="Qty">'));
  });
  const fill = fillOf('mouser');
  expect(await fill.count()).toBe(46);
  sent.length = 0;
  expect(await fill.run([{ sku: '999-NOTAREALPART-Q', qty: 1 }])).toEqual([expect.objectContaining({ id: '999-NOTAREALPART-Q' })]);
  expect(sent.at(-1)).toMatch(/^\/Cart\/Cart\/DeleteCartItem\?cartItemId=\d+ T$/);
});

test('SWYFT writes its own cart lines, merges repeats, refuses what is not sold, and reports what its cart page trimmed', async () => {
  const gid = (n: number) => `gid://shopify/ProductVariant/${n}`;
  const saved = () => JSON.parse(localStorage.getItem('swyft.cart.v2')!);
  localStorage.setItem('swyft.cart.v2', JSON.stringify([{ sku: 'SR-HUB-01', quantity: 1, shopifyVariantId: gid(7) }]));
  localStorage.setItem('swyft.shopify_cart_id', 'gid://shopify/Cart/x');
  const payload = JSON.stringify({ product: { id: 'axles', slug: 'swyft-axles', category: 'structure', shippingEstimate: 'Ships next weekday', variants: [7, 8, 10, 11].map((n) => ({ shopifyVariantId: gid(n), availableForSale: n !== 10 })) } });
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => (asked.push(url), new Response(`<script>self.__next_f.push([1,${JSON.stringify(payload)}])</script>`)));
  vi.spyOn(document.body, 'append').mockImplementation(() => {
    localStorage.setItem('swyft.cart.v2', JSON.stringify(saved().map((l: any) => (l.shopifyVariantId === gid(11) ? { ...l, quantity: 2 } : l))));
    localStorage.setItem('swyft.shopify_cart_id', 'gid://shopify/Cart/y');
  });
  const fill = fillOf('swyft');
  const item = { id: 'a', sku: 'SR-AX-01', name: 'Axles', variant: '1/2" Hex', variantId: '8', price: 999, image: 'i.png', url: 'https://www.swyftrobotics.com/structure/swyft-axles?variant=8', qty: 2 };
  expect(await fill.run([item, { ...item, id: 'b', variantId: '7', qty: 3 }, { ...item, id: 'c', variantId: '9' }, { ...item, id: 'd', variantId: '' }, { ...item, id: 'e', variantId: '10' }, { ...item, id: 'f', variantId: '11', qty: 5 }])).toEqual([{ id: 'c', got: 0 }, { id: 'd', got: 0 }, { id: 'e', got: 0 }, { id: 'f', got: 2 }]);
  expect(asked[0]).toBe('/structure/swyft-axles');
  expect(saved().slice(0, 2)).toEqual([
    { sku: 'SR-HUB-01', quantity: 4, shopifyVariantId: gid(7) },
    { productId: 'axles', slug: 'swyft-axles', name: 'Axles', sku: 'SR-AX-01', category: 'structure', selectedVariant: { label: '1/2" Hex', sku: 'SR-AX-01' }, quantity: 2, unitPrice: 999, image: 'i.png', shippingEstimate: 'Ships next weekday', shopifyVariantId: gid(8) },
  ]);
  expect((await vendorById('swyft')!.readCart!())[1]).toMatchObject({ sku: 'SR-AX-01', variant: '1/2" Hex', variantId: '8', price: 999, qty: 2 });
  expect(await fill.count()).toBe(8);
  expect(await fill.clear()).toBe(true);
  expect(await fill.count()).toBe(0);
});

test('McMaster checks every part, adds new lines, adds to lines it already has, reports parts that still need options or are no longer sold, counts and empties the order', async () => {
  vi.spyOn(document, 'scripts', 'get').mockReturnValue([{ src: 'https://www.mcmaster.com/mv123/x.js' }] as never);
  const sent: string[] = [];
  let seq = 0;
  vi.stubGlobal('fetch', async (url: string) => {
    sent.push(decodeURIComponent(url));
    if (url.includes('OrderNotifWebPart')) return new Response(JSON.stringify({ metaData: [{ mProdNum: '9452K11', mQuantity: '3', mCO_LN_SEQ: '7' }, { mProdNum: '6655K14', mQuantity: '2', mCO_LN_SEQ: '8' }] }));
    if (url.includes('GetOrderIdAndTimestamp')) return new Response(JSON.stringify({ Id: 'O1', TimestampTicks: 'T0' }));
    if (url.includes('UpdateLine') || url.includes('DeleteLine')) return new Response(JSON.stringify({ LastUpdateTimestamp: `T${++seq}` }));
    const sku = new URL(url, 'https://x').searchParams.get('partNumber')?.toUpperCase() ?? '';
    if (url.includes('ProductOrderInfo')) return new Response(JSON.stringify({ '4012N11': url.includes('10000001610323') ? mc.rangeChosen : mc.range, '5648K74': mc.tubing, '5648K386': { ...mc.tubing, unitOfMeasure: 'Ft.' }, ...mc.info }[sku] ?? {}));
    return new Response(JSON.stringify({ quantityOrdered: '3' }));
  });
  const fill = fillOf('mcmaster');
  const rod = { url: 'https://www.mcmaster.com/4012N11/', sku: '4012N11', qty: 2 };
  const tubing = { url: 'https://www.mcmaster.com/5648K74-5648K386/', sku: '5648K386', qty: 3 };
  expect(await fill.run([{ sku: '91251A540', qty: 3 }, { sku: '99999Z999', qty: 1 }, rod, { sku: '60355K503', qty: 1 }, { sku: '9452k11', qty: 10 }, { ...rod, id: 'cut', variantId: '10000001610323' }, tubing, { ...tubing, id: 'loose', url: '' }].map((i) => ({ url: '', ...i })))).toMatchObject([
    { id: '99999Z999' },
    { id: '4012N11', why: 'Please specify length.' },
    { id: '60355K503' },
    { id: 'loose', why: 'Add it from its own page.' },
  ]);
  expect(sent.filter((s) => /AddNewOrderLine|UpdateLine/.test(s))).toEqual([
    '/mv123/WebParts/OrderServer/AddNewOrderLine.aspx?quantity=3&clientNavigationEvents=[{"type":"ORDERINGMASTERPARTNUMBER","selectionType":"SELECTION","values":{"entities":"91251A540","preselectedComponentPartNumber":""}}]',
    '/mv123/WebParts/OrderServer/UpdateLine.aspx?ordId=O1&ordLnSeqTxt=7&partNbrTxt=9452K11&qtyTxt=13&updateSeq=T0',
    '/mv123/WebParts/OrderServer/AddNewOrderLine.aspx?quantity=2&clientNavigationEvents=[{"type":"ORDERINGMASTERPARTNUMBER","selectionType":"SELECTION","values":{"entities":"4012N11","preselectedComponentPartNumber":""}},{"type":"CHOICEPARAMETER","selectionType":"SELECTION","values":{"entities":["10000001610323"]}}]',
    '/mv123/WebParts/OrderServer/AddNewOrderLine.aspx?quantity=3&clientNavigationEvents=[{"type":"ORDERINGMASTERPARTNUMBER","selectionType":"SELECTION","values":{"entities":"5648K74","preselectedComponentPartNumber":"5648K386"}}]',
  ]);
  expect(await fill.count()).toBe(5);
  sent.length = 0;
  seq = 0;
  expect(await fill.clear()).toBe(true);
  expect(sent.filter((s) => s.includes('DeleteLine'))).toEqual([
    '/mv123/WebParts/OrderServer/DeleteLine.aspx?ordId=O1&updateSeq=T0&ordLnSeqTxt=7',
    '/mv123/WebParts/OrderServer/DeleteLine.aspx?ordId=O1&updateSeq=T1&ordLnSeqTxt=8',
  ]);
});

test('Amazon adds the offer from the product page and checks the cart grew by the quantity', async () => {
  const product = (asin: string) =>
    asin === 'B000000000'
      ? '<span id="nav-cart-count">1</span>'
      : '<span id="nav-cart-count">1</span><form id="addToCart"><input name="anti-csrftoken-a2z" value="C"><input name="clientName" value="Detail"><input name="items[0.base][offerListingId]" value="O"></form>';
  let body = new URLSearchParams();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (!init) return new Response(product(url.split('/').pop()!));
    body = init.body as URLSearchParams;
    return new Response(`<span id="nav-cart-count">${1 + Number(body.get('items[0.base][quantity]'))}</span>`);
  });
  expect(await fillOf('amazon').add({ sku: 'B07D7TV5J3', qty: 2 })).toBe(2);
  expect(Object.fromEntries(body)).toEqual({ 'anti-csrftoken-a2z': 'C', clientName: 'Detail', 'items[0.base][asin]': 'B07D7TV5J3', 'items[0.base][offerListingId]': 'O', 'items[0.base][quantity]': '2' });
  expect(await fillOf('amazon').add({ sku: 'B000000000', qty: 1 })).toBe(0);
  vi.useFakeTimers();
  let busy = 2;
  vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => {
    if (!init) return new Response(product('B07D7TV5J3'));
    if (busy-- > 0) return new Response('Sorry! Something went wrong', { status: 503 });
    return new Response('<span id="nav-cart-count">3</span>');
  });
  const added = fillOf('amazon').add({ sku: 'B07D7TV5J3', qty: 2 });
  await vi.advanceTimersByTimeAsync(3000);
  expect(await added).toBe(2);
  busy = 3;
  const refused = fillOf('amazon').add({ sku: 'B07D7TV5J3', qty: 2 });
  await vi.advanceTimersByTimeAsync(3000);
  expect(await refused).toBe(0);
  vi.useRealTimers();
});

test('REV cart import keeps a kit and its add-ons as one line at the price the cart charges, with live stock', async () => {
  vi.stubGlobal('fetch', async (url: string) =>
    url.startsWith('/api/')
      ? new Response(readFileSync('tests/fixtures/rev-cart.json', 'utf8'))
      : new Response(JSON.stringify({ data: { instock: true } })),
  );
  const lines = await vendorById('rev')!.readCart!();
  expect(lines.map((l) => [l.sku, l.variant, l.variantId, l.price, l.stock, l.url, l.qty])).toEqual([
    ['REV-21-3014', '40T - MAXSpline - 20DP Gear', '855:1787', 1750, 'In Stock', 'https://www.revrobotics.com/20DP-Gears-Maxspline/?attribute%5B447%5D=1787', 2],
    ['REV-11-2158', '', '360:', 10000, 'In Stock', 'https://www.revrobotics.com/rev-11-2158/', 1],
    ['REV-21-3005', '3in MAXSwerve Wheel V2.0 - Plastic, Gear Ratio Upgrade Kit', '767:1687,1700', 33900, 'In Stock', 'https://www.revrobotics.com/rev-21-3005/?attribute%5B421%5D=1687&attribute%5B424%5D=1700', 1],
  ]);
});

test('REV Frequently Bought Together adds the ticked parts, and the page product only when it is ticked', () => {
  document.body.innerHTML = readFileSync('tests/fixtures/rev-fbt.html', 'utf8');
  const rev = vendorById('rev')!;
  const tick = (sel: string, on: boolean) => (document.querySelector<HTMLInputElement>(sel)!.checked = on);
  tick('#productView-alsoBought-item-checkbox-756', true);
  expect(rev.bought!(document).map((p) => p.id)).toEqual([location.href, `${location.origin}/rev-21-2995/`]);
  tick('#productView-alsoBought-item-checkbox-767', false);
  expect(rev.bought!(document).map((p) => p.id)).toEqual([`${location.origin}/rev-21-2995/`]);
});

test('REV Frequently Bought Together loads an item with the option chosen in its own form', async () => {
  document.body.innerHTML = readFileSync('tests/fixtures/rev-fbt.html', 'utf8');
  document.querySelector<HTMLInputElement>('#productView-alsoBought-item-checkbox-756')!.checked = false;
  document.querySelector<HTMLInputElement>('#productView-alsoBought-item-checkbox-767')!.checked = false;
  document.querySelector<HTMLInputElement>('#productView-alsoBought-item-checkbox-776')!.checked = true;
  document.querySelector('#productView-alsoBought-item-form-776')!.innerHTML = '<input type="radio" name="attribute[447]" value="1786"><input type="radio" name="attribute[447]" value="1787" checked>';
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => (asked.push(url), new Response(readFileSync('tests/fixtures/rev.html', 'utf8'))));
  const [pick] = vendorById('rev')!.bought!(document);
  await pick!.load().catch(() => null);
  expect(decodeURIComponent(asked[0]!)).toMatch(/\?attribute\[447\]=1787$/);
});

test('REV Frequently Bought Together keeps an add-on picked in an item form, at that item quantity', async () => {
  document.body.innerHTML = readFileSync('tests/fixtures/rev-fbt.html', 'utf8');
  document.querySelector<HTMLInputElement>('#productView-alsoBought-item-checkbox-756')!.checked = false;
  document.querySelector<HTMLInputElement>('#productView-alsoBought-item-checkbox-767')!.checked = false;
  document.querySelector<HTMLInputElement>('#productView-alsoBought-item-checkbox-776')!.checked = true;
  document.querySelector('#productView-alsoBought-item-form-776')!.innerHTML = '<div data-product-attribute="product-list"><input type="radio" name="attribute[435]" value="0"><input type="radio" name="attribute[435]" value="1742" data-product-id="540" checked></div><input name="qty[]" value="3">';
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => (asked.push(url), new Response('')));
  const [pick] = vendorById('rev')!.bought!(document);
  expect([pick!.id, pick!.qty()]).toEqual([`${location.origin}/MAXSwerve-Spare-Parts/`, 3]);
  await pick!.load();
  expect(decodeURIComponent(asked[0]!)).toMatch(/\?attribute\[435\]=1742$/);
});

test('REV keeps a kit and the add-ons chosen on its page as one part, and sends it with those choices', async () => {
  const radio = (id: number, value: number, label: string, on = '') => `<input type="radio" id="o${value}" name="attribute[${id}]" value="${value}" ${on}><label for="o${value}">${label}</label>`;
  const kit = `<h1>Gearbox</h1><span data-product-sku>REV-21-2190</span><form data-cart-item-add><input name="product_id" value="736">
    <div data-product-attribute="set-radio">${radio(304, 1178, 'Base Kit', 'checked')}</div>
    <div data-product-attribute="product-list">${radio(305, 0, 'None')}${radio(305, 1186, '4in Ratio + $28.50', 'checked')}${radio(305, 1185, '5in Ratio (REV-25-2515) + $26.50')}</div></form>`;
  let sent: any;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/')) return init?.method ? ((sent = JSON.parse(init.body as string)), new Response('{}')) : new Response('[]');
    return new Response(init?.method ? JSON.stringify({ data: { price: { without_tax: { value: (init.body as FormData).get('attribute[305]') === '1185' ? 86 : 59.5 } }, instock: true } }) : kit);
  });
  const at = 'https://www.revrobotics.com/rev-21-2190/?attribute%5B304%5D=1178';
  const full = (await readUrl(`${at}&attribute%5B305%5D=1185`))!;
  expect(full).toMatchObject({ sku: 'REV-21-2190', variant: 'Base Kit, 5in Ratio', variantId: '736:1178,1185', price: 8600 });
  expect(await readUrl(at)).toMatchObject({ variant: 'Base Kit', variantId: '736:1178', price: 5950 });
  expect(await fillOf('rev').run([{ ...full, qty: 2 }])).toEqual([]);
  expect(sent.lineItems).toEqual([{ productId: 736, quantity: 2, optionSelections: [{ optionId: 304, optionValue: '1178' }, { optionId: 305, optionValue: '1185' }] }]);
});

test('REV reads the chosen variant image and the canonical URL', async () => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ data: { sku: 'REV-21-1650', image: { data: 'https://cdn11.bigcommerce.com/s-t3eo8vwp22/images/stencil/{:size}/attribute_rule_images/2301_source.png' } } })));
  const p = await vendorById('rev')!.read(page('rev.html'), new URL('https://www.revrobotics.com/products.php?productId=752'));
  expect(p).toMatchObject({ url: 'https://www.revrobotics.com/rev-21-1650/', image: 'https://cdn11.bigcommerce.com/s-t3eo8vwp22/images/stencil/608x608/attribute_rule_images/2301_source.png' });
});

test('REV counts and empties its storefront cart', async () => {
  const sent: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    sent.push(`${init?.method ?? 'GET'} ${url}`);
    return new Response(init?.method ? null : JSON.stringify([{ id: 'c1', lineItems: { physicalItems: [{ quantity: 2 }, { quantity: 3 }, { quantity: 3, parentId: 'x' }], digitalItems: [{ quantity: 1 }] } }]), { status: init?.method ? 204 : 200 });
  });
  expect(await fillOf('rev').count()).toBe(6);
  expect(await fillOf('rev').clear()).toBe(true);
  expect(sent.at(-1)).toBe('DELETE /api/storefront/carts/c1');
});

test('Pololu reads its cart page with clean names, cart prices, full-size pictures and backorders', async () => {
  vi.stubGlobal('fetch', async () => new Response(readFileSync('tests/fixtures/pololu-cart.html', 'utf8')));
  const pololu = vendorById('pololu')!;
  expect(await pololu.readCart!()).toMatchObject([
    { sku: '2836', name: '5V Step-Up/Step-Down Voltage Regulator S9V11F5', price: 639, qty: 6, stock: 'In Stock', url: 'http://localhost:3000/product/2836', image: 'https://a.pololu-files.com/picture/0J7671.600x480.jpg?97f278ca7c7f846fb9403d25a6f25c34' },
    { sku: '2130', name: 'DRV8833 Dual Motor Driver Carrier', price: 1095, qty: 1, stock: 'Backordered' },
    { sku: '5713', price: 495, qty: 3 },
  ]);
  expect(await fillOf('pololu').count()).toBe(10);
});

test('a background /cart tab imports the live cart, not its old page', async () => {
  vi.stubGlobal('fetch', async () => new Response(readFileSync('tests/fixtures/pololu-cart.html', 'utf8')));
  history.replaceState(null, '', '/cart');
  document.body.innerHTML = '';
  expect(await vendorById('pololu')!.readCart!()).toEqual([]);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  expect(await vendorById('pololu')!.readCart!()).toHaveLength(3);
  history.replaceState(null, '', '/');
});

test('Pololu marks parts it sells on backorder', async () => {
  const doc = html(`<script type="application/ld+json">{"@type":"Product","sku":"2130","name":"DRV8833","offers":{"price":"10.95","availability":"OutOfStock"}}</script>
    <form action="/cart/add" data-product-ui="short_order_form"><button alt="Backorder" name="submit" value="backorder">Backorder</button></form>`);
  expect(await vendorById('pololu')!.read(doc, new URL('https://www.pololu.com/product/2130'))).toMatchObject({ sku: '2130', price: 1095, stock: 'Backordered' });
});

test('Pololu BIG order form picks only the rows with a quantity', async () => {
  vi.stubGlobal('fetch', async () => new Response(breaks.pololu));
  document.body.innerHTML = `<form action="/cart/update_from_list" id="bigorderform"><table><tbody>
    <tr class="odd"><td class="image"><a href="/product/61"><img src="https://a.pololu-files.com/picture/0J4708.40.jpg"></a></td><td class="name"><a target="_new" href="/product/61">#61 Tamiya 70097 Twin-Motor Gearbox Kit</a></td><td class="number"><span>14.30</span></td><td class="number">104</td><td class="boolean">Y</td><td class="order_quantity"><input size="2" class=" text" type="text" name="product_61[quantity]" value="2"></td></tr>
    <tr class="even"><td class="image"><a href="/product/2836"><img src="https://a.pololu-files.com/picture/0J7671.40.jpg"></a></td><td class="name"><a target="_new" href="https://www.pololu.com/product/2836">#2836 5V Step-Up/Step-Down Voltage Regulator S9V11F5</a></td><td class="number"><span>6.95</span></td><td class="number">500</td><td class="boolean">Y</td><td class="order_quantity"><input size="2" class=" text" type="text" name="product_2836[quantity]" value="5"></td></tr>
    <tr class="odd"><td class="image"><a href="/product/62"><img src="https://a.pololu-files.com/picture/0J224.40.jpg"></a></td><td class="name"><a target="_new" href="/product/62">#62 Tamiya 70111 Sports Tire Set (2 tires)</a></td><td class="number"><span>9.63</span></td><td class="number">49</td><td class="boolean">Y</td><td class="order_quantity"><input size="2" class=" text" type="text" name="product_62[quantity]"></td></tr>
  </tbody></table></form>`;
  const picks = vendorById('pololu')!.picks!(document);
  expect(picks).toMatchObject([{ sku: '61', name: 'Tamiya 70097 Twin-Motor Gearbox Kit', price: 1430 }, { sku: '2836', price: 695 }]);
  expect(picks.map((p) => p.qty())).toEqual([2, 5]);
  expect(await picks[1]!.load()).toMatchObject({ sku: '2836', breaks: [[1, 695], [5, 639], [25, 588], [100, 541]] });
});

test('McMaster recheck skips tabs without a live content script', async () => {
  const sendMessage = vi.fn(async (id: number) => (id === 1 ? Promise.reject(new Error('Receiving end does not exist')) : { sku: '91251A540', price: 1259 }));
  vi.stubGlobal('browser', { tabs: { query: async () => [{ id: 1 }, { id: 2 }], sendMessage } });
  expect(await vendorById('mcmaster')!.recheck!({ variantId: '', url: 'https://www.mcmaster.com/91251A540/' })).toEqual({ sku: '91251A540', price: 1259 });
  expect(sendMessage).toHaveBeenCalledTimes(2);
});

test('REV Bulk Order Layout adds every visible row with a quantity', () => {
  shown();
  const row = (id: number, slug: string, qty: number) =>
    `<article class="card"><h3 class="card-title"><a href="https://www.revrobotics.com/${slug}/?search_query=spark">${slug}</a></h3><div hidden><input name="qty_${id}" value="1"></div><input data-bulkorder-qty-id="${id}" name="qty_${id}" value="${qty}"></article>`;
  document.body.innerHTML = `${row(824, 'rev-11-2852-pk4', 3)}${row(360, 'rev-11-2158', 0)}${row(361, 'rev-11-1271', 2)}<button data-bulkorder-add-all>Add all to cart</button>`;
  expect(vendorById('rev')!.bought!(document).map((p) => [p.name, p.qty()])).toEqual([['rev-11-2852-pk4', 3], ['rev-11-1271', 2]]);
});

const hdLabel = { canonicalUrl: '/p/Everbilt-Hex-Bolt-800616/204633260', brandName: 'Everbilt', productLabel: '1/4 in.-20 x 2 in. Hex Bolt' };
const hdWays = (...ways: [string, number][]) => ({ fulfillmentOptions: ways.map(([type, quantity]) => ({ services: [{ type, locations: [{ inventory: { quantity, isInStock: quantity > 0 } }] }] })) });

test('Home Depot reads the price, volume price and stock of the chosen store and remembers that store', async () => {
  document.cookie = `THD_LOCALIZER=${encodeURIComponent('{"THD_LOCSTORE":"1246+Henrietta+","THD_STRFINDERZIP":"14623"}')}`;
  const saved: Record<string, unknown> = {};
  vi.stubGlobal('browser', { storage: { local: { get: async () => saved, set: async (v: object) => void Object.assign(saved, v) } } });
  const asked: unknown[] = [];
  let found: unknown = { itemId: '204633260', identifiers: hdLabel, media: { images: [{ url: 'https://images.thdstatic.com/a-64_<SIZE>.jpg' }] }, pricing: { value: 4.25, alternate: { bulk: { thresholdQuantity: 50, value: 3.83 } } }, availabilityType: { discontinued: false }, fulfillment: hdWays(['bopis', 0], ['sth', 9]) };
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => (asked.push(JSON.parse(String(init.body)).variables), new Response(JSON.stringify({ data: { product: found } }))));
  const v = vendorById('homedepot')!;
  const url = new URL('https://www.homedepot.com/p/Everbilt-Hex-Bolt-800616/204633260');
  expect(v.product.test(url.pathname)).toBe(true);
  const doc = html('<div data-component="buybox:Buybox:v5"><input aria-valuenow="3" value="3"></div>');
  expect(await v.read(doc, url)).toMatchObject({ vendor: 'homedepot', sku: '204633260', name: 'Everbilt 1/4 in.-20 x 2 in. Hex Bolt', price: 425, breaks: [[1, 425], [50, 383]], stock: 'In Stock', image: 'https://images.thdstatic.com/a-64_400.jpg', url: url.href, qty: 3 });
  expect(asked).toEqual([{ itemId: '204633260', storeId: '1246', zipCode: '14623' }]);
  document.cookie = 'THD_LOCALIZER=; max-age=0';
  await v.quick!(url);
  expect(asked[1]).toEqual(asked[0]);
  found = null;
  expect(await v.quick!(url)).toBeNull();
});

test('Home Depot picks a way to get each part, and one refused part does not stop the rest', async () => {
  document.cookie = `THD_LOCALIZER=${encodeURIComponent('{"THD_LOCSTORE":"1246+Henrietta+","THD_STRFINDERZIP":"14623"}')}`;
  const ways: Record<string, ReturnType<typeof hdWays>> = { 1: hdWays(['bopis', 90], ['express delivery', 5]), 2: hdWays(['bopis', 0], ['express delivery', 9], ['sth', 99]), 3: hdWays(['sth', 9]), 4: hdWays() };
  const sent: any[] = [];
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    const { operationName, variables } = JSON.parse(String(init.body));
    if (operationName === 'products') return new Response(JSON.stringify({ data: { products: variables.itemIds.map((itemId: string) => ({ itemId, fulfillment: ways[itemId] })) } }));
    sent.push(variables.cartRequest.items);
    return new Response(JSON.stringify({ data: { addToCart: { itemCount: 11 } }, errors: [{ extensions: { cart_info_errors: [{ correlationId: '3', description: 'Limited to 3 per order.' }] } }] }));
  });
  const parts = [{ sku: '1', qty: 10 }, { sku: '2', qty: 1 }, { sku: '3', qty: 4 }, { sku: '4', qty: 1 }];
  expect(await fillOf('homedepot').run(parts)).toEqual([{ id: '3', why: 'Limited to 3 per order.' }, { id: '4', why: 'not available at your store' }]);
  expect(sent).toEqual([{ pickup: [{ itemId: '1', quantity: '10', type: 'bopis', location: '1246' }], delivery: [{ itemId: '2', quantity: '1', type: 'sth', location: '14623', store: '1246' }, { itemId: '3', quantity: '4', type: 'sth', location: '14623', store: '1246' }] }]);
  vi.stubGlobal('fetch', async () => new Response('<h1>Access Denied</h1>', { status: 403 }));
  expect(await fillOf('homedepot').run([{ sku: '1', qty: 1 }])).toEqual([{ id: '1', why: 'Home Depot is not answering, try again in a few minutes' }]);
  document.cookie = 'THD_LOCALIZER=; max-age=0';
  expect(await fillOf('homedepot').run([{ sku: '1', qty: 1 }])).toEqual([{ id: '1', why: 'Choose your store on homedepot.com first' }]);
});

test("Lowe's reads the store price, bulk price and stock from the product data", async () => {
  document.cookie = 'sn=645';
  vi.stubGlobal('browser', { storage: { local: { get: async () => ({}), set: async () => {} } } });
  const asked: string[] = [];
  const found = {
    product: { brand: 'Hillman', description: '1/2-in x 6-in Hex Bolt', pdURL: '/pd/Hillman-Hex-Bolt/3059015', imageUrls: [{ key: 'baseUrl', value: 'https://mobileimages.lowes.com/productimages/a/1.jpg' }] },
    location: {
      price: { pricingDataList: [{ usageType: 'SELLING', finalPrice: 2.76 }] },
      itemInventory: { itemAvailList: [{ fulfillmentType: 'Parcel', isAvlSts: false, totalQty: 0 }, { fulfillmentType: 'Pickup', isAvlSts: true, totalQty: 36 }] },
      promotion: {
        productLevelPromotions: [
          { message: { tagType: 'BIB_PERCENT_OFF_SINGLE_TIER' }, tiers: [{ conditions: [{ qty: 25 }], rewards: [{ percentReward: 10 }] }] },
          { message: { tagType: 'SUBSCRIBE' }, tiers: [{ conditions: [{ qty: 4 }], rewards: [{ percentReward: 5 }] }] },
        ],
      },
    },
  };
  vi.stubGlobal('fetch', async (url: string) => (asked.push(url), new Response(JSON.stringify({ productDetails: { 3059015: found } }))));
  const v = vendorById('lowes')!;
  const url = new URL('https://www.lowes.com/pd/Hillman-Hex-Bolt/3059015');
  expect(v.product.test(url.pathname)).toBe(true);
  expect(await v.read(html('<div id="atc"><input id="stepper-input" value="2"></div>'), url)).toMatchObject({ vendor: 'lowes', sku: '3059015', name: 'Hillman 1/2-in x 6-in Hex Bolt', price: 276, breaks: [[1, 276], [25, 248]], stock: 'In Stock', url: url.href, image: 'https://mobileimages.lowes.com/productimages/a/1.jpg?size=md', qty: 2 });
  expect(asked).toEqual(['https://www.lowes.com/wpd/3059015/productdetail/0645/Guest']);
  document.cookie = 'sn=; max-age=0';
});

test("Lowe's sends for pickup first, ships what pickup could not cover, and reports what never reached the cart", async () => {
  const cart = new Map([['1', 5]]);
  const sent: [string, string[]][] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (!init.method) return new Response(JSON.stringify({ cart: { cartId: 'C', cartItems: Object.fromEntries([...cart].map(([omniItemId, quantity]) => [`i${omniItemId}`, { quantity, productInfo: { omniItemId } }])) } }));
    if (init.method === 'DELETE') return cart.delete(url.split('/i').pop()!), new Response('{}');
    const { items } = JSON.parse(String(init.body));
    const type = items[0].fulfillments[0].fulfillmentType;
    sent.push([type, items.map((i: any) => `${i.productInfo.omniItemId}x${i.quantity}`)]);
    if (items.some((i: any) => i.productInfo.omniItemId === '3' || (i.productInfo.omniItemId === '2' && type === 'PICKUP'))) return new Response('{}', { status: 400 });
    for (const i of items) cart.set(i.productInfo.omniItemId, (cart.get(i.productInfo.omniItemId) ?? 0) + i.quantity);
    return new Response('{}');
  });
  const { fill } = vendorById('lowes')!;
  const run = (fill as any).run;
  expect(await run([{ id: 'a', sku: '1', qty: 2 }, { id: 'b', sku: '2', qty: 4 }, { id: 'c', sku: '3', qty: 1 }, { id: 'd', sku: '1', qty: 3 }])).toEqual([{ id: 'c', got: 0, why: 'not available for pickup or shipping at your store' }]);
  expect(sent).toEqual([['PICKUP', ['1x5', '2x4', '3x1']], ['PICKUP', ['1x5']], ['PICKUP', ['2x4']], ['PICKUP', ['3x1']], ['PARCEL', ['2x4', '3x1']], ['PARCEL', ['2x4']], ['PARCEL', ['3x1']]]);
  expect(await fill.count()).toBe(14);
  expect(await fill.clear()).toBe(true);
  expect(await fill.count()).toBe(0);
  vi.stubGlobal('fetch', async () => new Response('Access Denied', { status: 403 }));
  expect(await run([{ id: 'a', sku: '1', qty: 2 }])).toEqual([{ id: 'a', why: "Lowe's is not answering, try again in a few minutes" }]);
});
