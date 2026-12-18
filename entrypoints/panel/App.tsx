import { useDeferredValue, useEffect, useRef, useState } from 'react';
import {
  addItems,
  dropCart,
  formatOf,
  formatsOf,
  knownHeaders,
  group,
  itemCount,
  key,
  money,
  moneyEach,
  newCart,
  PRIORITIES,
  put,
  shownSku,
  stockKind, stockText,
  subteamFor,
  SUBTEAMS,
  substitute,
  thumb,
  tidy,
  toItem,
  total,
  unit,
  units,
  type Cart,
  type GroupBy,
  type Item,
  type Row,
  type State,
} from '@/src/model';
import { bySku } from '@/src/catalog';
import { fetchOptions, listenShared, listing, loadHistory, loadOptions, loadState, resolve, said, savedOptions, setShared, sharedValue, travel, updateState, type History } from '@/src/store';
import { brand, demo, readUrl, vendorById, vendorName, type Found, type Option, type Vendor } from '@/src/vendors';
import { copy, copyRows, exportFile, sheetsQuery } from '@/src/files';
import { freeze, loadShares, publish, type Shares } from '@/src/share';
import { fillCart, inTab, leave, vendorTab } from '@/src/send';
import { ColumnsDialog, ImportDialog } from './Transfer';
import Compare, { closeMenu, Logo, NameInput, useShared } from './Compare';

const embedded = new URLSearchParams(location.search).has('embedded');

if (embedded) {
  const tab = browser.tabs.getCurrent();
  const shared = () => (sharedValue('scroll') as number | undefined) ?? 0;
  const snap = () => ({ html: document.body.innerHTML, y: shared() });
  let settling = true;
  let seq = 0;
  let timer = 0;
  let y = 0;
  const painted = (n: number) => n === seq && innerHeight && !document.querySelector('.alts[aria-busy="true"]') && ((settling = false), parent.postMessage('argo:painted', '*'));
  const settle = () => {
    if (!settling && !document.hidden) return;
    scrollTo(0, shared());
    if (document.hidden) return void tab.then((t) => t?.id && browser.tabs.sendMessage(t.id, { type: 'snap', ...snap() }, { frameId: 0 }).catch(() => {}));
    const n = ++seq;
    void Promise.all([...document.images].map((i) => i.decode().catch(() => {}))).then(() => requestAnimationFrame(() => requestAnimationFrame(() => painted(n))));
  };
  new MutationObserver(settle).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  listenShared(settle);
  addEventListener('resize', settle);
  addEventListener('scroll', () => {
    if (settling || document.hidden) return;
    y = scrollY;
    clearTimeout(timer);
    timer = window.setTimeout(() => ((timer = 0), setShared('scroll', y)), 100);
  });
  const leave = () => void browser.storage.local.set({ snap: snap() });
  addEventListener('pagehide', leave);
  addEventListener('message', (e) => e.source === parent && e.data === 'argo:shown' && ((settling = true), settle()));
  document.addEventListener('visibilitychange', () => {
    const root = document.documentElement;
    if (!document.hidden) return void requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute('data-still')));
    root.setAttribute('data-still', '');
    if (timer) void setShared('scroll', y);
    clearTimeout(timer);
    timer = 0;
    leave();
  });
}

const warmed = new Set<string>();

const asked = new Set<string>();

async function refreshAll(items: Item[], tick?: (id: string) => void, retag?: Set<string>) {
  let failed = 0;
  const found = new Map<string, [string, Partial<Found>]>();
  const flush = async () => {
    const batch = new Map(found);
    found.clear();
    if (batch.size)
      await updateState((s) => ({
        ...s,
        carts: s.carts.map((c) => resolve(c, batch, retag)),
      }), false);
    for (const id of batch.keys()) tick?.(id);
  };
  const timer = setInterval(flush, 300);
  await Promise.all(
    group(items, 'vendor', vendorName).map(([, list]) => {
      const queue = [...list];
      const worker = async () => {
        for (let i = queue.shift(); i; i = queue.shift()) {
          const known = (i.variantId ? undefined : await bySku(i))?.url ?? i.url;
          const guess = !known && i.sku ? await vendorById(i.vendor)?.find?.(i.sku).catch(() => null) : null;
          const url = known || guess;
          const p = (await vendorById(i.vendor)?.recheck?.(i, !!tick).catch(() => null)) ?? (url ? await readUrl(url, false, i.variantId ? undefined : said(i)).catch(() => null) : null);
          if (p && (!guess || p.sku?.toUpperCase() === i.sku.toUpperCase())) found.set(i.id, [key(i), p]);
          else (failed++, tick?.(i.id));
        }
      };
      return Promise.all(Array.from({ length: 4 }, worker));
    }),
  );
  clearInterval(timer);
  await flush();
  return failed;
}

function Count({ cents }: { cents: number }) {
  const [shown, setShown] = useState(cents);
  const at = useRef(cents);
  useEffect(() => {
    if (document.hidden) return void setShown((at.current = cents));
    const from = at.current;
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / 600);
      at.current = from + (cents - from) * (1 - (1 - k) ** 3);
      setShown(at.current);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [cents]);
  return <>{money(Math.round(shown))}</>;
}

const tagClass = (t: string) => `tag ${t.toLowerCase()}`;

type Ask = { vendor: Vendor; items: Item[]; tabId: number; count: number };
type Naming = { label: string; value?: string; save: (name: string) => unknown };
type Frozen = Pick<Item, 'subteam' | 'priority'>;

const SPARKS = ['#1f8a4c', '#f5b800', '#8295ff', '#38c172', '#ff7aa2'];

const PENCIL = (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10.8 2.7a1.6 1.6 0 0 1 2.3 2.3L5.5 12.6 2.5 13.5l.9-3zM9.5 4l2.5 2.5" /></svg>
);
const SWAP = (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 5h10.5M10.5 2.5 13 5l-2.5 2.5M13.5 11H3M5.5 8.5 3 11l2.5 2.5" /></svg>
);

export default function App() {
  const [state, setState] = useState<State>();
  const [groupBy, setGroupBy] = useShared<GroupBy>('groupBy', 'vendor');
  const [status, setStatus] = useState('');
  const [running, setRunning] = useState(0);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [ask, setAsk] = useState<Ask>();
  const [comparing, setComparing] = useShared<string | undefined>('comparing', undefined);
  const [edits, setEdits] = useShared<Record<string, Frozen>>('editing', {});
  const [options, setOptions] = useState<Record<string, Option[]>>({});
  useEffect(() => {
    const items = state?.carts.find((c) => c.id === state.activeId)?.items.filter((i) => !asked.has(listing(i))) ?? [];
    for (const i of items) asked.add(listing(i));
    if (items.length) void loadOptions(items).then((saved) => setOptions((o) => ({ ...saved, ...o })));
  }, [state]);
  const [naming, setNaming] = useState<Naming>();
  const [dialog, setDialog] = useState<'import' | 'columns'>();
  const [shares, setShares] = useState<Shares>({});
  const [party, setParty] = useState(0);
  const [confirming, setConfirming] = useState<{ title: string; yes: string; run: () => unknown }>();
  const [missed, setMissed] = useShared<{ title: string; list: string[] } | undefined>('missed', undefined);
  const [ticked, setTicked] = useShared<string[]>('selected', []);
  const [query, setQuery] = useShared('query', '');
  const [only, setOnly] = useShared<Partial<Record<GroupBy, string[]>>>('only', {});
  const refreshed = useRef(false);
  const writing = useRef(0);
  const cards = useRef(new WeakMap<Item, { sig: string; el: React.ReactElement }>());
  const all = useDeferredValue(state?.activeId);
  const q = useDeferredValue(query);
  const [history, setHistory] = useState<History>({ at: 0, past: 0, future: 0 });

  useEffect(() => {
    if (!status || status.endsWith('…')) return;
    const t = setTimeout(() => setStatus(''), Math.max(3500, status.length * 60));
    return () => clearTimeout(t);
  }, [status]);

  useEffect(() => {
    const shut = (e: MouseEvent) =>
      document.querySelectorAll<HTMLDetailsElement>('details.menu[open]').forEach((d) => !d.contains(e.target as Node) && (d.open = false));
    document.addEventListener('click', shut);
    return () => document.removeEventListener('click', shut);
  }, []);

  const reload = (changes?: Record<string, unknown>) => {
    if (!changes || changes.state)
      loadState().then((s) => writing.current || setState((old) => {
        if (JSON.stringify(old) === JSON.stringify(s)) return old;
        const was = new Map(old?.carts.flatMap((c) => c.items.map((i) => [c.id + JSON.stringify(i), i])));
        return { ...s, carts: s.carts.map((c) => ({ ...c, items: c.items.map((i) => was.get(c.id + JSON.stringify(i)) ?? i) })) };
      }));
    const found = savedOptions(Object.fromEntries(Object.entries(changes ?? {}).map(([k, c]) => [k, (c as { newValue?: unknown }).newValue])));
    if (Object.keys(found).length) setOptions((o) => ({ ...o, ...found }));
    if (!changes || changes.shares) loadShares().then(setShares);
    if (!changes || changes.history) loadHistory().then((h) => setHistory((old) => (!old.past === !h.past && !old.future === !h.future ? old : h)));
  };

  useEffect(() => {
    const listener = (changes: Record<string, unknown>) => reload(changes);
    reload();
    browser.storage.onChanged.addListener(listener);
    const keys = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || (k !== 'z' && k !== 'y') || (e.target as Element).matches('input, textarea, select')) return;
      e.preventDefault();
      travel(k === 'z' && !e.shiftKey);
    };
    document.addEventListener('keydown', keys);
    return () => {
      browser.storage.onChanged.removeListener(listener);
      document.removeEventListener('keydown', keys);
    };
  }, []);

  useEffect(() => {
    const go = () => {
      const cart = state?.carts.find((c) => c.id === state.activeId);
      if (!cart || refreshed.current || document.hidden || (embedded && location.hash !== '#open')) return;
      refreshed.current = true;
      if (Date.now() - (cart.checked ?? 0) > 600000)
        refreshAll(cart.items).then(async (failed) => {
          if (failed < cart.items.length) await updateState((s) => ({ ...s, carts: s.carts.map((c) => (c.id === cart.id ? { ...c, checked: Date.now() } : c)) }));
        });
    };
    go();
    addEventListener('hashchange', go);
    document.addEventListener('visibilitychange', go);
    return () => {
      removeEventListener('hashchange', go);
      document.removeEventListener('visibilitychange', go);
    };
  }, [state]);

  useEffect(() => {
    for (const c of state?.carts ?? []) for (const i of c.items) if (i.image && !warmed.has(i.image)) new Image().src = warmed.add(i.image) && thumb(i.image)!;
  }, [state]);

  if (!state) return null;

  const update = (fn: (s: State) => State) => {
    setState((s) => s && fn(s));
    writing.current++;
    return updateState(fn).finally(() => --writing.current || reload());
  };
  const cart = state.carts.find((c) => c.id === state.activeId) ?? state.carts[0]!;
  const selected = new Set(ticked.filter((id) => cart.items.some((i) => i.id === id)));
  const editing = new Map(Object.entries(edits));

  const setCart = (fn: (c: Cart) => Cart) =>
    update((s) => ({ ...s, carts: s.carts.map((c) => (c.id === cart.id ? fn(c) : c)) }));

  const setItem = (id: string, patch: Partial<Item>) =>
    setCart((c) => ({ ...c, items: c.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));

  const unchecked = (n: number) => void (n && setStatus(`${n} ${n === 1 ? 'part' : 'parts'} could not be checked`));

  const become = async (id: string, change: (i: Item) => Item) => {
    let next: Item | undefined;
    await setCart((c) => {
      const now = c.items.find((i) => i.id === id);
      next = now && change(now);
      return next ? put(c, next) : c;
    });
    if (next) void refreshAll([next]);
  };

  const toggleSelected = (id: string) => setTicked((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const loose = (i: Item) => !i.variantId && !!i.url && !!vendorById(i.vendor)?.options;
  const toggleEditing = (ids: string[], on?: boolean) => {
    const opened = cart.items.filter((i) => ids.includes(i.id) && (on ?? !(i.id in edits)));
    void fetchOptions(opened).then(() => setOptions((o) => ({ ...Object.fromEntries(opened.map((i) => [listing(i), []])), ...o })));
    setEdits((m) => {
      const next = { ...m };
      for (const id of ids) {
        const i = cart.items.find((x) => x.id === id);
        if (!(on ?? !(id in next))) delete next[id];
        else if (i && !(id in next)) next[id] = { subteam: i.subteam, priority: i.priority };
      }
      return next;
    });
  };
  const removeItems = (ids: string[]) => {
    setTicked((s) => s.filter((id) => !ids.includes(id)));
    return setCart((c) => ({ ...c, items: c.items.filter((x) => !ids.includes(x.id)) }));
  };

  const sendTo = (move: boolean, target?: Cart) => {
    const ids = [...selected];
    const go = (dest: Cart, fresh: boolean) => {
      setTicked([]);
      setStatus(`${move ? 'Moved' : 'Copied'} ${ids.length} ${ids.length === 1 ? 'part' : 'parts'} to “${dest.name}”`);
      return update((s) => {
        const parts = s.carts.find((c) => c.id === cart.id)!.items.filter((i) => ids.includes(i.id));
        return {
          ...s,
          carts: [
            ...s.carts.map((c) => (c.id === dest.id ? addItems(c, parts) : move && c.id === cart.id ? { ...c, items: c.items.filter((i) => !ids.includes(i.id)) } : c)),
            ...(fresh ? [addItems(dest, parts)] : []),
          ],
        };
      });
    };
    if (target) return go(target, false);
    setNaming({ label: 'New cart name', save: (n) => go(newCart(n), true) });
  };
  const addCart = (c: Cart) => {
    const fresh = { ...c, items: c.items.map((i) => ({ ...i, id: crypto.randomUUID() })) };
    return update((s) => ({ ...s, carts: [...s.carts, fresh], activeId: fresh.id }));
  };

  async function run(label: string, fn: () => Promise<unknown>) {
    setStatus(`${label}…`);
    setRunning((n) => n + 1);
    try {
      const result = await fn();
      setStatus(typeof result === 'string' ? result : '');
    } catch (e) {
      setStatus(`${label} failed: ${(e as Error).message}`);
    } finally {
      setRunning((n) => n - 1);
    }
  }

  const bring = async (items: Item[]) => {
    let fresh: Item[] = [];
    await setCart((c) => {
      const next = addItems(c, items);
      fresh = next.items.filter((i) => items.some((x) => key(x) === key(i)));
      return next;
    });
    void refreshAll(fresh);
  };

  const sendToVendor = (vendor: string, items: Item[]) =>
    run(`Sending to ${vendorName(vendor)}`, async () => {
      const v = vendorById(vendor);
      if (!v) throw new Error('Unknown vendor');
      setMissed(undefined);
      const open = items.filter(loose);
      if (open.length) return `Choose an option first: ${open.map((i) => i.name).join(', ')}`;
      if (demo) return demo.send(v.id, items).then(() => `Sent ${itemCount(units(items))} to ${v.name}`);
      const tabId = await vendorTab(v, v.fill.ping ?? v.fill.cart);
      const count = await inTab(tabId, v.fill.count).catch(() => undefined);
      if (count) return void setAsk({ vendor: v, items, tabId, count });
      return fill(v, items, tabId, false, count === 0);
    });

  async function fill(v: Vendor, items: Item[], tabId: number, replace: boolean, empty = replace) {
    const { failed, open, apart } = await fillCart(v, items, tabId, replace, empty);
    if (failed.length) {
      await setShared('missed', { title: `${v.name} could not add`, list: failed });
      await browser.storage.local.set({ panel: { open: 'full', by: 'send' } });
    }
    await open();
    return failed.length ? '' : `Sent ${itemCount(units(items.filter((i) => !apart.includes(i.id))))} to ${v.name}${apart.length ? ', pre-orders opened in their own tab' : ''}`;
  }

  const answer = (choice: 'replace' | 'add' | 'import') => {
    const a = ask!;
    setAsk(undefined);
    if (choice === 'import')
      return run(`Importing your ${a.vendor.name} cart`, async () => {
        const read = (id: number): Promise<Found[]> => browser.tabs.sendMessage(id, { type: 'readCart' });
        let found = await read(a.tabId).catch(() => []);
        if (units(found) < a.count) {
          const tab = await browser.tabs.create({ url: a.vendor.home + a.vendor.fill.cart, active: false });
          for (let n = 0, same = 0; n < 40 && same < 4 && units(found) < a.count; n++) {
            await new Promise((r) => setTimeout(r, 250));
            const now = await read(tab.id!).catch(() => []);
            if (units(now) > units(found)) [found, same] = [now, 0];
            else if (now.length) same++;
          }
          await browser.tabs.remove(tab.id!);
          if (!found.length) throw new Error('the cart page did not open');
        }
        void leave(a.vendor, a.tabId);
        await bring(found.map((p) => toItem(p, p.qty)));
        return `Added ${itemCount(units(found))} from ${a.vendor.name} to this order`;
      });
    return run(`Sending to ${a.vendor.name}`, () => fill(a.vendor, a.items, a.tabId, choice === 'replace'));
  };

  const refreshPrices = async (items: Item[]) => {
    setPending(new Set(items.map((i) => i.id)));
    const failed = await refreshAll(items, (id) =>
      setPending((p) => {
        const next = new Set(p);
        next.delete(id);
        return next;
      }),
    );
    setPending(new Set());
    setParty((n) => n + 1);
    unchecked(failed);
  };

  const share = (how: 'copy' | 'email') =>
    run('Sharing', async () => {
      const link = await publish(cart);
      if (how === 'copy') {
        copy(link);
        return shared?.frozen ? 'Link copied. It is frozen, so it will not change.' : 'Link copied. It stays up to date as you edit this cart.';
      }
      const body = `Here is the Argo Order "${cart.name}" (${itemCount(units(cart.items))}, ${money(total(cart.items))}):\n\n${link}`;
      Object.assign(document.createElement('a'), { href: `mailto:?subject=${encodeURIComponent(`Argo Order: ${cart.name}`)}&body=${encodeURIComponent(body)}` }).click();
      return '';
    });

  const importItems = async (items: Row[], into: string, name: string, learned: Record<string, string> = {}) => {
    const target = state.carts.find((c) => c.id === into);
    const rows: Row[] = await Promise.all(
      items.map(async (i) => {
        const hit = await bySku(i);
        if (hit) return { ...i, vendor: hit.vendor, ...(i.name === i.sku && { name: hit.name, variant: hit.variant, subteam: i.subteam ?? subteamFor(hit.name, hit.vendor) }), ...(!i.variantId && { variantId: hit.variantId, url: hit.url }), image: i.image ?? hit.image, price: i.price ?? hit.price, stock: i.stock ?? hit.stock };
        const mine = !i.variantId && i.sku && target?.items.find((x) => x.vendor === i.vendor && x.sku.toUpperCase() === i.sku.toUpperCase());
        return mine ? { ...i, variantId: mine.variantId } : i;
      }),
    );
    const known = rows.map(tidy);
    const made = newCart(name);
    setStatus(`Added ${itemCount(units(known))} to “${(target ?? made).name}”`);
    const untagged = known.filter((_, n) => !rows[n]!.subteam);
    const guessed = new Set<string>();
    let fresh: Item[] = [];
    await update((s) => {
      const next = addItems(s.carts.find((c) => c.id === into) ?? made, known);
      fresh = next.items.filter((i) => known.some((x) => key(x) === key(i)));
      const had = new Set(s.carts.flatMap((c) => c.items.map((i) => i.id)));
      for (const i of fresh) if (!had.has(i.id) && untagged.some((x) => key(x) === key(i))) guessed.add(i.id);
      return { ...s, learned: { ...s.learned, ...learned }, activeId: next.id, carts: into ? s.carts.map((c) => (c.id === into ? next : c)) : [...s.carts, next] };
    });
    setPending(new Set(fresh.map((i) => i.id)));
    const missed = await refreshAll(fresh, (id) => setPending((p) => new Set([...p].filter((x) => x !== id))), guessed);
    setPending(new Set());
    unchecked(missed);
  };

  const format = formatOf(state);
  const shared = shares[cart.id];
  const was = shared?.was;
  const diffs = was ? [
    ...cart.items.flatMap((i) => {
      const o = was!.find((w) => w.id === i.id);
      const part = (x: Item) => [vendorById(x.vendor)?.name, x.sku, x.variant].filter(Boolean).join(' · ');
      if (!o) return [{ i, from: '', to: `${part(i)} · ×${i.qty}` }];
      const swapped = o.vendor !== i.vendor || o.sku !== i.sku;
      return [
        swapped && { i, from: part(o), to: part(i) },
        o.qty !== i.qty && { i, from: `×${o.qty}`, to: `×${i.qty}` },
        ...(['variant', 'subteam', 'priority', 'notes'] as const).map((f) => !(swapped && f === 'variant') && (o[f] ?? '') !== (i[f] ?? '') && { i, from: o[f] || 'None', to: i[f] || 'None' }),
      ].filter((d) => !!d);
    }),
    ...was!.filter((o) => !cart.items.some((i) => i.id === o.id)).map((i) => ({ i, from: `${[vendorById(i.vendor)?.name, i.sku, i.variant].filter(Boolean).join(' · ')} · ×${i.qty}`, to: 'Removed' })),
  ] : [];
  const since = (i: Item) => [...new Set(diffs.filter((d) => d.i.id === i.id).map((d) => (!d.from ? 'New' : d.to === 'Removed' ? '' : d.from.startsWith('×') ? `${d.from} → ${d.to}` : d.i.sku && d.to.includes(d.i.sku) ? 'Swapped' : 'Edited')))].join(', ');
  const frozenOn = shared?.frozen && new Date(shared.frozen).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const exportAs = (how: 'copy' | 'csv' | 'xlsx' | 'sheets', vendor = '') => {
    const items = cart.items.filter((i) => !vendor || i.vendor === vendor);
    if (how === 'copy')
      return run('Copying', async () => {
        await copyRows(items, format);
        return `Copied ${items.length} ${items.length === 1 ? 'row' : 'rows'}. Paste them into any spreadsheet.`;
      });
    if (how === 'sheets')
      return run('Sharing', async () => {
        copy(`=IMPORTDATA("${await publish(cart)}.csv${sheetsQuery(format)}")`);
        return `Formula copied. Paste it into a cell in a Google Sheet and click “Allow access” when Sheets asks. ${shared?.frozen ? 'The link is frozen, so the sheet will not change.' : 'The line under the rows says when it last changed.'}`;
      });
    return run('Exporting', () => exportFile(vendor ? `${cart.name} - ${vendorName(vendor)}` : cart.name, items, format, how, state.perVendor !== false && !vendor).then(() => ''));
  };
  const setFrozen = (on: boolean) =>
    run(on ? 'Freezing' : 'Unfreezing', async () => {
      await freeze(cart, on);
      return on ? 'Link frozen. It keeps this version, whatever you change here.' : 'Link is live again. It follows your edits.';
    });

  const copyList = (items: Item[]) =>
    run('Copying', async () => {
      copy(items.map((i) => `${i.sku}\t${i.qty}\t${i.name}\t${moneyEach(unit(i, i.qty))}`).join('\n'));
      return 'List copied';
    });

  const comparedItem = cart.items.find((i) => i.id === comparing);

  const byVendor = group(cart.items, 'vendor', vendorName);
  const view = state.view ?? 'compact';
  const placed = cart.items.map((i) => ({ ...i, ...editing.get(i.id) }));
  const groupings = (['vendor', 'subteam', 'priority'] as GroupBy[]).filter((g) =>
    g === 'vendor' ? byVendor.length > 1 : new Set(placed.map((i) => i[g as 'subteam' | 'priority'])).size > 1,
  );
  const by = groupings.includes(groupBy) ? groupBy : 'none';
  const live = (id: string) => cart.items.find((i) => i.id === id)!;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = placed.filter((i) => {
    const text = `${i.name} ${i.variant} ${i.sku} ${vendorName(i.vendor)} ${i.subteam} ${i.priority} ${i.notes}`.toLowerCase();
    return groupings.every((g) => !only[g]?.length || only[g].includes(i[g as 'vendor'])) && words.every((w) => text.includes(w));
  });
  const label = (g: GroupBy, value: string) => (g === 'vendor' ? vendorName(value) : value);
  const groups = group(shown, by, vendorName).map(([name, items]) => [name, items.map((i) => live(i.id))] as const);
  const refreshing = pending.size > 0;
  const head = all === state.activeId ? undefined : new Set(groups.flatMap(([, items]) => items).slice(0, 30));
  const skip = (i: Item) => !!state.skipOut && stockKind(i.stock ?? '') === 'bad';
  const counted = (items: Item[]) => total(items.filter((i) => !skip(i) && !pending.has(i.id)));
  const skipped = cart.items.filter((i) => stockKind(i.stock ?? '') === 'bad');
  const tint = (vendor: string) => {
    const [v1, v2] = brand(vendor);
    return { '--v1': v1, '--v2': v2 } as React.CSSProperties;
  };

  const part = (i: Item) => {
    const choices = options[listing(i)];
    const sig = [view, by, selected.has(i.id), pending.has(i.id), editing.has(i.id), skip(i), editing.has(i.id) ? JSON.stringify(choices) : choices?.length, since(i)].join();
    const had = cards.current.get(i);
    if (had?.sig === sig) return had.el;
    const el = (
      <div className={`part ${view}${loose(i) ? ' needs' : ''}${selected.has(i.id) ? ' selected' : ''}${pending.has(i.id) ? ' pending' : ''}`} key={i.id} style={tint(i.vendor)}>
        {view === 'detailed' && (i.image ? <img className="part-thumb" src={thumb(i.image)} alt="" /> : <span className="part-thumb"><svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="2.5" width="12" height="11" rx="2" /><circle cx="5.6" cy="6" r="1.1" /><path d="m2.5 11.5 3.3-3 2.4 2 2.3-2.4 3 3.2" /></svg></span>)}
        <div className="part-main">
          <div className="part-top">
            <input type="checkbox" className="select" aria-label={`Select ${i.name}`} checked={selected.has(i.id)} onChange={() => toggleSelected(i.id)} />
            <span className="part-vendor"><Logo vendor={i.vendor} />{by !== 'vendor' && vendorName(i.vendor)}{shownSku(i) && <span className="sku">{shownSku(i)}</span>}</span>
            <span className="part-tools">
              <button className="icon-only" title="Modify" aria-label={`Modify ${i.name}`} aria-pressed={editing.has(i.id)} onClick={() => toggleEditing([i.id])}>{PENCIL}</button>
              <button className="icon-only" title="Alternatives" aria-label={`Alternatives for ${i.name}`} onClick={() => setComparing(i.id)}>{SWAP}</button>
            </span>
          </div>
          <a className="part-name" href={i.url} target="_blank" title={i.name}>{i.name}{i.variant && <span className="muted"> · {i.variant}</span>}</a>
          {loose(i) && !!choices?.length && (
            <select className="tag-select need" aria-label={`Option for ${i.name}`} value="" onChange={(e) => { const to = choices.find((o) => o.variantId === e.target.value)!; void become(i.id, (now) => ({ ...now, breaks: undefined, fee: undefined, step: undefined, ...to })); }}>
              <option value="" disabled>Choose an option to send this part</option>
              {choices.map((o) => <option key={o.variantId} value={o.variantId}>{o.variant}</option>)}
            </select>
          )}
          {(view === 'detailed' || i.priority === 'Urgent') && (
            <div className="part-tags">
              {view === 'detailed' && <span className={tagClass(i.subteam)}>{i.subteam}</span>}
              <span className={tagClass(i.priority)}>{i.priority}</span>
              {view === 'detailed' && i.notes && <span className="part-notes">{i.notes}</span>}
            </div>
          )}
          <div className="part-bottom">
            <span className={`part-price${skip(i) ? ' skip' : ''}`} title={skip(i) ? 'Out of stock, not counted in the total' : undefined}><b key={unit(i, i.qty)} className="flip">{money((unit(i, i.qty) ?? 0) * i.qty)}</b></span>
            {stockText(i) && <span key={stockText(i)} className={`dot flip ${stockKind(stockText(i))}`}>{stockText(i)}</span>}
            {since(i) && <span className="dot since" title="Changed here since the shared link was frozen. The link does not show it.">{since(i)}</span>}
            {loose(i) && !choices?.length && (choices?.length === 0 ? <a className="dot warn pick" title="There is nothing to choose from here. Open the page to find the part" href={i.url} target="_blank">Open its page</a> : <button className="dot warn pick" title="This part comes in more than one option and none is chosen, so it cannot be sent to a cart" onClick={() => toggleEditing([i.id], true)}>Choose option</button>)}
            <div className="pctl">
              <div className="qstep">
                <button aria-label={`Decrease ${i.name}`} disabled={i.qty <= 1} onClick={() => setItem(i.id, { qty: i.qty - 1 })}>−</button>
                <input
                  aria-label={`Quantity of ${i.name}`}
                  inputMode="numeric"
                  defaultValue={i.qty}
                  ref={(el) => void (el && el !== document.activeElement && (el.value = String(i.qty)))}
                  onChange={(e) => Number(e.target.value) >= 1 && setItem(i.id, { qty: Math.floor(Number(e.target.value)) })}
                  onBlur={(e) => (e.target.value = String(i.qty))}
                  onFocus={(e) => e.target.select()}
                />
                <button aria-label={`Increase ${i.name}`} onClick={() => setItem(i.id, { qty: i.qty + 1 })}>+</button>
              </div>
              <span className="unit" key={unit(i, i.qty)}>× <span className="flip">{moneyEach(unit(i, i.qty))}</span></span>
              <button className="icon-only trash" title="Delete" aria-label={`Delete ${i.name}`} onClick={() => removeItems([i.id])}>
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 4.5h11M6.5 4.5V3h3v1.5M4 4.5l.7 9h6.6l.7-9M6.8 7v4M9.2 7v4" /></svg>
              </button>
            </div>
          </div>
        </div>
        {editing.has(i.id) && (
          <div className="editor">
            {choices && choices.length > 1 && (
              <label className="edit-row">
                <span>Option</span>
                <select className="tag-select" value={i.variantId} onChange={(e) => { const to = choices.find((o) => o.variantId === e.target.value)!; void become(i.id, (now) => ({ ...now, breaks: undefined, fee: undefined, step: undefined, ...to })); }}>
                  {!choices.some((o) => o.variantId === i.variantId) && <option value={i.variantId}>Choose…</option>}
                  {choices.map((o) => <option key={o.variantId} value={o.variantId}>{o.variant}</option>)}
                </select>
              </label>
            )}
            <label className="edit-row">
              <span>Subteam</span>
              <select className={`tag-select ${i.subteam.toLowerCase()}`} value={i.subteam} onChange={(e) => setItem(i.id, { subteam: e.target.value as Item['subteam'] })}>
                {SUBTEAMS.map((t) => <option key={t} className={t.toLowerCase()}>{t}</option>)}
              </select>
            </label>
            <label className="edit-row">
              <span>Priority</span>
              <select className={`tag-select ${i.priority.toLowerCase()}`} value={i.priority} onChange={(e) => setItem(i.id, { priority: e.target.value as Item['priority'] })}>
                {PRIORITIES.map((t) => <option key={t} className={t.toLowerCase()}>{t}</option>)}
              </select>
            </label>
            <label className="edit-row">
              <span>Notes</span>
              <input placeholder="Anything the team should know" value={i.notes} onChange={(e) => setItem(i.id, { notes: e.target.value })} />
            </label>
            <div className="row">
              <button className="primary small" onClick={() => toggleEditing([i.id])}>Done</button>
            </div>
          </div>
        )}
      </div>
    );
    cards.current.set(i, { sig, el });
    return el;
  };

  return (
    <>
      {comparedItem && <Compare key={comparedItem.id} item={comparedItem} state={state} update={update} choose={(p) => become(comparedItem.id, (now) => substitute(now, p))} close={() => setComparing(undefined)} />}
      <div hidden={!!comparedItem}>
      <header className="top">
        <h1><span>Argo</span> Order</h1>
        <nav className="ribbon" aria-label="Cart tools">
          {embedded && (
            <button className="icon-only" title="Back to the quick cart" aria-label="Back to the quick cart" onClick={() => parent.postMessage('argo:collapse', '*')}>
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M13.5 6.5h-4v-4M9.5 6.5l4.5-4.5M2.5 9.5h4v4M6.5 9.5 2 14" /></svg>
            </button>
          )}
          <button className="icon-only" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!history.past} onClick={() => travel(true)}>
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5.5 3 2.5 6l3 3M2.5 6h7a4 4 0 0 1 0 8H6" /></svg>
          </button>
          <button className="icon-only" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!history.future} onClick={() => travel(false)}>
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10.5 3l3 3-3 3M13.5 6h-7a4 4 0 0 0 0 8H10" /></svg>
          </button>
          <button className="tool" onClick={() => setDialog('import')}>Import</button>
          <details className="menu">
            <summary>Export</summary>
            <div className="menu-list" onClick={closeMenu}>
              <button disabled={!cart.items.length} onClick={() => exportAs('copy')}>Copy rows</button>
              <button disabled={!cart.items.length} onClick={() => exportAs('csv')}>Download CSV</button>
              <button disabled={!cart.items.length} onClick={() => exportAs('xlsx')}>Download Excel</button>
              <button disabled={!cart.items.length} onClick={() => exportAs('sheets')}>Google Sheets formula<span className="muted">{shared?.frozen ? 'Frozen' : 'Live'}</span></button>
              <hr />
              {formatsOf(state).length > 1 && formatsOf(state).map((f) => (
                <button key={f.id} role="menuitemradio" aria-checked={f.id === format.id} className={f.id === format.id ? 'current' : ''} onClick={() => update((s) => ({ ...s, formatId: f.id }))}>{f.name}</button>
              ))}
              <button onClick={() => setDialog('columns')}>Edit templates…</button>
            </div>
          </details>
          <details className="menu">
            <summary className="icon-only" title="Share" aria-label="Share">
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"><path d="M14.5 1.5 7 9M14.5 1.5 10 14.5 7 9 1.5 6.2z" /></svg>
            </summary>
            <div className="menu-list" onClick={closeMenu}>
              <button onClick={() => share('copy')}>Copy link</button>
              <button onClick={() => share('email')}>Email</button>
            </div>
          </details>
          <button className={`icon-only${refreshing ? ' spin' : ''}`} title="Refresh prices and stock" aria-label={refreshing ? 'Checking prices and stock' : 'Refresh prices and stock'} disabled={refreshing} onClick={() => refreshPrices(groups.flatMap(([, items]) => items))}>
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2v3h-3" /></svg>
          </button>
        </nav>
      </header>

      {status && <div className="toast" role="status" onClick={() => setStatus('')}>{status}</div>}

      {ask && (
        <div className="scrim" onClick={() => (setAsk(undefined), void leave(ask.vendor, ask.tabId))}>
          <div className="dialog" role="alertdialog" aria-labelledby="ask-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="ask-title">Your cart at {ask.vendor.name} already has {itemCount(ask.count)}</h2>
            <p className="muted">You're sending {itemCount(units(ask.items))} from “{cart.name}”. What should happen to what's already in your cart at {ask.vendor.name}?</p>
            <button className="choice primary" autoFocus onClick={() => answer('replace')}>
              <b>Replace it with this order</b>
              <span>Empties your cart at {ask.vendor.name} first, so it matches this order exactly</span>
            </button>
            <button className="choice" onClick={() => answer('add')}>
              <b>Keep it and add this order</b>
              <span>Your cart at {ask.vendor.name} ends up with both</span>
            </button>
            <button className="choice" onClick={() => answer('import')}>
              <b>Bring those items into this order</b>
              <span>Copies your cart at {ask.vendor.name} into “{cart.name}” so you can review it, without sending anything</span>
            </button>
            <button className="link" onClick={() => (setAsk(undefined), void leave(ask.vendor, ask.tabId))}>Cancel</button>
          </div>
        </div>
      )}

      {dialog === 'import' && <ImportDialog carts={state.carts} known={knownHeaders(state)} close={() => setDialog(undefined)} save={importItems} />}
      {dialog === 'columns' && <ColumnsDialog state={state} update={update} cart={cart} known={knownHeaders(state)} close={() => setDialog(undefined)} />}

      {confirming && (
        <div className="scrim" onClick={() => setConfirming(undefined)}>
          <div className="dialog" role="alertdialog" aria-labelledby="confirm-title" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && setConfirming(undefined)}>
            <h2 id="confirm-title">{confirming.title}</h2>
            <div className="row">
              <button className="danger" autoFocus onClick={() => { setConfirming(undefined); confirming.run(); }}>{confirming.yes}</button>
              <button onClick={() => setConfirming(undefined)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {missed && (
        <div className="scrim" onClick={() => setMissed(undefined)}>
          <div className="dialog" role="alertdialog" aria-labelledby="missed-title" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && setMissed(undefined)}>
            <h2 id="missed-title">{missed.title}</h2>
            <ul>{missed.list.map((l) => <li key={l}>{l}</li>)}</ul>
            <div className="row">
              <button className="primary" autoFocus onClick={() => setMissed(undefined)}>OK</button>
            </div>
          </div>
        </div>
      )}

      <section className="summary">
        {!naming && <div className="cart-row">
        <button className="cart-name" title="Rename" onClick={() => setNaming({ label: 'Cart name', value: cart.name, save: (n) => setCart((c) => ({ ...c, name: n })) })}>{cart.name}</button>
        <details className="menu cart-menu">
          <summary title="Switch cart" aria-label="Switch cart" />
          <div className="menu-list" onClick={closeMenu}>
            {state.carts.map((c) => (
              <button key={c.id} className={c.id === cart.id ? 'current' : ''} onClick={() => update((s) => ({ ...s, activeId: c.id }))}>
                {c.name}<span className="muted">{itemCount(units(c.items))}</span>
              </button>
            ))}
            <hr />
            <button onClick={() => setNaming({ label: 'New cart name', save: (n) => addCart(newCart(n)) })}>New cart</button>
          </div>
        </details>
        <details className="menu">
          <summary className="icon" title="Cart actions" aria-label="Cart actions">⋯</summary>
          <div className="menu-list" onClick={closeMenu}>
            <button onClick={() => addCart(newCart(`${cart.name} (copy)`, cart.items))}>Duplicate</button>
            {state.carts.filter((c) => c.id !== cart.id).map((other) => (
              <button key={other.id} onClick={() => bring(other.items)}>Merge in “{other.name}”</button>
            ))}
            {(!!cart.items.length || state.carts.length > 1 || shared) && <hr />}
            {!!cart.items.length && (
              <button className="danger" onClick={() => setConfirming({ title: `Remove all ${itemCount(units(cart.items))} from “${cart.name}”?`, yes: 'Clear cart', run: () => removeItems(cart.items.map((i) => i.id)) })}>
                Clear cart
              </button>
            )}
            {(state.carts.length > 1 || shared) && (
              <button
                className="danger"
                onClick={() => setConfirming({
                  title: `Delete “${cart.name}” and its ${itemCount(units(cart.items))}?${shared ? ' Its shared link keeps working.' : ''}`,
                  yes: 'Delete cart',
                  run: () => update((s) => dropCart(s, cart.id)),
                })}
              >
                Delete cart
              </button>
            )}
          </div>
        </details>
        {shared && (
          <button className={`link-state${shared.frozen ? ' frozen' : ''}`} title={shared.frozen ? `Shared link frozen ${frozenOn}. Click to unfreeze.` : 'Shared link updates as the cart changes. Click to freeze.'} onClick={() => setFrozen(!shared.frozen)}>
            <i />
            {shared.frozen ? 'Frozen' : 'Live'}
          </button>
        )}
        </div>}
        {naming && (
          <NameInput
            key={naming.label}
            label={naming.label}
            value={naming.value}
            done={(name) => {
              setNaming(undefined);
              if (name) naming.save(name);
            }}
          />
        )}
        <div className={`big${refreshing ? ' counting' : ''}${party ? ' party' : ''}`} key={party} aria-busy={refreshing}>
          <Count key={refreshing ? 'refresh' : 'idle'} cents={counted(cart.items)} />
          {!!party && SPARKS.flatMap((c, n) => [0, 1].map((k) => <span key={`${n}${k}`} className="spark" style={{ background: c, '--a': `${(n * 2 + k) * 36}deg` } as React.CSSProperties} />))}
        </div>
        <div className="muted">
          {itemCount(units(cart.items))} from {byVendor.length} {byVendor.length === 1 ? 'vendor' : 'vendors'}
        </div>
        {!!diffs.length && (
          <div className="skip-row since">
            {diffs.length} {diffs.length === 1 ? 'change' : 'changes'} since the link was frozen
            <span className="hint" tabIndex={0} aria-label="Show what changed since the link was frozen">
              ?
              <span className="hint-pop" role="tooltip">
                {diffs.map((d, n) => (
                  <span key={n}><Logo vendor={d.i.vendor} />{d.i.name}<b>{d.from || 'New'} → {d.to}</b></span>
                ))}
              </span>
            </span>
          </div>
        )}
        {!!skipped.length && (
          <div className="skip-row">
            <label className="skip-toggle">
              <input type="checkbox" role="switch" checked={!state.skipOut} onChange={() => update((s) => ({ ...s, skipOut: !s.skipOut }))} />
              Count {skipped.length} out-of-stock {skipped.length === 1 ? 'part' : 'parts'}
            </label>
            <span className="hint" tabIndex={0} aria-label="Show the out-of-stock parts">
              ?
              <span className="hint-pop" role="tooltip">
                {skipped.map((i) => (
                  <span key={i.id}><Logo vendor={i.vendor} />{i.name}{i.variant && ` · ${i.variant}`}<b>{money((unit(i, i.qty) ?? 0) * i.qty)}</b></span>
                ))}
              </span>
            </span>
          </div>
        )}
      </section>

      {!cart.items.length && (
        <section className="empty">
          <h2>This cart is empty</h2>
          <div className="muted">Add parts from any supported vendor, or use Import above.</div>
        </section>
      )}

      {!!cart.items.length && (
        <section className="card">
          <h2>Order by vendor</h2>
          {byVendor.map(([vendor, items]) => (
            <div className="vendor" key={vendor}>
              <Logo vendor={vendor} />
              <div className="vinfo">
                <div className="vname">{vendorName(vendor)}</div>
                <div className="muted">{itemCount(units(items))} · <b>{money(total(items.filter((i) => !skip(i))))}</b></div>
              </div>
              <div className="actions">
                {vendorById(vendor) && <button className="primary small" disabled={!!running} onClick={() => sendToVendor(vendor, items)}>Send to cart</button>}
                <details className="menu">
                  <summary className="icon" aria-label={`More for ${vendorName(vendor)}`}>⋯</summary>
                  <div className="menu-list" onClick={closeMenu}>
                    <button onClick={() => copyList(items)}>Copy list</button>
                    <button onClick={() => exportAs('copy', vendor)}>Copy rows</button>
                    <button onClick={() => exportAs('csv', vendor)}>Download CSV</button>
                  </div>
                </details>
              </div>
            </div>
          ))}
        </section>
      )}

      {!!cart.items.length && (
        <section className={`parts${refreshing ? ' refreshing' : ''}`}>
          <div className="card-head">
            <label className={`select-all${selected.size ? ' on' : ''}`}>
              <input
                type="checkbox"
                aria-label="Select all parts"
                checked={!!shown.length && shown.every((i) => selected.has(i.id))}
                ref={(el) => void (el && (el.indeterminate = selected.size > 0 && !shown.every((i) => selected.has(i.id))))}
                onChange={(e) => setTicked(e.target.checked ? shown.map((i) => i.id) : [])}
              />
              <h2>Parts</h2>
            </label>
            <div className="head-tools">
              <button
                className="icon-only"
                title={view === 'compact' ? 'Detailed view' : 'Compact view'}
                aria-label={view === 'compact' ? 'Switch to detailed view' : 'Switch to compact view'}
                onClick={() => update((s) => ({ ...s, view: view === 'compact' ? 'detailed' : 'compact' }))}
              >
                {view === 'compact' ? (
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"><rect x="2" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="2" y="9" width="4.5" height="4.5" rx="1" /><path d="M9 4h5M9 6h3M9 10.5h5M9 12.5h3" strokeLinecap="round" /></svg>
                ) : (
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" /></svg>
                )}
              </button>
            </div>
          </div>
          <div className="searchbar part-search">
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></svg>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search parts, SKUs, vendors" aria-label="Search parts" />
            {query && <button className="icon-only" aria-label="Clear search" onClick={() => setQuery('')}>×</button>}
          </div>
          {!!groupings.length && (
            <div className="filters">
              <details className="menu">
                <summary>Group: {by === 'none' ? 'None' : by[0]!.toUpperCase() + by.slice(1)}</summary>
                <div className="menu-list left" onClick={closeMenu}>
                  {[...groupings, 'none' as GroupBy].map((g) => (
                    <button key={g} className={by === g ? 'current' : ''} onClick={() => setGroupBy(g)}>{g === 'none' ? 'None' : g[0]!.toUpperCase() + g.slice(1)}</button>
                  ))}
                </div>
              </details>
              {groupings.map((g) => {
                const picked = only[g] ?? [];
                const plural = g === 'priority' ? 'priorities' : `${g}s`;
                return (
                  <details className={`menu${picked.length ? ' on' : ''}`} key={g}>
                    <summary aria-label={`Filter by ${g}`}>{picked.length > 1 ? `${picked.length} ${plural}` : picked[0] ? label(g, picked[0]) : g[0]!.toUpperCase() + g.slice(1)}</summary>
                    <div className="menu-list left">
                      <button className={picked.length ? '' : 'current'} onClick={() => setOnly((o) => ({ ...o, [g]: [] }))}>All {plural}</button>
                      {[...new Set(placed.map((i) => i[g as 'vendor']))].map((value) => (
                        <button key={value} role="menuitemcheckbox" aria-checked={picked.includes(value)} className={picked.includes(value) ? 'current' : ''} onClick={() => setOnly((o) => ({ ...o, [g]: picked.includes(value) ? picked.filter((p) => p !== value) : [...picked, value] }))}>
                          {label(g, value)}
                        </button>
                      ))}
                    </div>
                  </details>
                );
              })}
            </div>
          )}
          {!shown.length && (
            <div className="muted no-match">
              No parts match. <button className="link" onClick={() => { setQuery(''); setOnly({}); }}>Clear search and filters</button>
            </div>
          )}
          {groups.map(([name, items]) => (
            <div className={`part-group${by === 'subteam' || by === 'priority' ? ` ${name.toLowerCase()}` : ''}`} key={name} style={by === 'vendor' ? tint(name) : undefined}>
              <h3>
                {by === 'vendor' ? <span className="group-name"><Logo vendor={name} />{vendorName(name)}</span> : by === 'none' ? <span className="group-name">All parts</span> : <span className={tagClass(name)}>{name}</span>}
                <span>{money(counted(items))}</span>
              </h3>
              {(head ? items.filter((i) => head.has(i)) : items).map(part)}
            </div>
          ))}
          {!!selected.size && (
            <div className="selbar" role="toolbar" aria-label="Selected parts">
              <span>{selected.size} selected</span>
              <button onClick={() => { toggleEditing([...selected], true); setTicked([]); }}>Modify</button>
              {[false, true].map((move) => (
                <details className="menu" key={String(move)}>
                  <summary>{move ? 'Move' : 'Copy'}</summary>
                  <div className="menu-list" onClick={closeMenu}>
                    {state.carts.filter((c) => c.id !== cart.id).map((c) => (
                      <button key={c.id} onClick={() => sendTo(move, c)}>{move ? 'Move' : 'Copy'} to “{c.name}”</button>
                    ))}
                    <button onClick={() => sendTo(move)}>{move ? 'Move' : 'Copy'} to a new cart…</button>
                  </div>
                </details>
              ))}
              <button className="danger" onClick={() => setConfirming({ title: `Delete ${selected.size} ${selected.size === 1 ? 'part' : 'parts'} from “${cart.name}”?`, yes: 'Delete', run: () => removeItems([...selected]) })}>Delete</button>
              <button className="icon-only" aria-label="Clear selection" onClick={() => setTicked([])}>×</button>
            </div>
          )}
        </section>
      )}
      </div>
    </>
  );
}
