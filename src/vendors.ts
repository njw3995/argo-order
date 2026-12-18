import { parsePrice, stockKind, type Item, type Product } from './model';

export type Found = Product & { qty: number };

export interface Pick {
  id: string;
  sku: string;
  name: string;
  price: number | null;
  anchor: Element;
  qty: () => number;
  load: () => Promise<Found | null>;
}

const blank = () => new DOMParser().parseFromString('', 'text/html');

export type Missed = string | { id: string; got?: number; why?: string };
type Fill = { cart: string; ping?: string; apart?: boolean; count: () => Promise<number>; clear: () => Promise<boolean> } & (
  | { run: (items: Item[], empty?: boolean, once?: boolean) => Promise<Missed[]> }
  | { add: (item: Item) => Promise<number> }
);

export type Option = { variantId: string; variant: string; sku: string; price: number | null; url: string; image?: string; stock?: string };

export interface Vendor {
  id: string;
  name: string;
  home: string;
  product: RegExp;
  page?: string;
  tiles?: boolean;
  buyButton?: string;
  buyText?: RegExp;
  buyStack?: boolean;
  cardButton?: string;
  cardsBeside?: boolean;
  cardUrl?(buy: Element): string | undefined;
  cartBefore?: boolean;
  cartText?: RegExp;
  cartCount?: string;
  stepper?(card: Element, extra: number): Promise<boolean>;
  cardItem?(buy: Element): Found | null | undefined;
  css?: string;
  qty?(doc: Document): number;
  cartButton?: string;
  stickyButton?: string;
  read: (doc: Document, url: URL, lean?: boolean, said?: string) => Promise<Found | null>;
  quick?: (url: URL, lean?: boolean, said?: string) => Promise<Found | null>;
  picks?: (doc: Document) => Pick[];
  picksButton?: string;
  extras?: (doc: Document) => Pick[];
  extrasButton?: string;
  bought?: (doc: Document) => Pick[];
  readCart: () => Promise<Found[]>;
  skuFromUrl?: (url: URL) => string;
  find?: (sku: string) => Promise<string | null>;
  options?: (url: string) => Promise<Option[]>;
  catalog?: (known: Product[]) => Promise<Product[]>;
  dom?: boolean;
  recheck?: (i: { variantId: string; url: string; sku?: string; price?: number | null }, asked?: boolean) => Promise<Partial<Found> | null>;
  skuPrefix?: RegExp;
  fill: Fill;
  search: (q: string) => string;
  link?: (items: Item[]) => string | undefined;
  alone?: (i: Item) => boolean;
  link1?: (i: Item) => string | undefined;
  cart1?: string;
  linked?: (i: Item) => boolean;
}

const get = async (url: string, init?: RequestInit) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000), ...init });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
};

const getJson = async (url: string, init?: RequestInit) => (await get(url, init)).json();

export async function pooled<T, R>(items: T[], size: number, run: (item: T) => Promise<R>) {
  const out: R[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (next < items.length) {
      const n = next++;
      out[n] = await run(items[n]!);
    }
  }));
  return out;
}

const tidy = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

const text = (doc: Document | Element, sel: string) => tidy(doc.querySelector(sel)?.textContent);

const cells = (rows: Iterable<Element>) => [...rows].map((r) => [...r.querySelectorAll('th, td')].map((c) => c.textContent ?? ''));

function tiers(rows: string[][]) {
  const t = rows.flatMap(([q = '', p]): [number, number][] => {
    const n = parseInt(q.replace(/,/g, ''));
    const c = parsePrice(p);
    return n > 0 && c ? [[n, c]] : [];
  });
  return t.length > 1 ? t : undefined;
}

const meta = (doc: Document, name: string) =>
  doc.querySelector(`meta[property="${name}"],meta[name="${name}"],meta[itemprop="${name}"]`)?.getAttribute('content') ?? '';

function stockFrom(t = '') {
  if (/back.?order|pre.?order/i.test(t)) return 'Backordered';
  if (/out of stock|sold out|unavailable/i.test(t)) return 'Out Of Stock';
  if (/in stock/i.test(t)) return 'In Stock';
}

const asked = (fields: [string, string][]) => {
  const props = Object.fromEntries(fields.filter(([k, v]) => v && !/^_|recipient|message|send on/i.test(k)));
  return Object.keys(props).length ? { props } : {};
};

const shopifyStock = (available: boolean, hint: string) => (available ? (stockFrom(hint) === 'Backordered' ? 'Backordered' : 'In Stock') : 'Out Of Stock');

const stock = (v: unknown) => (v == null ? undefined : String(v).split('/').pop()!.replace(/([a-z])([A-Z])/g, '$1 $2'));

export function pageQty(doc: Document) {
  const sels = [
    'input[name="quantity"]', 'select[name="quantity"]', '#quantity', 'input[name="qty[]"]', 'input[name="product[quantity]"]',
    '#quantity-input', '#BuyQty', 'input.atcQty', 'input[class*="quantityInput"]',
  ];
  for (const sel of sels) {
    const box = doc.querySelector<HTMLInputElement>(sel);
    const n = Math.min(Number(box?.value), Number(box?.max) || Infinity);
    if (n > 0) return Math.floor(n);
  }
  return 1;
}

function jsonLd(doc: Document): any {
  for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const stack = [JSON.parse(s.textContent ?? '')];
      while (stack.length) {
        const n = stack.pop();
        if (Array.isArray(n)) stack.push(...n);
        else if (n && typeof n === 'object') {
          if ([n['@type']].flat().includes('Product')) return n;
          if (n['@graph']) stack.push(n['@graph']);
        }
      }
    } catch {}
  }
  return {};
}

function base(vendor: string, doc: Document, url: URL): Found {
  const ld = jsonLd(doc);
  const offer = [ld.offers ?? []].flat()[0] ?? {};
  const image = [ld.image ?? []].flat()[0];
  return {
    vendor,
    sku: String(ld.sku ?? (text(doc, '[itemprop="sku"]') || ld.mpn || '')),
    name: ld.name ?? (text(doc, 'h1') || meta(doc, 'og:title')),
    variant: '',
    variantId: '',
    price: parsePrice(offer.price ?? offer.lowPrice ?? (meta(doc, 'product:price:amount') || meta(doc, 'price') || null)),
    url: url.origin + url.pathname,
    image: image?.url ?? image ?? (meta(doc, 'og:image') || undefined),
    stock: stock(offer.availability),
    qty: pageQty(doc),
  };
}

export function splitQty(title: string) {
  const name = tidy(title);
  const m = name.match(/^qty\s*(\d+)\s*-\s*/i);
  return m ? { name: name.slice(m[0].length), pack: Number(m[1]) > 1 ? `${m[1]}-pack` : '' } : { name, pack: '' };
}

const withPack = (variant: string, pack: string) => [tidy(variant), pack].filter(Boolean).join(', ');

const done = (p: Found) => (p.sku && p.name ? p : null);

export const parse = (html: string) => new DOMParser().parseFromString(html.replace(/\son\w+=/gi, ' data-on='), 'text/html');

const BUY_HINT = 'form[action*="/cart/add"] [type="submit"], .btn-addtocart';

export const names = (title: string, said: string) => !!title && new RegExp(`(?<![\\w.-]|\\d/)${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i').test(said);

function shopify(id: string, name: string, home: string, skuPrefix?: RegExp): Vendor {
  const recent = new Map<string, Promise<any>>();
  const product = (url: string) => {
    if (!recent.has(url)) {
      recent.set(url, getJson(url).catch((e) => (recent.delete(url), Promise.reject(e))));
      setTimeout(() => recent.delete(url), 10000);
    }
    return recent.get(url)!;
  };
  let section: Promise<string> | undefined;
  const hint = async (url: string, variant = '', retry = true): Promise<Document | null> => {
    const saved = `section-${id}`;
    section ??= browser.storage.local.get(saved).then(
      (s) =>
        (s[saved] as string) ||
        fetch(url, { signal: AbortSignal.timeout(15000) })
          .then((r) => (r.ok ? r.text() : Promise.reject(r.status)))
          .then((html) => html.match(/id="shopify-section-([^"]*(?:__main|product-template)[^"]*)"/)?.[1] ?? '')
          .then((at) => (at && void browser.storage.local.set({ [saved]: at }), at))
          .catch(() => ((section = undefined), '')),
    );
    const at = await section;
    if (!at) return null;
    const res = await fetch(`${url}?section_id=${at}&variant=${variant}`, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) {
      section = undefined;
      void browser.storage.local.remove(saved);
      return retry ? hint(url, variant, false) : null;
    }
    return parse(await res.text());
  };
  const photo = (v: any, p: any) => {
    const src = v.featured_image?.src ?? p.featured_image;
    return src ? new URL(src, home).href : undefined;
  };
  const label = (v: any, p: any): string => (p.variants.length > 1 || (v.title !== 'Default Title' && !v.title.split(' / ').every((t: string) => p.title.toLowerCase().includes(splitQty(t).name.toLowerCase()))) ? v.title : '');
  const said = (doc: Document) => `${text(doc, BUY_HINT)} ${text(doc, '.product__inventory')}`;
  return {
    id,
    name,
    home,
    skuPrefix,
    product: /\/products\/[^/]+\/?$/,
    buyButton: '.product-form__submit, .product-form .product-form__add-button, .product-form--atc-button:not([type="button"]), form[action*="/cart/add"] [type="submit"][name="add"]',
    cardButton: 'button.product-item__action-button[type="submit"], [data-essential-upsell-element="add-to-cart-button"]',
    cartButton: '[name="checkout"]',
    cardItem(buy) {
      const vid = buy.closest('form')?.querySelector<HTMLInputElement>('[name="id"]')?.value;
      const meta = [...document.scripts].map((s) => s.textContent?.match(/var meta = (\{.*\});/)?.[1]).find(Boolean);
      if (!vid || !meta) return null;
      const p = (JSON.parse(meta).products ?? []).find((p: any) => p.variants?.some((v: any) => String(v.id) === vid));
      const v = p?.variants.find((v: any) => String(v.id) === vid);
      let card: Element | null = buy;
      while (card && !card.querySelector('img')) card = card.parentElement;
      const image = card?.querySelector('img')?.src;
      if (!v || p.variants.length > 1 || !image?.startsWith('http') || [...card!.querySelectorAll<HTMLInputElement>('[name="id"]')].some((i) => i.value !== vid)) return null;
      const t = splitQty(v.public_title ? v.name.slice(0, -v.public_title.length - 3) : v.name);
      return { vendor: id, sku: v.sku || vid, name: t.name, variant: withPack(v.public_title ?? '', t.pack), variantId: vid, price: v.price, url: `${location.origin}/products/${p.handle}?variant=${vid}`, image, qty: 1 };
    },
    async read(doc, url, lean, words) {
      const handle = url.pathname.match(/\/products\/([^/]+)/)?.[1];
      if (!handle) return null;
      const field = doc.querySelector<HTMLInputElement>('form[action*="/cart/add"] [name="id"]');
      const wanted = url.searchParams.get('variant') ?? (field?.value || undefined);
      const onPage = doc.querySelector(BUY_HINT) && said(doc) ? doc : null;
      const ahead = !onPage && !lean && wanted ? hint(`${url.origin}/products/${handle}`, wanted).catch(() => null) : undefined;
      const p = await product(`${url.origin}/products/${handle}.js`);
      const many = p.variants.length > 1;
      const boxes = [...doc.querySelectorAll<HTMLInputElement | HTMLSelectElement>('select, input[type="radio"]:checked')].map((e) => e.value);
      const shown: string[][] = (p.options ?? []).map((o: { values: string[] }) => [...new Set(boxes.filter((b) => o.values.includes(b)))]);
      const settled = shown.length > 0 && shown.every((s) => s.length === 1);
      const onShow = settled && p.variants.find((v: any) => shown.every((s, n) => v.options[n] === s[0]));
      if (settled && !onShow) return null;
      if (many && ((wanted == null && (lean || field)) || /^unavailable$/i.test(text(doc, BUY_HINT)))) return null;
      const named = wanted == null && words ? p.variants.filter((v: any) => names(v.title, words) || names(v.sku, words)) : [];
      const v = onShow ? onShow : wanted == null ? (named.length === 1 ? named[0] : (p.variants.find((v: any) => v.available) ?? p.variants[0])) : p.variants.find((v: any) => String(v.id) === wanted);
      if (!v) return null;
      const t = splitQty(p.title);
      if (many && words && wanted == null && named.length !== 1) return { vendor: id, sku: '', name: t.name, variant: '', variantId: '', price: null, url: `${url.origin}/products/${handle}`, image: photo({}, p), qty: 1 };
      const from = onPage ?? (lean ? null : await (String(v.id) === wanted && ahead ? ahead : hint(`${url.origin}/products/${handle}`, v.id).catch(() => null)));
      const live = from ? said(from) : '';
      const about = (from && text(from, '#variant_metafield_data').match(new RegExp(`"${v.id}"\\s*:\\s*\\{([^}]*)`))?.[1]) || '';
      const facts = Object.fromEntries([...about.matchAll(/"(\w+)":\s*"([^"]*)"/g)].map((m) => [m[1]!, m[2]!]));
      return {
        vendor: id,
        sku: v.sku || String(v.id),
        name: t.name,
        variant: withPack(label(v, p), t.pack),
        variantId: String(v.id),
        price: v.price,
        ...(from && {
          breaks: tiers([...(facts.qtyDiscountBreakdown ?? '').matchAll(/(\d+)(?:-\d+|\+) units: (\$[\d,.]+)/g)].map((m) => [m[1]!, m[2]!])),
          step: Number(facts.orderedInQuantity) || undefined,
        }),
        url: `${url.origin}/products/${handle}?variant=${v.id}`,
        image: photo(v, p),
        stock: lean && !onPage && v.available ? undefined : shopifyStock(v.available, `${live} ${p.title}`),
        qty: pageQty(doc),
        ...asked([...(field?.form?.querySelectorAll<HTMLInputElement>('[name^="properties["]') ?? [])].filter((e) => e.offsetWidth && (!/^(radio|checkbox)$/.test(e.type) || e.checked)).map((e) => [e.name.slice(11, -1), e.value.trim()])),
      };
    },
    quick(url, lean, words) {
      return this.read(blank(), url, lean, words);
    },
    async readCart() {
      const cart = await getJson('/cart.js');
      return cart.items.flatMap((i: any, n: number) => {
        if (i.final_price === 0 && i.price) return [];
        const box = [...document.querySelectorAll<HTMLInputElement>(`input[data-quantity-variant-id="${i.variant_id}"][data-index="${n + 1}"], input[data-line="${n + 1}"], [id^="updates_${i.key}"], [name="updates[${i.key}]"]`)].find((e) => e.value !== e.defaultValue);
        return [{
          vendor: id,
          sku: i.sku || String(i.variant_id),
          name: splitQty(i.product_title).name,
          variant: withPack(i.variant_title ?? '', splitQty(i.product_title).pack),
          variantId: String(i.variant_id),
          price: i.final_price ?? i.price,
          url: location.origin + i.url,
          image: i.image,
          qty: Number(box?.value) || i.quantity,
          ...asked(Object.entries(i.properties ?? {})),
        }];
      });
    },
    async options(url) {
      const at = new URL(url);
      const handle = at.pathname.match(/\/products\/([^/]+)/)?.[1];
      const p = handle && (await product(`${at.origin}/products/${handle}.js`));
      if (!p || p.variants.length < 2) return [];
      return p.variants.map((v: any) => ({
        variantId: String(v.id),
        variant: withPack(v.title, splitQty(p.title).pack),
        sku: v.sku || String(v.id),
        price: v.price,
        url: `${at.origin}/products/${handle}?variant=${v.id}`,
        image: photo(v, p),
        stock: shopifyStock(v.available, p.title),
      }));
    },
    async find(sku) {
      const res = await getJson(`${home}/search/suggest.json?q=${encodeURIComponent(sku)}&resources[type]=product&resources[limit]=5`);
      const urls: string[] = (res.resources?.results?.products ?? []).map((p: { url: string }) => home + new URL(p.url, home).pathname);
      for (const url of urls) {
        const v = (await product(`${url}.js`).catch(() => null))?.variants.find((v: any) => v.sku?.toUpperCase() === sku.toUpperCase());
        if (v) return `${url}?variant=${v.id}`;
      }
      return urls[0] ?? null;
    },
    async catalog() {
      const out: Product[] = [];
      for (let page = 1; ; page++) {
        const { products } = await getJson(`${home}/products.json?limit=250&page=${page}`, { signal: AbortSignal.timeout(60000) });
        for (const p of products) {
          if (/^ships from/i.test(p.title) || p.tags.some((t: string) => /^(discontinued|searchanise_ignore)$/i.test(t))) continue;
          const t = splitQty(p.title);
          for (const v of p.variants)
            out.push({
              vendor: id,
              sku: v.sku || String(v.id),
              name: t.name,
              variant: withPack(label(v, p), t.pack),
              variantId: String(v.id),
              price: parsePrice(v.price),
              url: `${home}/products/${p.handle}?variant=${v.id}`,
              image: v.featured_image?.src ?? p.images[0]?.src,
              stock: shopifyStock(v.available, p.title),
            });
        }
        if (products.length < 250) return out;
      }
    },
    fill: {
      cart: '/cart',
      ping: '/cart.js',
      apart: true,
      count: async () => (await (await fetch('/cart.js')).json()).item_count,
      clear: async () => (await fetch('/cart/clear.js', { method: 'POST' })).ok,
      run: async (parts, empty, once) => {
        const items = parts.map((i, n) => ({ ...i, n }));
        const add = (list: Item[]) =>
          fetch('/cart/add.js', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: list.map((i) => ({ id: Number(i.variantId), quantity: i.qty, properties: i.props })) }),
          });
        const tally = async () => {
          const have = new Map<number, number>();
          for (const i of (await (await fetch('/cart.js', { cache: 'no-store' })).json()).items) have.set(i.variant_id, (have.get(i.variant_id) ?? 0) + i.quantity);
          return have;
        };
        const before = empty ? new Map<number, number>() : await tally();
        const added = async () => {
          const extra = await tally();
          for (const [id, n] of before) extra.set(id, (extra.get(id) ?? 0) - n);
          return items.map((i) => {
            const id = Number(i.variantId);
            const got = Math.min(i.qty, extra.get(id) ?? 0);
            extra.set(id, (extra.get(id) ?? 0) - got);
            return [i, got] as const;
          });
        };
        const why = new Map<number, string>();
        let busy = false;
        const put = async (list: typeof items) => {
          if (!list.length || busy) return;
          const res = await add(list);
          if (res.ok) return;
          busy = res.status === 429;
          const said = (await res.json().catch(() => ({}))).description;
          for (const i of busy ? items : list) why.set(i.n, typeof said === 'string' ? said : busy ? 'The store is busy, try again in a few minutes' : '');
          if (once || list.length === 1) return;
          const left = (await added()).flatMap(([i, got]) => (got < i.qty && list.some((x) => x.n === i.n) ? [{ ...i, qty: i.qty - got }] : []));
          const half = Math.ceil(left.length / 2);
          await put(left.slice(0, half));
          await put(left.slice(half));
        };
        await put(items.filter((i) => i.variantId));
        return why.size || items.some((i) => !i.variantId) ? (await added()).flatMap(([i, got]) => (got < i.qty ? [{ id: i.id, got, why: why.get(i.n) }] : [])) : [];
      },
    },
    search: (q) => `${home}/search?q=${encodeURIComponent(q)}`,
    linked: (i) => !!i.variantId && !i.props && !/pre-?order/i.test(i.name) && stockKind(i.stock ?? '') !== 'bad',
    link: (items) => `${home}/cart/add?${items.map((i) => `items[][id]=${i.variantId}&items[][quantity]=${i.qty}`).join('&')}`,
  };
}

const ADDON = '[data-product-attribute="product-list"]';

const revView = (doc: Document) => doc.querySelector('.modal.open .productView--quickView') ?? doc;
const revForm = (doc: Document) => revView(doc).querySelector<HTMLFormElement>('form[data-cart-item-add]');
const revRead = async (href: string) => {
  const res = await fetch(href);
  return rev.read(parse(await res.text()), new URL(href, res.url));
};

const revStock = (d: any) => (d?.purchasable === false || d?.instock === false ? 'Out Of Stock' : 'In Stock');
function revLabel(name: string, label = '') {
  const said = tidy(label).replace(/\s*\(?\d?REV-[\w-]+\)?(\s*-\s)?/, '').replace(/\s*(\+ ?\$|— ).*$/, '').trim();
  return said.startsWith(`${name} - `) ? said.slice(name.length + 3) : said;
}
const revId = (productId: string | number, choices: (string | number)[]) => `${productId}:${choices.join(',')}`;

const REV_GROUP = `form[data-cart-item-add] [data-product-attribute]:not(${ADDON})`;

function revChoices(doc: Document, html: string, url: string, name: string) {
  const group = doc.querySelector(REV_GROUP);
  const field = group?.querySelector<HTMLInputElement>('[name^="attribute"]')?.name;
  if (!group || !field) return [];
  const id = doc.querySelector<HTMLInputElement>('input[name="product_id"]')?.value ?? '';
  const inStock = new Set<string>((html.match(/"in_stock_attributes":\[([\d,]*)\]/)?.[1] ?? '').split(','));
  return [...group.querySelectorAll<HTMLElement>('[data-product-attribute-value]')].flatMap((o) => {
    const label = tidy(o.textContent);
    const value = o.dataset.productAttributeValue!;
    const at = new URL(url);
    at.searchParams.set(field, value);
    return label ? [{ sku: label.match(/REV-[\w-]+/)?.[0] ?? '', variant: revLabel(name, label), variantId: revId(id, [value]), url: at.href, stock: inStock.has(value) ? 'In Stock' : 'Out Of Stock' }] : [];
  });
}

const rev: Vendor = {
  id: 'rev',
  name: 'REV Robotics',
  home: 'https://www.revrobotics.com',
  skuPrefix: /^REV-/i,
  product: /^\/rev-[\w-]+\/?$/i,
  page: '.productView form[data-cart-item-add]',
  buyButton: '.productView .form-action--addToCart [type="submit"], .productView #InStockNotifyClick',
  cardButton: '.card a.card-figcaption-button[data-papathemes-cart-item-add]',
  cartButton: '.previewCartAction-checkout .button--primary, .cart-actions .button--primary',
  css: '.modal--purchaseOptions { width: 1080px; max-width: calc(100vw - 40px); }',
  qty: (doc) => Math.max(1, Math.floor(Number(revForm(doc)?.querySelector<HTMLInputElement>('[name="qty[]"]')?.value)) || 1),
  dom: true,
  cart1: 'https://www.revrobotics.com/cart.php',
  link1(i) {
    const [id] = i.variantId.split(':');
    const part = id ? [`product_id=${id}`, new URL(i.url).search.slice(1)].filter(Boolean).join('&') : /^REV-[\w-]+$/i.test(i.sku) && `sku=${i.sku}`;
    return part ? `https://www.revrobotics.com/cart.php?action=add&${part}&qty=${i.qty}` : undefined;
  },
  async recheck(i) {
    const [id] = i.variantId.split(':');
    if (!id) return null;
    const body = new FormData();
    body.set('product_id', id);
    for (const [name, value] of new URL(i.url).searchParams) if (name.startsWith('attribute')) body.set(name, value);
    const { data } = await getJson(`${this.home}/remote/v1/product-attributes/${id}`, { method: 'POST', credentials: 'omit', body, headers: { 'X-Requested-With': 'XMLHttpRequest' } });
    return { price: parsePrice(data?.price?.without_tax?.value), stock: revStock(data) };
  },
  async options(url) {
    const at = url.split('?')[0]!;
    const html = await (await get(at, { credentials: 'omit' })).text();
    const doc = parse(html);
    return doc.querySelectorAll(REV_GROUP).length > 1 ? [] : revChoices(doc, html, at, text(doc, '.productView-title')).map((o) => ({ ...o, price: null }));
  },
  async catalog(known) {
    const cards = new Map<string, Element>();
    for (let page = 1, full = true; full; page++) {
      const res = await fetch(`${this.home}/search.php?search_query=rev&section=product&limit=100&page=${page}`, { credentials: 'omit', signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error(`${res.status}`);
      const found = parse(await res.text()).querySelectorAll('article.card');
      for (const card of found) cards.set(new URL(card.querySelector('.card-title a')?.getAttribute('href') ?? '', this.home).href, card);
      full = found.length >= 100;
    }
    const lists = await pooled([...cards], 2, async ([url, card]): Promise<Product[]> => {
      const buttons = text(card, '.card-figcaption-button:not(.quickview)');
      const price = text(card, '[data-product-price-without-tax]');
      const one = {
        vendor: 'rev',
        sku: new URL(url).pathname.replace(/\//g, '').toUpperCase(),
        name: text(card, '.card-title'),
        variant: '',
        variantId: '',
        price: / - /.test(price) ? null : parsePrice(price),
        url,
        image: card.querySelector('img')?.dataset.src || card.querySelector('img')?.getAttribute('src') || undefined,
        stock: /out of stock/i.test(buttons) ? 'Out Of Stock' : 'In Stock',
      };
      if (/add to cart|out of stock/i.test(buttons) && /^REV-\d/.test(one.sku)) return [one];
      const had = known.filter((p) => p.url.split('?')[0] === url);
      if (had.length && Math.random() >= 1 / 7) return had;
      const res = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(60000) });
      if (!res.ok) return had;
      const html = await res.text();
      const doc = parse(html);
      const [low, high] = [...html.matchAll(/"(?:min|max)":\{"without_tax":\{"formatted":"[^"]*","value":([\d.]+)/g)].map((m) => Math.round(Number(m[1]) * 100));
      const sku = text(doc, '[data-product-sku]') || one.sku;
      const choices = revChoices(doc, html, url, one.name);
      return choices.length ? choices.map((o) => ({ ...one, ...o, variantId: '', price: low === high ? (low ?? one.price) : null })) : [{ ...one, sku }];
    });
    return lists.flat();
  },
  async read(doc, url, lean, words) {
    const quick = doc.querySelector('.modal.open .productView--quickView');
    const id = quick?.querySelector<HTMLInputElement>('input[name="product_id"]')?.value;
    const href = id && doc.querySelector<HTMLAnchorElement>(`.card:has([data-product-id="${CSS.escape(id)}"]) .card-title a`)?.href;
    if (quick && href) {
      doc = quick as unknown as Document;
      url = new URL(href);
    }
    const canonical = doc.querySelector('link[rel="canonical"]')?.getAttribute('href');
    if (canonical) url = Object.assign(new URL(canonical, url), { search: url.search });
    const b = base('rev', doc, url);
    b.image ??= doc.querySelector('[data-image-gallery-main] img')?.getAttribute('src') ?? undefined;
    const form = doc.querySelector<HTMLFormElement>('form[data-cart-item-add]');
    const productId = doc.querySelector<HTMLInputElement>('input[name="product_id"]')?.value ?? '';
    if (!quick && doc !== globalThis.document) {
      if (url.search) for (const o of form?.querySelectorAll<HTMLInputElement>(`${ADDON} input`) ?? []) o.checked = o.value === '0';
      for (const [name, value] of url.searchParams) {
        const field = form?.querySelector<HTMLInputElement>(`[name="${CSS.escape(name)}"][value="${CSS.escape(value)}"], select[name="${CSS.escape(name)}"]`);
        if (field?.type === 'radio') field.checked = true;
        else if (field) field.value = value;
      }
    }
    const picked = [...(form?.querySelectorAll<HTMLInputElement>('select, input[type="radio"]:checked, input[type="checkbox"]:checked') ?? [])].filter((o) => o.name.startsWith('attribute') && o.value && o.value !== '0');
    const at = new URL(b.url);
    for (const o of picked) at.searchParams.set(o.name, o.value);
    const variant = picked
      .map((o) => revLabel(b.name, (o.querySelector('option:checked') ?? o.labels?.[0])?.textContent ?? ''))
      .filter(Boolean)
      .join(', ');
    const variantId = productId && revId(productId, picked.map((o) => o.value));
    let sku = text(doc, '[data-product-sku]') || b.sku;
    let price = parsePrice(text(doc, '[data-product-price-without-tax]')) ?? b.price;
    let stock = b.stock;
    if (form && productId) {
      const missing = [...form.querySelectorAll<HTMLInputElement>('[name^="attribute"][required]')].some((f) =>
        f.type === 'radio' || f.type === 'checkbox' ? !form.querySelector(`[name="${CSS.escape(f.name)}"]:checked`) : !f.value,
      );
      if (missing) return words ? { ...b, sku: '', price: null, stock: undefined } : null;
      const r = await getJson(`${url.origin}/remote/v1/product-attributes/${productId}`, {
        method: 'POST',
        body: new FormData(form),
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      }).catch(() => null);
      if (!r) return done({ ...b, url: at.href, sku, price, variant, variantId });
      sku = r.data?.sku || sku;
      price = parsePrice(r.data?.price?.without_tax?.value) ?? price;
      stock = revStock(r.data);
      b.image = r.data?.image?.data?.replace('{:size}', '608x608') || b.image;
    }
    return done({ ...b, url: at.href, sku, price, stock, variant, variantId });
  },
  async readCart() {
    const [cart] = await getJson('/api/storefront/carts?include=lineItems.physicalItems.options,lineItems.digitalItems.options');
    const lines = [...(cart?.lineItems.physicalItems ?? []), ...(cart?.lineItems.digitalItems ?? [])];
    return Promise.all(lines.filter((i) => !i.parentId).map(async (i) => {
      const opts: { nameId: number; valueId: number; value: string }[] = i.options ?? [];
      const line = {
        vendor: 'rev',
        sku: i.sku,
        name: i.name,
        variant: opts.map((o) => revLabel(i.name, o.value)).join(', '),
        variantId: revId(i.productId, opts.map((o) => o.valueId)),
        price: parsePrice(i.salePrice),
        url: `${i.url}${opts.length ? `?${new URLSearchParams(opts.map((o) => [`attribute[${o.nameId}]`, String(o.valueId)]))}` : ''}`,
        image: i.imageUrl,
        qty: i.quantity,
      };
      return { ...line, stock: (await rev.recheck!(line).catch(() => null))?.stock };
    }));
  },
  find: async (sku) => `https://www.revrobotics.com/${sku.toLowerCase()}/`,
  extrasButton: '[data-add-selected], [data-bulkorder-add-all]',
  bought(doc) {
    const view = revView(doc);
    const parent = view.querySelector('.productView-alsoBought-item._parent [data-also-bought-checkbox]:checked')?.closest('.productView-alsoBought-item');
    const main: Pick[] = parent
      ? [{ id: location.href, sku: '', name: text(view, '.productView-title'), price: null, anchor: parent, qty: () => rev.qty!(doc), load: () => rev.read(doc, new URL(location.href)) }]
      : [];
    return [...main, ...[...view.querySelectorAll('.productView-alsoBought-item:has([data-also-bought-checkbox]:checked)')].flatMap((item) => {
      const a = item.querySelector<HTMLAnchorElement>('.productView-alsoBought-item-title a');
      if (!a) return [];
      const form = item.querySelector('.productView-alsoBought-item-form');
      const at = new URL(a.href);
      for (const o of form?.querySelectorAll<HTMLInputElement>('[name^="attribute"]:checked, select[name^="attribute"]') ?? []) at.searchParams.set(o.name, o.value);
      const qty = () => Math.max(1, Math.floor(Number(form?.querySelector<HTMLInputElement>('[name="qty[]"]')?.value)) || 1);
      return [{
        id: a.href,
        sku: '',
        name: a.textContent?.trim() ?? '',
        price: parsePrice(text(item, '[data-product-price-without-tax]')),
        anchor: item,
        qty,
        load: () => cached(at.href, () => revRead(at.href)),
      }];
    }), ...[...view.querySelectorAll<HTMLInputElement>('[data-bulkorder-qty-id]')].flatMap((input) => {
      const a = input.closest('.card')?.querySelector<HTMLAnchorElement>('.card-title a');
      if (!a || !input.offsetWidth || !(Number(input.value) > 0)) return [];
      return [{ id: a.href, sku: '', name: a.textContent?.trim() ?? '', price: null, anchor: input, qty: () => Math.floor(Number(input.value)), load: () => cached(a.href, () => revRead(a.href)) }];
    })];
  },
  fill: {
    cart: '/cart.php',
    count: async () => {
      const [cart] = await (await fetch('/api/storefront/carts', { cache: 'no-store' })).json();
      const lines: { parentId?: string; quantity: number }[] = cart ? [...cart.lineItems.physicalItems, ...cart.lineItems.digitalItems] : [];
      return lines.reduce((n, i) => n + (i.parentId ? 0 : i.quantity), 0);
    },
    clear: async () => {
      const [cart] = await (await fetch('/api/storefront/carts', { cache: 'no-store' })).json();
      return !cart || (await fetch(`/api/storefront/carts/${cart.id}`, { method: 'DELETE' })).ok;
    },
    run: async (items) => {
      let [cart] = await (await fetch('/api/storefront/carts')).json();
      const add = async (list: Item[]) => {
        const lineItems = list.map((i) => ({
          productId: parseInt(i.variantId),
          quantity: i.qty,
          optionSelections: [...new URL(i.url).searchParams].flatMap(([name, value]) => (name.startsWith('attribute') ? [{ optionId: parseInt(name.slice(10)), optionValue: value }] : [])),
        }));
        const res = await fetch(cart ? `/api/storefront/carts/${cart.id}/items` : '/api/storefront/carts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lineItems }),
        });
        const said = await res.json().catch(() => ({}));
        if (res.ok) cart ??= said;
        return res.ok ? undefined : { why: said.title as string | undefined };
      };
      const missed: Missed[] = [];
      const put = async (list: Item[]) => {
        const refused = await add(list);
        if (!refused) return;
        if (list.length === 1) return void missed.push({ id: list[0]!.id, ...refused });
        const half = Math.ceil(list.length / 2);
        await put(list.slice(0, half));
        await put(list.slice(half));
      };
      await put(items);
      return missed;
    },
  },
  search: (q) => `https://www.revrobotics.com/search.php?search_query=${encodeURIComponent(q)}`,
};

function jsonAt(s: string, start: number): any {
  let depth = 0;
  let inString = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '[' || c === '{') depth++;
    else if ((c === ']' || c === '}') && --depth === 0) return JSON.parse(s.slice(start, i + 1));
  }
  return undefined;
}

const swyftData = (html: string) =>
  [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)]
    .map((m) => {
      try {
        return JSON.parse(m[1]!) as string;
      } catch {
        return '';
      }
    })
    .join('');

const swyftOptions = (p: any): any[] =>
  (Array.isArray(p.variants) ? p.variants : [{ ...p, label: p.name }]).filter((v: any) => String(v.shopifyVariantId).startsWith('gid:') && typeof v.sku === 'string').map((v: any) => ({ ...v, label: (v.label ?? '').replace(/^\$\$/, '$') }));

function swyftProduct(raw: string): { name: string; variants: any[] } {
  const start = raw.indexOf('"product":{"id"');
  const p = start < 0 ? undefined : jsonAt(raw, start + '"product":'.length);
  return { name: p?.name ?? '', variants: p ? swyftOptions(p) : [] };
}

const swyftPage = (doc: Document) => swyftProduct(swyftData([...doc.querySelectorAll('script')].map((s) => s.textContent).join('\n')));

const swyftId = (v: any): string => v.shopifyVariantId.split('/').pop();

const swyftSku = (v: any): string => (v.sku === '$undefined' ? swyftId(v) : v.sku);

const swyftPart = (v: any, variants: any[], { url, image }: { url: string; image?: string }) => ({
  variantId: swyftId(v),
  variant: variants.length > 1 ? (v.label as string) : '',
  sku: swyftSku(v),
  price: v.priceCents as number,
  url: `${url}?variant=${swyftId(v)}`,
  image: (v.image as string | undefined) ?? image,
  stock: v.availableForSale === false ? 'Out Of Stock' : 'In Stock',
});

const swyftPages = new Map<string, Promise<Document>>();

const swyft: Vendor = {
  id: 'swyft',
  name: 'SWYFT Robotics',
  home: 'https://swyftrobotics.com',
  skuPrefix: /^SR-/i,
  product: /^\/(?!status\/|machines\/shop)[a-z-]+\/[a-z0-9-]+\/?$/,
  buyText: /^\s*add to cart\s*$/i,
  cardUrl: (buy) => buy.closest('.surface-card')?.querySelector('a')?.href,
  cartText: /^\s*checkout\s*$/i,
  qty: (doc) => Math.floor(Number(text(doc, '[aria-label="Decrease quantity"] + span'))) || 1,
  async catalog() {
    const [sitemap, ...pages] = await Promise.all(['sitemap.xml', 'products', 'motion', 'structure', 'electrical', 'kits', 'materials'].map(async (page) => {
      const res = await fetch(`https://swyftrobotics.com/${page}`, { signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error(`${res.status}`);
      return res.text();
    }));
    const products = new Map<string, any>();
    for (const raw of pages.map(swyftData)) for (const m of raw.matchAll(/"products":(?=\[\{"id")/g)) for (const p of jsonAt(raw, m.index + m[0].length)) products.set(p.slug, p);
    const rows = await Promise.all([...products.values()].map(async (p) => {
      let page = sitemap!.match(new RegExp(`<loc>([^<]*/${p.slug})</loc>`))?.[1];
      let variants = swyftOptions(p);
      if (!page || !variants.length) {
        const res = await fetch(`https://swyftrobotics.com/machines/${p.slug}`, { signal: AbortSignal.timeout(60000) }).catch(() => null);
        if (!res?.ok) return [];
        page = res.url.split('?')[0];
        variants = swyftProduct(swyftData(await res.text())).variants;
      }
      return variants.map((v: any) => ({
        vendor: 'swyft',
        name: p.name,
        ...swyftPart(v, variants, { url: page!, image: p.image }),
      }));
    }));
    return [...new Map(rows.flat().map((r) => [r.url, r])).values()];
  },
  async read(doc, url, _lean, said) {
    let src = doc;
    if (doc === globalThis.document) {
      const at = url.origin + url.pathname;
      if (!swyftPages.has(at)) swyftPages.set(at, fetch(at).then((r) => (r.ok ? r.text() : Promise.reject(r.status))).then(parse).catch((e) => (swyftPages.delete(at), Promise.reject(e))));
      src = await swyftPages.get(at)!;
    }
    const { name, variants } = swyftPage(src);
    if (!variants.length) return null;
    const b = base('swyft', src, url);
    const at = url.searchParams.get('variant');
    if (doc !== globalThis.document && at && !variants.some((v) => swyftId(v) === at)) return null;
    const named = !at && said ? variants.filter((v) => names(v.label, said) || names(swyftSku(v), said)) : [];
    if (!at && said && variants.length > 1 && named.length !== 1) return { ...b, name, sku: '', variant: '', variantId: '', price: null, stock: undefined };
    const chosen = [...doc.querySelectorAll('[data-variant-state][aria-pressed="true"]')].map((e) => e.textContent ?? '');
    const pressed = variants.filter((v) => v.label.split(' / ').every((l: string) => chosen.some((c) => c.includes(l)))).sort((a, b) => b.label.length - a.label.length)[0];
    const v = (doc === globalThis.document && pressed) || (variants.find((v) => swyftId(v) === at) ?? named[0] ?? pressed ?? variants[0]);
    const later = [...doc.querySelectorAll('span.text-tag-orange')].some((e) => /^\s*preorder:/i.test(e.textContent ?? ''));
    return done({
      ...b,
      qty: pageQty(doc),
      name,
      ...swyftPart(v, variants, b),
      ...(later && v.availableForSale !== false && { stock: 'Backordered' }),
    });
  },
  async options(url) {
    const { variants } = swyftPage(parse(await (await get(url)).text()));
    return variants.length > 1 ? variants.map((v) => swyftPart(v, variants, { url: url.split('?')[0]! })) : [];
  },
  readCart: async () =>
    JSON.parse(localStorage.getItem('swyft.cart.v2') || '[]').map((l: any) => {
      const variantId = l.shopifyVariantId.split('/').pop();
      return { vendor: 'swyft', sku: l.sku ?? variantId, name: l.name, variant: l.selectedVariant?.label ?? '', variantId, price: l.unitPrice, url: `${swyft.home}/machines/${l.slug}?variant=${variantId}`, image: l.image, qty: l.quantity };
    }),
  fill: {
    cart: '/cart',
    count: async () => JSON.parse(localStorage.getItem('swyft.cart.v2') || '[]').reduce((n: number, l: { quantity: number }) => n + l.quantity, 0),
    clear: async () => {
      localStorage.setItem('swyft.cart.v2', '[]');
      localStorage.removeItem('swyft.shopify_cart_id');
      return true;
    },
    run: async (items) => {
      const read = (): any[] => JSON.parse(localStorage.getItem('swyft.cart.v2') || '[]');
      const tally = () => new Map<string, number>(read().map((l) => [l.shopifyVariantId, l.quantity]));
      const gid = (i: Item) => `gid://shopify/ProductVariant/${i.variantId}`;
      const [lines, before] = [read(), tally()];
      const pages = await Promise.all(items.map(async (i) => (i.variantId ? (await fetch(new URL(i.url).pathname).then((r) => r.text()).catch(() => '')).replaceAll('\\', '') : '')));
      for (const [n, i] of items.entries()) {
        const line = lines.find((l) => l.shopifyVariantId === gid(i));
        if (pages[n]!.match(`ProductVariant/${i.variantId}"[^}]*?"availableForSale":(true|false)`)?.[1] !== 'true') continue;
        if (line) {
          line.quantity += i.qty;
          continue;
        }
        const record = pages[n]!.slice(pages[n]!.indexOf('"product":{"id"'));
        const field = (k: string) => record.match(`"${k}":"([^"$][^"]*)"`)?.[1];
        const sku = i.sku !== i.variantId && { sku: i.sku };
        lines.push({
          productId: field('id'),
          slug: field('slug'),
          name: i.name,
          ...sku,
          category: field('category'),
          ...(i.variant && { selectedVariant: { label: i.variant, ...sku } }),
          quantity: i.qty,
          unitPrice: i.price,
          image: i.image,
          shippingEstimate: field('shippingEstimate'),
          shopifyVariantId: gid(i),
        });
      }
      localStorage.setItem('swyft.cart.v2', JSON.stringify(lines));
      localStorage.removeItem('swyft.shopify_cart_id');
      const frame = document.createElement('iframe');
      frame.style.cssText = 'position:fixed;visibility:hidden';
      frame.src = '/cart';
      if (lines.length) document.body.append(frame);
      for (let n = 0; n < 100 && read().length && !localStorage.getItem('swyft.shopify_cart_id'); n++) await new Promise((r) => setTimeout(r, 100));
      frame.remove();
      const after = tally();
      return items.flatMap((i) => {
        const extra = (after.get(gid(i)) ?? 0) - (before.get(gid(i)) ?? 0);
        const got = Math.max(0, Math.min(i.qty, extra));
        after.set(gid(i), (after.get(gid(i)) ?? 0) - got);
        return got < i.qty ? [{ id: i.id, got }] : [];
      });
    },
  },
  search: (q) => `https://www.google.com/search?q=${encodeURIComponent(`site:swyftrobotics.com ${q}`)}`,
};

const pololu: Vendor = {
  id: 'pololu',
  name: 'Pololu',
  home: 'https://www.pololu.com',
  product: /^\/product\/\d+\/?$/,
  page: 'form[data-product-ui="short_order_form"], #bigorderform',
  css: '#bigorderform td.order_quantity { width: 150px; padding-left: 12px !important; text-align: left !important; white-space: nowrap; }',
  read: async (doc, url) =>
    done({
      ...base('pololu', doc, url),
      breaks: tiers(cells(doc.querySelectorAll('table.pricing tr'))),
      step: Number(text(doc, 'form[action="/cart/add"]').match(/multiples of (\d+)/i)?.[1]) || undefined,
      ...(doc.querySelector('form[action="/cart/add"] button[value="backorder"]') && { stock: 'Backordered' }),
    }),
  find: async (sku) => `https://www.pololu.com/product/${sku}`,
  skuFromUrl: (url) => url.pathname.match(/\/product\/(\d+)/)?.[1] ?? '',
  buyButton: 'form[action="/cart/add"] button[name="submit"], #bigorderform button[name="submit"]',
  picks: (doc) =>
    [...doc.querySelectorAll<HTMLInputElement>('#bigorderform input[name$="[quantity]"]')].flatMap((input) => {
      const qty = () => Math.max(0, Math.floor(Number(input.value)) || 0);
      const row = input.closest('tr')!;
      const a = row.querySelector<HTMLAnchorElement>('td.name a');
      if (!qty() || !a) return [];
      const sku = a.pathname.split('/').pop()!;
      return [{ id: sku, sku, name: a.textContent!.trim().replace(/^#\d+\s+/, ''), price: parsePrice(text(row, 'td.number')), anchor: input, qty, load: () => cached(a.href, () => readUrl(a.href)) }];
    }),
  cartButton: '#submit_check_out',
  async readCart() {
    const doc = location.pathname === '/cart' && !document.hidden ? document : parse(await (await fetch('/cart', { cache: 'no-store' })).text());
    return [...doc.querySelectorAll<HTMLElement>('tr.cart-product')].flatMap((row) => {
      const a = row.querySelector<HTMLAnchorElement>('td.name a');
      const qty = Number(row.querySelector<HTMLInputElement>('input[name$="[quantity]"]')?.value);
      if (!a || !qty) return [];
      return [{
        vendor: 'pololu',
        sku: a.pathname.split('/').pop()!,
        name: text(row, 'td.name').replace(/^#\d+\s+/, ''),
        variant: '',
        variantId: '',
        price: parsePrice(text(row, 'td.price')),
        url: a.href,
        image: row.querySelector<HTMLImageElement>('td.image img')?.src.replace('.110x88.', '.600x480.'),
        stock: Number(text(row, 'td.backorder')) ? 'Backordered' : 'In Stock',
        qty,
      }];
    });
  },
  fill: {
    cart: '/cart',
    count: async () =>
      [...new DOMParser().parseFromString(await (await fetch('/cart', { cache: 'no-store' })).text(), 'text/html').querySelectorAll<HTMLInputElement>('form[action="/cart/update"] input[name$="[quantity]"]')].reduce(
        (n, i) => n + Number(i.value),
        0,
      ),
    clear: async () => {
      const body = new FormData();
      body.set('session_id', new DOMParser().parseFromString(await (await fetch('/cart', { cache: 'no-store' })).text(), 'text/html').querySelector<HTMLInputElement>('input[name="session_id"]')?.value ?? '');
      body.set('submit', 'empty_cart');
      return (await fetch('/cart/update', { method: 'POST', body })).ok;
    },
    add: async (i) => {
      const field = 'input[name="session_id"]';
      const body = new FormData();
      body.set('session_id', document.querySelector<HTMLInputElement>(field)?.value ?? new DOMParser().parseFromString(await (await fetch('/cart')).text(), 'text/html').querySelector<HTMLInputElement>(field)?.value ?? '');
      body.set('product[id]', i.sku);
      body.set('product[quantity]', String(i.qty));
      const res = await fetch('/cart/add', { method: 'POST', body });
      const said = res.ok ? await res.text() : '';
      if (!/Added this item to your cart/i.test(said)) return 0;
      return /reduced to the currently available/i.test(said) ? Math.min(i.qty - 1, Number(said.match(/currently have (\d+) in your cart/i)?.[1]) || 0) : i.qty;
    },
  },
  search: (q) => `https://www.pololu.com/search?query=${encodeURIComponent(q)}`,
};

const amazon: Vendor = {
  id: 'amazon',
  name: 'Amazon',
  home: 'https://www.amazon.com',
  product: /\/(dp|gp\/product)\/[A-Z0-9]{10}/,
  buyButton: '#submit\\.add-to-cart',
  buyStack: true,
  cardButton: 'span.puis-atcb-button, form.add-to-cart-data:not(:has([name="items[1.base][asin]"])) .a-button-primary',
  cardsBeside: true,
  css: '.a-button-stack > .puis-atcb-button ~ button.argo-btn[data-argo-buy] { height: 32px !important; } html.nav-ewc-persistent-hover > [data-argo] { right: 130px !important; }',
  cardUrl(buy) {
    const asin =
      buy.closest('form.add-to-cart-data')?.querySelector<HTMLInputElement>('[name="items[0.base][asin]"]')?.value ??
      (buy.matches('.puis-atcb-button') && buy.closest<HTMLElement>('[data-asin]:not([data-asin=""])')?.dataset.asin);
    return asin ? `https://www.amazon.com/dp/${asin}` : undefined;
  },
  cardItem(buy) {
    const url = amazon.cardUrl!(buy);
    const p13n = buy.closest('form.add-to-cart-data');
    const card = p13n ? p13n.closest('.a-fixed-left-grid') : buy.closest('[data-asin]:not([data-asin=""]):has(img)');
    const title = card && text(card, p13n ? '[class*="line-clamp"]' : 'a h2 span');
    const brand = p13n || !card ? '' : text(card, 'h2');
    const name = title && (title.includes(brand) ? title : `${brand} ${title}`);
    if (!url || !name) return null;
    return {
      vendor: 'amazon',
      sku: url.slice(-10),
      name,
      variant: '',
      variantId: '',
      price: parsePrice(p13n ? text(card, '.a-price .a-offscreen') : (buy.closest<HTMLElement>('[data-csa-c-price-to-pay]')?.dataset.csaCPriceToPay ?? null)),
      url,
      image: card.querySelector('img')?.src,
      stock: 'In Stock',
      qty: 1,
    };
  },
  skuFromUrl: (url) => url.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/)?.[1] ?? '',
  async read(doc, url) {
    const sku = doc.querySelector<HTMLInputElement>('input#ASIN')?.value || amazon.skuFromUrl!(url);
    return done({
      ...base('amazon', doc, url),
      sku,
      name: text(doc, '#productTitle'),
      variant: [...doc.querySelectorAll('[id^="inline-twister-expanded-dimension-text-"], #twister .selection')].map((e) => e.textContent!.trim()).filter(Boolean).join(', '),
      price: parsePrice(text(doc, '#corePrice_feature_div .a-offscreen') || text(doc, '#apex_desktop .a-price .a-offscreen')),
      stock: text(doc, '#availability span') || undefined,
      image: doc.querySelector<HTMLImageElement>('#landingImage')?.src,
      url: `https://www.amazon.com/dp/${sku}`,
    });
  },
  cartButton: '#sc-buy-box-ptc-button',
  async readCart() {
    return [...document.querySelectorAll<HTMLElement>('#sc-active-cart [data-asin][data-quantity]')].map((row) => ({
      vendor: 'amazon',
      sku: row.dataset.asin!,
      name: text(row, '.sc-product-title .a-truncate-full') || text(row, '.sc-product-title'),
      variant: '',
      variantId: '',
      price: parsePrice(row.dataset.price ?? null),
      url: `https://www.amazon.com/dp/${row.dataset.asin}`,
      image: row.querySelector<HTMLImageElement>('img.sc-product-image')?.src,
      stock: text(row, '.sc-product-availability') || undefined,
      qty: Number(row.dataset.quantity) || 1,
    }));
  },
  fill: {
    cart: '/gp/cart/view.html',
    count: async () => parseInt(new DOMParser().parseFromString(await (await fetch('/gp/cart/view.html', { cache: 'no-store' })).text(), 'text/html').querySelector('#nav-cart-count')?.textContent ?? '') || 0,
    clear: async () => {
      for (let n = 0; n < 100; n++) {
        const doc = new DOMParser().parseFromString(await (await fetch('/gp/cart/view.html', { cache: 'no-store' })).text(), 'text/html');
        if (!doc.querySelector('#nav-cart-count')) return false;
        const form = doc.querySelector<HTMLFormElement>('#activeCartViewForm');
        const del = form?.querySelector<HTMLInputElement>('#sc-active-cart input[name^="submit.delete-active."]');
        if (!form || !del) return !doc.querySelector('#sc-active-cart [data-asin][data-quantity]');
        if (!(await fetch(form.getAttribute('action')!, { method: 'POST', body: new URLSearchParams(new FormData(form, del) as never) })).ok) return false;
      }
      return false;
    },
    add: async (i) => {
      const get = async (url: string, init?: RequestInit) => {
        for (let n = 0; ; n++) {
          const res = await fetch(url, init);
          if (res.status !== 503 || n === 2) return res;
          await new Promise((r) => setTimeout(r, 1500));
        }
      };
      const doc = new DOMParser().parseFromString(await (await get(`/dp/${i.sku}`)).text(), 'text/html');
      const field = (name: string) => doc.querySelector<HTMLInputElement>(`#addToCart [name="${name}"]`)?.value ?? '';
      const units = (d: Document) => parseInt(d.querySelector('#nav-cart-count')?.textContent ?? '') || 0;
      if (!field('items[0.base][offerListingId]')) return 0;
      const res = await get(`/cart/add-to-cart?discoveredAsins.0=${i.sku}`, {
        method: 'POST',
        body: new URLSearchParams({
          'anti-csrftoken-a2z': field('anti-csrftoken-a2z'),
          clientName: field('clientName'),
          'items[0.base][asin]': i.sku,
          'items[0.base][offerListingId]': field('items[0.base][offerListingId]'),
          'items[0.base][quantity]': String(i.qty),
        }),
      });
      return res.ok ? units(new DOMParser().parseFromString(await res.text(), 'text/html')) - units(doc) : 0;
    },
  },
  search: (q) => `https://www.amazon.com/s?k=${encodeURIComponent(q)}`,
};

async function mcGet(path: string) {
  const at = [...document.scripts].map((s) => s.src.match(/\/mv\d+\//)?.[0]).find(Boolean);
  if (!at) throw new Error('McMaster page not loaded');
  const res = await fetch(at + path, { signal: AbortSignal.timeout(15000) });
  if (res.status !== 403) return res.ok ? res.json() : null;
  await fetch(`${at}TokenAuthorization.aspx`, { method: 'POST' });
  return getJson(at + path);
}

const mcStock = (t = '') => (/not available/i.test(t) ? 'Out Of Stock' : /week|month/i.test(t) ? t.replace(/^delivers (by |in )?(.)/i, (_, _by, c) => c.toUpperCase()) : /\b(delivers|ships)\b/i.test(t) ? 'In Stock' : undefined);

const mcUrl = (path: string, choices: string[] = []) => `https://www.mcmaster.com/${path}/${choices.length ? `?${new URLSearchParams(choices.map((c) => ['choice', c]))}` : ''}`;

const mcPicked = (root: Element) => [...root.querySelectorAll('[class*="_specChoice_"] [class*="_isSelected_"]')].map((e) => tidy(e.textContent));

const mcChoices = (info: any): any[] => [...(info?.easyToOrderModel?.componentSpecSpecChoices ?? []), ...(info?.easyToOrderModel?.enumeratedRangeSpecChoices ?? [])];

const mcInfo = (sku: string, part = '', choices: string[][] = []) =>
  mcGet(`WebParts/OrderServer/ProductOrderInfo.aspx?partNumber=${sku}&clientNavigationEvents=${encodeURIComponent(JSON.stringify([
    { type: 'ORDERINGMASTERPARTNUMBER', selectionType: 'SELECTION', values: { entities: sku, preselectedComponentPartNumber: part } },
    ...choices.map((entities) => ({ type: 'CHOICEPARAMETER', selectionType: 'SELECTION', values: { entities } })),
  ]))}`);

export function mcmasterPart(info: any, image?: string, lean?: boolean): Found | null {
  const p = info?.pricingData;
  const open = info?.easyToOrderModel?.areAllDiscreteSelectionsMade === false;
  if (open ? lean : !p?.shouldShowPrice) return null;
  const chosen = mcChoices(info).flatMap((g) => g.specChoiceParameters.filter((c: any) => c.isSelected).map((c: any) => ({ text: tidy(c.displayName.fullText), unit: g.displayName.fullText.split(', ')[1], ids: c.attrValueIds as string[] })));
  const own = info.componentPartNumberForFriendlyUrl;
  const per = p.price.replace(/^\$[\d,.]+\s*/, '');
  return {
    vendor: 'mcmaster',
    sku: own || info.partNumber,
    name: `${info.parentDescription}, ${info.suffixDescription}`,
    variant: [...chosen.map((c) => [c.text, c.unit].filter(Boolean).join(' ')), !open && per !== 'each' && per].filter(Boolean).join(', '),
    variantId: own ? '' : chosen.map((c) => c.ids.join('.')).join(','),
    price: open ? null : parsePrice(p.price.match(/\$[\d,.]+/)?.[0]),
    breaks: tiers(p.priceLevels.map((l: any) => [l.QuantityRangeMessage, l.PriceMessage])),
    url: own ? mcUrl(`${info.partNumber}-${own}`) : mcUrl(info.partNumber, chosen.map((c) => c.text)),
    image: image && `https://www.mcmaster.com${image}`,
    stock: open ? 'Needs options' : info.productStatusDat?.doNotOrderOverrideInd ? 'Out Of Stock' : mcStock(info.deliveryMessage),
    qty: 1,
  };
}

export const mcmasterCart = (lines: any[]): Found[] =>
  lines.filter((l) => mcmaster.skuPrefix!.test(l.PartNumber ?? '')).map((l) => {
    const choices: string[] = (l.InlineSpecChoices?.InlineAttributes ?? []).flatMap((a: any) => a.Values.filter((c: any) => c.IsSelected).map((c: any) => tidy(c.Text)));
    const unit = tidy(l.UnitOfMeasure).toLowerCase().replace(/ each$/, '');
    return {
      vendor: 'mcmaster',
      sku: l.PartNumber.toUpperCase(),
      name: [l.Title, l.Details].filter(Boolean).join(', '),
      variant: [...choices, unit !== 'each' && `per ${unit}`].filter(Boolean).join(', '),
      variantId: '',
      price: parsePrice(l.UnitPrice),
      url: mcUrl(l.PartNumber.toUpperCase(), choices),
      image: l.Image?.Src && `https://www.mcmaster.com${l.Image.Src}`,
      stock: mcStock(l.ShippingCommitment),
      qty: Number(l.Quantity) || 1,
    };
  });

let mcTab: Promise<number> | undefined;
let mcDone: ReturnType<typeof setTimeout>;
export const keepMcmaster = (tab: number) => void mcTab?.then((t) => t === tab && (clearTimeout(mcDone), (mcTab = undefined)));

const mcmaster: Vendor = {
  id: 'mcmaster',
  name: 'McMaster-Carr',
  home: 'https://www.mcmaster.com',
  product: /^\/\d+[A-Z]\d+(-\d+[A-Z]\d+)?\/?$/i,
  skuPrefix: /^\d{4,5}[A-Z]\d{1,4}$/i,
  skuFromUrl: (url) => url.pathname.match(/(\d+[A-Z]\d+)\/?$/i)?.[1]?.toUpperCase() ?? '',
  buyButton: 'button[class*="addToOrderButton"]',
  cardButton: 'button[class*="_atoButton_"]',
  cardUrl(buy) {
    const tile = buy.closest('[class*="combinedTile"]');
    if (tile) return tile.querySelector<HTMLAnchorElement>('a[href]')?.href;
    const box = buy.closest('[class*="_orderBox_"]');
    const a = box?.querySelector<HTMLAnchorElement>('a[class*="productDetailLink"]');
    return a ? mcUrl(a.pathname.replaceAll('/', ''), mcPicked(box!)) : undefined;
  },
  cartButton: '.order-pad-right-side input[type="submit"], .order-pad-place-order',
  css: '[class*="_inset_"] > .argo-btn { height: 30px !important; margin-left: 0 !important; }',
  read(doc, url) {
    const at = mcUrl(url.pathname.replaceAll('/', '').toUpperCase(), mcPicked(doc.querySelector('[data-detail-container]') ?? doc.body));
    return cached(at, () => mcmaster.quick!(new URL(at), true));
  },
  async quick(url, lean) {
    const [main, part] = url.pathname.toUpperCase().match(/\d+[A-Z]\d+/g) ?? [];
    if (!main) return null;
    const [info, content] = await Promise.all([mcInfo(main, part), mcGet(`Navigate/ProductContent.aspx?partNumber=${main}`).catch(() => null)]);
    const image = content?.displayImage?.sourcePath;
    if (!part && !image) {
      const hit = (await mcGet(`Search/WebSrchEng.aspx?inpArgTxt=${main}&useComponentPNSearch=true&usePNDescSearch=true`).catch(() => null))?.[0]?.Response;
      if (hit?.ComponentPartNumber && hit.PartNbr !== main) return mcmaster.quick!(new URL(mcUrl(`${hit.PartNbr}-${hit.ComponentPartNumber}`)), lean);
    }
    const picked = url.searchParams.getAll('choice');
    const ids = part ? [] : mcChoices(info).flatMap((g) => g.specChoiceParameters.filter((c: any) => picked.includes(tidy(c.displayName.fullText))).slice(0, 1).map((c: any) => c.attrValueIds));
    return mcmasterPart(ids.length ? await mcInfo(main, '', ids) : info, image, lean);
  },
  async readCart() {
    const { OrderModel } = await mcGet('WebParts/OrderServer/OrderPadWebPart.aspx?cntnridtxt=MainContent&utcOffset=0&mixedworld=true&useEs6=true');
    return pooled(mcmasterCart(OrderModel.Lines), 4, async (p) => ({ ...p, ...(await mcmaster.quick!(new URL(p.url), true).catch(() => null)), qty: p.qty }));
  },
  async recheck(i, asked) {
    const at = URL.parse(i.url);
    const url = i.sku && (!at || mcmaster.skuFromUrl!(at) !== i.sku.toUpperCase()) ? mcmaster.search(i.sku) : i.url;
    const ask = (tab: number) => browser.tabs.sendMessage(tab, { type: 'read', url }).catch(() => undefined);
    for (const t of await browser.tabs.query({ url: 'https://www.mcmaster.com/*', frozen: false })) {
      const r = await ask(t.id!);
      if (r !== undefined) return r;
    }
    if (i.price != null && !asked) return null;
    mcTab ??= browser.tabs.create({ url: mcmaster.home, active: false }).then((t) => t.id!);
    const tab = await mcTab;
    clearTimeout(mcDone);
    mcDone = setTimeout(() => ((mcTab = undefined), void browser.tabs.remove(tab).catch(() => {})), 15000);
    for (let tries = 0; tries < 30; tries++) {
      const r = await ask(tab);
      if (r !== undefined) return r;
      await new Promise((ok) => setTimeout(ok, 500));
    }
    return null;
  },
  fill: {
    cart: '/order/',
    count: async () => {
      let at: string | undefined;
      for (let n = 0; n < 150 && !at; n++) {
        at = [...document.scripts].map((s) => s.src.match(/\/mv\d+\//)?.[0]).find(Boolean);
        if (!at) await new Promise((r) => setTimeout(r, 100));
      }
      const { metaData } = await (await fetch(`${at}WebParts/OrderHistory/OrderNotifWebPart.aspx`, { cache: 'no-store' })).json();
      return metaData.reduce((n: number, l: { mQuantity: string }) => n + Number(l.mQuantity), 0);
    },
    clear: async () => {
      const at = [...document.scripts].map((s) => s.src.match(/\/mv\d+\//)?.[0]).find(Boolean);
      const get = async (path: string) => (await fetch(`${at}WebParts/${path}`, { cache: 'no-store' })).json();
      const { metaData } = await get('OrderHistory/OrderNotifWebPart.aspx');
      const order = await get('OrderServer/GetOrderIdAndTimestamp.aspx');
      let seq = order.TimestampTicks;
      for (const line of metaData) {
        const res = await fetch(`${at}WebParts/OrderServer/DeleteLine.aspx?ordId=${order.Id}&updateSeq=${seq}&ordLnSeqTxt=${line.mCO_LN_SEQ}`);
        if (!res.ok) return false;
        seq = (await res.json()).LastUpdateTimestamp;
      }
      return true;
    },
    run: async (items) => {
      const at = [...document.scripts].map((s) => s.src.match(/\/mv\d+\//)?.[0]).find(Boolean);
      const get = async (path: string) => (await fetch(`${at}WebParts/${path}`, { cache: 'no-store' })).json();
      const belongs = (i: Item) => {
        const [, main, part] = i.url.toUpperCase().match(/\/(\w+)-(\w+)\/?$/) ?? [];
        return part === i.sku.toUpperCase() ? main : undefined;
      };
      const events = (i: Item) =>
        encodeURIComponent(JSON.stringify([
          { type: 'ORDERINGMASTERPARTNUMBER', selectionType: 'SELECTION', values: { entities: belongs(i) ?? i.sku, preselectedComponentPartNumber: belongs(i) ? i.sku : '' } },
          ...(i.variantId ? i.variantId.split(',') : []).map((ids) => ({ type: 'CHOICEPARAMETER', selectionType: 'SELECTION', values: { entities: ids.split('.') } })),
        ]));
      const refused = async (i: Item, again = true): Promise<string | undefined> => {
        const res = await fetch(`${at}WebParts/OrderServer/ProductOrderInfo.aspx?partNumber=${belongs(i) ?? i.sku}&clientNavigationEvents=${events(i)}`);
        if (res.status === 403 && again) {
          await fetch(`${at}TokenAuthorization.aspx`, { method: 'POST' });
          return refused(i, false);
        }
        const info = res.ok ? await res.json() : {};
        const { pricingData: p, easyToOrderModel: model } = info;
        if (model?.areAllDiscreteSelectionsMade === false) return model.specChoiceErrorMessage || 'Choose its options first.';
        if (/each$/.test(p?.price) && !/each/i.test(info.unitOfMeasure)) return 'Add it from its own page.';
        return p?.shouldShowPrice && !info.productStatusDat?.doNotOrderOverrideInd ? undefined : '';
      };
      const [{ metaData }, known] = await Promise.all([get('OrderHistory/OrderNotifWebPart.aspx'), Promise.all(items.map((i) => refused(i)))]);
      const failed: { id: string; why?: string }[] = [];
      for (const [n, i] of items.entries()) {
        const line = !i.variantId && metaData.find((l: { mProdNum: string }) => l.mProdNum.toUpperCase() === i.sku.toUpperCase());
        let ok = known[n] === undefined;
        if (ok && line) {
          const order = await get('OrderServer/GetOrderIdAndTimestamp.aspx');
          ok = (await fetch(`${at}WebParts/OrderServer/UpdateLine.aspx?ordId=${order.Id}&ordLnSeqTxt=${line.mCO_LN_SEQ}&partNbrTxt=${line.mProdNum}&qtyTxt=${(line.mQuantity = Number(line.mQuantity) + i.qty)}&updateSeq=${order.TimestampTicks}`)).ok;
        } else if (ok) {
          const res = await fetch(`${at}WebParts/OrderServer/AddNewOrderLine.aspx?quantity=${i.qty}&clientNavigationEvents=${events(i)}`);
          ok = res.ok && !!(await res.json()).quantityOrdered;
        }
        if (!ok) failed.push({ id: i.id, why: known[n] });
      }
      return failed;
    },
  },
  search: (q) => `https://www.mcmaster.com/${encodeURIComponent(q)}`,
};

const REEL_FEE = 700;

const digikeyRows = (doc: Document) => cells(doc.querySelectorAll('[data-testid="price-selection-table"] tbody tr'));
const count = (s = '') => parseInt(s.replace(/,/g, ''));

async function digikeyPage(url: string) {
  const get = (u: string) => fetch(u).then((r) => r.text());
  const [tab] = browser.tabs ? await browser.tabs.query({ url: 'https://www.digikey.com/*', discarded: false, frozen: false }) : [];
  return parse((tab ? (await browser.scripting.executeScript({ target: { tabId: tab.id! }, func: get, args: [url] }))[0]?.result : await get(url)) ?? '');
}

function digikeyRead(doc: Document, url: URL, sku?: string, row = 0) {
  const b = base('digikey', doc, url);
  const ld = jsonLd(doc);
  const about = ld.description ?? text(doc, '[track-data="ref_page_event=Copy Short Description"]');
  const maker = ld.brand?.name ?? text(doc, '[track-data="ref_page_event=Copy Manufacturer"]');
  const flat = (s = '') => s.replace(/\(.*?\)|[^a-z]/gi, '').toLowerCase();
  const parts = [...doc.querySelectorAll('[track-data="ref_page_event=Copy Report Part Number"]')].map((e) => {
    const [number = '', label = ''] = (e.textContent ?? '').split(' - ');
    return { sku: number.trim(), label: label.trim() };
  });
  const groups = [...doc.querySelectorAll('[data-testid="pricing-group"]')].map((g) => {
    const rows = cells(g.querySelectorAll('tbody tr'));
    return { name: flat(g.firstElementChild?.textContent ?? ''), first: parsePrice(rows[0]?.[1]), from: count(rows[0]?.[0]) || Infinity, breaks: tiers(rows) };
  });
  const chosen = digikeyRows(doc)[row];
  const low = groups.reduce<(typeof groups)[number] | undefined>((a, g) => (a && a.from <= g.from ? a : g), undefined);
  const part = parts.find((p) => p.label && (sku ? p.sku.toUpperCase() === sku.toUpperCase() : chosen?.[0] ? flat(p.label) === flat(chosen[0]) : low?.name.startsWith(flat(p.label)))) ?? (parts.length === 1 ? parts[0] : undefined);
  if (sku && parts.length && !part) return null;
  const reel = /digi-reel/i.test(part?.label ?? '');
  const group = part ? groups.find((g) => (reel ? g.name.includes('digireel') : g.name.startsWith(flat(part.label)))) : groups.length === 1 ? groups[0] : undefined;
  const box = text(doc, '[data-testid="price-procurement"]');
  const step = count(box.match(/multiple of ([\d,]+)/i)?.[1]);
  return done({
    ...b,
    sku: part?.sku ?? b.sku,
    variant: part?.label ?? '',
    name: [maker, about && !about.includes(b.name) ? `${b.name} ${about}` : about || b.name].filter(Boolean).join(' '),
    price: reel ? (group?.first ?? null) : ((!part || flat(chosen?.[0]) === flat(part.label) ? parsePrice(chosen?.[2]) : null) ?? group?.first ?? (part ? null : b.price)),
    ...(reel && { fee: REEL_FEE }),
    breaks: group?.breaks,
    ...(step && { step }),
    stock: b.stock === 'In Stock' || /In-Stock: [1-9]/.test(box) ? 'In Stock' : groups.length ? 'Backordered' : 'Out Of Stock',
    image: b.image && !/\/Images\/Header\//i.test(b.image) ? new URL(b.image, url).href : undefined,
  });
}

const digikey: Vendor = {
  id: 'digikey',
  name: 'DigiKey',
  home: 'https://www.digikey.com',
  product: /\/products\/detail\//,
  buyButton: '[data-testid="add-to-cart-btn"]',
  cardButton: '[data-testid="associations-quantity-input-adornment"] button',
  qty: (doc) => count(digikeyRows(doc)[0]?.[1]) || Number(doc.querySelector<HTMLInputElement>('#quantity-input')?.value) || cells(doc.querySelectorAll('[data-testid="pricing-group"] tbody tr')).map((r) => count(r[0])).sort((a, b) => a - b)[0] || 1,
  extras: (doc) =>
    digikeyRows(doc).slice(1).flatMap((r, n) => {
      const p = digikeyRead(doc, new URL(location.href), undefined, n + 1);
      return p ? [{ id: p.sku, sku: p.sku, name: `${p.name} (${p.variant})`, price: p.price, anchor: doc.querySelector('[data-testid="price-selection-table"]')!, qty: () => count(r[1]) || 1, load: async () => p }] : [];
    }),
  cartButton: '#primaryButtonRight',
  css: '.MuiGrid-direction-xs-row-reverse:has(> * > * > [data-argo-buy]) { align-items: flex-start }',
  read: async (doc, url) => digikeyRead(doc, url),
  quick: async (url) => digikeyRead(await digikeyPage(url.href), url),
  linked: (i) => !!i.sku,
  link: (items) => `https://www.digikey.com/classic/ordering/fastadd.aspx?${items.map((i, n) => `part${n + 1}=${encodeURIComponent(i.sku)}&qty${n + 1}=${i.qty}`).join('&')}`,
  async recheck(i) {
    const sku = /-ND$/i.test(i.sku ?? '') ? i.sku! : '';
    const doc = await digikeyPage(i.url || digikey.search(i.sku ?? ''));
    const at = i.url || (doc.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '');
    return digikey.product.test(at) ? (digikeyRead(doc, new URL(at), sku) ?? (i.url && doc.querySelector('[track-data="ref_page_event=Copy Report Part Number"]') ? {} : null)) : null;
  },
  async readCart() {
    return [...document.querySelectorAll<HTMLInputElement>('input[name$="].PartNumber"]')].map((i) => {
      const field = (k: string) => document.querySelector<HTMLInputElement>(`[name="${i.name.replace('PartNumber', k)}"]`)?.value ?? '';
      let maker = '';
      try {
        maker = JSON.parse(field('GTMDetailTag')).item_brand_name ?? '';
      } catch {}
      const reel = /digi-reel/i.test(field('FriendlyPackTypeCode'));
      const [price, qty] = [parsePrice(field('UnitPrice')), Number(field('Quantity')) || 1];
      return {
        vendor: 'digikey',
        sku: i.value,
        name: [maker, field('ManufacturerPartNumber'), field('Description')].filter(Boolean).join(' ') || i.value,
        variant: field('FriendlyPackTypeCode'),
        variantId: '',
        price: reel && price != null ? price - REEL_FEE / qty : price,
        ...(reel && { fee: REEL_FEE }),
        url: i.closest('tr')?.querySelector<HTMLAnchorElement>('a[href*="/products/detail/"]')?.href ?? '',
        image: field('LargeImageUrl') ? `https:${field('LargeImageUrl')}` : undefined,
        stock: Number(field('BackorderQuantity')) > 0 ? 'Backordered' : 'In Stock',
        qty,
      };
    });
  },
  fill: {
    cart: '/ordering/shoppingcart',
    count: async () => {
      const field = 'input[name="__RequestVerificationToken"]';
      const token = document.querySelector<HTMLInputElement>(field)?.value ?? new DOMParser().parseFromString(await (await fetch('/ordering/shoppingcart')).text(), 'text/html').querySelector<HTMLInputElement>(field)?.value;
      const doc = new DOMParser().parseFromString(await (await fetch(`/ordering/ShoppingCart/GetDetails?__RequestVerificationToken=${encodeURIComponent(token ?? '')}`, { cache: 'no-store' })).text(), 'text/html');
      return [...doc.querySelectorAll<HTMLInputElement>('input[name$="].PartNumber"]')].reduce((n, i) => n + Number(doc.querySelector<HTMLInputElement>(`[name="${i.name.replace('PartNumber', 'Quantity')}"]`)?.value), 0);
    },
    clear: async () => {
      const field = 'input[name="__RequestVerificationToken"]';
      const token = document.querySelector<HTMLInputElement>(field)?.value ?? new DOMParser().parseFromString(await (await fetch('/ordering/shoppingcart')).text(), 'text/html').querySelector<HTMLInputElement>(field)?.value ?? '';
      const doc = new DOMParser().parseFromString(await (await fetch(`/ordering/ShoppingCart/GetDetails?__RequestVerificationToken=${encodeURIComponent(token)}`, { cache: 'no-store' })).text(), 'text/html');
      const body = new URLSearchParams({ __RequestVerificationToken: token });
      for (const i of doc.querySelectorAll<HTMLInputElement>('input[name$="].ItemSeq"]')) body.append('ids', i.value);
      return !body.has('ids') || (await (await fetch('/ordering/ShoppingCart/DeleteDetail', { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest' }, body })).json()).BaseSuccess;
    },
    run: async (items) => {
      const field = 'input[name="__RequestVerificationToken"]';
      const token = document.querySelector<HTMLInputElement>(field)?.value ?? new DOMParser().parseFromString(await (await fetch('/ordering/shoppingcart')).text(), 'text/html').querySelector<HTMLInputElement>(field)?.value ?? '';
      const body = new URLSearchParams({ __RequestVerificationToken: token });
      for (const [n, i] of items.entries()) for (const [k, v] of Object.entries({ quantity: i.qty, partNumber: i.sku, cRef: '' })) body.set(`details[${n}][${k}]`, String(v));
      body.set('overrideUpsell', 'true');
      const res = await fetch('/ordering/Shoppingcart/AddParts', { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest' }, body });
      const results: { RequestSeq: number; ReturnValue: number; ErrorMessage?: string; GTMDetailTag: string }[] = res.ok ? ((await res.json()).partResults ?? []) : [];
      return items.flatMap((i, n) => {
        const r = results.find((r) => r.RequestSeq === n);
        if (r?.ReturnValue !== 1) return [{ id: i.id, why: r?.ErrorMessage }];
        return JSON.parse(r.GTMDetailTag).price > 0 ? [] : [{ id: i.id, why: 'no longer sold' }];
      });
    },
  },
  search: (q) => `https://www.digikey.com/en/products/result?keywords=${encodeURIComponent(q)}`,
};

const mouserSku = (r: HTMLElement) => r.dataset.partnumber!.replaceAll('&amp;', '&');

const mouser: Vendor = {
  id: 'mouser',
  name: 'Mouser',
  home: 'https://www.mouser.com',
  product: /\/ProductDetail\//i,
  buyButton: '#btnBuy',
  qty: (doc) => Math.floor(Number(doc.querySelector<HTMLInputElement>('#BuyQty')?.value)) || Number(text(doc, '#minmultdisplaytext').match(/Minimum:\s*([\d,]+)/)?.[1]?.replace(/,/g, '')) || 1,
  cardButton: 'button[id^="btnBuy_"]',
  cardsBeside: true,
  cartButton: 'button.lnkSubmit',
  async read(doc, url) {
    const b = base('mouser', doc, url);
    const ticked = doc.querySelector<HTMLInputElement>('#BuyPackMouseReel:checked');
    const reel = ticked?.labels?.[0]?.checkVisibility?.() !== false && ticked;
    return done({
      ...b,
      sku: b.sku || text(doc, '#spnMouserPartNumFormattedForProdInfo'),
      name: [b.name, text(doc, '#spnDescription')].filter(Boolean).join(' '),
      image: /no-image/i.test(b.image ?? '') ? undefined : b.image,
      stock: b.stock === 'Out Of Stock' && doc.querySelector('#btnBuy') ? (/digital delivery/i.test(doc.body.textContent ?? '') ? 'In Stock' : 'Backordered') : b.stock,
      breaks: tiers(cells(doc.querySelectorAll('tr[data-testid="PricingTablePriceBreakRow"]'))),
      url: url.href,
      ...(reel && { variant: 'MouseReel', variantId: 'MouseReel', fee: parsePrice(reel.labels?.[0]?.textContent?.match(/\$[\d.]+/)?.[0]) ?? REEL_FEE }),
    });
  },
  async readCart() {
    const doc = parse(await (await fetch('/Cart/', { cache: 'no-store' })).text());
    return [...doc.querySelectorAll<HTMLElement>('tr[data-partnumber]:not(.row-error)')].map((r) => {
      const field = (id: string) => r.querySelector<HTMLInputElement>(`[id^="${id}_"]`)?.value;
      const src = r.querySelector('img.cart-image')?.getAttribute('src') ?? '';
      const qty = Number(r.querySelector<HTMLInputElement>('input[name$=".Quantity"]')?.value) || 1;
      const reel = r.querySelector<HTMLSelectElement>('select[name$=".SelecteMouseReelID"]')?.value === 'MouseReel';
      const price = parsePrice(text(r, '[data-name="UnitPrice"] .col-sm-12'));
      return {
        vendor: 'mouser',
        sku: mouserSku(r),
        name: tidy([field('hiddenBrand'), field('hiddenManufacturerPartNumber'), r.querySelector('.col-desc .col-sm-12')?.firstChild?.textContent].join(' ')),
        variant: reel ? 'MouseReel' : '',
        variantId: reel ? 'MouseReel' : '',
        ...(reel && { fee: REEL_FEE }),
        price: reel && price != null ? price - REEL_FEE / qty : price,
        url: new URL(r.querySelector('a[href*="/ProductDetail/"]')?.getAttribute('href') ?? '', location.origin).href,
        image: src && !/no-image/i.test(src) && ![...document.querySelectorAll('img')].some((i) => i.getAttribute('src') === src && i.complete && !i.naturalWidth) ? new URL(src.replace('/sm/', '/lrg/'), location.origin).href : undefined,
        qty,
      };
    });
  },
  async recheck(i) {
    const p = i.variantId ? await readUrl(i.url) : null;
    return p && { price: p.price, breaks: p.breaks, stock: p.stock };
  },
  extrasButton: '#btnBuySelected_ia',
  bought: (doc) =>
    [...doc.querySelectorAll<HTMLInputElement>('tr[data-partnumber] input[id$="_chkSelect"]:checked')].flatMap((cb) => {
      const tr = cb.closest<HTMLElement>('tr')!;
      const a = tr.querySelector<HTMLAnchorElement>('a[href*="/ProductDetail/"]');
      if (!a) return [];
      return [{
        id: a.href,
        sku: tr.dataset.partnumber ? mouserSku(tr) : '',
        name: cb.getAttribute('aria-label') ?? '',
        price: null,
        anchor: tr,
        qty: () => Math.max(1, Math.floor(Number(tr.querySelector<HTMLInputElement>('input.buy-input')?.value)) || 1),
        load: () => cached(a.href, () => readUrl(a.href)),
      }];
    }),
  fill: {
    cart: '/Cart/',
    count: async () =>
      [...new DOMParser().parseFromString(await (await fetch('/Cart/', { cache: 'no-store' })).text(), 'text/html').querySelectorAll<HTMLInputElement>('tr[data-partnumber]:not(.row-error) input[name$=".Quantity"]')].reduce(
        (n, i) => n + Number(i.value),
        0,
      ),
    clear: async () => {
      const doc = new DOMParser().parseFromString(await (await fetch('/Cart/', { cache: 'no-store' })).text(), 'text/html');
      const token = doc.querySelector<HTMLInputElement>('form#cart-form input[name="__RequestVerificationToken"]')?.value;
      return !!token && (await fetch('/Cart/Cart/DeleteCart', { method: 'POST', body: new URLSearchParams({ __RequestVerificationToken: token }) })).ok;
    },
    run: async (items) => {
      const cart = async () => new DOMParser().parseFromString(await (await fetch('/Cart/', { cache: 'no-store' })).text(), 'text/html');
      const number = (r: HTMLElement) => r.dataset.partnumber!.replaceAll('&amp;', '&');
      const row = (sku: string, error = false) => [...page.querySelectorAll<HTMLElement>('tr[data-partnumber]')].find((r) => number(r) === sku && r.classList.contains('row-error') === error);
      const reeled = (sku: string) => row(sku)?.querySelector<HTMLSelectElement>('select[name$=".SelecteMouseReelID"]')?.value === 'MouseReel';
      let page = await cart();
      const had = new Set([...page.querySelectorAll<HTMLElement>('tr[data-partnumber]:not(.row-error)')].map(number));
      const failed: { id: string; why?: string }[] = [];
      for (const i of items) {
        const form = page.querySelector<HTMLFormElement>('form[action*="AddCartItem"]');
        if (!form) {
          failed.push({ id: i.id });
          continue;
        }
        const data = new FormData(form);
        data.set('PartNumber', i.sku);
        data.set('Qty', String(i.qty));
        page = new DOMParser().parseFromString(await (await fetch(form.getAttribute('action')!, { method: 'POST', body: data })).text(), 'text/html');
        const line = row(i.sku);
        if (line && i.variantId === 'MouseReel' && !reeled(i.sku)) {
          const token = page.querySelector<HTMLInputElement>('form#cart-form input[name="__RequestVerificationToken"]')?.value ?? '';
          const qty = line.querySelector<HTMLInputElement>('input[name$=".Quantity"]')?.value;
          await fetch(`/Cart/Cart/UpdateCartItem?cartItemId=${line.dataset.itemid}&quantity=${qty}&isPartialReelChecked=false&updateMouseReelOption=true&custPartNum=`, { method: 'POST', body: new URLSearchParams({ __RequestVerificationToken: token }) });
          page = await cart();
        }
        if (!row(i.sku) || (i.variantId === 'MouseReel' && !reeled(i.sku))) failed.push({ id: i.id, why: row(i.sku, true)?.nextElementSibling?.textContent?.replace(/\s+/g, ' ').trim() });
      }
      const token = page.querySelector<HTMLInputElement>('form#cart-form input[name="__RequestVerificationToken"]')?.value ?? '';
      for (const r of page.querySelectorAll<HTMLElement>('tr.row-error[data-itemid]'))
        if (!had.has(number(r)) && items.some((i) => i.sku === number(r))) await fetch(`/Cart/Cart/DeleteCartItem?cartItemId=${r.dataset.itemid}`, { method: 'POST', body: new URLSearchParams({ __RequestVerificationToken: token }) });
      return failed;
    },
  },
  search: (q) => `https://www.mouser.com/c/?q=${encodeURIComponent(q)}`,
};

const graingerSku = (buy: Element) => buy.closest('form')?.querySelector<HTMLElement>('input[data-testid^="input-qty-"]')?.dataset.testid!.slice(10);
const graingerLink = (sku: string) => [...document.querySelectorAll<HTMLAnchorElement>(`a[href*="-${sku}"]`)].filter((a) => a.pathname.endsWith(`-${sku}`));
const graingerPack = (e?: Element | null) => e?.textContent?.match(/pkg\. of (\d+)/)?.[0].replace(/\D+(\d+)/, '$1-pack') ?? '';

const grainger: Vendor = {
  id: 'grainger',
  name: 'Grainger',
  home: 'https://www.grainger.com',
  product: /^\/product\//,
  async read(doc, url) {
    const data = [...doc.scripts].map((e) => e.text).join('');
    const s = data.match(/"stockStatus":"([A-Z][a-z]\w+)"/)?.[1];
    const gone = s === 'Discontinued' || data.includes('"isItemRestricted":true');
    const p = base('grainger', doc, url);
    return done({ ...p, variant: graingerPack(doc.querySelector(`[data-testid="pricing-component-${p.sku}"]`)?.parentElement), stock: gone ? 'Out Of Stock' : stockFrom(stock(s)) });
  },
  buyButton: '[data-testid^="button-add-to-cart"], button.add-to-cart__button[data-code]',
  buyStack: true,
  qty: (doc) => Math.floor(Number([...doc.querySelectorAll<HTMLInputElement>(`input[data-testid="input-qty-${grainger.skuFromUrl!(new URL(doc.URL))}"]`)].find((i) => i.offsetWidth)?.value)) || 1,
  cardUrl(buy) {
    const sku = graingerSku(buy);
    const a = sku && grainger.product.test(location.pathname) && sku !== grainger.skuFromUrl!(new URL(location.href)) && graingerLink(sku)[0];
    return a ? a.origin + a.pathname : undefined;
  },
  cardItem(buy) {
    const sku = graingerSku(buy);
    const a = sku && graingerLink(sku).find((a) => a.title || a.textContent!.trim());
    if (!a) return null;
    const price = document.querySelector(`[data-testid="pricing-component-${sku}"]`);
    return { vendor: 'grainger', sku, name: a.title || tidy(a.textContent), variant: graingerPack(price?.parentElement), variantId: '', price: parsePrice(price?.textContent), url: a.origin + a.pathname, image: document.querySelector<HTMLImageElement>(`img[alt="${sku}"]`)?.src.split('?')[0], qty: 1 };
  },
  cartButton: '.checkout__button',
  async readCart() {
    return [...document.querySelectorAll('.checkout-products__product')].flatMap((row) => {
      const a = row.querySelector<HTMLAnchorElement>('a.checkout-product-detail__name');
      const img = row.querySelector<HTMLImageElement>('img');
      if (!a) return [];
      const url = new URL(a.pathname, location.origin);
      return [{
        vendor: 'grainger',
        sku: grainger.skuFromUrl!(url),
        name: [text(row, '.checkout-product-detail__brand').replace(/^APPROVED VENDOR$/, ''), img?.alt || text(row, '.checkout-product-detail__name')].filter(Boolean).join(' '),
        variant: graingerPack(row),
        variantId: '',
        price: parsePrice(text(row, '.pricing__price')),
        url: url.href,
        image: img?.src.split('?')[0],
        qty: Number(row.querySelector<HTMLInputElement>('input[name="qty"]')?.value) || 1,
      }];
    });
  },
  skuFromUrl: (url) => decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() ?? '').split('-').pop() ?? '',
  find: async (sku) => `https://www.grainger.com/product/${sku.toUpperCase()}`,
  fill: {
    cart: '/cart',
    count: async () =>
      [...new DOMParser().parseFromString(await (await fetch('/cart', { cache: 'no-store' })).text(), 'text/html').querySelectorAll<HTMLInputElement>('.checkout-products__product input[name="qty"]')].reduce((n, i) => n + Number(i.value), 0),
    clear: async () => (await fetch('/cart/clearItems', { method: 'POST', headers: { 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/json; charset=utf-8' } })).ok,
    run: async (items) => {
      const body = new URLSearchParams();
      items.forEach((i, n) => (body.set(`cartEntries[${n}].sku`, i.sku), body.set(`cartEntries[${n}].quantity`, String(i.qty))));
      const res = await fetch('/cart/v2/addItems', { method: 'POST', body });
      if (!res.ok) return items.map((i) => i.id);
      const entries: { hasError: boolean; cartItem?: { resource?: string } }[] = (await res.json()).addToCartData?.addToCartEntries ?? [];
      const added = new Set(entries.filter((e) => !e.hasError).map((e) => e.cartItem?.resource?.toUpperCase()));
      return items.filter((i) => !added.has(i.sku.toUpperCase())).map((i) => i.id);
    },
  },
  search: (q) => `https://www.grainger.com/search?searchQuery=${encodeURIComponent(q)}`,
};

const hdAsk = async (op: string, query: string, variables = {}) =>
  (
    await getJson(`https://apionline.homedepot.com/federation-gateway/graphql?opname=${op}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'x-experience-name': 'cart' },
      body: JSON.stringify({ operationName: op, variables, query }),
    })
  ).data;

const hdStore = async (): Promise<{ storeId?: string; zipCode?: string }> => {
  const said = decodeURIComponent(globalThis.document?.cookie.match(/THD_LOCALIZER=([^;]*)/)?.[1] ?? '');
  const storeId = said.match(/"THD_LOCSTORE":"(\d+)/)?.[1];
  if (!storeId) return ((await browser.storage.local.get('homedepot-store'))['homedepot-store'] ?? {}) as { storeId?: string };
  const store = { storeId, zipCode: said.match(/"THD_STRFINDERZIP":"(\d+)/)?.[1] };
  void browser.storage.local.set({ 'homedepot-store': store });
  return store;
};

const hdPart = (p: any) => ({
  vendor: 'homedepot',
  sku: String(p.itemId),
  name: tidy(`${p.identifiers.brandName ?? ''} ${p.identifiers.productLabel}`).replace(/^Unbranded /, ''),
  variant: '',
  variantId: '',
  price: parsePrice(p.pricing?.value ?? null),
  url: homedepot.home + p.identifiers.canonicalUrl,
  image: p.media?.images?.[0]?.url.replace('<SIZE>', '400'),
});

const homedepot: Vendor = {
  id: 'homedepot',
  name: 'Home Depot',
  home: 'https://www.homedepot.com',
  product: /^\/p\/(.*\/)?\d+\/?$/,
  buyButton: '[data-component^="buybox:BuyboxActions"] [data-component^="add-to-cart:AddToCart"] > button:not(.argo-btn)',
  cardButton: '[data-testid="product-pod"] [data-component^="add-to-cart:AddToCart"] > button:not(.argo-btn)',
  cartButton: '[data-automation-id="checkoutButton"]',
  css: '[data-testid="product-pod"] button.argo-btn[data-argo-buy] { outline: 2px solid #f96302 !important; outline-offset: -2px !important; }',
  qty: (doc) => Number(doc.querySelector<HTMLInputElement>('[data-component^="buybox:Buybox"] input[aria-valuenow]')?.value) || 1,
  async read(doc, url) {
    const p = await homedepot.quick!(url);
    return p && { ...p, qty: homedepot.qty!(doc) };
  },
  async quick(url) {
    const data = await hdAsk(
      'product',
      'query product($itemId: String!, $storeId: String, $zipCode: String) { product(itemId: $itemId) { itemId identifiers { canonicalUrl brandName productLabel } media { images { url } } pricing(storeId: $storeId) { value alternate { bulk { thresholdQuantity value } } } availabilityType { discontinued } fulfillment(storeId: $storeId, zipCode: $zipCode) { backordered fulfillmentOptions { services { locations { inventory { isInStock } } } } } } }',
      { itemId: homedepot.skuFromUrl!(url), ...(await hdStore()) },
    );
    const p = data?.product;
    if (!p) return null;
    const part = hdPart(p);
    const bulk = p.pricing?.alternate?.bulk;
    const stocked = p.fulfillment?.fulfillmentOptions?.some((o: any) => o.services?.some((s: any) => s.locations?.some((l: any) => l.inventory?.isInStock)));
    return done({
      ...part,
      breaks: bulk?.value && part.price ? [[1, part.price], [bulk.thresholdQuantity, parsePrice(bulk.value)!]] : undefined,
      stock: p.availabilityType?.discontinued ? 'Out Of Stock' : p.fulfillment?.backordered ? 'Backordered' : stocked ? 'In Stock' : 'Out Of Stock',
      qty: 1,
    });
  },
  async readCart() {
    const data = await hdAsk('getCart', 'query getCart { cartInfo { items { quantity product { itemId pricing { value } identifiers { canonicalUrl brandName productLabel } media { images { url } } } } } }');
    return (data?.cartInfo?.items ?? []).map((i: any) => ({ ...hdPart(i.product), qty: Number(i.quantity) }));
  },
  skuFromUrl: (url) => url.pathname.match(/(\d+)\/?$/)?.[1] ?? '',
  find: async (sku) => `https://www.homedepot.com/p/${sku}`,
  fill: {
    cart: '/cart',
    count: async () => {
      const res = await fetch('https://apionline.homedepot.com/federation-gateway/graphql?opname=getCart', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'x-experience-name': 'cart' },
        body: JSON.stringify({ operationName: 'getCart', variables: {}, query: 'query getCart { cartInfo { itemCount } }' }),
      });
      return (await res.json()).data?.cartInfo?.itemCount ?? 0;
    },
    clear: async () => {
      const res = await fetch('https://apionline.homedepot.com/federation-gateway/graphql?opname=deleteCart', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'x-experience-name': 'cart' },
        body: JSON.stringify({ operationName: 'deleteCart', variables: {}, query: 'mutation deleteCart { deleteCart { itemCount } }' }),
      });
      return (await res.json()).data?.deleteCart?.itemCount === 0;
    },
    run: async (items) => {
      const ask = async (op: string, query: string, variables = {}) => {
        const res = await fetch(`https://apionline.homedepot.com/federation-gateway/graphql?opname=${op}`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'x-experience-name': 'cart' },
          body: JSON.stringify({ operationName: op, variables, query }),
        });
        return res.ok ? res.json() : {};
      };
      const busy = 'Home Depot is not answering, try again in a few minutes';
      const said = decodeURIComponent(document.cookie.match(/THD_LOCALIZER=([^;]*)/)?.[1] ?? '');
      const storeId = said.match(/"THD_LOCSTORE":"(\d+)/)?.[1];
      const zipCode = said.match(/"THD_STRFINDERZIP":"(\d+)/)?.[1];
      if (!storeId) return items.map((i) => ({ id: i.id, why: 'Choose your store on homedepot.com first' }));
      const { data } = await ask(
        'products',
        'query products($itemIds: [String!]!, $storeId: String, $zipCode: String) { products(itemIds: $itemIds) { itemId fulfillment(storeId: $storeId, zipCode: $zipCode) { fulfillmentOptions { services { type locations { inventory { quantity } } } } } } }',
        { itemIds: [...new Set(items.map((i) => i.sku))], storeId, zipCode },
      );
      if (!data) return items.map((i) => ({ id: i.id, why: busy }));
      const order = ['bopis', 'sth', 'express delivery'];
      const lines = items.map((i) => {
        const ways: { type: string; stock: number }[] = (data.products?.find((p: any) => p?.itemId === i.sku)?.fulfillment?.fulfillmentOptions ?? [])
          .flatMap((o: any) => o.services ?? [])
          .filter((s: any) => order.includes(s.type))
          .map((s: any) => ({ type: s.type, stock: Math.max(0, ...(s.locations ?? []).map((l: any) => l.inventory?.quantity ?? 0)) }))
          .sort((a: any, b: any) => order.indexOf(a.type) - order.indexOf(b.type));
        const type = (ways.find((w) => w.stock >= i.qty) ?? ways.sort((a, b) => b.stock - a.stock)[0])?.type;
        return { itemId: i.sku, quantity: String(i.qty), type, ...(type === 'bopis' ? { location: storeId } : { location: zipCode, store: storeId }) };
      });
      const pickup = lines.filter((l) => l.type === 'bopis');
      const delivery = lines.filter((l) => l.type && l.type !== 'bopis');
      const res =
        pickup.length || delivery.length
          ? await ask('addToCart', 'mutation addToCart($cartRequest: CartInfoRequest!) { addToCart(cartRequest: $cartRequest) { itemCount } }', {
              cartRequest: { filterItem: true, items: { ...(pickup.length && { pickup }), ...(delivery.length && { delivery }) }, localization: { primaryStoreId: Number(storeId) } },
            })
          : {};
      const errors: any[] = (res.errors ?? []).flatMap((e: any) => e.extensions?.cart_info_errors ?? []);
      return items.flatMap((i, n) => {
        const error = errors.find((e) => e.correlationId === i.sku);
        if (lines[n]!.type && !error && res.data?.addToCart) return [];
        return [{ id: i.id, why: lines[n]!.type ? ((error ?? errors[0])?.description ?? busy) : 'not available at your store' }];
      });
    },
  },
  search: (q) => `https://www.homedepot.com/s/${encodeURIComponent(q)}`,
};

const lowesStore = async (): Promise<string | undefined> => {
  const said = globalThis.document?.cookie.match(/(?:^|; )sn=(\d+)/)?.[1];
  if (!said) return (await browser.storage.local.get('lowes-store'))['lowes-store'] as string | undefined;
  const store = said.padStart(4, '0');
  void browser.storage.local.set({ 'lowes-store': store });
  return store;
};

const lowes: Vendor = {
  id: 'lowes',
  name: "Lowe's",
  home: 'https://www.lowes.com',
  product: /^\/pd\/(.*\/)?\d+\/?$/,
  buyButton: '#atc button.btn-add',
  cardButton: 'button[id^="add-to-cart-button-"], button[data-testid="add-to-cart-button"][data-productid]',
  cartButton: '.start-secure-checkout, .signIn-to-checkout',
  cardUrl(buy) {
    const sku = buy.id.match(/^add-to-cart-button-(\d+)$/)?.[1] ?? (buy as HTMLElement).dataset.productid;
    return sku && `https://www.lowes.com/pd/${sku}`;
  },
  qty: (doc) => Number(doc.querySelector<HTMLInputElement>('#atc #stepper-input')?.value) || 1,
  async read(doc, url) {
    const p = await lowes.quick!(url);
    return p && { ...p, qty: lowes.qty!(doc) };
  },
  async quick(url) {
    const store = await lowesStore();
    const sku = lowes.skuFromUrl!(url);
    if (!store || !sku) return null;
    const found = (await getJson(`https://www.lowes.com/wpd/${sku}/productdetail/${store}/Guest`)).productDetails?.[sku];
    if (!found?.product) return null;
    const { product, location } = found;
    const price = parsePrice(location?.price?.pricingDataList?.find((p: any) => p.usageType === 'SELLING')?.finalPrice ?? null);
    const bulk: [number, number][] = (location?.promotion?.productLevelPromotions ?? [])
      .filter((p: any) => p.message?.tagType?.startsWith('BIB_PERCENT'))
      .flatMap((p: any) => p.tiers ?? [])
      .flatMap((t: any) => (price && t.conditions?.[0]?.qty > 1 && t.rewards?.[0]?.percentReward ? [[t.conditions[0].qty, Math.round(price * (1 - t.rewards[0].percentReward / 100))]] : []))
      .sort((a: number[], b: number[]) => a[0]! - b[0]!);
    return done({
      vendor: 'lowes',
      sku,
      name: tidy(`${product.brand ?? ''} ${product.description}`),
      variant: '',
      variantId: '',
      price,
      breaks: price && bulk.length ? [[1, price], ...bulk] : undefined,
      url: lowes.home + product.pdURL,
      image: product.imageUrls?.[0] && `${product.imageUrls[0].value}?size=md`,
      stock: location?.itemInventory?.itemAvailList?.some((a: any) => a.isAvlSts && a.totalQty > 0) ? 'In Stock' : 'Out Of Stock',
      qty: 1,
    });
  },
  async readCart() {
    const res = await get('https://www.lowes.com/purchase/api/cart/view', { headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-Include-Context': 'true' } });
    const { cart } = JSON.parse((await res.text()) || '{}');
    return Object.values<any>(cart?.cartItems ?? {}).map(({ productInfo: p, quantity, itemSummary }) => ({
      vendor: 'lowes',
      sku: p.omniItemId,
      name: tidy(`${p.brand ?? ''} ${p.productDescription}`),
      variant: '',
      variantId: '',
      price: parsePrice(itemSummary?.unitPrice ?? null),
      url: lowes.home + p.pdUrl,
      image: p.imageUrl && new URL(`${p.imageUrl}?size=md`, 'https://mobileimages.lowes.com').href,
      qty: quantity,
    }));
  },
  skuFromUrl: (url) => url.pathname.match(/(\d+)\/?$/)?.[1] ?? '',
  find: async (sku) => `https://www.lowes.com/pd/${sku}`,
  fill: {
    cart: '/cart',
    count: async () => {
      const res = await fetch('/purchase/api/cart/view', { cache: 'no-store', headers: { 'X-Requested-With': 'XMLHttpRequest', 'X-Include-Context': 'true' } });
      const { cart } = JSON.parse((res.ok && (await res.text())) || '{}');
      return Object.values<any>(cart?.cartItems ?? {}).reduce((n, i) => n + i.quantity, 0);
    },
    clear: async () => {
      const headers = { 'X-Requested-With': 'XMLHttpRequest', 'X-Include-Context': 'true' };
      const res = await fetch('/purchase/api/cart/view', { cache: 'no-store', headers });
      if (!res.ok) return false;
      const { cart } = JSON.parse((await res.text()) || '{}');
      for (const id of Object.keys(cart?.cartItems ?? {})) if (!(await fetch(`/purchase/api/cart/${cart.cartId}/cartitems/${id}`, { method: 'DELETE', headers })).ok) return false;
      return true;
    },
    run: async (items) => {
      const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'X-Include-Context': 'true' };
      const tally = async () => {
        const res = await fetch('/purchase/api/cart/view', { cache: 'no-store', headers });
        if (!res.ok) return;
        const have = new Map<string, number>();
        for (const i of Object.values<any>(JSON.parse((await res.text()) || '{}').cart?.cartItems ?? {})) have.set(i.productInfo.omniItemId, (have.get(i.productInfo.omniItemId) ?? 0) + i.quantity);
        return have;
      };
      const busy = "Lowe's is not answering, try again in a few minutes";
      const before = await tally();
      if (!before) return items.map((i) => ({ id: i.id, why: busy }));
      const want = new Map<string, number>();
      for (const i of items) want.set(i.sku, (want.get(i.sku) ?? 0) + i.qty);
      const put = async (list: [string, number][], type: string) => {
        const parts = list.map(([omniItemId, quantity]) => ({ quantity, productInfo: { omniItemId }, fulfillments: [{ fulfillmentType: type, selected: true }] }));
        return (await fetch('/purchase/api/cart/cartitems', { method: 'POST', headers, body: JSON.stringify({ items: parts, source: 'PD', cartItems: parts }) })).ok;
      };
      let now: Map<string, number> | undefined = before;
      const left = () => [...want].map(([sku, qty]): [string, number] => [sku, qty - ((now!.get(sku) ?? 0) - (before.get(sku) ?? 0))]).filter(([, qty]) => qty > 0);
      for (const type of ['PICKUP', 'PARCEL']) {
        const list = left();
        if (!list.length) break;
        if (!(await put(list, type)) && list.length > 1) for (const one of list) await put([one], type);
        now = await tally();
        if (!now) return items.map((i) => ({ id: i.id, why: `${busy}, and check your cart first` }));
      }
      const short = new Map(left());
      return items.toReversed().flatMap((i) => {
        const miss = Math.min(i.qty, short.get(i.sku) ?? 0);
        short.set(i.sku, (short.get(i.sku) ?? 0) - miss);
        return miss ? [{ id: i.id, got: i.qty - miss, why: 'not available for pickup or shipping at your store' }] : [];
      });
    },
  },
  search: (q) => `https://www.lowes.com/search?searchTerm=${encodeURIComponent(q)}`,
};

const powerwerx: Vendor = {
  id: 'powerwerx',
  name: 'Powerwerx',
  home: 'https://powerwerx.com',
  skuPrefix: /^1327(G\d+)?$/i,
  product: /^\/[a-z0-9-]+\/?$/,
  buyButton: '.review-add-to-cart input.add-to-cart-button, .add-to-cart-panel:not(.product-variant-line *) input.add-to-cart-button, #product-details-form:has(.product-essential .add-to-cart-button[data-sku=""]) .groupAddtocart input.add-to-cart-button',
  cardButton: 'button.pwx-sr-add, a.cartplus.atcButton',
  cardsBeside: true,
  qty: (doc) => Math.floor(Number(doc.querySelector<HTMLInputElement>('.review-add-to-cart input.qty-input')?.value)) || pageQty(doc),
  css: '@media (min-width: 981px) { .pdps_addtocart > [data-argo-buy] { position: absolute !important; left: calc(100% + 10px) !important; top: 0 !important; width: auto !important; flex: none !important; margin: 0 !important; padding: 0 16px !important; white-space: nowrap; } .pdps_addtocart:has(> [data-argo-buy]) { transform: translateX(-192px); } body:has(.pdps_addtocart > [data-argo-buy]) .pdpStick_detailswrap { width: 408px !important; } } .pdps_addtocart > .ajax-cart-button-wrapper { flex: 0 0 150px !important; } .product-variant-line [data-argo-pick] { position: absolute !important; right: calc(100% + 6px) !important; left: auto !important; top: 50% !important; transform: translateY(-50%) !important; margin: 0 !important; height: 28px !important; padding: 0 10px !important; --m-fs: 14px !important; white-space: nowrap; } @media (min-width: 1260px) { .product-variant-line [data-argo-pick] { right: auto !important; left: calc(100% + 24px) !important; } } .pwx-sr-atc { flex-wrap: wrap; } .pwx-sr-atc > button.argo-btn.argo-btn[data-argo-buy] { flex: 0 0 100% !important; width: 0 !important; min-width: 0 !important; padding: 0 !important; margin: 8px 0 0 !important; } a.cartplus ~ button[data-argo-buy] { position: absolute !important; right: 20px; bottom: 8px; width: auto !important; height: 24px !important; margin: 0 !important; padding: 0 10px !important; --m-bg: #c70000 !important; --m-fg: #fff !important; --m-r: 999px !important; --m-fs: 12px !important; --m-tt: none !important; }',
  cardUrl(buy) {
    const id = buy.closest('[id^="prodEssential_"]')?.id.split('_')[1];
    return document.querySelector<HTMLAnchorElement>(`.product-item[data-productid="${id}"] .picture a`)?.href;
  },
  cardItem(buy) {
    const b = buy as HTMLElement;
    const card = buy.closest('.product-item');
    const a = card?.querySelector<HTMLAnchorElement>('a.pwx-sr-name, .product-title a');
    if (!card || !a || !b.dataset.sku || /as low as/i.test(b.dataset.price ?? '')) return null;
    return {
      vendor: 'powerwerx',
      sku: b.dataset.sku,
      name: b.dataset.name || a.textContent!.trim(),
      variant: '',
      variantId: b.dataset.productid ?? '',
      price: parsePrice(b.dataset.price),
      url: a.href,
      image: card.querySelector('img')?.src,
      stock: stockFrom(text(card, '.apt-chip')),
      qty: 1,
    };
  },
  read: async (doc, url) => {
    const review = doc.querySelector('.review-add-to-cart');
    if (review) {
      const ids = [...new Set([...doc.querySelectorAll<HTMLElement>('.item-wrap.active-item[data-id]')].map((e) => Number(e.dataset.id)))].sort((a, b) => a - b);
      const lines = [...review.querySelectorAll<HTMLElement>('.ccc-review-list > ul > li')].filter((li) => li.style.display !== 'none').map((li) => {
        const line = li.cloneNode(true) as HTMLElement;
        for (const x of line.querySelectorAll('li')) x.prepend(', ');
        return tidy(line.textContent).replace(/ ,/g, ',');
      });
      const field = (k: string) => Number(doc.querySelector<HTMLInputElement>(`input[data-bind*="${k}"]`)?.value) || 0;
      if (ids.length < 3 || lines.length < 3) return null;
      return {
        ...base('powerwerx', doc, url),
        variant: lines.join('; '),
        variantId: `${doc.querySelector('.product-essential[id^="prodEssential_"]')?.id.split('_')[1]}:${ids.join(',')}:${field('cableFeet') * 12 + field('cableInches')}`,
        price: parsePrice(text(review, '.stepTotalCost')),
        stock: stockFrom(text(review, '.stock .value')),
        qty: powerwerx.qty!(doc),
        ...asked([['Cable Name', doc.querySelector<HTMLInputElement>('input[placeholder^="Cable Name"]')?.value.trim() ?? '']]),
      };
    }
    const b = base('powerwerx', doc, url);
    const own = doc.querySelector<HTMLElement>('.product-essential .add-to-cart-button[data-productid]')?.dataset;
    return done({
      ...b,
      sku: b.sku || own?.sku || text(doc, '.product-essential .value._sku'),
      price: b.price ?? parsePrice(own?.price ?? text(doc, '.product-essential .product-price')),
      stock: b.stock ?? stockFrom(text(doc, '.product-essential .stock .value')),
      variantId: own?.productid ?? '',
      breaks: tiers(cells(doc.querySelectorAll('.product-essential .vol-pr-table:not(.product-variant-line *) tr'))),
    });
  },
  find: async (sku) => {
    const res = await fetch(`https://powerwerx.com/search?q=${encodeURIComponent(sku)}`);
    return res.redirected ? res.url : null;
  },
  cartButton: '.checkout-buttons .checkout-button, .productAddedToCartWindow .productAddedToCartWindowCheckout',
  cartCount: '.cart-qty',
  picksButton: '.groupAddtocart input',
  async readCart() {
    const added = [...document.querySelectorAll<HTMLElement>('.productAddedToCartWindow')].find((w) => w.offsetWidth);
    const shown = added && new Set([...added.querySelectorAll<HTMLElement>('.productAddedToCartItem[data-productid]')].map((i) => i.dataset.productid));
    const doc = location.pathname === '/cart' && !document.hidden ? document : parse(await (await fetch('/cart', { cache: 'no-store' })).text());
    const all = [...doc.querySelectorAll<HTMLElement>('tr.apt-row[data-cartitemid]')].filter((row) => row.querySelector('a.apt-row-name'));
    const latest = (row: HTMLElement) => !all.some((o) => o.dataset.productid === row.dataset.productid && Number(o.dataset.cartitemid) > Number(row.dataset.cartitemid));
    const within = (ids: Set<string | undefined>) => all.filter((row) => ids.has(row.dataset.productid) && latest(row));
    const lines = shown ? within(shown) : all;
    const rows = lines.length ? lines : within(new Set([...document.querySelectorAll<HTMLElement>('.product-variant-line[data-id]')].map((e) => e.dataset.id)));
    return Promise.all(rows.map(async (row) => {
      const a = row.querySelector<HTMLAnchorElement>('a.apt-row-name')!;
      const ref = row.dataset.cablerefid;
      const cable = ref && (await getJson('/customcable/load', { method: 'POST', body: new URLSearchParams({ referenceId: ref, productId: row.dataset.productid ?? '' }) }).catch(() => null));
      const attrs = row.nextElementSibling?.matches('.apt-row-attrs') ? [...row.nextElementSibling.querySelectorAll('.attributes .apt-attr-name')].map((n) => `${n.textContent!.trim()} ${n.nextElementSibling?.textContent?.trim() ?? ''}`) : [];
      return {
        vendor: 'powerwerx',
        sku: text(row, '.apt-row-sku').replace(/^SKU:\s*/, ''),
        name: text(row, '.apt-row-name'),
        variant: attrs.join('; '),
        variantId: cable?.AttributeValueIds ? `${row.dataset.productid}:${[...cable.AttributeValueIds].sort((x: number, y: number) => x - y).join(',')}:${cable.CableFeet * 12 + cable.CableInches}` : (row.dataset.productid ?? ''),
        price: parsePrice(text(row, '.product-unit-price')),
        url: a.href,
        image: row.querySelector<HTMLImageElement>('img')?.src.replace(/_\d+\.gif$/, '_580.jpg'),
        stock: stockFrom(text(row, '.apt-chip-ok')),
        qty: Number(row.querySelector<HTMLInputElement>('input.apt-qty-input')?.value) || Number(row.dataset.qty) || 1,
      };
    }));
  },
  picks(doc) {
    return [...doc.querySelectorAll<HTMLElement>('.product-variant-line')].flatMap((row) => {
      const a = row.querySelector<HTMLAnchorElement>('a.groupedAssocProdPdpAnchor');
      const input = row.querySelector<HTMLInputElement>('.add-to-cart-panel[data-prodid] input.qty-input');
      const qty = () => Math.floor(Number(input?.value)) || 0;
      if (!row.offsetWidth || !a || !input || !qty()) return [];
      const part: Found = {
        vendor: 'powerwerx',
        sku: a.dataset.sku || a.textContent!.trim(),
        name: a.dataset.name || text(doc, 'h1'),
        variant: '',
        variantId: input.closest<HTMLElement>('[data-prodid]')!.dataset.prodid!,
        price: parsePrice(text(row, '._productPrice')),
        breaks: tiers(cells(row.querySelectorAll('.vol-pr-table tr'))),
        url: a.href,
        image: row.querySelector<HTMLElement>('._assocProdPic[data-fullsizeurl]')?.dataset.fullsizeurl || meta(doc, 'og:image') || undefined,
        stock: stockFrom(text(row, '._availability')),
        qty: qty(),
      };
      return [{ id: part.sku, sku: part.sku, name: `${part.name} (${part.sku})`, price: part.price, anchor: input.closest('.pwx-qty')!, qty, load: async () => part }];
    });
  },
  extras: (doc) =>
    [...doc.querySelectorAll<HTMLInputElement>('input[name^="upsells_"]:checked')].flatMap((cb) => {
      const a = cb.closest('li')?.querySelector<HTMLAnchorElement>('.upsellImgwrapper a[href^="/"]');
      if (!a) return [];
      return [{
        id: a.href,
        sku: cb.dataset.sku ?? '',
        name: cb.nextElementSibling?.textContent?.trim().replace(/^Add the\s*/, '') ?? '',
        price: parsePrice(cb.dataset.price),
        anchor: cb.closest('li')!,
        qty: () => 1,
        load: () => cached(a.href, () => readUrl(a.href)),
      }];
    }),
  fill: {
    cart: '/cart',
    count: async () => Number(new DOMParser().parseFromString(await (await fetch('/cart', { cache: 'no-store' })).text(), 'text/html').querySelector('.cart-qty')?.textContent?.replace(/\D/g, '')) || 0,
    clear: async () => (await fetch('/emptycart', { cache: 'no-store' })).ok,
    run: async (items) => {
      const failed: Missed[] = [];
      for (const i of items.filter((i) => i.variantId.includes(':'))) {
        const [productId, ids, length] = i.variantId.split(':');
        const body = JSON.stringify({ attributeValueIds: ids!.split(',').map(Number), length: Number(length), productId: Number(productId), qty: i.qty, name: i.props?.['Cable Name'] });
        const ok = await fetch('/customcable/add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).then((r) => r.json()).then((r) => r.success).catch(() => false);
        if (!ok) failed.push(i.id);
      }
      const add = async (list: Item[]) => {
        const res = await fetch('/CustomShoppingCart/AddToCart', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: list.map((i) => ({ ProductId: Number(i.variantId), Quantity: i.qty })), shoppingCartTypeId: 1 }),
        }).then((r) => r.json()).catch(() => ({}));
        const got = new Set<string>((res.items ?? []).map((x: { productId: number }) => String(x.productId)));
        return { got, why: res.warning?.replace(/<[^>]*>/g, '') as string | undefined };
      };
      const plain = items.filter((i) => !i.variantId.includes(':'));
      const first = plain.length ? await add(plain) : undefined;
      for (const i of plain) {
        if (first!.got.has(i.variantId)) continue;
        const { got, why } = await add([i]);
        if (!got.has(i.variantId)) failed.push({ id: i.id, why });
      }
      return failed;
    },
  },
  search: (q) => `https://www.google.com/search?q=${encodeURIComponent(`site:powerwerx.com ${q}`)}`,
};

const wcpShop = shopify('wcp', 'West Coast Products', 'https://wcproducts.com', /^(WCP-|(KIT|BND)-\d{4}$)/i);

const addons = (v: Vendor, doc: Document, times = () => 1): Pick[] =>
  [...doc.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input.product-custom-option:checked, select.product-custom-option')].flatMap((e) => {
    const o = 'selectedOptions' in e ? e.selectedOptions[0] : e;
    const sku = o?.getAttribute('product-sku');
    if (!o || !sku || e.closest('.ihidden')) return [];
    const line = e.closest('.field.choice, .label');
    const amount = () => doc.getElementById(`${e.id}_qty`) as HTMLInputElement | null;
    const stock = stockFrom(line?.querySelector('label')?.textContent ?? '');
    return [{
      id: e.id,
      sku,
      name: (o === e ? line?.querySelector('label span, .product-title-checkbox-wrapper')?.textContent : o.textContent?.replace(/\+\s*\$.*$/, ''))?.trim() || sku,
      price: parsePrice(o.getAttribute('price')),
      anchor: amount() ?? e,
      qty: () => (Math.max(1, Math.floor(Number(amount()?.value))) || 1) * times(),
      load: () => partBySku(v, sku, line?.querySelector<HTMLAnchorElement>('a[href*="/products/"]')?.href).then((p) => p && (stock ? { ...p, stock } : p)),
    }];
  });

const WCP_COUNT = '.tt-input-counter input[name="quantity"]';

const wcp: Vendor = {
  ...wcpShop,
  tiles: true,
  buyButton: '.tt-row-custom-01 .btn-addtocart',
  stickyButton: '.stickyaddtocart',
  cartButton: 'a.download-cart',
  cartCount: '.tt-badge-cart',
  cartBefore: true,
  read: async (doc, url, lean, words) => {
    const p = await wcpShop.read(doc, url, lean, words);
    return p && p.variantId && p.sku === p.variantId && !p.variant ? null : p;
  },
  catalog: async () => (await wcpShop.catalog!([])).filter((p) => p.sku !== p.variantId),
  async find(sku) {
    const url = `${wcpShop.home}/products/${sku.toLowerCase()}`;
    return (await fetch(`${url}.js`)).ok ? url : wcpShop.find!(sku);
  },
  picks(doc) {
    const count = () => Math.max(1, Math.floor(Number(doc.querySelector<HTMLInputElement>(WCP_COUNT)?.value)) || 1);
    return addons(wcp, doc, count);
  },
};

const parts = new Map<string, Promise<Found | null>>();

function cached(id: string, load: () => Promise<Found | null>) {
  let part = parts.get(id);
  if (!part) {
    part = load().catch(() => {
      parts.delete(id);
      return null;
    });
    parts.set(id, part);
  }
  return part;
}

const partBySku = (v: Vendor, sku: string, page?: string) => cached(`${v.id}:${sku}`, async () => {
  const same = (p?: { sku: string } | null) => p?.sku.toUpperCase() === sku.toUpperCase();
  const url = page ?? (await v.find!(sku));
  const p = url ? await v.quick!(new URL((await v.options!(url)).find(same)?.url ?? url)) : null;
  return same(p) ? p : null;
});

const andymark: Vendor = { ...shopify('andymark', 'AndyMark', 'https://andymark.com', /^am-/i), extras: (doc) => addons(andymark, doc), alone: (i) => /pre-?order/i.test(i.name) };

const ctreShop = shopify('ctre', 'CTR Electronics', 'https://store.ctr-electronics.com');

async function byTitle(v: Vendor, name: string, variant: string) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const url = (await fetch(`${v.home}/products/${slug}.js`)).ok ? `${v.home}/products/${slug}` : await v.find!(name);
  if (!url) return null;
  const u = new URL(url);
  if (variant) u.searchParams.set('variant', variant);
  const p = await v.quick!(u);
  return p?.name === splitQty(name).name ? p : null;
}

const ctre: Vendor = {
  ...ctreShop,
  extras(doc) {
    return [...doc.querySelectorAll('.lb-upsell-product-page-card:has(input.lb-spc-details-checkbox:checked)')].map((card) => {
      const name = text(card, '.lb-spc-details-name');
      let variant = '';
      try {
        variant = String(JSON.parse(card.querySelector('select')?.value ?? '').id ?? '');
      } catch {}
      return {
        id: `${name}|${variant}`,
        sku: '',
        name,
        price: parsePrice(text(card, '.lb-spc-details-price')),
        anchor: card,
        qty: () => Math.max(1, Math.floor(Number(text(card, '.lb-spc-details-qty-picker-q'))) || 1),
        load: () => cached(`ctre:${name}|${variant}`, () => byTitle(ctreShop, name, variant)),
      };
    });
  },
};

export const vendors: Vendor[] = [
  wcp,
  rev,
  ctre,
  andymark,
  shopify('ttb', 'The Thrifty Bot', 'https://www.thethriftybot.com', /^TTB-/i),
  { ...shopify('limelight', 'Limelight Vision', 'https://limelightvision.io', /^LL/i), tiles: true, buyButton: 'buy-buttons.buy-buttons--has-dynamic > button[type="submit"]' },
  swyft,
  {
    ...shopify('sds', 'Swerve Drive Specialties', 'https://www.swervedrivespecialties.com', /^SDS/i),
    tiles: true,
    stepper: (card, extra) => {
      const id = card.querySelector('select')?.value || card.querySelector<HTMLElement>('[data-variant-id]')?.dataset.variantId;
      const properties = {
        __essential_upsell_funnel_id: card.closest<HTMLElement>('[data-essential-upsell-funnel-id]')?.dataset.essentialUpsellFunnelId,
        __essential_upsell_product_id: card.querySelector<HTMLElement>('[data-product-id]')?.dataset.productId,
      };
      return fetch('/cart/add.js', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [{ id: Number(id), quantity: extra, properties }] }) }).then((r) => r.ok);
    },
    css: '[data-essential-upsell-element="button-container"] > div:has(> [data-essential-upsell-element="quantity-picker"]) { align-self: stretch !important; height: 38px !important; } [data-essential-upsell-element="button-container"] [data-essential-upsell-element="quantity-picker"], [data-essential-upsell-element="button-container"] [data-essential-upsell-element="quantity-picker"] > [data-essential-upsell-element="container"] { width: 100% !important; height: 100% !important; box-sizing: border-box; justify-content: space-between; align-items: center; }',
  },
  digikey,
  mouser,
  pololu,
  powerwerx,
  mcmaster,
  grainger,
  homedepot,
  lowes,
  amazon,
];

const domain = (v: Vendor) => new URL(v.home).hostname.replace(/^(www|store)\./, '');

export const hostPatterns = vendors.flatMap((v) => (v.id === 'amazon' ? ['https://www.amazon.com/*', 'https://amazon.com/*'] : [`https://*.${domain(v)}/*`]));

const BRAND: Record<string, [string, string]> = {
  wcp: ['#0075c9', '#0075c9'],
  rev: ['#ff8a00', '#ff8a00'],
  ctre: ['#7dff2e', '#000000'],
  limelight: ['#a6e22e', '#1b1f2a'],
  andymark: ['#034ea2', '#ed1c24'],
  ttb: ['#1e7d39', '#ffffff'],
  sds: ['#000000', '#ffffff'],
  swyft: ['#0066ff', '#ffffff'],
  digikey: ['#cc0000', '#ffffff'],
  mouser: ['#5fb4e8', '#004a97'],
  pololu: ['#1a4b9c', '#ffffff'],
  powerwerx: ['#d71920', '#000000'],
  mcmaster: ['#f2c500', '#3f8f2f'],
  grainger: ['#ffffff', '#d7282f'],
  homedepot: ['#f96302', '#ffffff'],
  lowes: ['#012169', '#ffffff'],
  amazon: ['#ff9900', '#ffffff'],
};

export const brand = (id: string) => BRAND[id] ?? ['#8a91a3', '#8a91a3'];

export const vendorHost = (v: Vendor) => new URL(v.home).hostname;

export const vendorById = (id: string) => vendors.find((v) => v.id === id);

export const vendorName = (id: string) => vendorById(id)?.name ?? (id || 'Unknown vendor');

export const vendorForHost = (host: string) => (demo?.vendor && host === location.hostname ? vendors.find((v) => v.id === demo.vendor) : vendors.find((v) => host === domain(v) || host.endsWith('.' + domain(v))));

export function guessVendor(sku: string, url = '') {
  try {
    if (url) return vendorForHost(new URL(url).hostname)?.id ?? '';
  } catch {}
  return vendors.find((v) => v.skuPrefix?.test(sku))?.id ?? '';
}

export const demo = (globalThis as {
  argoDemo?: {
    read1(url: string): Promise<Found | null>;
    send(vendor: string, items: Item[]): Promise<void>;
    vendor?: string;
    url(): string;
  };
}).argoDemo;

export async function readUrl(url: string, lean?: boolean, said?: string) {
  if (demo) return demo.read1(url);
  const u = new URL(url);
  const v = vendorForHost(u.hostname);
  if (!v) return null;
  return v.quick ? v.quick(u, lean, said) : v.read(parse(await (await fetch(url, { signal: AbortSignal.timeout(15000) })).text()), u, lean, said);
}
