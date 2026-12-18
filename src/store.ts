import { key, newCart, put, subteamFor, substitute, tidy, type Cart, type Item, type Product, type State } from './model';
import { names, pooled, vendorById, type Found, type Option } from './vendors';

export interface History {
  at: number;
  past: number;
  future: number;
}

export async function loadState(): Promise<State> {
  const { state } = await browser.storage.local.get('state');
  if (state) {
    const s = state as State;
    return { ...s, carts: s.carts.map((c) => ({ ...c, items: c.items.map(tidy) })) };
  }
  const cart = { ...newCart('My BOM'), id: 'bom' };
  return { carts: [cart], activeId: cart.id, links: [] };
}

export async function loadHistory(): Promise<History> {
  return ((await browser.storage.local.get('history')).history as History | undefined) ?? { at: 0, past: 0, future: 0 };
}

const slot = (n: number) => `undo${n % 30}`;

const shape = (carts: Cart[]) => JSON.stringify(carts.map((c) => [c.id, c.items.map((i) => [key(i), i.qty])]));

async function locked(run: () => Promise<void>): Promise<void> {
  if (!browser.runtime.connect || !globalThis.location?.protocol.startsWith('http')) return navigator.locks.request('argo-state', run);
  return new Promise<void>((ok, no) => {
    const port = browser.runtime.connect({ name: 'lock' });
    port.onMessage.addListener(() => void run().then(ok, no).finally(() => port.disconnect()));
    port.onDisconnect.addListener(() => no(new Error('Argo Order was updated')));
  });
}

async function learned(h: History, before: Cart[], after: Cart[]) {
  const now = new Map(after.flatMap((c) => c.items.map((i) => [i.id, i])));
  const found = new Map(before.flatMap((c) => c.items.flatMap((i) => (now.has(i.id) && key(now.get(i.id)!) !== key(i) ? [[i.id, key(i)]] : []))));
  if (!found.size) return {};
  const slots = Array.from({ length: h.past + h.future }, (_, n) => slot(h.at - h.past + n));
  const saved = (await browser.storage.local.get(slots)) as Record<string, Cart[]>;
  return Object.fromEntries(Object.entries(saved).map(([at, carts]) => [at, carts.map((c) => ({ ...c, items: c.items.map((i) => (found.get(i.id) === key(i) ? substitute(i, now.get(i.id)!) : i)) }))]));
}

export function updateState(fn: (s: State) => State, undoable = true) {
  return locked(async () => {
    const before = await loadState();
    const state = fn(before);
    const h = await loadHistory();
    if (!undoable || shape(before.carts) === shape(state.carts)) return browser.storage.local.set({ state, ...(await learned(h, before.carts, state.carts)) });
    await browser.storage.local.set({ state, [slot(h.at)]: before.carts, history: { at: h.at + 1, past: Math.min(h.past + 1, 30), future: 0 } });
  });
}

export function travel(back: boolean) {
  return locked(async () => {
    const [state, h] = [await loadState(), await loadHistory()];
    if (!(back ? h.past : h.future)) return;
    const at = slot(back ? h.at - 1 : h.at);
    const saved = (await browser.storage.local.get(at))[at] as Cart[] | undefined;
    if (!saved) return;
    const carts = saved.map((c) => {
      const o = state.carts.find((x) => x.id === c.id);
      return { ...c, ...o, items: c.items.map((i) => { const n = o?.items.find((x) => x.id === i.id); return n ? { ...(key(n) === key(i) ? n : substitute(n, i)), qty: i.qty } : i; }) };
    });
    const step = back ? -1 : 1;
    await browser.storage.local.set({
      state: { ...state, carts, activeId: (carts.find((c) => !state.carts.some((o) => o.id === c.id)) ?? carts.find((c) => c.id === state.activeId) ?? carts[0]!).id },
      [at]: state.carts,
      history: { at: h.at + step, past: h.past + step, future: h.future - step },
    });
  });
}

const me = crypto.randomUUID();
let shared: Record<string, unknown> = {};
const heard = new Set<() => void>();

export const listenShared = (f: () => void) => (heard.add(f), () => void heard.delete(f));

export const sharedValue = (name: string) => shared[name];

export const loadShared = () =>
  browser.storage.local.get('ui').then(({ ui }) => {
    shared = (ui as typeof shared) ?? {};
    browser.storage.onChanged.addListener((changes, area) => {
      const next = changes.ui?.newValue as typeof shared | undefined;
      if (area !== 'local' || !next || next.by === me) return;
      shared = next;
      heard.forEach((f) => f());
    });
  });

export function setShared(name: string, value: unknown) {
  shared = { ...shared, by: me, [name]: value };
  heard.forEach((f) => f());
  return browser.storage.local.set({ ui: shared });
}

const OPTIONS = 'options-';

export const listing = (i: { url: string }) => i.url.split(/[?#]/)[0]!;

export const savedOptions = (stored: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(stored).filter(([k]) => k.startsWith(OPTIONS)).map(([k, v]) => [k.slice(OPTIONS.length), v as Option[]]));

export const fetchOptions = (items: Product[]) =>
  pooled([...new Map(items.filter((i) => i.url && vendorById(i.vendor)?.options).map((i) => [listing(i), i]))], 4, async ([at, i]) => {
    const list = await vendorById(i.vendor)!.options!(i.url).catch(() => undefined);
    if (list) await browser.storage.local.set({ [OPTIONS + at]: list });
  });

export async function loadOptions(items: Product[]) {
  const saved = savedOptions(await browser.storage.local.get(items.map((i) => OPTIONS + listing(i))));
  void fetchOptions(items.filter((i) => !saved[listing(i)]));
  return saved;
}

export const isOrder = (url = '') => url.split('#')[0] === `chrome-extension://${browser.runtime.id}/panel.html`;

export const openOrder = async () => {
  const tab = (await browser.tabs.query({ currentWindow: true })).find((t) => isOrder(t.url));
  if (!tab) return void (await browser.tabs.create({ url: browser.runtime.getURL('/panel.html') }));
  await browser.tabs.update(tab.id, { active: true });
};

export const said = (i: Item) => `${i.sku} ${i.name} ${i.variant} ${i.notes ?? ''}`;

export const resolve = (c: Cart, batch: Map<string, [string, Partial<Found>]>, retag?: Set<string>): Cart =>
  c.items.reduce((cart, { id }) => {
    const x = cart.items.find((i) => i.id === id)!;
    const [k, p] = batch.get(id) ?? [];
    if (!p || k !== key(x)) return cart;
    if (x.variantId && p.variantId != null && p.variantId !== x.variantId) return cart;
    const same = !!x.variantId || !x.sku || x.sku.toLowerCase() === p.sku?.toLowerCase() || !p.variant || /[?&]variant=/.test(x.url) || names(p.variant, said(x));
    return put(cart, {
      ...x,
      price: p.price ?? x.price,
      stock: p.stock ?? x.stock,
      image: p.image ?? x.image,
      ...('breaks' in p && { breaks: p.breaks }),
      ...('fee' in p && { fee: p.fee }),
      ...('step' in p && { step: p.step }),
      ...(same && p.variantId != null && { variantId: p.variantId, url: p.url ?? x.url }),
      ...(same && p.sku && { name: p.name ?? x.name, sku: p.sku, variant: p.variant ?? x.variant }),
      ...(!p.sku && p.name && /^https?:/.test(x.name) && { name: p.name }),
      ...(p.name && retag?.has(id) && x.subteam === subteamFor(x.name, x.vendor) && { subteam: subteamFor(p.name, x.vendor) }),
    });
  }, c);
