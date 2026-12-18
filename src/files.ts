import { COLUMNS, group, LAYOUT, parsePrice, table, PRIORITIES, SUBTEAMS, subteamFor, toItem, type Cart, type Column, type Format, type Item, type Layout, type Product, type Row } from './model';
import { guessVendor, vendorName, vendors } from './vendors';

const xlsx = () => import('xlsx');

export function download(name: string, data: BlobPart, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = name;
  a.click();
}

type Kind = 'csv' | 'xlsx';

const tabName = (s: string) => s.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);

export async function exportFile(name: string, items: Item[], { cols, header }: Format, kind: Kind, perVendor = false) {
  const { utils, writeFile } = await xlsx();
  const sheet = (list: Item[]) => utils.aoa_to_sheet(table(list, vendorName, cols, header));
  if (kind === 'csv') return download(`${name}.csv`, `\ufeff${utils.sheet_to_csv(sheet(items))}`, 'text/csv');
  const book = utils.book_new();
  utils.book_append_sheet(book, sheet(items), perVendor ? 'All' : tabName(name) || 'Parts');
  const tab = (i: Item) => tabName(vendorName(i.vendor));
  if (perVendor) for (const [, list] of group(items, 'vendor', vendorName, (i) => tab(i).toLowerCase())) utils.book_append_sheet(book, sheet(list), tab(list[0]!), true);
  writeFile(book, `${name}.xlsx`);
}

export async function exportCarts(carts: Cart[], { cols, header }: Format) {
  const { utils, writeFile } = await xlsx();
  const book = utils.book_new();
  for (const c of carts) utils.book_append_sheet(book, utils.aoa_to_sheet(table(c.items, vendorName, cols, header)), tabName(c.name) || 'Cart', true);
  writeFile(book, `${carts.length === 1 ? carts[0]!.name : 'Argo carts'}.xlsx`);
}

export function copy(text: string) {
  const fill = (e: ClipboardEvent) => (e.clipboardData!.setData('text/plain', text), e.preventDefault());
  document.addEventListener('copy', fill);
  const done = document.execCommand('copy');
  document.removeEventListener('copy', fill);
  if (!done) throw new Error('Chrome blocked the copy');
}

export async function copyRows(items: Item[], { cols, header }: Format) {
  const { utils } = await xlsx();
  copy(utils.sheet_to_csv(utils.aoa_to_sheet(table(items, vendorName, cols, header)), { FS: '\t' }));
}

export const sheetsQuery = ({ cols, header }: Format) =>
  `?${new URLSearchParams([
    ['s', '1'],
    ...(JSON.stringify(cols) === JSON.stringify(LAYOUT) ? [] : cols.map((c) => ['c', c.key && c.label === COLUMNS[c.key] ? c.key : `${c.key}:${c.label}`])),
    ...(header ? [] : [['h', '0']]),
  ])}`;

type Field = Exclude<Column, 'total'>;
const GUESS: Record<Field, RegExp> = {
  sku: /sku|part ?(number|no\b\.?|#)|^pn$|item ?#|^mpn$/i,
  name: /^(?!.*(vendor|supplier|link|url|sku|number|#)).*(name|desc|title|product)|^item$|^part$/i,
  qty: /qty|quantity|count|how many|^units$/i,
  vendor: /vendor|supplier|source/i,
  unit: /price|cost/i,
  variant: /variant|option/i,
  subteam: /sub.?team|team/i,
  priority: /priority/i,
  notes: /note|comment/i,
  url: /url|link/i,
};
export type Mapping = Partial<Record<Field, string>>;
export type Sheet = { name: string; grid: string[][]; head: number };

const HEADER = /sku|part|name|desc|title|qty|quantity|vendor|supplier|price|cost|url|link/i;

const isLink = (c: string) => /^(https?:\/\/)?[\w-]+(\.[\w-]+)*\.[a-z]{2,}\/\S*$/i.test(c);
const isSku = (c: string) => /^\S*\d\S*$/.test(c) && !!guessVendor(c);
const plain = (s: string) => s.toLowerCase().replace(/^the\b|[^a-z0-9]/g, '');

function utf8(data: ArrayBuffer) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
    return text.includes('\0') ? null : text;
  } catch {
    return null;
  }
}

export async function readSheets(data: ArrayBuffer | string): Promise<Sheet[]> {
  const { read, utils } = await xlsx();
  const input = typeof data === 'string' ? data : (utf8(data) ?? data);
  const book = read(input, { type: typeof input === 'string' ? 'string' : 'array', raw: true, FS: typeof input === 'string' && /^[^\n,]*\t/.test(input) ? '\t' : undefined });
  return book.SheetNames.map((name) => {
    const grid = utils.sheet_to_json<unknown[]>(book.Sheets[name]!, { header: 1, defval: '' }).map((r) => r.map((c) => String(c).trim()));
    const hits = grid.slice(0, 50).map((r) => r.filter((c) => HEADER.test(c)).length);
    const head = Math.max(0, hits.findIndex((n) => n >= 2 && n === Math.max(...hits)));
    const isPart = (c: string) => isLink(c) || isSku(c);
    if (!grid[head]?.some(isPart)) return { name, grid, head };
    const top = grid.findIndex((r) => r.some(isPart));
    grid.splice(top, 0, grid[top]!.map((c, n) => (isLink(c) ? 'Link' : isSku(c) ? 'SKU' : /^\d+$/.test(c) ? 'Qty' : `Column ${n + 1}`)));
    return { name, grid, head: top };
  }).filter((s) => s.grid.length);
}

export const headers = (s: Sheet) => (s.grid[s.head] ?? []).filter(Boolean);

export const FIELDS = Object.keys(GUESS) as Field[];
const TOTAL = /^(total|subtotal|amount|line total|ext(\.|ended)?\b)(?!.*(qty|quantity))/i;

export const guess = (cols: string[], known: Record<string, string> = {}): Mapping =>
  Object.fromEntries(
    FIELDS.map((f) => [f, cols.find((c) => known[c.toLowerCase()] === f) ?? cols.find((c) => !known[c.toLowerCase()] && !TOTAL.test(c) && GUESS[f].test(c))]).filter(([, c]) => c),
  );

export function layoutFrom(cols: string[], known: Record<string, string> = {}): Layout {
  const map = guess(cols, known);
  return cols.map((label) => ({ label, key: TOTAL.test(label) ? 'total' : (FIELDS.find((f) => map[f] === label) ?? '') }));
}

export function sheetItems(s: Sheet, map = guess(headers(s))): Row[] {
  const at = (f: Field) => (map[f] ? s.grid[s.head]!.indexOf(map[f]) : -1);
  const cols = Object.fromEntries(FIELDS.map((f) => [f, at(f)])) as Record<Field, number>;
  return s.grid.slice(s.head + 1).flatMap((r) => {
    const get = (f: Field) => (cols[f] < 0 ? '' : (r[cols[f]] ?? ''));
    const text = (f: Field) => (isLink(get(f)) ? '' : get(f));
    const sku = text('sku');
    const url = [get('url'), get('sku'), get('name')].find(isLink)?.replace(/^(https?:\/\/)?/i, 'https://') ?? '';
    const name = text('name') || sku || url;
    if (!name || /^(grand |sub-?)?total:?$/i.test(name)) return [];
    const qty = parseFloat(get('qty').replace(/,/g, ''));
    if (qty === 0) return [];
    const vendorText = plain(get('vendor'));
    const team = SUBTEAMS.find((t) => t.toLowerCase() === get('subteam').toLowerCase());
    const vendor = vendors.find((v) => v.id === vendorText || plain(v.name) === vendorText)?.id ?? (guessVendor(sku, url) || get('vendor'));
    const p: Product = { vendor, sku, name, variant: get('variant'), variantId: '', price: parsePrice(get('unit') || null), url };
    return [
      {
        ...toItem(p, Math.max(1, Math.floor(qty || 1))),
        subteam: team ?? (text('name') ? subteamFor(name, vendor) : undefined),
        priority: PRIORITIES.find((t) => t.toLowerCase() === get('priority').toLowerCase()) ?? 'High',
        notes: [get('notes'), team ? '' : get('subteam')].filter(Boolean).join(' · '),
      },
    ];
  });
}
