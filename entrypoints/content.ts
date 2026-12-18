import { addItems, dropCart, group, itemCount, key, money, moneyEach, newCart, shownSku, stockKind, stockText, thumb, total, unit, units, type Cart, type Item, type State } from '@/src/model';
import { loadHistory, loadOptions, loadState, travel, updateState, type History } from '@/src/store';
import { loadShares, SHARE, type Shares } from '@/src/share';
import { vendorLogo } from '@/src/logos';
import PANEL_CSS from './panel/style.css?inline';
import { brand, demo, hostPatterns, pageQty, parse, pooled, readUrl, vendorById, vendorForHost, vendorName, type Found, type Pick, type Vendor } from '@/src/vendors';

const BRAND = '#2c45c3';
const SHORT = '+ Argo';
const QTY = 'input[name*="qty" i], input[name*="quantity" i], input[id*="qty" i], input[id*="quantity" i]:not([id*="select" i]), input[class*="qty" i], input[class*="quantity" i], input[aria-label*="quantity" i], input[data-essential-upsell-element="quantity-input"], [data-testid*="quantity-input"] input, input[type="number"]';
const OK = '#1f8a4c';
const FONT = '"Segoe UI Variable","Segoe UI",system-ui,sans-serif';
const CHROME = 'header, nav, footer, [role="navigation"], [role="menu"], [class*="mega" i], [class*="menu" i]';
const SPARKS = [OK, '#f5b800', BRAND, '#38c172'];

const BUTTON_CSS = `
button.argo-btn.argo-btn { all: unset; box-sizing: border-box; position: relative; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; white-space: nowrap; font: 600 12px/1.2 ${FONT}; color: #fff; background: ${BRAND}; border: 1px solid ${BRAND}; border-radius: 999px; padding: 4px 11px; box-shadow: 0 1px 3px rgba(20,30,80,.18); transition: background .12s, color .12s; z-index: 2; }
button.argo-btn.argo-btn:hover:not(.argo-busy):not(.argo-off):not(.argo-done) { background: #fff; color: ${BRAND}; }
button.argo-btn.argo-mimic.argo-mimic { background: var(--m-bg); color: var(--m-fg); border-color: var(--m-border); border-width: var(--m-bw); border-radius: var(--m-r); font-family: var(--m-ff); font-size: var(--m-fs); font-weight: var(--m-fw); text-transform: var(--m-tt); letter-spacing: var(--m-ls); box-shadow: var(--m-shadow); }
button.argo-btn.argo-mimic.argo-mimic:hover:not(.argo-busy):not(.argo-off):not(.argo-done) { background: var(--m-bg); color: var(--m-fg); opacity: .85; }
button.argo-btn.argo-btn:focus-visible { outline: 2px solid ${BRAND}; outline-offset: 2px; }
button.argo-btn.argo-busy { cursor: default; }
button.argo-btn.argo-off { opacity: .45; cursor: default; box-shadow: none; }
button.argo-btn.argo-big { width: 100%; height: 42px; font-size: 13px; }
button.argo-btn.argo-link.argo-link.argo-done { border-radius: 999px; box-shadow: 0 0 0 7px ${OK}; }
button.argo-btn.argo-done.argo-done { min-width: max-content !important; padding-inline: 8px !important; color: #fff; background: ${OK}; border-color: ${OK}; transition: none; animation: argo-pop .42s cubic-bezier(.3,1.6,.5,1); }
button.argo-btn .argo-label { all: unset; position: relative; }
button.argo-btn.argo-done > :not(.argo-label, .argo-spark) { display: none; }
.argo-step { display: flex; flex: none; align-items: center; justify-content: space-between; box-sizing: border-box; border: 1px solid #c5c8d1; border-radius: 4px; background: #fff; }
.argo-step button { all: unset; width: 28px; text-align: center; cursor: pointer; font: 18px/1 sans-serif; color: #333; }
.argo-step input { all: unset; width: 24px; text-align: center; font: 14px/1 sans-serif; color: #202223; }
.argo-step :focus-visible { outline: 2px solid ${BRAND}; }
.argo-spark { position: absolute; left: 50%; top: 50%; width: 6px; height: 6px; margin: -3px; border-radius: 50%; pointer-events: none; animation: argo-spark .5s ease-out forwards; }
@keyframes argo-pop { 0% { transform: scale(1); } 30% { transform: scale(1.12) rotate(-2deg); } 55% { transform: scale(.96) rotate(2deg); } 80% { transform: scale(1.03) rotate(-1deg); } 100% { transform: scale(1); } }
@keyframes argo-spark { from { opacity: 1; transform: translate(0,0) scale(1); } to { opacity: 0; transform: translate(var(--x),var(--y)) scale(.3); } }
@media (prefers-reduced-motion: reduce) { button.argo-btn.argo-done, .argo-spark { animation-duration: 1ms; } }
`;

async function add(items: Found[], all = false) {
  await browser.runtime.sendMessage({ type: 'add', items });
  void loadOptions(items);
  void pooled(items.filter((p) => all || p.price == null || !p.stock), 4, async (p) => {
    const f = (await vendorById(p.vendor)?.recheck?.(p).catch(() => null)) ?? (await readUrl(p.url).catch(() => null));
    if (f) await browser.runtime.sendMessage({ type: 'add', items: [{ ...p, ...f, qty: 0 }] }).catch(() => {});
  });
}

async function loadPicks(picks: Pick[]) {
  return Promise.all(
    picks.map(async (p) => {
      const part = await p.load();
      if (!part) throw new Error(`Could not read ${p.name}`);
      return { ...part, qty: p.qty() };
    }),
  );
}

function sparkle(b: HTMLElement) {
  const { width, height } = b.getBoundingClientRect();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const s = document.createElement('span');
    s.className = 'argo-spark';
    s.style.background = SPARKS[i % SPARKS.length]!;
    s.style.setProperty('--x', `${Math.cos(a) * (width / 2 + 14)}px`);
    s.style.setProperty('--y', `${Math.sin(a) * (height / 2 + 14)}px`);
    b.append(s);
  }
}

async function runAdd(b: HTMLButtonElement, load: () => Promise<Found[]>, sink: (items: Found[]) => Promise<string | void> = add) {
  if (b.classList.contains('argo-busy')) return;
  const label = b.querySelector<HTMLElement>('.argo-label')!;
  const idle = label.textContent;
  const min = b.style.minWidth;
  const reset = (ms: number) =>
    setTimeout(() => {
      b.classList.remove('argo-busy', 'argo-done');
      b.querySelectorAll('.argo-spark').forEach((s) => s.remove());
      label.textContent = idle;
      label.removeAttribute('style');
      b.style.minWidth = min;
    }, ms);
  b.style.minWidth = `${b.offsetWidth}px`;
  b.classList.add('argo-busy');
  const slow = setTimeout(() => (label.textContent = idle === SHORT ? '…' : 'Adding…'), 120);
  let failed = '';
  try {
    const items = await load();
    if (items.length) {
      failed = (await sink(items)) || '';
      if (!failed) {
        label.textContent = idle === SHORT ? `✓ ${units(items)}` : `✓ Added ${units(items)}`;
        Object.assign(label.style, { display: 'inline-block', minWidth: `${b.clientWidth - 16}px`, textAlign: 'center' });
        b.classList.add('argo-done');
        sparkle(b);
      }
    } else failed = b.dataset.empty ?? 'Nothing to add';
  } catch {
    failed = 'Could not add';
  }
  clearTimeout(slow);
  if (failed) label.textContent = failed;
  reset(failed ? 1500 : 1100);
}

function argoButton(text: string, load: () => Promise<Found[]>, cls = '', css = '', sink?: (items: Found[]) => Promise<string | void>) {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.argo = '1';
  b.className = `argo-btn ${cls}`;
  b.style.cssText = css;
  b.title = 'Add to Argo Order';
  b.innerHTML = '<span class="argo-label"></span>';
  b.querySelector('.argo-label')!.textContent = text;
  let early: Promise<Found[]> | undefined;
  b.addEventListener('pointerenter', () => {
    void (early ??= load()).catch(() => {});
    addEventListener('input', () => (early = undefined), { capture: true, once: true });
  });
  b.addEventListener('pointerleave', () => (early = undefined));
  b.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const ready = early;
    early = undefined;
    runAdd(b, () => ready ?? load(), sink);
  });
  return b;
}

async function readLink(v: Vendor, href: string) {
  return v.read(parse(await (await fetch(href)).text()), new URL(href));
}

function tiles(v: Vendor) {
  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      seen.unobserve(target);
      const a = target as HTMLAnchorElement;
      const url = new URL(a.href);
      if (url.searchParams.has('_pos')) url.searchParams.delete('variant');
      const part = v.quick!(url, true).catch(() => null);
      part.then((p) => p && attachTile(a, async () => [p]));
    }
  });

  const attachTile = (a: HTMLAnchorElement, load: () => Promise<Found[]>) => {
    if (getComputedStyle(a).position === 'static') a.style.position = 'relative';
    const b = argoButton(SHORT, load, '', 'position:absolute;top:8px;right:8px');
    if (model?.isConnected) mimic(b, model);
    a.append(b);
  };

  return () => {
    for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href]:not([data-bom])')) {
      a.dataset.bom = '1';
      const chrome = a.closest(CHROME);
      if (!v.product.test(a.pathname) || a.pathname === location.pathname || (chrome && chrome !== document.body && chrome !== document.documentElement)) continue;
      if (a.querySelector('img')) {
        if (!v.tiles || a.closest('form[action$="/cart"]')) continue;
        if (v.quick) seen.observe(a);
        else attachTile(a, async () => [await readLink(v, a.href)].filter((p): p is Found => !!p));
      }
    }
  };
}

function pickButtons(picks: Pick[]) {
  const live = new Set(picks.map((p) => p.id));
  for (const b of document.querySelectorAll<HTMLElement>('[data-argo-pick]')) if (!live.has(b.dataset.argoPick!)) b.remove();
  for (const p of picks) {
    p.load();
    const existing = document.querySelector(`[data-argo-pick="${CSS.escape(p.id)}"]`);
    if (existing) {
      if (existing.previousElementSibling !== p.anchor) p.anchor.after(existing);
      continue;
    }
    const b = argoButton(SHORT, () => loadPicks([p]), '', p.anchor.matches('select') ? 'margin:8px 0 0' : 'margin-left:8px;vertical-align:middle');
    if (model?.isConnected) mimic(b, model);
    b.dataset.argoPick = p.id;
    b.title = 'Add just this part to Argo Order';
    p.anchor.after(b);
  }
}

function mimic(b: HTMLElement, like: HTMLElement) {
  const cs = getComputedStyle(like);
  const ts = getComputedStyle([...like.querySelectorAll<HTMLElement>('*')].reverse().find((e) => seen(e) && [...e.childNodes].some((n) => n instanceof Text && n.data.trim())) ?? like);
  const vars: Record<string, string> = {
    bg: cs.background, fg: ts.color,
    shadow: [getComputedStyle(like, '::after').boxShadow.replace(/px(?=,|$)/g, 'px inset'), cs.boxShadow].find((x) => x && x !== 'none') ?? 'none', border: cs.borderTopColor, bw: cs.borderTopWidth, r: [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius].find((x) => parseFloat(x)) ?? '0', ff: ts.fontFamily,
    fs: ts.fontSize, fw: ts.fontWeight, ls: ts.letterSpacing,
    tt: /[a-z]/.test(like.textContent || (like as HTMLInputElement).value || '') ? ts.textTransform : 'uppercase',
  };
  for (const k in vars) b.style.setProperty(`--m-${k}`, vars[k]!);
  b.dataset.bg = cs.backgroundColor;
  b.classList.add('argo-mimic');
  const icon = like.querySelector('svg');
  if (icon && cs.backgroundImage === 'none' && cs.backgroundColor === 'rgba(0, 0, 0, 0)' && !b.querySelector('svg')) {
    b.classList.add('argo-link');
    const size = getComputedStyle(icon);
    b.style.padding = cs.padding;
    b.insertAdjacentHTML('afterbegin', `<svg width="${size.width}" height="${size.height}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" style="margin-right:${size.marginRight};flex:none"><path d="M8 2.5v11M2.5 8h11"/></svg>`);
  }
}

const placed = new WeakMap<HTMLElement, HTMLElement>();
const owner = new WeakMap<HTMLElement, HTMLElement>();
const fits = new WeakMap<Element, () => void>();
const stacks = new WeakMap<Element, { measure: () => readonly [number, number]; size: (w: number, h: number) => void; align: () => number }>();
const stackOf = new WeakMap<Element, HTMLElement>();
const stretch = new ResizeObserver((all) => refit(all.flatMap((e) => stackOf.get(e.target) ?? [])));
function refit(all: HTMLElement[]) {
  const stacked = all.filter((b) => seen(b) && stacks.get(b)?.measure()[0]);
  for (const b of stacked) Object.assign(b.style, { width: '0', marginLeft: '0' });
  const sizes = stacked.map((b) => stacks.get(b)!.measure());
  stacked.forEach((b, n) => stacks.get(b)!.size(...sizes[n]!));
  const shifts = stacked.map((b) => stacks.get(b)!.align());
  stacked.forEach((b, n) => (b.style.marginLeft = `${shifts[n]}px`));
}
const squeezed = new ResizeObserver((all) => {
  for (const { target } of all) if (target instanceof HTMLElement && target.offsetWidth && target.offsetWidth < parseFloat(target.style.width) - 1 && !target.classList.contains('argo-busy')) target.remove();
});
const twins = new WeakMap<Element, HTMLElement>();
const match = (big: HTMLElement, buy: Element) => {
  const { flex, margin, order } = getComputedStyle(buy);
  Object.assign(big.style, { width: `${Math.floor(buy.getBoundingClientRect().width)}px`, flex, margin, order });
  const gap = big.getBoundingClientRect().top - buy.getBoundingClientRect().bottom;
  if (gap >= 0 && gap < 10) big.style.marginTop = `${10 - gap + parseFloat(big.style.marginTop)}px`;
};
const twin = new ResizeObserver((all) => all.forEach((e) => twins.has(e.target) && match(twins.get(e.target)!, e.target)));
const carts: HTMLButtonElement[] = [];
let mainBuy: HTMLElement | undefined;
let model: HTMLElement | undefined;
let anchors = 0;
const seen = (e: Element) => (e as HTMLElement).offsetWidth > 0;
const ownPicks = (v: Vendor) => (!v.picksButton || mainBuy?.matches(v.picksButton) ? v.picks?.(document) ?? [] : []);
const inRow = (e: HTMLElement) => {
  const cs = getComputedStyle(e);
  return cs.display.includes('flex') && cs.flexDirection.startsWith('row');
};

function place(buy: HTMLElement, big: HTMLButtonElement, stack = false) {
  const label = big.querySelector('.argo-label')!;
  const busy = big.classList.contains('argo-busy') && label.textContent;
  if (busy) label.textContent = big.dataset.full!;
  else big.dataset.full = label.textContent!;
  arrange(buy, big, stack);
  const icon = ([...buy.children] as HTMLElement[]).find((c) => c.matches('svg') || c.querySelector('svg'));
  if (icon && label.textContent === SHORT && /^\S{1,6}$/.test(buy.textContent!.trim()) && !big.querySelector('svg')) {
    const cs = getComputedStyle(buy);
    label.textContent = 'Argo';
    label.before(icon.cloneNode(true));
    Object.assign(big.style, { gap: cs.gap, padding: cs.padding });
  }
  if (busy) label.textContent = busy;
}

function arrange(buy: HTMLElement, big: HTMLButtonElement, stack: boolean) {
  if (buy.style.justifySelf === 'start') Object.assign(buy.style, { width: '', minWidth: '', flex: '', justifySelf: '' });
  buy.style.removeProperty('anchor-name');
  const label = big.querySelector('.argo-label')!;
  const full = label.textContent!;
  const col = buy.parentElement!;
  const m = getComputedStyle(buy);
  const others = ([...col.children] as HTMLElement[]).filter((c) => c !== buy && seen(c));
  const field = (e: HTMLElement) => e.matches('input, select, label') || !!e.querySelector('input, select');
  const next = buy.nextElementSibling as HTMLElement | null;
  const below = next && seen(next) ? next.getBoundingClientRect().top - buy.getBoundingClientRect().bottom : 0;
  Object.assign(big.style, { height: `${buy.offsetHeight}px`, position: 'absolute', visibility: 'hidden', width: 'auto', margin: '0', boxSizing: 'border-box' });
  buy.after(big);
  const loose = big.offsetWidth;
  big.style.padding = '0 6px';
  const wide = big.offsetWidth;
  label.textContent = SHORT;
  const narrow = big.offsetWidth;
  Object.assign(big.style, { visibility: '', padding: '' });
  const tiny = (buy.textContent || (buy as HTMLInputElement).value || '').trim().length < 7;
  const say = (room: number) => (label.textContent = room >= wide ? full : SHORT);
  const row = inRow(col);

  const under = () => {
    if (row) {
      const line = document.createElement('div');
      line.dataset.argo = '1';
      line.style.cssText = `flex:0 0 100%;contain:inline-size;margin-left:-${parseFloat(getComputedStyle(col).columnGap) || 0}px;order:${m.order}`;
      Object.assign(col.style, { flexWrap: 'wrap', alignContent: 'flex-start' });
      big.replaceWith(line);
      line.append(big);
    }
    const gap = parseFloat(m.marginBottom);
    const span = others.length > 0 && (row || (!others.some(field) && others.every((e) => e.matches('button, a') || !!e.querySelector('button, a'))));
    const peers = () => [buy, ...others].filter(seen);
    const left = () => Math.min(...peers().map((e) => e.offsetLeft));
    const reach = () => Math.max(...peers().map((e) => e.offsetLeft + e.offsetWidth)) - left();
    const width = span ? reach() : tiny || buy.offsetWidth >= wide ? buy.offsetWidth : loose;
    const size = (w: number, h = buy.offsetHeight) => {
      Object.assign(big.style, { width: `${w}px`, height: `${h}px` });
      if (!big.classList.contains('argo-busy') && !big.querySelector('svg')) say(w);
    };
    Object.assign(big.style, { position: '', top: '', display: 'flex', flex: 'none', padding: '0 6px', margin: `0 0 ${gap}px` });
    size(width);
    const measure = () => [span && seen(buy) ? reach() : buy.offsetWidth, buy.offsetHeight] as const;
    const align = () => {
      const [a, b] = [buy.getBoundingClientRect(), big.getBoundingClientRect()];
      return span ? left() - big.offsetLeft : /right|end/.test(getComputedStyle(col).textAlign) ? a.right - b.right : a.left - b.left;
    };
    stacks.set(big, { measure, size, align });
    if (!span && !tiny && buy.offsetWidth < width) Object.assign(buy.style, { minWidth: `${width}px`, boxSizing: 'border-box' });
    big.style.marginTop = `${10 - (big.getBoundingClientRect().top - buy.getBoundingClientRect().bottom)}px`;
    if (below > 0) big.style.marginBottom = `${parseFloat(big.style.marginBottom) + below - (next!.getBoundingClientRect().top - big.getBoundingClientRect().bottom)}px`;
    big.style.marginLeft = `${align()}px`;
    stackOf.set(span ? col : buy, big);
    stretch.observe(span ? col : buy);
    const spill = () => {
      const [mine, theirs] = [big.getBoundingClientRect().bottom, buy.getBoundingClientRect().bottom];
      for (let box: HTMLElement | null = col, up = 0; box && box !== document.body && up < 12; box = box.parentElement, up++) {
        if (getComputedStyle(box).position === 'fixed') return;
        const end = box.getBoundingClientRect().bottom + 1;
        if (mine > end && theirs <= end) return box;
      }
    };
    for (let box = spill(), n = 0; box && n < 8; box = spill(), n++) Object.assign(box.style, { height: 'auto', maxHeight: 'none' });
  };
  if (stack) return under();

  if (!others.length && inRow(col.parentElement!) && ![...col.parentElement!.children].some((c) => c !== col && seen(c as HTMLElement)) && (col.offsetWidth - 12) / 2 >= wide) {
    col.style.flex = '1 1 0';
    col.style.minWidth = '0';
    const mine = document.createElement('div');
    mine.dataset.argo = '1';
    mine.style.cssText = 'flex:1 1 0;min-width:0;margin-left:12px';
    Object.assign(big.style, { position: '', width: '' });
    label.textContent = full;
    mine.append(big);
    return col.after(mine);
  }

  if (row && getComputedStyle(col).flexWrap === 'wrap' && col.clientWidth >= buy.offsetWidth * 2 + 8 && !others.some(field)) {
    Object.assign(big.style, { position: '', padding: '0 6px' });
    match(big, buy);
    twins.set(buy, big);
    twin.observe(buy);
    return say(buy.offsetWidth);
  }

  const range = document.createRange();
  const texts = document.createTreeWalker(buy, NodeFilter.SHOW_TEXT);
  let words = 0;
  while (texts.nextNode()) {
    range.selectNodeContents(texts.currentNode);
    words = Math.max(words, range.getBoundingClientRect().width);
  }
  if (buy instanceof HTMLInputElement) {
    const pen = document.createElement('canvas').getContext('2d')!;
    pen.font = m.font;
    words = pen.measureText(buy.value).width;
  }
  if ((buy.offsetWidth - 8) / 2 < Math.max(narrow, words + 12)) {
    const slot = !others.length && inRow(col.parentElement!) ? col : buy;
    const line = slot.parentElement!;
    if (!row && slot === buy && m.display.startsWith('inline')) {
      const ups: HTMLElement[] = [];
      for (let e: HTMLElement | null = col; e && ups.length < 6; e = e.parentElement) ups.push(e);
      col.style.whiteSpace = 'nowrap';
      label.textContent = tiny ? SHORT : full;
      const after = parseFloat(m.marginRight) || 0;
      Object.assign(big.style, { position: 'relative', margin: `0 ${after}px 0 ${8 - after}px`, verticalAlign: 'middle' });
      const level = () => (big.style.top = `${buy.getBoundingClientRect().top - big.getBoundingClientRect().top}px`);
      if (tiny) return void ((big.style.padding = '0 8px'), level());
      if (buy.offsetWidth < big.offsetWidth) buy.style.minWidth = `${big.offsetWidth}px`;
      if (!ups.some((e) => e.scrollWidth > e.clientWidth + 1)) return void level();
      Object.assign(buy.style, { minWidth: '' });
      col.style.whiteSpace = '';
      return under();
    }
    let box = line;
    while (box.parentElement && box.offsetWidth < slot.offsetWidth + big.offsetWidth + 8) box = box.parentElement;
    const room = box.getBoundingClientRect().right - slot.getBoundingClientRect().right;
    label.textContent = tiny ? SHORT : full;
    if (room < big.offsetWidth + 8) {
      const odd = ([...line.children] as HTMLElement[]).filter((c) => c !== slot && c !== big && seen(c));
      if (inRow(line) && odd.length === 1 && !field(odd[0]!)) {
        const gap = parseFloat(getComputedStyle(line).columnGap) ? '0' : '8px';
        line.style.flexWrap = 'wrap';
        Object.assign(odd[0]!.style, { order: '9', flex: '1 0 100%', margin: '8px 0 0' });
        Object.assign(slot.style, { flex: '1 1 0', minWidth: '0', margin: '0' });
        if (slot !== buy) Object.assign(buy.style, { width: '100%', margin: '0' });
        Object.assign(big.style, { position: '', flex: '1 1 0', minWidth: '0', width: 'auto', padding: '0 6px', margin: `0 0 0 ${gap}`, order: getComputedStyle(slot).order });
        slot.after(big);
        return say(big.offsetWidth);
      }
      if (!inRow(line)) return under();
    }
    if (slot === col || row) {
      const fixed = ([...line.children] as HTMLElement[]).filter((k) => seen(k) && getComputedStyle(k).flexGrow === '0');
      const before = fixed.map((k) => k.offsetWidth);
      const sm = getComputedStyle(slot);
      const gap = parseFloat(getComputedStyle(line).columnGap) || parseFloat(sm.marginRight);
      Object.assign(big.style, { position: '', flex: 'none', margin: `${sm.marginTop} ${sm.marginRight} ${sm.marginBottom} ${gap ? 0 : 8}px`, alignSelf: slot === buy ? sm.alignSelf : 'center', order: sm.order });
      if (slot === col) col.after(big);
      const size = parseFloat(m.fontSize);
      let font = size;
      const over = () => Math.max(line.scrollWidth - line.clientWidth, Math.ceil((words * font) / size) + 12 - buy.offsetWidth);
      if (over() > 1 || fixed.some((k, n) => k.offsetWidth < before[n]!)) {
        if (tiny) label.textContent = SHORT;
        big.style.padding = '0 8px';
        for (const k of fixed) if (k !== slot || slot === buy) k.style.flexShrink = '0';
        buy.style.transition = 'none';
        if (slot !== buy) Object.assign(buy.style, { width: '100%', minWidth: '0', boxSizing: 'border-box' });
        const held = slot.style.cssText;
        if (slot !== buy) Object.assign(slot.style, { minWidth: '0', flex: '1 1 0' });
        const input = fixed.flatMap((k) => (k === slot ? [] : [...k.querySelectorAll<HTMLElement>('input')])).find(seen);
        if (over() > 1 && input && input.offsetWidth > 36) {
          Object.assign(input.style, { width: `${Math.max(36, input.offsetWidth - over())}px`, minWidth: '0', flex: 'none', transition: 'none' });
          for (let e = input.parentElement; e && e !== line; e = e.parentElement) Object.assign(e.style, { width: 'auto', minWidth: '0' });
        }
        while (over() > 1 && font > 13) buy.style.fontSize = big.style.fontSize = `${--font}px`;
        if (over() <= 1) {
          if (buy.offsetWidth < words + parseFloat(m.paddingLeft) + parseFloat(m.paddingRight)) Object.assign(buy.style, { whiteSpace: 'nowrap', paddingLeft: '6px', paddingRight: '6px' });
          return;
        }
        buy.style.fontSize = big.style.fontSize = '';
        slot.style.cssText = held;
        for (const k of fixed) k.style.flexShrink = '';
        line.style.flexWrap = 'wrap';
        slot.style.flex = '1 1 0';
        if (slot !== buy) buy.style.width = '100%';
        Object.assign(big.style, { flex: '1 0 100%', padding: '0 6px', margin: '8px 0 0' });
        say(big.offsetWidth);
      }
    } else {
      const name = `--argo-buy-${++anchors}`;
      buy.style.setProperty('anchor-name', name);
      big.style.cssText += `;position-anchor:${name};left:calc(anchor(right) + 8px);top:anchor(top);height:anchor-size(height)`;
    }
    return;
  }

  if (row) {
    const gap = parseFloat(getComputedStyle(col).columnGap) || parseFloat(m.marginRight);
    Object.assign(big.style, { position: '', margin: `${m.marginTop} ${m.marginRight} ${m.marginBottom} ${gap ? 0 : 8}px`, alignSelf: m.alignSelf, order: m.order });
  } else {
    const name = `--argo-buy-${++anchors}`;
    buy.style.setProperty('anchor-name', name);
    big.style.cssText += `;position-anchor:${name};left:calc(anchor(right) + 8px);top:anchor(top);width:anchor-size(width);height:anchor-size(height)`;
  }
  big.style.padding = '0 6px';
  const gap = (row && parseFloat(getComputedStyle(col).columnGap)) || 0;
  if ((buy.offsetWidth - (gap || 8)) / 2 < wide - 8) {
    buy.style.removeProperty('anchor-name');
    big.style.height = `${buy.offsetHeight}px`;
    return under();
  }
  const fit = () => {
    if (!big.isConnected || !buy.isConnected || big.classList.contains('argo-busy')) return;
    if (row) big.style.display = 'none';
    Object.assign(buy.style, { width: '', flex: '', justifySelf: '' });
    const half = Math.floor((buy.offsetWidth - (gap || 8)) / 2);
    label.textContent = half >= wide - 8 ? full : SHORT;
    big.style.padding = half >= wide ? '0 6px' : '0 2px';
    const size = { boxSizing: 'border-box', minWidth: '0', width: `${half}px`, justifySelf: 'start' };
    Object.assign(buy.style, size, row ? { flex: `0 1 ${half}px` } : {});
    if (row) Object.assign(big.style, { display: '', width: `${half}px`, flex: `0 1 ${half}px` });
  };
  fit();
  fits.set(big, fit);
  squeezed.observe(big);
}

function slots(v: Vendor, pageItems: () => Promise<Found[]>, onProduct: boolean) {
  const mains = (
    v.buyButton
      ? [...document.querySelectorAll<HTMLElement>(v.buyButton)]
      : v.buyText
        ? [...document.querySelectorAll<HTMLElement>('main button')].filter((b) => v.buyText!.test(b.textContent ?? ''))
        : []
  ).filter(seen);
  const buys = [...mains, ...(v.cardButton ? [...document.querySelectorAll<HTMLElement>(v.cardButton)].filter(seen) : [])];
  const top = (e: HTMLElement) => e.getBoundingClientRect().top;
  for (const b of document.querySelectorAll<HTMLElement>('[data-argo-buy]')) if (!owner.get(b)?.isConnected || !seen(owner.get(b)!)) (b.parentElement!.matches('div[data-argo]') ? b.parentElement! : b).remove();
  if (!onProduct) mainBuy = undefined;
  else if (!mainBuy?.isConnected || !seen(mainBuy)) mainBuy = mains.filter((b) => !v.cardUrl?.(b)).reduce<HTMLElement | undefined>((a, b) => (a && top(a) <= top(b) ? a : b), undefined);
  model = mainBuy ?? buys[0] ?? model;
  for (const buy of buys) {
    const old = placed.get(buy);
    if (old?.isConnected) {
      if (old.dataset.bg !== getComputedStyle(buy).backgroundColor && !buy.matches(':hover')) mimic(old, buy);
      continue;
    }
    let big: HTMLButtonElement;
    let lone: HTMLElement | undefined;
    const main = buy === mainBuy || (!!v.picksButton && buy.matches(v.picksButton));
    if (main) {
      big = argoButton('Add to Argo Order', pageItems, 'argo-big argo-page');
      big.dataset.empty = v.picks ? 'Choose a part first' : 'Choose an available option';
    } else {
      let card = buy;
      let url = v.cardUrl?.(buy);
      if (url) card = buy.parentElement!.parentElement!;
      for (let up = 0; up < 14 && !url && card.parentElement && buys.filter((b) => card.parentElement!.contains(b)).length === 1; up++) {
        card = card.parentElement;
        url = [...card.querySelectorAll<HTMLAnchorElement>('a[href]')].find((a) => v.product.test(a.pathname))?.href;
      }
      if (!url) continue;
      const href = url;
      if (v.stepper && !card.querySelector(QTY)) lone = card;
      const qty = () => Math.max(1, Math.floor(Number(([...card.querySelectorAll<HTMLInputElement>(QTY)].find(seen) ?? card.querySelector<HTMLInputElement>(QTY))?.value)) || 1);
      big = argoButton(
        'Add to Argo Order',
        async () => {
          const u = new URL(v.cardUrl?.(buy) ?? href);
          const form = buy.closest('form');
          const id = (form && buys.filter((b) => form.contains(b)).length === 1 ? form.querySelector<HTMLInputElement>('[name="id"]')?.value : undefined) ?? card.querySelector<HTMLElement>('[data-variant-id]')?.dataset.variantId;
          if (id === '') return [];
          if (id) u.searchParams.set('variant', id);
          const p = v.cardItem?.(buy) ?? (await (v.quick ? v.quick(u, true) : readLink(v, u.href)).catch(() => null));
          return p ? [{ ...p, qty: qty() }, ...(await loadPicks((v.extras?.(document) ?? []).filter((e) => buy.closest('form, .product-essential')?.contains(e.anchor))))] : [];
        },
        'argo-big',
      );
      if (v.cardUrl || buy.closest('form')?.querySelector('[name="id"]')) big.dataset.empty = 'Choose an available option';
      if (v.cardItem?.(buy) === null) v.quick?.(new URL(href), true).catch(() => {});
    }
    mimic(big, buy);
    big.dataset.argoBuy = '1';
    placed.set(buy, big);
    owner.set(big, buy);
    place(buy, big, main ? !!v.buyStack : !v.cardsBeside && !buy.parentElement!.querySelector('.shopify-payment-button'));
    if (lone) {
      const card = lone;
      const step = document.createElement('div');
      step.dataset.argo = '1';
      step.className = 'argo-step';
      step.innerHTML = '<button type="button" data-d="-1" aria-label="Decrease quantity">\u2212</button><input inputmode="numeric" aria-label="Quantity" value="1"><button type="button" data-d="1" aria-label="Increase quantity">+</button>';
      const input = step.querySelector('input')!;
      const label = big.querySelector('.argo-label')!;
      const idle = label.textContent;
      const count = () => Math.max(1, Math.floor(Number(input.value)) || 1);
      step.addEventListener('click', (e) => {
        const d = (e.target as Element).closest<HTMLElement>('button')?.dataset.d;
        if (d) input.value = String(Math.max(1, count() + Number(d)));
      });
      buy.addEventListener(
        'click',
        async (e) => {
          if (buy.dataset.argoGo || count() < 2) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          if (!(await v.stepper!(card, count() - 1).catch(() => false))) {
            label.textContent = 'Could not add';
            return void setTimeout(() => (label.textContent = idle), 1500);
          }
          buy.dataset.argoGo = '1';
          buy.click();
          delete buy.dataset.argoGo;
        },
        true,
      );
      Object.assign(step.style, { width: `${big.offsetWidth}px`, height: `${big.offsetHeight}px`, margin: `10px 0 0 ${big.style.marginLeft || '0'}` });
      big.after(step);
    }
  }
  const sticky = v.stickyButton && document.querySelector<HTMLElement>(v.stickyButton);
  if (sticky && !document.querySelector('[data-argo-sticky]')) {
    const b = argoButton('Add to Argo Order', pageItems, 'argo-page', 'position:absolute;left:calc(100% + 10px);top:0;bottom:0;padding:0 20px');
    mimic(b, sticky);
    b.dataset.argoSticky = '1';
    b.dataset.empty = 'Choose a part first';
    sticky.parentElement!.style.position = 'relative';
    sticky.parentElement!.append(b);
    new ResizeObserver(() => {
      if (seen(b) && b.getBoundingClientRect().right > document.documentElement.clientWidth) Object.assign(b.style, { left: 'auto', right: '0', top: 'auto', bottom: 'calc(100% + 18px)', height: '40px' });
    }).observe(b);
    b.addEventListener('click', () => (b.style.width ||= `${b.offsetWidth}px`));
  }
  const checkouts = (v.cartButton
    ? [...document.querySelectorAll<HTMLElement>(v.cartButton)]
    : v.cartText
      ? [...document.querySelectorAll<HTMLInputElement>('button, input[type="submit"]')].filter((b) => v.cartText!.test(b.textContent || b.value))
      : []
  ).filter(seen);
  for (const b of carts) if (seen(b) && !checkouts.includes(owner.get(b)!)) b.remove();
  checkouts.forEach((cart) => {
    if (placed.get(cart)?.isConnected) return;
    const b = carts.find((b) => !b.isConnected) ?? argoButton('Add to Argo Order', () => v.readCart(), v.cartBefore ? '' : 'argo-big', v.cartBefore ? 'margin-right:16px;vertical-align:middle' : '', (items) => add(items, true));
    if (!carts.includes(b)) carts.push(b);
    mimic(b, cart);
    b.title = 'Add everything in this cart to Argo Order';
    placed.set(cart, b);
    owner.set(b, cart);
    if (!v.cartBefore) return place(cart, b, true);
    cart.before(b);
  });
  const extras = v.extrasButton && [...document.querySelectorAll<HTMLElement>(v.extrasButton)].find(seen);
  if (extras && v.bought && !document.querySelector('[data-argo-extras]')) {
    const b = argoButton('Add to Argo Order', () => {
      const picks = v.bought!(document);
      b.dataset.empty = picks.length ? 'Choose an available option' : 'Choose a part first';
      return loadPicks(picks).catch(() => []);
    }, 'argo-big');
    mimic(b, extras);
    b.dataset.argoExtras = '1';
    b.dataset.empty = 'Choose a part first';
    place(extras, b);
  }
}

function floater(v: Vendor, pageItems: () => Promise<Found[]>) {
  let bar: HTMLElement | undefined;
  let count: HTMLElement;
  let buy: HTMLElement | undefined;
  let ticked = 0;
  const show = () => {
    if (!bar) return;
    const r = buy?.isConnected && buy.getBoundingClientRect();
    bar.style.display = ticked && r && r.width && (r.bottom < 0 || r.top > innerHeight) ? 'flex' : 'none';
  };
  addEventListener('scroll', show, { passive: true });
  return (main: HTMLElement | undefined, picks: Pick[]) => {
    buy = main;
    ticked = picks.reduce((n, p) => n + p.qty(), 0);
    if (ticked && main && !bar) {
      bar = document.createElement('div');
      bar.dataset.argo = '1';
      bar.style.cssText = `position:fixed;left:0;right:0;bottom:0;z-index:2147483000;display:none;justify-content:center;align-items:center;gap:12px;padding:16px;background:#0f0f0f;color:#fff;font:600 14px ${FONT};box-shadow:0 -4px 16px rgba(0,0,0,.25)`;
      count = document.createElement('span');
      count.style.marginRight = '12px';
      const fill = v.fill;
      if (!('run' in fill)) return;
      const site = argoButton(main.textContent?.trim() || 'Add to cart', pageItems, '', '', async (items) => {
        const failed = await fill.run(items.map((p) => ({ ...p, id: p.sku })) as Item[]);
        const n = await fill.count().catch(() => null);
        if (v.cartCount && n != null) document.querySelectorAll(v.cartCount).forEach((e) => (e.textContent = e.textContent!.replace(/\d+|^$/, String(n))));
        return failed.length ? `Not added: ${failed.map((m) => (typeof m === 'string' ? m : m.id)).join(', ')}` : '';
      });
      site.title = '';
      site.dataset.empty = 'Choose a part first';
      const argo = argoButton('Add to Argo Order', pageItems, 'argo-page');
      argo.dataset.empty = 'Choose a part first';
      for (const b of [site, argo]) {
        mimic(b, main);
        Object.assign(b.style, { height: '50px', padding: '0 28px' });
      }
      bar.append(count, site, argo);
      document.documentElement.append(bar);
    }
    if (bar) count.textContent = `${itemCount(ticked)} selected`;
    show();
  };
}

const STYLE = `
:host { all: initial; --bg: #fff; --fg: #1b1f2a; --dim: #5b6275; --faint: #8a91a3; --line: #eceef5; --soft: #f5f7fd; --hover: #eef1fa; --edge: #dfe3ee; --accent: ${BRAND}; --page: #f4f6fb; --ok: #1f8a4c; --warn: #9a6700; --bad: #c62828; --shadow: 0 16px 40px rgba(20,30,80,.22), 0 0 0 1px rgba(20,30,80,.08); }
@media (prefers-color-scheme: dark) { :host { --bg: #111620; --fg: #f7f8fb; --dim: #a4adbd; --faint: #7d8699; --line: #252d3b; --soft: #0d111a; --hover: #1c2331; --edge: #303a4b; --accent: #8295ff; --page: #090b12; --ok: #6ee7b7; --warn: #fcd34d; --bad: #fca5a5; --shadow: 0 16px 40px rgba(0,0,0,.5), 0 0 0 1px #252d3b; } }
* { box-sizing: border-box; font-family: ${FONT}; }
${BUTTON_CSS}
.glow { position: absolute; top: 0; bottom: 0; width: 140px; opacity: 0; pointer-events: none; transition: opacity .2s; }
.glow.left { left: 0; background: linear-gradient(to right, rgba(44,69,195,.28), rgba(44,69,195,0)); }
.glow.right { right: 0; background: linear-gradient(to left, rgba(44,69,195,.28), rgba(44,69,195,0)); }
.glow.on { opacity: 1; }
.dock { position: absolute; top: 0; z-index: 2; pointer-events: auto; will-change: transform; transition: transform .34s cubic-bezier(.22,1,.36,1); }
.dock.left { left: 0; } .dock.right { right: 0; }
.dock.free { left: 0; right: auto; transition: none; }
.tab { position: relative; user-select: none; width: 34px; height: 42px; border: 0; padding: 0; background: ${BRAND}; color: #fff; display: grid; place-items: center; cursor: pointer; opacity: .8; box-shadow: 0 2px 8px rgba(20,30,80,.22); touch-action: none; transition: opacity .15s, width .2s, height .2s, border-radius .2s; }
.tab:hover, .tab:focus-visible, .tab[aria-expanded="true"] { opacity: 1; width: 38px; }
.tab:focus-visible { outline: 2px solid #fff; outline-offset: -4px; }
.right .tab { border-radius: 10px 0 0 10px; margin-left: auto; }
.left .tab { border-radius: 0 10px 10px 0; }
.round .tab, .round .tab:hover { width: 44px; height: 44px; border-radius: 22px; opacity: 1; box-shadow: 0 4px 14px rgba(20,30,80,.35); }
.free .tab { transition: none; cursor: grabbing; }
.bars, .bars::before, .bars::after { display: block; width: 16px; height: 2px; border-radius: 1px; background: currentColor; transition: transform .15s, background .15s; }
.bars { position: relative; }
.bars::before, .bars::after { content: ""; position: absolute; left: 0; }
.bars::before { top: -5px; } .bars::after { top: 5px; }
[aria-expanded="true"] .bars { background: transparent; }
[aria-expanded="true"] .bars::before { transform: translateY(5px) rotate(45deg); }
[aria-expanded="true"] .bars::after { transform: translateY(-5px) rotate(-45deg); }
.badge { position: absolute; top: -7px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: #fff; color: ${BRAND}; font-size: 11px; font-weight: 700; line-height: 18px; text-align: center; box-shadow: 0 1px 4px rgba(20,30,80,.3); }
.right .badge { left: -8px; } .left .badge { right: -8px; }
[aria-expanded="true"] .badge, .round .badge { display: none; }
.panel { position: absolute; z-index: 1; width: 380px; max-height: min(640px, calc(100vh - 24px)); display: flex; flex-direction: column; overflow: hidden; background: var(--bg); color: var(--fg); box-shadow: var(--shadow); opacity: 0; visibility: hidden; pointer-events: none; transform: translate3d(var(--from),0,0); transition: opacity .2s ease-out, transform .34s cubic-bezier(.22,1,.36,1), visibility 0s .34s; will-change: opacity, transform; }
.panel.right { right: 0; border-radius: 16px 0 0 16px; --from: 40px; } .panel.left { left: 0; border-radius: 0 16px 16px 0; --from: -40px; }
:host([data-still]) *, :host([data-still]) *::before, :host([data-still]) *::after { transition: none !important; }
.panel.open { opacity: 1; visibility: visible; pointer-events: auto; transform: none; transition: opacity .2s ease-out, transform .34s cubic-bezier(.22,1,.36,1); }
.window { top: 0; bottom: 0; width: 470px; max-height: none; overflow: hidden; background: var(--page); will-change: auto; }
.window iframe, .mirror { display: block; width: calc(100% - 26px); height: 100%; border: 0; color-scheme: normal; }
.window.right iframe, .window.right .mirror { margin-left: 26px; }
.mirror { position: absolute; top: 0; left: 0; contain: strict; pointer-events: none; }
header { flex: none; display: flex; align-items: center; gap: 8px; padding: 14px 12px 12px 30px; background: var(--bg); border-bottom: 1px solid var(--line); }
.left header { padding: 14px 30px 12px 16px; }
h2 { margin: 0; font-size: 15px; font-weight: 700; letter-spacing: -.01em; } h2 span { color: var(--accent); }
.bar { flex: none; display: flex; align-items: center; gap: 2px; padding: 8px 12px 8px 22px; border-bottom: 1px solid var(--line); }
.left .bar { padding: 8px 36px 8px 8px; }
.cartname { all: unset; cursor: text; display: flex; align-items: center; min-width: 0; height: 28px; padding: 0 4px 0 8px; border-radius: 8px; font-size: 13px; font-weight: 650; color: var(--fg); }
.cartname span { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.cartname:hover { background: var(--hover); }
.pop { position: fixed; inset: auto; margin: 0; box-sizing: border-box; min-width: 190px; max-width: 300px; max-height: min(340px, 60vh); overflow: hidden auto; padding: 6px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg); color: var(--fg); box-shadow: var(--shadow); font: 13px ${FONT}; visibility: hidden; scrollbar-width: thin; scrollbar-color: var(--edge) transparent; }
.pop:popover-open { display: grid; }
.pop.at { visibility: visible; }
.pop button { all: unset; cursor: pointer; display: flex; justify-content: space-between; gap: 16px; padding: 7px 8px; border-radius: 8px; }
.pop button small { font-size: 12px; color: var(--dim); font-weight: 400; }
.pop button:hover { background: var(--hover); }
.pop button.on { font-weight: 700; color: var(--accent); }
.pop button.danger { color: var(--bad); }
.pop hr { width: 100%; margin: 4px 0; border: 0; border-top: 1px solid var(--line); }
.hist.back { margin-left: auto; }
.hist { all: unset; flex: none; cursor: pointer; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; color: var(--dim); }
.hist:hover { background: var(--hover); color: var(--fg); }
.hist:disabled { opacity: .35; cursor: default; background: none; color: var(--dim); }
.namer { flex: 1; min-width: 0; box-sizing: border-box; height: 28px; padding: 0 8px; border-radius: 8px; border: 1px solid var(--edge); background: var(--soft); color: var(--fg); font: 13px ${FONT}; }
.cartname:focus-visible, .pop button:focus-visible, .hist:focus-visible, .namer:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.sum { margin-left: auto; font-size: 12px; color: var(--dim); white-space: nowrap; }
.sum b { color: var(--fg); font-weight: 700; }
.more { all: unset; cursor: pointer; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; color: var(--dim); }
.more:hover { background: var(--hover); color: var(--fg); }
.more:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.scroll { flex: 1; min-height: 0; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: var(--edge) transparent; padding: 12px 12px 14px 30px; display: grid; gap: 10px; align-content: start; }
.left .scroll { padding: 12px 6px 14px 12px; margin-right: 24px; }
.page { padding: 12px 14px 14px; border-radius: 12px; background: linear-gradient(135deg, color-mix(in srgb, var(--accent) 16%, var(--bg)), var(--bg) 75%); border: 1px solid color-mix(in srgb, var(--accent) 35%, var(--line)); }
.page:empty { display: none; }
.label { display: flex; justify-content: space-between; margin: 0 0 8px; font-size: 13px; font-weight: 700; letter-spacing: -.01em; }
.label span { color: var(--dim); font-weight: 600; font-size: 12px; }
.pick { display: grid; grid-template-columns: 1fr auto; gap: 10px; padding: 6px 0; border-top: 1px solid var(--line); font-size: 13px; line-height: 1.3; }
.pick:first-of-type { border-top: 0; }
.pick > span:first-child { font-weight: 600; }
.pick > span:last-child { color: var(--dim); white-space: nowrap; font-variant-numeric: tabular-nums; }
.pick b { color: var(--fg); }
.have { display: block; margin-top: 2px; font-size: 11px; font-weight: 600; color: var(--ok); }
.page .argo-btn { margin-top: 10px; }
.vgroup { --v1: #8a91a3; --v2: #8a91a3; padding: 2px 12px 4px; border-radius: 12px; border: 1px solid color-mix(in srgb, var(--v1) 35%, var(--line)); background: linear-gradient(135deg, color-mix(in srgb, var(--v1) 14%, var(--bg)), color-mix(in srgb, var(--v2) 8%, var(--bg))); }
.vendor { display: flex; align-items: center; gap: 8px; padding: 10px 0 4px; font-size: 13px; font-weight: 700; }
.vendor .sub { margin-left: auto; color: var(--dim); font-weight: 600; font-size: 12px; font-variant-numeric: tabular-nums; }
.logo { flex: none; width: 20px; height: 20px; border-radius: 6px; background: #fff; object-fit: contain; }
.item { display: grid; grid-template-columns: auto 1fr auto; gap: 4px 10px; align-items: center; padding: 10px 0; border-top: 1px solid var(--line); }
.item > * { min-width: 0; }
.detailed .meta { grid-column: 2 / 4; }
.detailed .controls { grid-column: 1 / 4; }
.thumb { grid-row: span 3; align-self: start; display: block; width: 44px; height: 44px; border-radius: 10px; background: #fff; object-fit: contain; border: 1px solid var(--line); }
.compact .thumb { display: none; }
span.thumb { background: var(--hover); }
.name { grid-column: 2; font-size: 14px; font-weight: 650; letter-spacing: -.01em; line-height: 1.3; color: var(--fg); text-decoration: none; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; align-self: start; }
.variant { grid-column: 2; font-size: 12px; font-weight: 600; line-height: 1.3; color: var(--accent); overflow-wrap: anywhere; }
.compact .name, .compact .variant { grid-column: 1; }
.foot { grid-column: 1 / 3; display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.cart { display: grid; gap: 10px; }
.compact .item { grid-template-columns: 1fr auto; }
.name:hover { color: var(--accent); }
.line { align-self: start; justify-self: end; text-align: right; font-size: 14px; font-weight: 700; font-variant-numeric: tabular-nums; }
.line.skip { color: var(--faint); text-decoration: line-through; }
.tags { grid-column: 2 / 4; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; font-size: 12px; color: var(--dim); }
.compact .tags { grid-column: 1 / 3; }
.tag { --c: #9aa3b5; display: inline-flex; align-items: center; height: 19px; padding: 0 7px; border-radius: 999px; border: 1px solid color-mix(in srgb, var(--c) 45%, transparent); background: color-mix(in srgb, var(--c) 18%, transparent); color: var(--c); font-size: 11px; font-weight: 650; }
.tag.design { --c: #7cc7ff; } .tag.electrical { --c: #ffe03d; } .tag.mechanical { --c: #ff8f8f; } .tag.software { --c: #7fe3a5; } .tag.marketing { --c: #c7a6ff; }
.tag.high { --c: #ff8f8f; } .tag.medium { --c: #ffd966; } .tag.low { --c: #7fe3a5; }
@media (prefers-color-scheme: light) { .tag { color: color-mix(in srgb, var(--c) 45%, #1b1f2a); background: color-mix(in srgb, var(--c) 28%, transparent); } }
.tag.urgent { color: #fff; border-color: transparent; background: linear-gradient(90deg, #ff4d6d, #ff9f1c, #ffe03d, #38d996, #3fa7ff, #9b6bff, #ff4d6d) 0 0 / 300% 100%; text-shadow: 0 1px 2px rgba(0,0,0,.45); animation: argo-rainbow 2.4s linear infinite, argo-glow 1.6s ease-in-out infinite alternate; }
.panel:not(.open) .tag.urgent { animation: none; }
@keyframes argo-rainbow { to { background-position: 300% 0; } }
@keyframes argo-glow { from { box-shadow: 0 0 4px rgba(255,90,140,.5); } to { box-shadow: 0 0 12px rgba(110,160,255,.8); } }
.view { all: unset; cursor: pointer; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; color: var(--dim); }
.view:hover { background: var(--hover); color: var(--fg); }
.view:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.sum .skipped { display: block; font-size: 11px; color: var(--faint); text-align: right; }
.unit { margin: 0 2px; font-size: 12px; color: var(--dim); font-variant-numeric: tabular-nums; white-space: nowrap; }
.meta { grid-column: 2; display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; font-size: 12px; color: var(--dim); }
.meta b { color: var(--fg); font-weight: 600; overflow-wrap: anywhere; }
.dot { display: inline-flex; align-items: center; gap: 5px; font-weight: 600; }
.dot::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.dot.ok { color: var(--ok); } .dot.warn { color: var(--warn); } .dot.bad { color: var(--bad); }
.controls { grid-column: 3; display: flex; align-items: center; gap: 4px; justify-self: end; }
.step { display: inline-flex; align-items: center; border: 1px solid var(--edge); border-radius: 8px; overflow: hidden; }
.step button, .remove { all: unset; cursor: pointer; display: grid; place-items: center; width: 24px; height: 24px; font-size: 14px; color: var(--fg); }
.step button:hover { background: var(--hover); }
.step output { min-width: 26px; text-align: center; font-size: 12px; font-weight: 600; }
.remove { width: 24px; height: 24px; border-radius: 6px; color: var(--faint); }
.remove:hover { background: rgba(198,40,40,.14); color: #e5484d; }
.step button:focus-visible, .remove:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.empty { margin: 4px 0; font-size: 13px; line-height: 1.45; color: var(--dim); }
[hidden] { display: none !important; }
`;

type Dock = { side: 'left' | 'right'; y: number };
type Snap = { html: string; y: number };

const TRASH = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.5h11M6.5 4.5V3h3v1.5M4 4.5l.7 9h6.6l.7-9M6.8 7v4M9.2 7v4"/></svg>';

function launcher(v: Vendor | undefined, pageProduct: () => Promise<Found | null>, pageItems: () => Promise<Found[]>, pageExtras: () => Pick[], saved: Promise<Record<string, unknown>>) {
  const host = document.createElement('div');
  host.dataset.argo = '1';
  host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647;visibility:hidden;';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>${STYLE}</style>
    <div class="glow left"></div><div class="glow right"></div>
    <section class="panel quick" id="panel" role="dialog" aria-label="Argo Order">
      <header><h2><span>Argo</span> Order</h2><span class="sum"></span><button class="view"></button><button class="more" title="Open the full Argo Order" aria-label="Open the full Argo Order"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9"/></svg></button></header>
      <div class="bar"></div>
      <div class="scroll"><div class="page" aria-live="polite"></div><div class="cart"></div></div>
    </section>
    <section class="panel window" role="dialog" aria-label="Argo Order"></section>
    <div class="dock">
      <button class="tab" aria-expanded="false" aria-controls="panel" title="Argo Order (drag to move)"><span class="bars"></span><span class="badge" hidden></span></button>
    </div>`;
  document.documentElement.append(host);
  new MutationObserver(() => host.isConnected || !browser.runtime?.id || document.documentElement.append(host)).observe(document.documentElement, { childList: true });

  const dockEl = root.querySelector<HTMLElement>('.dock')!;
  const tab = root.querySelector<HTMLButtonElement>('.tab')!;
  const badge = root.querySelector<HTMLElement>('.badge')!;
  const panel = root.querySelector<HTMLElement>('.quick')!;
  const win = root.querySelector<HTMLElement>('.window')!;
  const sum = root.querySelector<HTMLElement>('.sum')!;
  const pageEl = root.querySelector<HTMLElement>('.page')!;
  const cartEl = root.querySelector<HTMLElement>('.cart')!;
  const scroller = root.querySelector<HTMLElement>('.scroll')!;
  let quickY = 0;
  let current: State | undefined;
  const glows = root.querySelectorAll<HTMLElement>('.glow');

  let dock: Dock = { side: 'right', y: 0.42 };
  let open: '' | 'quick' | 'full' = '';
  let dragged = false;

  const topFor = (y: number) => Math.min(Math.max(8, y * innerHeight), innerHeight - 50);
  const quickTop = () => Math.min(Math.max(12, topFor(dock.y) + 21 - panel.offsetHeight / 2), host.clientHeight - panel.offsetHeight - 12);

  const layout = () => {
    for (const el of [dockEl, panel, win]) {
      el.classList.toggle('left', dock.side === 'left');
      el.classList.toggle('right', dock.side === 'right');
    }
    if (open === 'quick') panel.style.top = `${quickTop()}px`;
    dockEl.classList.toggle('round', !!open);
    const sheet = open === 'full' ? win : panel;
    const x = open ? (dock.side === 'right' ? -1 : 1) * (sheet.offsetWidth - 22) : 0;
    const y = open === 'full' ? host.clientHeight / 2 - 22 : open ? quickTop() + panel.offsetHeight / 2 - 22 : topFor(dock.y);
    dockEl.style.transform = `translate3d(${x}px,${y}px,0)`;
  };
  const instant = (fn = layout) => {
    host.toggleAttribute('data-still', true);
    fn();
    void dockEl.offsetWidth;
    host.removeAttribute('data-still');
  };

  const me = crypto.randomUUID();
  type Shared = { open: typeof open; by: string };
  let prefs: { bubble?: boolean } = {};
  const show = (settings = prefs) => (host.style.display = !open && ((prefs = settings).bubble === false || (!v && location.origin !== SHARE)) ? 'none' : '');
  saved.then(({ dock: last, settings, panel: shared, snap, quickY: y }) => {
    if (last) dock = last as Dock;
    quickY = (y as number) ?? 0;
    show(settings as typeof prefs | undefined);
    instant(() => setOpen((shared as Shared | undefined)?.open ?? '', false));
    hold(snap as Snap | undefined);
    reveal();
    host.style.visibility = '';
  });
  browser.storage.onChanged.addListener((changes, area) => area === 'local' && changes.settings && show(changes.settings.newValue as typeof prefs | undefined));
  addEventListener('resize', () => instant());
  browser.storage.onChanged.addListener((changes, area) => {
    const shared = changes.panel?.newValue as Shared | undefined;
    if (area === 'local' && shared && shared.by !== me && shared.open !== open) instant(() => setOpen(shared.open, false));
    if (area === 'local' && changes.quickY && document.hidden) scroller.scrollTop = quickY = changes.quickY.newValue as number;
    if (area !== 'local' || !changes.dock?.newValue || dockEl.classList.contains('free')) return;
    dock = changes.dock.newValue as Dock;
    layout();
  });

  const src = browser.runtime.getURL('/panel.html?embedded');
  const frame = (hash = '') =>
    (win.firstChild as HTMLIFrameElement | null) ?? win.appendChild(Object.assign(document.createElement('iframe'), { src: src + hash, title: 'Argo Order' }));
  let pending: Snap | undefined;
  const mirror = (snap?: Snap) => {
    if (!snap) return win.querySelector('.mirror')?.remove();
    const m = win.querySelector('.mirror')?.shadowRoot ?? win.appendChild(Object.assign(document.createElement('div'), { className: 'mirror', inert: true })).attachShadow({ mode: 'open' });
    m.innerHTML = `<style>${PANEL_CSS}.doc{height:100%;overflow:auto;box-sizing:border-box}*,::before,::after{transition:none!important;animation-duration:0s!important}</style><div class="doc">${snap.html}</div>`;
    m.querySelectorAll('img').forEach((i) => i.complete || ((i.style.opacity = '0'), (i.onload = () => (i.style.opacity = ''))));
    m.lastElementChild!.scrollTop = snap.y;
  };
  scroller.addEventListener('scrollend', () => document.hidden || scroller.scrollTop === quickY || void browser.storage.local.set({ quickY: (quickY = scroller.scrollTop) }));
  const reveal = () => {
    if (document.hidden) return;
    scroller.scrollTop = quickY;
    if (pending && open === 'full') win.querySelector('iframe')?.contentWindow?.postMessage('argo:shown', '*');
    pending = undefined;
    setTimeout(() => document.hidden || mirror(), 1500);
  };
  document.addEventListener('visibilitychange', reveal);
  const hold = (snap?: Snap) => (pending = snap) && open === 'full' && mirror(snap);
  browser.runtime.onMessage.addListener((msg: Snap & { type: string }) => void (msg.type === 'snap' && document.hidden && hold(msg)));
  const setOpen = (next: typeof open, share = true) => {
    if (share) void browser.storage.local.set({ panel: { open: next, by: me } });
    open = next;
    show();
    tab.setAttribute('aria-expanded', String(!!open));
    if (open === 'full' && !frame('#open').src.endsWith('#open')) frame().src = src + '#open';
    if (!open && document.hidden) win.replaceChildren();
    if (open === 'quick') {
      if (current) renderCart(current);
      render();
    }
    panel.classList.toggle('open', open === 'quick');
    win.classList.toggle('open', open === 'full');
    if (open === 'quick') scroller.scrollTop = quickY;
    layout();
  };

  root.querySelector('.more')!.addEventListener('pointerenter', () => frame());
  root.querySelector('.more')!.addEventListener('click', () => setOpen('full'));
  addEventListener('message', (e) => {
    if (e.source !== win.querySelector('iframe')?.contentWindow) return;
    if (e.data === 'argo:collapse') setOpen('quick');
    if (e.data === 'argo:painted') mirror();
  });

  tab.addEventListener('click', () => {
    if (dragged) return void (dragged = false);
    setOpen(open ? '' : 'quick');
  });
  browser.runtime.onMessage.addListener((msg: { type: string }) => {
    if (!/^(quick|panel|here)$/.test(msg.type)) return;
    const want = msg.type === 'panel' ? 'full' : 'quick';
    setOpen(open === want && msg.type !== 'here' ? '' : want);
    (open === 'quick' ? viewBtn : tab).focus();
    return Promise.resolve(true);
  });

  const sideOf = (x: number): Dock['side'] => (x < innerWidth / 2 ? 'left' : 'right');

  tab.addEventListener('pointerdown', (down) => {
    down.preventDefault();
    dragged = false;
    tab.setPointerCapture(down.pointerId);
    let x = down.clientX;
    let y = down.clientY;
    let side = '';
    let reopen: typeof open = '';
    const trail: [number, number, number][] = [];
    const aim = () => {
      const now = performance.now();
      const first = trail.find(([t]) => now - t < 100);
      if (!first || now - first[0] < 16) return [x, y];
      const vx = (x - first[1]) / (now - first[0]);
      const vy = (y - first[2]) / (now - first[0]);
      return Math.abs(vx) < 0.6 ? [x, y] : [x + vx * 250, y + vy * 120];
    };
    const move = (e: PointerEvent) => {
      if (!dragged && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 5) return;
      if (!dragged) {
        dragged = true;
        reopen = open;
        open = '';
        tab.setAttribute('aria-expanded', 'false');
        panel.classList.remove('open');
        win.classList.remove('open');
        dockEl.classList.add('free', 'round');
      }
      x = e.clientX;
      y = e.clientY;
      trail.push([performance.now(), x, y]);
      if (trail.length > 12) trail.shift();
      dockEl.style.transform = `translate3d(${x - 22}px,${y - 22}px,0)`;
      const toward = sideOf(aim()[0]!);
      if (side !== toward) {
        side = toward;
        glows.forEach((g) => g.classList.toggle('on', g.classList.contains(side)));
      }
    };
    const up = () => {
      tab.removeEventListener('pointermove', move);
      tab.removeEventListener('pointerup', up);
      tab.removeEventListener('pointercancel', up);
      if (!dragged) return;
      const [ax, ay] = aim();
      dock = { side: sideOf(ax!), y: (ay! - 21) / innerHeight };
      browser.storage.local.set({ dock });
      glows.forEach((g) => g.classList.remove('on'));
      const land = () => {
        if (!dockEl.classList.contains('free')) return;
        dockEl.style.transition = 'none';
        dockEl.classList.remove('free');
        dockEl.style.transform = `translate3d(0,${topFor(dock.y)}px,0)`;
        for (const el of [dockEl, panel, win]) {
          el.classList.toggle('left', dock.side === 'left');
          el.classList.toggle('right', dock.side === 'right');
        }
        void dockEl.offsetWidth;
        dockEl.style.transition = '';
        if (reopen) setOpen(reopen);
        else layout();
      };
      dockEl.style.transition = 'transform .28s cubic-bezier(.22,1,.36,1)';
      dockEl.style.transform = `translate3d(${dock.side === 'left' ? 0 : host.clientWidth - 44}px,${topFor(dock.y)}px,0)`;
      dockEl.addEventListener('transitionend', land, { once: true });
      setTimeout(land, 340);
    };
    tab.addEventListener('pointermove', move);
    tab.addEventListener('pointerup', up);
    tab.addEventListener('pointercancel', up);
  });

  document.addEventListener('keydown', (e) => e.key === 'Escape' && open && !root.querySelector(':popover-open') && (setOpen(''), tab.focus()));

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') =>
    Object.assign(document.createElement(tag), { className: cls, textContent: text });

  const logo = (vendor: string) => {
    const src = vendorLogo(vendor);
    return src ? Object.assign(el('img', 'logo'), { alt: '', src }) : '';
  };

  let writing = 0;
  const editCart = (fn: (c: Cart) => Cart) => {
    writing++;
    return updateState((s) => ({ ...s, carts: s.carts.map((c) => (c.id === s.activeId ? fn(c) : c)) })).finally(() => --writing || syncCart());
  };
  const setQty = (id: string, qty: number) => editCart((c) => ({ ...c, items: c.items.map((i) => (i.id === id ? { ...i, qty } : i)) }));
  const remove = (id: string) => editCart((c) => ({ ...c, items: c.items.filter((i) => i.id !== id) }));

  const viewBtn = root.querySelector<HTMLButtonElement>('.view')!;
  const ICONS = {
    compact: '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><rect x="2" y="2.5" width="4.5" height="4.5" rx="1"/><rect x="2" y="9" width="4.5" height="4.5" rx="1"/><path d="M9 4h5M9 6h3M9 10.5h5M9 12.5h3" stroke-linecap="round"/></svg>',
    detailed: '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M2.5 4h11M2.5 8h11M2.5 12h11"/></svg>',
  };
  viewBtn.addEventListener('click', () => updateState((s) => ({ ...s, quickView: (s.quickView ?? 'compact') === 'compact' ? 'detailed' : 'compact' })));

  const bar = root.querySelector<HTMLElement>('.bar')!;
  let log: History = { at: 0, past: 0, future: 0 };
  let shares: Shares = {};
  const act = (label: string, run: (e: MouseEvent) => unknown, cls = '') => {
    const b = el('button', cls, label);
    b.addEventListener('click', run);
    return b;
  };
  const stepBtn = (back: boolean) => {
    const b = act('', () => travel(back), back ? 'hist back' : 'hist');
    b.innerHTML = `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${back ? 'M5.5 3 2.5 6l3 3M2.5 6h7a4 4 0 0 1 0 8H6' : 'M10.5 3l3 3-3 3M13.5 6h-7a4 4 0 0 0 0 8H10'}"/></svg>`;
    b.title = back ? 'Undo' : 'Redo';
    b.dataset.k = b.title;
    b.setAttribute('aria-label', b.title);
    b.disabled = !(back ? log.past : log.future);
    return b;
  };
  const nameCart = (value: string, save: (name: string) => unknown) => {
    const input = Object.assign(el('input', 'namer'), { value, placeholder: 'Cart name' });
    input.setAttribute('aria-label', 'Cart name');
    const done = () => (input.remove(), current && renderCart(current));
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && input.value.trim()) save(input.value.trim());
      if (e.key === 'Enter' || e.key === 'Escape') done();
    });
    input.addEventListener('blur', () => input.isConnected && done());
    bar.replaceChildren(input);
    input.focus();
    input.select();
  };
  const renderBar = (state: State, cart: Cart) => {
    if (root.activeElement?.classList.contains('namer') || root.querySelector(':popover-open')) return;
    const added = (c: Cart) => updateState((s) => ({ ...s, carts: [...s.carts, c], activeId: c.id }));
    const menu = (button: HTMLButtonElement, items: HTMLElement[]) => {
      const pop = el('div', 'pop');
      pop.popover = 'auto';
      pop.append(...items);
      pop.addEventListener('click', () => pop.hidePopover());
      pop.addEventListener('toggle', () => {
        if (!pop.classList.toggle('at', pop.matches(':popover-open'))) return void (current && renderCart(current));
        const r = button.getBoundingClientRect();
        pop.style.left = `${Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8))}px`;
        pop.style.top = `${r.bottom + 4 + pop.offsetHeight > innerHeight ? r.top - pop.offsetHeight - 4 : r.bottom + 4}px`;
      });
      button.popoverTargetElement = pop;
      return [button, pop];
    };
    const name = el('button', 'cartname');
    name.title = 'Rename';
    name.append(el('span', '', cart.name));
    name.addEventListener('click', () => nameCart(cart.name, (n) => editCart((c) => ({ ...c, name: n }))));
    const pick = el('button', 'hist');
    pick.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5 6 7.5l3-3"/></svg>';
    pick.title = 'Switch cart';
    pick.setAttribute('aria-label', 'Switch cart');
    const more = el('button', 'hist', '⋯');
    more.title = 'Cart actions';
    more.setAttribute('aria-label', 'Cart actions');
    const link = !!shares[cart.id];
    const drop = (link || state.carts.length > 1) && act('Delete cart', () => updateState((s) => dropCart(s, cart.id)), 'danger');
    bar.replaceChildren(
      name,
      ...menu(pick, [
        ...state.carts.map((c) => {
          const b = act(c.name, () => updateState((s) => ({ ...s, activeId: c.id })), c.id === cart.id ? 'on' : '');
          b.append(el('small', '', itemCount(units(c.items))));
          return b;
        }),
        el('hr'),
        act('New cart', () => nameCart('', (n) => added(newCart(n)))),
      ]),
      ...menu(more, [
        act('Duplicate', () => added(addItems(newCart(`${cart.name} (copy)`), cart.items))),
        ...state.carts.filter((c) => c.id !== cart.id).map((o) => act(`Merge in “${o.name}”`, () => editCart((c) => addItems({ ...c, checked: 0 }, o.items)))),
        ...(cart.items.length || drop ? [el('hr')] : []),
        ...(cart.items.length ? [act('Clear cart', () => editCart((c) => ({ ...c, items: [] })), 'danger')] : []),
        ...(drop ? [drop] : []),
      ]),
      stepBtn(true),
      stepBtn(false),
    );
  };

  const renderCart = (state: State) => {
    current = state;
    const cart = state.carts.find((c) => c.id === state.activeId);
    const count = units(cart?.items ?? []);
    badge.hidden = !count;
    badge.textContent = count > 99 ? '99+' : String(count);
    if (open !== 'quick' || !cart) return;
    const focus = (root.activeElement as HTMLElement | null)?.dataset.k;
    renderBar(state, cart);
    cartEl.replaceChildren();
    const view = state.quickView ?? 'compact';
    cartEl.className = `cart ${view}`;
    viewBtn.innerHTML = ICONS[view];
    viewBtn.title = view === 'compact' ? 'Detailed view' : 'Compact view';
    viewBtn.setAttribute('aria-label', view === 'compact' ? 'Switch to detailed view' : 'Switch to compact view');
    const skip = (i: Item) => !!state.skipOut && stockKind(i.stock ?? '') === 'bad';
    const counted = (items: Item[]) => total(items.filter((i) => !skip(i)));
    sum.replaceChildren();
    if (count) sum.append(`${itemCount(count)} · `, el('b', '', money(counted(cart.items))));
    const skipped = cart.items.filter(skip).length;
    if (skipped) sum.append(el('span', 'skipped', `${skipped} out of stock not counted`));
    if (!cart.items.length) cartEl.append(el('p', 'empty', 'Your Argo Order is empty. Add parts from any supported vendor and they show up here.'));
    for (const [vendor, items] of group(cart.items, 'vendor', vendorName)) {
      const box = el('section', 'vgroup');
      const [c1, c2] = brand(vendor);
      box.style.setProperty('--v1', c1);
      box.style.setProperty('--v2', c2);
      const head = el('div', 'vendor');
      head.append(logo(vendor), el('span', '', vendorName(vendor)), el('span', 'sub', money(counted(items))));
      box.append(head);
      for (const i of items) {
        const row = el('div', 'item');
        const pic = el(i.image ? 'img' : 'span', 'thumb');
        if (pic instanceof HTMLImageElement) {
          Object.assign(pic, { alt: '', referrerPolicy: 'no-referrer', src: thumb(i.image) });
          pic.addEventListener('error', () => pic.replaceWith(el('span', 'thumb')), { once: true });
        }
        const name = el('a', 'name', i.name);
        if (/^https:/.test(i.url)) name.href = i.url;
        name.title = i.name;
        const line = el('span', skip(i) ? 'line skip' : 'line', money((unit(i, i.qty) ?? 0) * i.qty));
        if (skip(i)) line.title = 'Out of stock, not counted in the total';
        const meta = el('span', 'meta');
        if (stockText(i)) meta.append(el('span', `dot ${stockKind(stockText(i))}`, stockText(i)));
        if (shownSku(i)) meta.append(el('b', '', shownSku(i)));
        const tags = el('div', 'tags');
        if (view === 'detailed') tags.append(el('span', `tag ${i.subteam.toLowerCase()}`, i.subteam));
        if (view === 'detailed' || i.priority === 'Urgent') tags.append(el('span', `tag ${i.priority.toLowerCase()}`, i.priority));
        if (view === 'detailed' && i.notes) tags.append(i.notes);
        const out = el('output', '', String(i.qty));
        let qty = i.qty;
        const bump = (by: number) => {
          qty += by;
          if (!qty) return row.remove(), remove(i.id);
          out.textContent = String(qty);
          line.textContent = money((unit(i, qty) ?? 0) * qty);
          return setQty(i.id, qty);
        };
        const minus = el('button', '', '−');
        minus.setAttribute('aria-label', `Decrease ${i.name}`);
        minus.dataset.k = `-${i.id}`;
        minus.addEventListener('click', () => bump(-1));
        const plus = el('button', '', '+');
        plus.setAttribute('aria-label', `Increase ${i.name}`);
        plus.dataset.k = `+${i.id}`;
        plus.addEventListener('click', () => bump(1));
        const step = el('div', 'step');
        step.append(minus, out, plus);
        const x = el('button', 'remove');
        x.innerHTML = TRASH;
        x.title = 'Remove';
        x.setAttribute('aria-label', `Remove ${i.name}`);
        x.addEventListener('click', () => (row.remove(), remove(i.id)));
        const controls = el('div', 'controls');
        controls.append(step, el('span', 'unit', `× ${moneyEach(unit(i, i.qty))}`), x);
        row.append(pic, name, line);
        if (i.variant) row.append(el('span', 'variant', i.variant));
        if (tags.childNodes.length) row.append(tags);
        if (view === 'detailed') row.append(meta, controls);
        else {
          const foot = el('div', 'foot');
          foot.append(meta, controls);
          row.append(foot);
        }
        box.append(row);
      }
      cartEl.append(box);
    }
    if (focus) root.querySelector<HTMLElement>(`[data-k="${CSS.escape(focus)}"]`)?.focus();
    layout();
  };
  const syncCart = () =>
    writing ||
    Promise.all([loadState(), loadHistory(), loadShares()]).then(([s, h, links]) => {
      if (writing) return;
      log = h;
      shares = links;
      renderCart(s);
      if (pageEl.querySelector('.argo-busy')) setTimeout(render, 1300);
      else render();
    });
  syncCart();
  browser.storage.onChanged.addListener((changes, area) => area === 'local' && (changes.state || changes.history || changes.shares) && syncCart());

  let token = 0;
  async function render() {
    if (open !== 'quick') return;
    const mine = ++token;
    const picks = v ? ownPicks(v) : [];
    const p = picks.length ? null : await pageProduct();
    const extras = p ? pageExtras() : [];
    const shown = [...picks, ...extras];
    const loaded = await Promise.all(shown.map((k) => k.load()));
    if (mine !== token) return;

    const lines: [string, number, number | null, Found | null][] = [
      ...(p ? [[p.name + (p.variant ? ` (${p.variant})` : ''), v?.qty?.(document) ?? pageQty(document), p.price, p] as [string, number, number | null, Found]] : []),
      ...shown.map((k, n) => [k.name, k.qty(), k.price, loaded[n] ?? null] as [string, number, number | null, Found | null]),
    ].map(([name, qty, price, found]) => [name, qty, (found && unit(found, qty)) ?? price, found]);
    const cart = current?.carts.find((c) => c.id === current?.activeId);

    pageEl.replaceChildren();
    if (lines.length) {
      const label = el('p', 'label', picks.length ? 'Selected on this page' : 'On this page');
      label.append(el('span', '', money(lines.reduce((n, [, qty, price]) => n + qty * (price ?? 0), 0))));
      pageEl.append(label);
      for (const [name, qty, price, found] of lines) {
        const row = el('div', 'pick');
        const right = el('span');
        right.append(el('b', '', String(qty)), ` × ${moneyEach(price)}`);
        const left = el('span', '', name);
        const have = found ? units(cart?.items.filter((i) => key(i) === key(found)) ?? []) : 0;
        if (have) left.append(el('span', 'have', `${have} already in your order`));
        row.append(left, right);
        pageEl.append(row);
      }
      const n = lines.reduce((sum, [, qty]) => sum + qty, 0);
      pageEl.append(argoButton(lines.length > 1 ? `Add ${n} parts` : 'Add to Argo Order', pageItems, 'argo-big'));
    }
    if (open === 'quick') layout();
  }

  return render;
}

export default defineContentScript({
  matches: [...hostPatterns, `${SHARE}/c/*`],
  runAt: 'document_start',
  main() {
    const v = vendorForHost(location.hostname);
    const saved = browser.storage.local.get(['dock', 'settings', 'panel', 'snap', 'quickY']);
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (browser.runtime?.id) return;
        const mine = e.composedPath().some((n) => n instanceof HTMLElement && n.dataset.argo);
        document.querySelectorAll('[data-argo="1"]').forEach((n) => n.remove());
        if (!mine) return;
        const note = Object.assign(document.createElement('div'), { textContent: 'Argo Order was updated. Refresh this page to keep using it.' });
        note.style.cssText = `position:fixed;z-index:2147483647;right:16px;bottom:16px;padding:10px 14px;border-radius:10px;background:#111620;color:#fff;font:600 13px ${FONT};box-shadow:0 8px 24px rgba(0,0,0,.3)`;
        document.documentElement.append(note);
        setTimeout(() => note.remove(), 6000);
      },
      true,
    );

    if (!v) return void launcher(undefined, async () => null, async () => [], () => [], saved);
    const boot = () => {
      browser.runtime.onMessage.addListener((msg: { type: string; url: string }) => {
        if (msg.type === 'readCart') return v.readCart();
        if (msg.type === 'read') return readUrl(msg.url);
        if (msg.type === 'add') return pageItems().then((items) => items.length > 0 && add(items).then(() => true));
      });

      const css = document.createElement('style');
      css.dataset.argo = '1';
      css.textContent = BUTTON_CSS + (v.css ?? '');
      document.head.append(css);

      const onProduct = () => !!(v.page ? document.querySelector(v.page) : v.product.test(location.pathname));
      addEventListener('resize', () => {
        const all = [...document.querySelectorAll<HTMLElement>('.argo-big')];
        refit(all);
        for (const b of all) fits.get(b)?.();
      });
      let page: { href: string; read: Promise<Found | null> } | undefined;
      const pageProduct = (fresh = false) => {
        if (fresh || page?.href !== location.href) {
          const read = onProduct() ? v.read(document, new URL(demo?.url() ?? location.href), true).catch(() => null) : Promise.resolve(null);
          page = { href: location.href, read };
        }
        return page.read;
      };
      const qtyNow = () => v.qty?.(document) ?? pageQty(document);
      const pageExtras = () => (v.extras?.(document) ?? []).filter((e) => e.id !== location.origin + location.pathname);
      const pageItems = async () => {
        if (document.readyState === 'loading') await new Promise((r) => document.addEventListener('DOMContentLoaded', r, { once: true }));
        const picks = ownPicks(v);
        if (picks.length) return loadPicks(picks);
        const p = await pageProduct(true);
        return p ? [{ ...p, qty: qtyNow() }, ...(await loadPicks(pageExtras()))] : [];
      };

      const decorate = v.tiles ? tiles(v) : () => {};
      const float = floater(v, v.picksButton ? () => loadPicks(v.picks!(document)) : pageItems);
      const refresh = launcher(v, pageProduct, pageItems, pageExtras, saved);
      let timer = 0;
      let ran = 0;
      let fresh = false;
      let lastMain: HTMLElement | undefined;
      const grown = new ResizeObserver(() => schedule(false));
      const run = async () => {
        if (!browser.runtime?.id) return;
        const bare = document.readyState === 'loading' && [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].some((l) => !l.sheet);
        if (bare || (document.fonts.status === 'loading' && performance.now() < 3000)) {
          timer = window.setTimeout(run, 60);
          return;
        }
        timer = 0;
        ran = performance.now();
        slots(v, pageItems, onProduct());
        for (const watched of [v.buyButton, v.cartButton]) if (watched) document.querySelectorAll(watched).forEach((b) => grown.observe(b));
        if (mainBuy !== lastMain) fresh = true;
        lastMain = mainBuy;
        decorate();
        const picks = v.picks?.(document) ?? [];
        if (v.picks) pickButtons(picks);
        float(mainBuy, picks);
        const changed = fresh;
        fresh = false;
        const mine = ownPicks(v);
        const product = mine.length ? null : await pageProduct(changed);
        if (changed) void refresh();
        const off = !mine.length && !product && document.readyState !== 'loading';
        for (const b of document.querySelectorAll<HTMLButtonElement>('.argo-page')) {
          b.classList.toggle('argo-off', off);
          b.title = off ? (v.picks ? 'Choose parts on this page first' : 'Choose an available option above first') : 'Add to Argo Order';
        }
      };
      const schedule = (userChange: boolean, wait = 30) => {
        fresh ||= userChange;
        if (timer && !userChange) return;
        clearTimeout(timer);
        timer = window.setTimeout(run, userChange ? wait : Math.max(16, 150 - (performance.now() - ran)));
      };

      pageProduct();
      run();
      const touched = new Set<string>();
      document.addEventListener('change', (e) => e.isTrusted && touched.add((e.target as HTMLInputElement).name), true);
      const preselect = () => {
        for (const [name, value] of new URLSearchParams(location.search)) {
          if (!name.startsWith('attribute[') || touched.has(name)) continue;
          const field = `[name="${CSS.escape(name)}"]`;
          const input = document.querySelector<HTMLInputElement | HTMLSelectElement>(`input${field}[value="${CSS.escape(value)}"], select${field}`);
          if (input instanceof HTMLInputElement) input.checked || input.click();
          else if (input && input.value !== value) {
            input.value = value;
            input.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
      };
      if (document.readyState === 'complete') preselect();
      else addEventListener('load', preselect, { once: true });
      for (const type of ['change', 'input', 'click']) {
        document.addEventListener(type, (e) => !(e.target as Element).closest?.('[data-argo]') && schedule(true, type === 'input' ? 250 : 30), true);
      }
      document.addEventListener('transitionend', (e) => placed.has(e.target as HTMLElement) && schedule(false), true);
      let early: Element | null = null;
      new MutationObserver(() => {
        const buy = !mainBuy?.isConnected && v.buyButton && onProduct() ? document.querySelector(v.buyButton) : null;
        if (!buy || buy === early) return schedule(false);
        early = buy;
        clearTimeout(timer);
        run();
      }).observe(document.body, { childList: true, subtree: true });
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => schedule(true));
    };
    if (document.body) boot();
    else new MutationObserver((_, o) => document.body && (o.disconnect(), boot())).observe(document.documentElement, { childList: true });
  },
});
