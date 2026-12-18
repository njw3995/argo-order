import { crawl, learn, listed, load } from '@/src/catalog';
import { addItems, toItem, type State } from '@/src/model';
import { parseCsv } from '@/src/csv';
import { fetchShared, freeze, loadShares, publish, SHARE } from '@/src/share';
import { fillCart, inTab, leave, vendorTab } from '@/src/send';
import { isOrder, openOrder, updateState } from '@/src/store';
import { vendors, type Found } from '@/src/vendors';

const STALE = 24 * 60 * 60 * 1000;
const stamp = (id: string) => `crawled-${id}`;

let running: Promise<unknown> | undefined;

const refreshCatalog = () =>
  (running ??= (async () => {
    const at = await browser.storage.local.get(vendors.map((v) => stamp(v.id)));
    const due = vendors.filter((v) => v.catalog && Date.now() - ((at[stamp(v.id)] as number) ?? 0) > STALE);
    if (due.some((v) => v.dom)) await browser.offscreen.createDocument({ url: browser.runtime.getURL('/crawl.html'), reasons: ['DOM_PARSER'], justification: 'Read vendor catalog pages' }).catch(() => {});
    const awake = setInterval(() => void browser.runtime.getPlatformInfo(), 20000);
    await Promise.all(due.filter((v) => !v.dom).map(async (v) => (await crawl(v)) && browser.storage.local.set({ [stamp(v.id)]: Date.now() }))).finally(() => clearInterval(awake));
  })().finally(() => (running = undefined)));

const pushed = new Map<string, string>();
let pushing = 0;

const push = (after: number) => {
  clearTimeout(pushing);
  pushing = setTimeout(() => navigator.locks.request('argo-push', pushShared), after) as unknown as number;
};

const pushShared = async () => {
  const [{ state }, shares] = [await browser.storage.local.get('state'), await loadShares()];
  if (!state) return;
  const { carts } = state as State;
  for (const cart of carts) {
    const body = JSON.stringify(cart);
    if (!shares[cart.id] || shares[cart.id]!.frozen || pushed.get(cart.id) === body) continue;
    pushed.set(cart.id, body);
    await publish(cart).then(() => browser.storage.local.set({ pushedAt: Date.now() }), () => (pushed.delete(cart.id), push(20000)));
  }
};

async function here(name: string, tab?: { id?: number; url?: string }) {
  if (tab?.id == null) return false;
  if (await browser.tabs.sendMessage(tab.id, { type: name }).catch(() => false)) return true;
  if (!/^(quick|panel|here)$/.test(name) || !/^https:/.test(tab.url ?? '')) return false;
  return browser.scripting
    .executeScript({ target: { tabId: tab.id }, files: ['/content-scripts/content.js'] })
    .then(() => browser.storage.local.set({ panel: { open: name === 'panel' ? 'full' : 'quick', by: 'key' } }))
    .then(() => true, () => false);
}

export default defineBackground(() => {
  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== 'lock') return;
    const gone = new Promise((ok) => port.onDisconnect.addListener(ok));
    void navigator.locks.request('argo-state', () => (port.postMessage(true), gone)).catch(() => {});
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.state || changes.shares)) push(300);
  });
  browser.runtime.onInstalled.addListener(
    () =>
      void browser.storage.local
        .remove(vendors.map((v) => stamp(v.id)))
        .then(() => load('*'))
        .then(learn)
        .then(refreshCatalog),
  );
  browser.runtime.onStartup.addListener(() => (push(300), void refreshCatalog()));
  browser.commands.onCommand.addListener(async (name, tab) => {
    if (name === 'bubble') {
      const { settings } = (await browser.storage.local.get('settings')) as { settings?: { bubble?: boolean } };
      return browser.storage.local.set({ settings: { ...settings, bubble: settings?.bubble === false } });
    }
    if (await here(name, tab)) return;
    if (name !== 'panel') return;
    if (isOrder(tab?.url)) return browser.tabs.remove(tab!.id!);
    return openOrder();
  });
  browser.runtime.onMessage.addListener((msg: { type: string; items: Found[]; scope?: string | string[]; id?: string; done?: boolean; link?: string; url?: string; tab?: number; choice?: string }, sender) => {
    if (msg.type === 'here') return browser.tabs.query({ active: true, lastFocusedWindow: true }).then(([tab]) => here('here', tab)).then((shown) => shown || openOrder());
    if (msg.type === 'import')
      return fetchShared(msg.link!)
        .then((cart) => {
          const id = crypto.randomUUID();
          const items = cart.items.map((i) => ({ ...i, id: crypto.randomUUID() }));
          return updateState((s) => (msg.done ? { ...s, carts: [...s.carts, { ...cart, id, items }], activeId: id } : { ...s, carts: s.carts.map((c) => (c.id === s.activeId ? addItems(c, items) : c)) }));
        })
        .then(() => true, () => false);
    if (msg.type === 'sendShared')
      return (async () => {
        const v = vendors.find((x) => x.id === msg.id)!;
        const tab = msg.tab ?? (await vendorTab(v, v.fill.ping ?? v.fill.cart, sender.tab!.windowId));
        if (msg.choice === 'cancel') return void (await leave(v, tab));
        const count = msg.choice ? undefined : await inTab(tab, v.fill.count).catch(() => undefined);
        if (count) return { tab, count };
        const items = (await fetchShared(msg.link!)).items.filter((i) => i.vendor === v.id);
        const { failed, open } = await fillCart(v, items, tab, msg.choice === 'replace', msg.choice ? undefined : count === 0);
        await open();
        return failed;
      })().catch((e) => String(e));
    if (msg.type === 'status')
      return fetch(`${SHARE}/c/${msg.id}.csv?s=1`).then(async (res) => (res.ok ? parseCsv(await res.text()).at(-1)![0] : res.status === 404 ? '' : undefined), () => undefined);
    if (msg.type === 'freeze')
      return Promise.all([browser.storage.local.get('state'), loadShares()]).then(([{ state }, shares]) => {
        const [cartId, share] = Object.entries(shares).find(([, s]) => s.id === msg.id) ?? [];
        const cart = (state as State | undefined)?.carts.find((c) => c.id === cartId);
        return cart && share ? freeze(cart, !share.frozen).then(() => true, () => false) : false;
      });
    if (msg.type === 'rows')
      return msg.url?.startsWith(`${SHARE}/c/`) ? fetch(msg.url).then(async (res) => (res.ok ? parseCsv(await res.text()) : undefined), () => undefined) : Promise.resolve(undefined);
    if (msg.type === 'crawled') {
      if (msg.id) void browser.storage.local.set({ [stamp(msg.id)]: Date.now() });
      if (msg.done) void browser.offscreen.closeDocument();
      return;
    }
    if (msg.type === 'catalog') {
      void refreshCatalog();
      return msg.scope && load(msg.scope);
    }
    if (msg.type !== 'learn' && msg.type !== 'add') return;
    return (async () => {
      const items = await Promise.all(msg.items.map(listed));
      void learn(items);
      if (msg.type === 'add') await updateState((s) => ({ ...s, carts: s.carts.map((c) => (c.id === s.activeId ? addItems(c, items.map((p) => toItem(p, p.qty))) : c)) }));
      return true;
    })();
  });
});
