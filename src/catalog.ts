import type { Product } from './model';
import { nameKey, specOf, type Spec } from './spec';
import { vendorById, type Vendor } from './vendors';

export type Entry = Product & { kind: string; spec: Spec | null; twin: string[] };

const wait = <T>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => fail(r.error))));

function open() {
  const r = indexedDB.open('argo', 1);
  r.onupgradeneeded = () => {
    const store = r.result.createObjectStore('catalog', { keyPath: 'url' });
    store.createIndex('kind', 'kind');
    store.createIndex('vendor', 'vendor');
    store.createIndex('twin', 'twin', { multiEntry: true });
  };
  return wait(r);
}

const store = async (mode?: IDBTransactionMode) => (await open()).transaction('catalog', mode).objectStore('catalog');

export const twins = (p: Product) => [`name:${nameKey(p.name)}${/^(?:WCP-)?(?:KIT|BND)-/i.test(p.sku) ? ':kit' : ''}`, ...(p.sku && p.sku !== p.variantId ? [`sku:${p.sku.toUpperCase().replace(/^WCP-(?=KIT|BND)/, '').replace(/-PK\d+$/, '')}`] : [])];

export function revisions(pool: Entry[]) {
  const skus = new Map<string, Set<string>>();
  for (const { vendor, variant, twin: [name, sku] } of pool) {
    const listing = `${vendor}|${name}|${variant}`;
    if (sku) skus.set(listing, (skus.get(listing) ?? new Set()).add(sku));
  }
  const groups = [...skus.values()].filter((s) => s.size > 1);
  return (a = '', b = '') => a !== b && groups.some((s) => s.has(a) && s.has(b));
}

function entry({ qty, ...p }: Product & { qty?: number }): Entry {
  const spec = specOf(p.name, p.variant, p.vendor);
  return { ...p, kind: spec?.kind ?? '', spec, twin: twins(p) };
}

export async function load(scope: string | string[]): Promise<Entry[]> {
  const catalog = await store();
  if (Array.isArray(scope)) return (await Promise.all(scope.map((k) => wait(catalog.index('twin').getAll(k))))).flat();
  return wait(scope === '*' ? catalog.getAll() : catalog.index('kind').getAll(scope));
}

export async function bySku(p: Product) {
  const twin = twins(p).at(1);
  if (!twin) return;
  const found = (await load([twin]).catch(() => [])).filter((e) => (!vendorById(p.vendor) || e.vendor === p.vendor) && e.sku.toUpperCase() === p.sku.toUpperCase());
  return found.find((e) => e.url === p.url) ?? (found.every((e) => e.vendor === found[0]!.vendor && e.variantId === found[0]!.variantId) ? found[0] : undefined);
}

export async function listed<T extends Product>(p: T): Promise<T> {
  const hit = p.variantId ? await bySku(p) : undefined;
  return hit && hit.variantId === p.variantId && hit.url !== p.url ? { ...p, name: hit.name, variant: hit.variant, url: hit.url, image: hit.image } : p;
}

export async function learn(found: Product[]) {
  const catalog = await store('readwrite');
  for (const p of found) if (p.name && p.url) catalog.put(entry(p));
}

export async function crawl(v: Vendor) {
  const known: Entry[] = await wait((await store()).index('vendor').getAll(v.id));
  const found = await v.catalog!(known).catch(() => []);
  if (!found.length) return false;
  const catalog = await store('readwrite');
  for (const p of known) catalog.delete(p.url);
  for (const p of found) catalog.put(entry(p));
  return new Promise<boolean>((done) => {
    catalog.transaction.oncomplete = () => (void browser.runtime.sendMessage({ type: 'crawled', id: v.id }).catch(() => {}), done(true));
    catalog.transaction.onabort = () => done(false);
  });
}
