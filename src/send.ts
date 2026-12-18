import { bySku } from './catalog';
import { shownSku, stockKind, type Item } from './model';
import { keepMcmaster, readUrl, vendorById, vendorForHost, vendorHost, type Missed, type Vendor } from './vendors';

async function resolve(i: Item) {
  const v = vendorById(i.vendor);
  if (i.variantId) return i;
  const known = await bySku(i);
  if (known?.variantId) return { ...i, variantId: known.variantId, url: known.url };
  if (!v?.find || v.skuFromUrl) return i;
  const url = i.url || (await v.find(i.sku).catch(() => null));
  const p = url ? await readUrl(url, true).catch(() => null) : null;
  return p && (!i.sku || p.sku.toUpperCase() === i.sku.toUpperCase()) ? { ...i, variantId: p.variantId, url: p.url } : i;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const onVendor = (v: Vendor, url?: string) => {
  try {
    return !!url && vendorForHost(new URL(url).hostname)?.id === v.id;
  } catch {
    return false;
  }
};

const onStore = (v: Vendor, url = '') => URL.parse(url)?.hostname.replace(/^www\./, '') === vendorHost(v).replace(/^www\./, '');

export async function vendorTab(v: Vendor, page: string, windowId: number = browser.windows.WINDOW_ID_CURRENT) {
  const [active] = await browser.tabs.query({ active: true, windowId });
  if (active && onStore(v, active.url)) return (keepMcmaster(active.id!), active.id!);
  const open = (await browser.tabs.query({ windowId, discarded: false, frozen: false })).filter((t) => onStore(v, t.url));
  const tab0 = open.find((t) => URL.parse(t.url!)?.pathname.endsWith(page)) ?? open[0];
  if (tab0) return (keepMcmaster(tab0.id!), tab0.id!);
  const tab = await browser.tabs.create({ windowId, url: v.home + page, active: false });
  while (!onVendor(v, (await browser.tabs.get(tab.id!)).url)) await sleep(100);
  return tab.id!;
}

export async function leave({ fill: { ping } }: Vendor, tabId: number) {
  if (ping && (await browser.tabs.get(tabId)).url?.endsWith(ping)) await browser.tabs.remove(tabId);
}

export const inTab = async <T>(tabId: number, func: (...args: any[]) => Promise<T>, args: unknown[] = [], apart = false) =>
  (await browser.scripting.executeScript({ target: { tabId }, world: apart ? 'ISOLATED' : 'MAIN', injectImmediately: true, func, args }))[0]?.result as T | undefined;

export async function fillCart(v: Vendor, items: Item[], tabId: number, replace: boolean, empty = replace) {
  const f = v.fill;
  const all = await Promise.all(items.map(resolve));
  const apart = all.every((i) => v.alone?.(i)) ? [] : all.filter((i) => v.alone?.(i));
  const ready = all.filter((i) => !apart.includes(i));
  if (replace && !(await inTab(tabId, f.clear))) throw new Error(`could not empty your ${v.name} cart`);
  const out = (i: Item) => stockKind(i.stock ?? '') === 'bad';
  const sold = (i: Item) => !i.variantId || out(i);
  const send = async (list: Item[], bare: boolean): Promise<Missed[]> => {
    if ('run' in f) return (await inTab(tabId, f.run, [list, bare, sold(list[0]!)], f.apart)) ?? list.map((i) => i.id);
    const short: Missed[] = [];
    for (const i of list) {
      const got = (await inTab(tabId, f.add, [i]).catch(() => 0)) ?? 0;
      if (got < i.qty) short.push({ id: i.id, got });
    }
    return short;
  };
  const odd = (i: Item) => !(v.linked?.(i) ?? true);
  const batches = [ready.filter((i) => !sold(i) && !odd(i)), ready.filter((i) => !sold(i) && odd(i)), ready.filter(sold)].filter((b) => b.length);
  const missed: Exclude<Missed, string>[] = [];
  for (const [n, b] of batches.entries()) missed.push(...(await send(b, empty && !n)).map((m) => (typeof m === 'string' ? { id: m } : m)));
  const url = v.home + v.fill.cart;
  for (const t of await browser.tabs.query({ url: `${url}*` })) if (t.id !== tabId) void browser.tabs.reload(t.id!);
  const part = (m: { id: string }) => ready.find((i) => i.id === m.id)!;
  const reason = (m: (typeof missed)[number]) => {
    const i = part(m);
    if (m.got) return `only ${m.got} of ${i.qty} added`;
    if (out(i)) return 'out of stock';
    return !i.variantId && v.options ? (i.url ? 'no option chosen' : 'not found') : m.why?.trim().replace(/[.:]$/, '');
  };
  const failed = missed.map((m) => [part(m).name + (part(m).variant ? ` (${part(m).variant})` : ''), part(m).name === part(m).sku ? '' : shownSku(part(m)), reason(m)].filter(Boolean).join(' · '));
  const open = async () => {
    await browser.tabs.update(tabId, { url });
    while (f.ping && (await browser.tabs.get(tabId)).url?.endsWith(f.ping)) await sleep(30);
    const tab = await browser.tabs.update(tabId, { active: true });
    for (const [n, url] of [...new Set(apart.map((i) => i.url))].entries()) await browser.tabs.create({ windowId: tab!.windowId, index: tab!.index + 1 + n, url, active: false });
  };
  return { failed, open, apart: apart.map((i) => i.id) };
}
