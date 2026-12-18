import { stockKind, type Cart, type Item } from './model';
import { vendors } from './vendors';

export const SHARE = import.meta.env.WXT_SHARE_URL ?? 'https://order.argofrc.com';

export type Shares = Record<string, { id: string; key: string; frozen?: number; was?: Item[] }>;

const viewOf = (cart: Cart, frozen?: number) => ({
  cart,
  frozen,
  changed: new Date().toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }),
  vendors: Object.fromEntries(
    vendors.filter((v) => cart.items.some((i) => i.vendor === v.id)).map((v) => {
      const items = cart.items.filter((i) => i.vendor === v.id);
      const linked = items.filter((i) => v.linked?.(i) ?? true);
      const own = (i: Item) => (linked.length && !linked.includes(i) && i.url.startsWith(v.home) ? i.url : undefined);
      const adds = items.flatMap((i) => (stockKind(i.stock ?? '') === 'bad' ? [] : (v.link1?.(i) ?? [])));
      const link = linked.length ? v.link?.(linked) : undefined;
      return [v.id, { name: v.name, cart: link ?? (adds.length ? v.cart1 : undefined), steps: !link && v.cart1 ? adds : undefined, sent: link ? linked.length : adds.length, adds: Object.fromEntries(items.flatMap((i) => (own(i) ? [[i.id, own(i)]] : []))) }];
    }),
  ),
});

export const loadShares = async () => ((await browser.storage.local.get('shares')).shares ?? {}) as Shares;

const queue = <T,>(run: () => Promise<T>) => navigator.locks.request('argo-share', run) as Promise<T>;

export const publish = (cart: Cart): Promise<string> => queue(async () => {
  const shares = await loadShares();
  const known = shares[cart.id];
  if (known?.frozen) return `${SHARE}/c/${known.id}`;
  const body = JSON.stringify(viewOf(cart));
  if (known) {
    const res = await fetch(`${SHARE}/c/${known.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: known.key }, body });
    if (res.ok) return `${SHARE}/c/${known.id}`;
    if (res.status === 404) await remove(cart.id);
    throw new Error(res.status === 404 ? 'That link was deleted. Try again for a new one' : 'Could not update the shared cart');
  }
  const res = await fetch(`${SHARE}/c`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  if (!res.ok) throw new Error('Could not share the cart');
  const made = (await res.json()) as { id: string; key: string };
  await browser.storage.local.set({ shares: { ...(await loadShares()), [cart.id]: made } });
  return `${SHARE}/c/${made.id}`;
});

export const freeze = (cart: Cart, on: boolean) => queue(async () => {
  const known = (await loadShares())[cart.id];
  if (!known) return;
  const frozen = on ? Date.now() : undefined;
  const save = async (share: Shares[string]) => browser.storage.local.set({ shares: { ...(await loadShares()), [cart.id]: share } });
  await save({ ...known, frozen, was: on ? cart.items : undefined });
  const res = await fetch(`${SHARE}/c/${known.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: known.key }, body: JSON.stringify(viewOf(cart, frozen)) }).catch(() => undefined);
  if (res?.ok) return;
  await save(known);
  throw new Error('Could not update the shared cart');
});

async function remove(cartId: string) {
  const known = (await loadShares())[cartId];
  if (!known) return;
  const res = await fetch(`${SHARE}/c/${known.id}`, { method: 'DELETE', headers: { Authorization: known.key } });
  if (!res.ok && res.status !== 404) throw new Error('Could not delete the shared cart');
  const { [cartId]: _, ...rest } = await loadShares();
  await browser.storage.local.set({ shares: rest });
}

export async function fetchShared(link: string): Promise<Cart> {
  const id = link.trim().match(/\/c\/([a-z2-9]{10})/)?.[1];
  if (!id) throw new Error('Not an Argo Order link');
  const res = await fetch(`${SHARE}/c/${id}.json`);
  if (!res.ok) throw new Error("That cart link doesn't exist anymore");
  return ((await res.json()) as { cart: Cart }).cart;
}
