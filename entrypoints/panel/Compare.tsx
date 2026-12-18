import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  defaultFilters,
  isFiltered,
  groupOf,
  key,
  link,
  moneyEach,
  product,
  thumb,
  unit,
  unlink,
  shownSku, stockKind,
  type Filters,
  type Item,
  type Product,
  type State,
} from '@/src/model';
import { load, revisions, twins, type Entry } from '@/src/catalog';
import { alike, nameKey, specOf } from '@/src/spec';
import { guessVendor, readUrl, vendorById, vendorName, vendors, type Found } from '@/src/vendors';
import { vendorLogo } from '@/src/logos';
import { listenShared, setShared, sharedValue } from '@/src/store';

export function useShared<T>(name: string, fallback: T) {
  const value = (useSyncExternalStore(listenShared, () => sharedValue(name)) ?? fallback) as T;
  const set = (next: T | ((old: T) => T)) => void setShared(name, next instanceof Function ? next((sharedValue(name) ?? fallback) as T) : next);
  return [value, set] as const;
}

export function Logo({ vendor }: { vendor: string }) {
  const src = vendorLogo(vendor);
  return src ? <img className="logo" alt="" src={src} /> : <span className="logo mono">{vendorName(vendor)[0]}</span>;
}

const cataloged = vendors.filter((v) => v.catalog).map((v) => v.id);
const optKey = (url: string) => url.split('#')[0]!.replace(/\/(?=\?|$)/, '').toLowerCase();
const fullName = (p: Product) => (p.variant ? `${p.name} ${p.variant}` : p.name);
const BRANDS = /\b(wcp|west coast products|rev|rev robotics|ctre|ctr electronics|andymark|thrifty|ttb|swyft|sds)\b/gi;
const startQuery = (name: string) => name.replace(/[®™()]/g, ' ').replace(BRANDS, ' ').replace(/\s+/g, ' ').trim();

export function NameInput({ label, value = '', done }: { label: string; value?: string; done: (name?: string) => void }) {
  const [name, setName] = useState(value);
  return (
    <form
      className="name-input"
      onSubmit={(e) => {
        e.preventDefault();
        done(name.trim() || undefined);
      }}
    >
      <input autoFocus aria-label={label} placeholder={label} value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} onKeyDown={(e) => e.key === 'Escape' && done()} />
      <button className="primary small" type="submit">Save</button>
      <button className="small" type="button" onClick={() => done()}>Cancel</button>
    </form>
  );
}

interface Props {
  item: Item;
  state: State;
  update: (fn: (s: State) => State) => unknown;
  choose: (p: Product) => unknown;
  close: () => void;
}

type Option = Product & { saved: boolean; similar: boolean };
let direct = false;
const bare = ({ saved, similar, kind, spec, twin, qty, ...p }: Product & Partial<Option & Entry & { qty: number }>): Product => p;

export const closeMenu = (e: React.MouseEvent) => {
  const menu = e.currentTarget.closest('details');
  if (menu) menu.open = false;
};

export default function Compare({ item, state, update, choose, close }: Props) {
  const [alt, setAlt] = useShared<{ id: string; q?: string; hidden?: boolean }>('alt', { id: '' });
  const mine = alt.id === item.id ? alt : { id: item.id };
  const q = mine.q ?? startQuery(item.name);
  const setQ = (next: string) => (setBusy(''), setAlt({ ...mine, q: next }));
  const showHidden = !!mine.hidden;
  const setShowHidden = (hidden: boolean) => setAlt({ ...mine, hidden });
  const [visible, setVisible] = useState(!document.hidden);
  const [got, setGot] = useShared<{ id: string; by: Record<string, Product> }>('live', { id: '', by: {} });
  const live = got.id === item.id ? got.by : {};
  const [busy, setBusy] = useState('');
  const [naming, setNaming] = useState(false);
  const [[loaded, pool], setPool] = useState<[string, Entry[]]>(['', []]);
  const [crawled, setCrawled] = useState(0);
  const reading = useRef(new Set<string>());

  const self = product(item);
  const typed = q.trim() !== startQuery(item.name);
  const asked = typed ? { vendor: '', name: q.trim(), variant: '' } : self;
  const want = specOf(asked.name, asked.variant, asked.vendor);
  const scope = want ? want.kind : typed ? '*' : twins(self);
  const at = String(scope);
  const hay = useMemo(() => pool.map((p) => `${p.name} ${p.variant} ${p.sku}`.toLowerCase()), [pool]);
  const revised = useMemo(() => revisions(pool), [pool]);
  const matches = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const twin = twins(self).at(1);
    const judge = (p: Entry, n: number) => {
      if (!typed && twin && p.twin.includes(twin)) return 'exact';
      if (want) return p.spec && alike(want, p.spec);
      if (typed) return terms.length && terms.every((t) => hay[n]!.includes(t)) ? 'similar' : null;
      return nameKey(item.variant) === nameKey(p.variant) ? 'exact' : null;
    };
    return (loaded === at ? pool : [])
      .flatMap((p, n) => {
        const verdict = judge(p, n);
        return verdict ? [{ ...p, saved: false, similar: verdict !== 'exact' || (!typed && revised(twin, p.twin[1])) }] : [];
      })
      .sort((a, b) => Number(a.similar) - Number(b.similar))
      .slice(0, 60);
  }, [pool, q, item.id]);
  const filters = state.filters ?? defaultFilters;
  const sets = state.vendorSets ?? [];
  const rejects = new Set(state.rejects ?? []);
  const rejectKey = (p: Product) => `${key(self)}>${optKey(p.url)}`;
  const saved = (groupOf(state.links, self) ?? []).filter((p) => key(p) !== key(self));
  const isUrl = /^https?:\/\//i.test(q.trim());

  const setFilters = (patch: Partial<Filters>) => update((s) => ({ ...s, filters: { ...(s.filters ?? defaultFilters), ...patch } }));
  const setLinks = (fn: (links: Product[][]) => Product[][]) => update((s) => ({ ...s, links: fn(s.links) }));

  useEffect(() => {
    const look = () => setVisible((s) => s || !document.hidden);
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);

  useEffect(() => {
    void browser.runtime.sendMessage({ type: 'catalog' }).catch(() => {});
    const heard = (msg: { type: string }) => void (msg.type === 'crawled' && setCrawled((n) => n + 1));
    browser.runtime.onMessage.addListener(heard);
    return () => browser.runtime.onMessage.removeListener(heard);
  }, []);

  useEffect(() => {
    let current = true;
    load(scope)
      .then(async (found) => (want && !typed ? [...found, ...(await load(twins(self))).filter((p) => !found.some((f) => f.url === p.url))] : found))
      .catch(() => [] as Entry[])
      .then((found) => (found.length || direct ? ((direct = true), found) : (browser.runtime.sendMessage({ type: 'catalog', scope }) as Promise<Entry[]>)))
      .then((found) => current && setPool([at, found ?? []]));
    return () => void (current = false);
  }, [at, crawled]);

  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(
      () => {
        const stale = [...saved, ...matches.slice(0, 12)].filter((p) => p.url && !live[optKey(p.url)] && !reading.current.has(optKey(p.url)) && reading.current.add(optKey(p.url)));
        const read = stale.map((p) => readUrl(p.url).then((f) => (f && setGot((g) => ({ id: item.id, by: { ...(g.id === item.id ? g.by : {}), [optKey(p.url)]: f } })), f)).catch(() => null));
        Promise.all(read).then((found) => found.some(Boolean) && browser.runtime.sendMessage({ type: 'learn', items: found.filter(Boolean) }).catch(() => {}));
      },
      typed ? 300 : 0,
    );
    return () => clearTimeout(t);
  }, [item.id, matches, visible]);

  const path = (url: string) => url.split(/[?#]/)[0];
  const otherConfig = (p: Product) => p.vendor === item.vendor && (path(p.url) === path(item.url) || p.sku.toUpperCase() === item.sku.toUpperCase());
  const seen = new Set([optKey(item.url), key(self)]);
  const fresh = (p: Product) => !seen.has(optKey(p.url)) && !(p.sku && seen.has(key(p))) && !!seen.add(optKey(p.url)).add(key(p));
  const options: Option[] = [];
  for (const p of saved) if (fresh(p)) options.push({ ...p, ...live[optKey(p.url)], saved: true, similar: false });
  if (!isUrl) for (const p of matches) if (!otherConfig(p) && fresh(p)) options.push({ ...p, ...live[optKey(p.url)] });

  const hidden = options.filter((p) => rejects.has(rejectKey(p)));
  const shown = options
    .filter((p) => (showHidden ? rejects.has(rejectKey(p)) : !rejects.has(rejectKey(p))))
    .filter((p) => !filters.off.includes(p.vendor) && !(filters.inStockOnly && p.stock && stockKind(p.stock) === 'bad'))
    .sort((a, b) => (unit(a, item.qty) ?? Infinity) - (unit(b, item.qty) ?? Infinity));
  const exact = shown.filter((p) => !p.similar);
  const similar = shown.filter((p) => p.similar);
  const groups = filters.flat
    ? [['', exact] as const]
    : [...new Set(exact.map((p) => p.vendor))].map((v) => [v, exact.filter((p) => p.vendor === v)] as const);
  const filterVendors = [...new Set([...cataloged, ...options.map((p) => p.vendor)])];
  const changed = isFiltered(filters);
  const activeSet = sets.find((s) => filterVendors.every((v) => s.vendors.includes(v) !== filters.off.includes(v)));

  const full = async (p: Product) => bare((p.sku && p.variantId) || live[optKey(p.url)] ? p : ((await readUrl(p.url).catch(() => null)) ?? p));

  async function swap(p: Product) {
    close();
    const chosen = await full(p);
    await setLinks((links) => link(links, self, chosen));
    void choose(chosen);
  }

  async function save(p: Product) {
    setBusy(p.url);
    const chosen = await full(p);
    await setLinks((links) => link(links, self, chosen));
    setBusy('');
  }

  async function addUrl() {
    setBusy('url');
    const url = q.trim();
    const found = (await vendorById(guessVendor('', url))?.recheck?.({ variantId: '', url }, true).catch(() => null)) ?? (await readUrl(url).catch(() => null));
    if (!found?.name) return setBusy('bad-url');
    setBusy('');
    await setLinks((links) => link(links, self, bare(found as Found)));
    setQ(startQuery(item.name));
  }

  const reject = (p: Option) =>
    update((s) => ({
      ...s,
      rejects: [...(s.rejects ?? []), rejectKey(p)],
      links: p.saved ? unlink(s.links, p) : s.links,
    }));
  const restore = (p: Option) => update((s) => ({ ...s, rejects: (s.rejects ?? []).filter((r) => r !== rejectKey(p)) }));

  const saveSet = (name?: string) => {
    setNaming(false);
    if (!name) return;
    const vendorsOn = filterVendors.filter((v) => !filters.off.includes(v));
    update((s) => ({ ...s, vendorSets: [...(s.vendorSets ?? []).filter((x) => x.name !== name), { name, vendors: vendorsOn }] }));
  };
  const useSet = (vendorsOn: string[] | null) =>
    setFilters({ off: vendorsOn ? vendors.map((v) => v.id).filter((v) => !vendorsOn.includes(v)) : [] });

  const each = unit(item, item.qty);
  const card = (p: Option, showVendor: boolean, price = unit(p, item.qty)) => (
    <div className="opt" key={p.url}>
      {p.image ? <img className="opt-thumb" src={thumb(p.image)} alt="" /> : <span className="opt-thumb" />}
      <div className="opt-main">
        {showVendor && <span className="opt-vendor-line"><Logo vendor={p.vendor} />{vendorName(p.vendor)}</span>}
        <a className="opt-name" href={p.url} target="_blank" title={fullName(p)}>{p.name}</a>
        {p.variant && <span className="opt-variant">{p.variant}</span>}
        <span className="pmeta">
          {p.stock && <span className={`dot ${stockKind(p.stock)}`}>{p.stock}</span>}
          {shownSku(p) && <span className="sku">{shownSku(p)}</span>}
          {p.saved && <span className="chip">Saved</span>}
        </span>
      </div>
      <div className="opt-side">
        <div className="opt-price">
          <b>{moneyEach(price)}</b>
          {price != null && each != null && price !== each && (
            <span className={price < each ? 'cheaper' : 'pricier'}>
              {price < each ? '−' : '+'}{moneyEach(Math.abs(price - each))}
            </span>
          )}
        </div>
        <div className="opt-actions">
          {showHidden ? (
            <button onClick={() => restore(p)}>Restore</button>
          ) : (
            <>
              <button className="primary" disabled={busy === p.url} onClick={() => swap(p)}>{busy === p.url ? '…' : 'Swap'}</button>
              <details className="menu">
                <summary className="icon" aria-label={`More for ${p.name}`}>⋯</summary>
                <div className="menu-list" onClick={closeMenu}>
                  {p.saved ? (
                    <button onClick={() => setLinks((links) => unlink(links, p))}>Remove from saved</button>
                  ) : (
                    <button onClick={() => save(p)}>Save as alternative</button>
                  )}
                  <button className="danger" onClick={() => reject(p)}>Not a match</button>
                </div>
              </details>
            </>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="alts" aria-busy={loaded !== at}>
      <button className="back" onClick={close}>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M10 3 5 8l5 5" /></svg>
        Back to cart
      </button>

      <section className="hero">
        {item.image && <img className="thumb" src={thumb(item.image)} alt="" />}
        <div className="hero-main">
          <div className="hero-vendor"><Logo vendor={item.vendor} />{vendorName(item.vendor)}{item.sku !== item.variantId && ` · ${item.sku}`}</div>
          <a className="hero-name" href={item.url} target="_blank">{item.name}</a>
          {item.variant && <span className="opt-variant">{item.variant}</span>}
          <div className="hero-meta">
            <span className="hero-price">{moneyEach(each)}</span>
            {item.stock && <span className={`dot ${stockKind(item.stock)}`}>{item.stock}</span>}
            <span className="muted">× {item.qty} in cart</span>
          </div>
        </div>
      </section>

      <h2 className="alts-title">Alternatives</h2>

      <div className="searchbar">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></svg>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search parts, or paste a product link" aria-label="Search alternatives" />
      </div>

      <div className="filters">
        <details className="menu">
          <summary>{activeSet?.name ?? (filters.off.length ? `${filterVendors.filter((v) => !filters.off.includes(v)).length} vendors` : 'All vendors')}</summary>
          <div className="menu-list left">
            <button onClick={(e) => { useSet(null); closeMenu(e); }}>All vendors</button>
            {sets.map((s) => (
              <button key={s.name} className={s === activeSet ? 'current' : ''} onClick={(e) => { useSet(s.vendors); closeMenu(e); }}>
                {s.name}
                <span
                  className="muted x"
                  role="button"
                  aria-label={`Delete ${s.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    update((st) => ({ ...st, vendorSets: (st.vendorSets ?? []).filter((x) => x.name !== s.name) }));
                  }}
                >
                  ×
                </span>
              </button>
            ))}
            <button onClick={(e) => { setNaming(true); closeMenu(e); }}>Save current selection as a set…</button>
            <hr />
            {filterVendors.map((v) => (
              <label key={v} className="check">
                <input type="checkbox" checked={!filters.off.includes(v)} onChange={(e) => setFilters({ off: e.target.checked ? filters.off.filter((x) => x !== v) : [...filters.off, v] })} />
                <Logo vendor={v} />
                {vendorName(v)}
              </label>
            ))}
          </div>
        </details>
        <button className={`chip-toggle${filters.inStockOnly ? ' on' : ''}`} aria-pressed={filters.inStockOnly} onClick={() => setFilters({ inStockOnly: !filters.inStockOnly })}>
          In stock only
        </button>
        <div className="segmented" role="radiogroup" aria-label="Arrange alternatives">
          <button role="radio" aria-checked={!filters.flat} onClick={() => setFilters({ flat: false })}>By vendor</button>
          <button role="radio" aria-checked={filters.flat} onClick={() => setFilters({ flat: true })}>Cheapest</button>
        </div>
        {changed && <button className="link" onClick={() => update((s) => ({ ...s, filters: defaultFilters }))}>Reset</button>}
      </div>
      {naming && <NameInput label="Name this vendor set (e.g. Preferred)" done={saveSet} />}

      {isUrl && (
        <div className="opt add">
          <div className="opt-main">
            <span className="opt-name">Add this product as an alternative</span>
            <span className={busy === 'bad-url' ? 'error' : 'muted'}>
              {busy === 'bad-url' ? 'Could not read a product there. Use a product page from a supported vendor.' : q.trim()}
            </span>
          </div>
          <button className="primary" disabled={busy === 'url'} onClick={addUrl}>{busy === 'url' ? 'Reading…' : 'Add'}</button>
        </div>
      )}

      {!isUrl && loaded === at && !shown.length && (
        <div className="none">
          <b>{showHidden ? 'Nothing hidden' : `No alternatives found${q.trim() ? ` for “${q.trim()}”` : ''}`}</b>
          <span className="muted">Try fewer words, search one of the vendors below, or paste a product link in the search bar to add it.</span>
        </div>
      )}

      {groups.filter(([, list]) => list.length).map(([vendor, list]) => (
        <section className="opt-group" key={vendor || 'all'}>
          {vendor && <h3 className="opt-vendor"><Logo vendor={vendor} />{vendorName(vendor)}</h3>}
          {list.map((p) => card(p, !vendor))}
        </section>
      ))}

      {!!similar.length && (
        <section className="opt-group similar">
          <h3 className="opt-vendor">
            {at === '*' ? 'Search results' : 'Similar products'}
            <span className="muted">{at === '*' ? 'Matched on the words you typed, so check each one fits' : 'A different version or model, so check it fits before swapping'}</span>
          </h3>
          {similar.map((p) => card(p, true))}
        </section>
      )}

      {(hidden.length > 0 || showHidden) && (
        <button className="link hidden-toggle" onClick={() => setShowHidden(!showHidden)}>
          {showHidden ? 'Back to alternatives' : `${hidden.length} marked not a match`}
        </button>
      )}

      <section className="elsewhere">
        <span className="muted">Search elsewhere</span>
        <div className="logos">
          {vendors
            .filter((v) => !v.catalog)
            .map((v) => (
              <a key={v.id} href={v.search(isUrl ? item.name : q || item.name)} target="_blank" title={`Search ${v.name}`}>
                <Logo vendor={v.id} />
                {v.name}
              </a>
            ))}
        </div>
      </section>
    </div>
  );
}
