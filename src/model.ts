export interface Product {
  vendor: string;
  sku: string;
  name: string;
  variant: string;
  variantId: string;
  price: number | null;
  breaks?: [number, number][];
  fee?: number;
  step?: number;
  url: string;
  image?: string;
  stock?: string;
  props?: Record<string, string>;
}

export interface Item extends Product {
  id: string;
  qty: number;
  subteam: Subteam;
  priority: Priority;
  notes: string;
}

export interface Cart {
  id: string;
  name: string;
  items: Item[];
  checked?: number;
}

export interface Filters {
  off: string[];
  inStockOnly: boolean;
  flat: boolean;
}

interface VendorSet {
  name: string;
  vendors: string[];
}

export const SUBTEAMS = ['Design', 'Mechanical', 'Electrical', 'Software', 'Marketing', 'General'] as const;
export type Subteam = (typeof SUBTEAMS)[number];
export const PRIORITIES = ['Urgent', 'High', 'Medium', 'Low'] as const;
export type Priority = (typeof PRIORITIES)[number];

const MARKETING = /shirt|hoodie|sticker|decal|wrist ?band|lanyard|logo|gift card|drawstring|panel hat|socks|keychain/i;
const ELECTRICAL = /motor|kraken|falcon|neo\b|vortex|minion|talon|spark|victor|controller|sensor|encoder|cancoder|pigeon|imu|gyro|limelight|camera|\blens\b|wire|wiring|cable|connector|anderson|terminal|batter(y|ies)|breaker|fuse|pdh|pdp|power distribution|roborio|radio|canivore|candle|\bleds?\b|switch|electr|solenoid|compressor|crimp|servo|heat ?shrink|ground(ing)? strap|\bjst\b|breakout|powerpole|converter|\blights?\b|\bpwm\b|\bcan\b|voltage|regulator|charger|\busb\b|ethernet|relay/i;
const TOOLS = /\b(drills?|bits?|wrench(es)?|screwdrivers?|hex keys?|allen keys?|key sets?|hex drivers?|sockets?|pliers|clamps?|vise|hammer|mallet|ratchet|taps?|dies|saws?|blades?|files?|deburr\w*|tools?|toolholder|chain breaker|calipers?|tape measure|punch(es)?|reamers?|end ?mills?|collets?|broach(es)?|threadlocker|loctite|adhesive|glue|vhb|gaffers?|grease)\b/i;
const DESIGN = /adapter|3d print|filament|\bpla\b|petg|\btpu\b|\babs\b|bambu|hotend|nozzle|belt|chain|\b(master|half|connecting) links?\b|gear|planetary|cartridge|bevel|shifter|coupler|pinion|pulley|sprocket|wheel|mecanum|omni|caster|colson|tread|roller|toughbox|climber|launcher|winch|elevator|telescope|\bstage\b|\blift\b|turret|carriage|bearing block|cam follower|intake/i;
const MECHANICAL = /axle|churro|spline|bolt|screw|\b[bps]hcs\b|nut|washer|rivet|fastener|standoff|spacer|shim|collar|insert|\bpins?\b|\b(snap|retaining) ?rings?\b|\be-? ?clip|machine key|zip ?tie|rope|cord|turnbuckle|hinge|latch|grommet|magnet|spring|bearing|shaft|tube|tubing|plug|sleeve|sheet|plate|plywood|polycarb|aluminum|bar stock|stock|extrusion|angle|channel|rod|bushing|gusset|bracket|\bframe\b|\bmounts?\b|mounting|bumper|ballast|pneumatic|cylinder|fitting|\bhose\b|reservoir|hardware|foam|rubber|tape/i;

function teamOf(text: string): Subteam | undefined {
  if (MARKETING.test(text)) return 'Marketing';
  if (ELECTRICAL.test(text)) return 'Electrical';
  if (TOOLS.test(text)) return 'Mechanical';
  if (DESIGN.test(text)) return 'Design';
  if (MECHANICAL.test(text)) return 'Mechanical';
}

export function subteamFor(name: string, vendor = ''): Subteam {
  if (vendor === 'ctre' && /torx|torque wrench/i.test(name)) return 'Electrical';
  if (vendor === 'sds' || /swerve|\bmk\d/i.test(name)) return 'Mechanical';
  return teamOf(headOf(name) ?? '') ?? teamOf(name) ?? 'General';
}

export interface State {
  carts: Cart[];
  activeId: string;
  links: Product[][];
  rejects?: string[];
  filters?: Filters;
  vendorSets?: VendorSet[];
  view?: 'compact' | 'detailed';
  quickView?: 'compact' | 'detailed';
  skipOut?: boolean;
  formats?: Format[];
  formatId?: string;
  perVendor?: boolean;
  learned?: Record<string, string>;
}

export const defaultFilters: Filters = { off: [], inStockOnly: false, flat: false };
export const isFiltered = (f: Filters = defaultFilters) => !!(f.off?.length || f.inStockOnly || f.flat);

export type GroupBy = 'vendor' | 'subteam' | 'priority' | 'none';

export const shownSku = (p: Product) => (p.sku === p.variantId ? '' : p.sku);

export const key = (p: Product) => [p.vendor, p.sku.toUpperCase(), p.variantId, ...(p.sku || p.variantId ? [] : [p.url, p.name, p.variant]), ...(p.props ? Object.entries(p.props).flat() : [])].join('|');

export const units = (items: { qty: number }[]) => items.reduce((n, i) => n + i.qty, 0);

export const newCart = (name: string, items: Item[] = []): Cart => ({ id: crypto.randomUUID(), name, items });

export const toItem = (p: Product, qty = 1): Item => ({
  ...p,
  id: crypto.randomUUID(),
  qty,
  subteam: subteamFor(p.name, p.vendor),
  priority: 'High',
  notes: Object.entries(p.props ?? {}).map((e) => e.join(': ')).join(', '),
});

export type Row = Omit<Item, 'subteam'> & Partial<Pick<Item, 'subteam'>>;

export const tidy = (i: Row): Item => ({ ...i, subteam: i.subteam ?? subteamFor(i.name, i.vendor), priority: i.priority ?? 'High' });

export const dropCart = (s: State, id: string): State => {
  const rest = s.carts.filter((c) => c.id !== id);
  const carts = rest.length ? rest : [newCart('My BOM')];
  return { ...s, carts, activeId: carts[0]!.id };
};

export function addItems(cart: Cart, items: Item[]): Cart {
  const next = cart.items.map((i) => ({ ...i }));
  const have = new Map<string, Item[]>();
  const keep = (i: Item) => have.set(key(i), [...(have.get(key(i)) ?? []), i]);
  next.forEach(keep);
  for (const item of items) {
    const same = have.get(key(item)) ?? [];
    const plain = !item.notes && item.priority === 'High' && item.subteam === subteamFor(item.name, item.vendor);
    const hit = same.find((x) => x.subteam === item.subteam && x.priority === item.priority && x.notes === item.notes) ?? (plain ? same[0] : undefined);
    if (hit) {
      hit.qty += item.qty;
      hit.price = item.price ?? hit.price;
      hit.breaks = item.breaks ?? hit.breaks;
      hit.step = item.step ?? hit.step;
      hit.stock = item.stock ?? hit.stock;
    } else if (item.qty) {
      const added = { ...item, id: crypto.randomUUID() };
      next.push(added);
      keep(added);
    }
  }
  return { ...cart, items: next };
}

export const thumb = (src?: string) => (src && /cdn\.shopify\.com|\/cdn\/shop\//.test(src) ? `${src}${src.includes('?') ? '&' : '?'}width=128` : src);

export function substitute(item: Item, p: Product): Item {
  const { id, qty, subteam, priority, notes } = item;
  return { ...p, id, qty, subteam, priority, notes };
}

export function unit(p: Product, qty: number) {
  const each = p.breaks?.findLast(([q]) => q <= qty)?.[1] ?? p.price;
  return each != null && p.fee ? each + p.fee / Math.max(qty, 1) : each;
}

export const total = (items: Item[]) => items.reduce((s, i) => s + (unit(i, i.qty) ?? 0) * i.qty, 0);

export const itemCount = (n: number) => `${n} item${n === 1 ? '' : 's'}`;

export const stockKind = (text: string) => (/out|unavailable/i.test(text) ? 'bad' : /in stock/i.test(text) ? 'ok' : 'warn');

export const stockText = (i: Item) => (i.step && i.qty % i.step && stockKind(i.stock ?? '') !== 'bad' ? `Sold in ${i.step}s` : (i.stock ?? ''));

export const money = (cents: number | null) => (cents == null ? '—' : `$${(cents / 100).toFixed(2)}`);
export const moneyEach = (cents: number | null) => (cents == null ? '—' : `$${(cents / 100).toFixed(4).replace(/0{1,2}$/, '')}`);

export function parsePrice(v: unknown): number | null {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').match(/\d[\d,]*\.?\d*|\.\d+/)?.[0].replace(/,/g, '') ?? '');
  return Number.isFinite(n) ? Math.round(n * 100000) / 1000 : null;
}

export function group(items: Item[], by: GroupBy, label: (vendor: string) => string, pick = (i: Item): string => (by === 'vendor' ? i.vendor : i[by as 'subteam'])): [string, Item[]][] {
  if (by === 'none') return [['All items', items]];
  const groups = new Map<string, Item[]>();
  for (const i of items) {
    const name = pick(i);
    groups.set(name, [...(groups.get(name) ?? []), i]);
  }
  const rank = (g: string) => (by === 'priority' ? String(PRIORITIES.indexOf(g as Priority)) : by === 'subteam' ? String(SUBTEAMS.indexOf(g as Subteam)) : label(g));
  return [...groups].sort(([a], [b]) => rank(a).localeCompare(rank(b)));
}

const stem = (w: string) => w.replace(/(?<=[a-z]{3})s$/, '');
const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9.]+/).filter((w) => w.length > 1).map(stem));

type Dim = { label: string; value: number };

const LABELS: Record<string, string> = {
  id: 'ID', bore: 'ID', od: 'OD', dia: 'OD', diameter: 'OD', wd: 'W', w: 'W', wide: 'W', width: 'W', thick: 'W', thickness: 'W',
  long: 'L', length: 'L', l: 'L', hex: 'HEX', wall: 'WALL',
};
const DIM = /(\d+-\d+\/\d+|\d+\/\d+|\d*\.\d+|\d+)\s*(mm|in\.?|"|”|'')?\s*(?:rounded\s+)?(id|od|wd|wide|width|w|thickness|thick|long|length|l|hex|wall|bore|diameter|dia)?(?![a-z0-9])/gi;

export const toNumber = (n: string) =>
  n.split('-').reduce((sum, part) => {
    const [a, b] = part.split('/').map(Number);
    return sum + (b ? a! / b : a!);
  }, 0);

export function dims(name: string): Dim[] {
  const out: Dim[] = [];
  for (const [, n, unit, label] of name.toLowerCase().matchAll(DIM)) {
    if (!unit && !label) continue;
    const value = Math.round((toNumber(n!) / (unit === 'mm' ? 25.4 : 1)) * 1000) / 1000;
    out.push({ label: label ? LABELS[label]! : '', value });
  }
  return out;
}

const NOISE = new Set(['x', 'in', 'mm', ...Object.keys(LABELS)]);
const describe = (name: string) =>
  [...words(plain(name))].filter((w) => !NOISE.has(w) && !/^[\d.]+$/.test(w));

const isModel = (w: string) => /\d/.test(w) && /[a-z.]/.test(w);

const SPECS = [
  /#\s?(25|35|40|50|60)(h?)(?![\d-])|\b(25|35|40|50|60)(h?)\s+(?:roller\s+)?chain\b/g,
  /\b(\d+)\s*-?\s*(?:tooth|teeth)\b|\b(\d+)t\b/g,
  /\b(\d+)\s*-?\s*dp\b/g,
  /\b(spline\s?xs|max\s?spline|thunder\s?hex|falcon\s?spline|hex)\b/g,
  /\b(htd|gt2|gt3|rt25)\b/g,
];

const plain = (name: string) =>
  SPECS.reduce((s, re) => s.replace(re, ' '), name.toLowerCase().replace(DIM, (m, _n, unit, label) => (unit || label ? ' ' : m))).replace(/#\s?\d+/g, ' ');

function headOf(name: string) {
  const kinds = (s: string) => describe(s).filter((w) => !isModel(w));
  const outside = kinds(name.replace(/\([^)]*\)/g, ' '));
  return (outside.length ? outside : kinds(name)).at(-1);
}


export function product(i: Item): Product {
  const { id, qty, subteam, priority, notes, ...p } = i;
  return p;
}

export const groupOf = (links: Product[][], p: Product) => links.find((g) => g.some((q) => key(q) === key(p)));

export function link(links: Product[][], a: Product, b: Product) {
  const ga = groupOf(links, a) ?? [a];
  const gb = groupOf(links, b) ?? [b];
  if (ga === gb) return links;
  return [...links.filter((g) => g !== ga && g !== gb), [...ga, ...gb.filter((p) => !groupOf([ga], p))]];
}

export const unlink = (links: Product[][], p: Product) =>
  links.map((g) => g.filter((q) => key(q) !== key(p))).filter((g) => g.length > 1);

export const COLUMNS = {
  vendor: 'Vendor',
  sku: 'SKU',
  name: 'Name',
  variant: 'Variant',
  qty: 'Qty',
  unit: 'Unit Price',
  total: 'Total',
  subteam: 'Subteam',
  priority: 'Priority',
  notes: 'Notes',
  url: 'URL',
};
export type Column = keyof typeof COLUMNS;
export type Layout = { key: Column | ''; label: string }[];
export interface Format {
  id: string;
  name: string;
  cols: Layout;
  header: boolean;
}
export const LAYOUT: Layout = (Object.keys(COLUMNS) as Column[]).map((key) => ({ key, label: COLUMNS[key] }));
export const formatsOf = (s: State): Format[] => (s.formats?.length ? s.formats : [{ id: 'default', name: 'Default', cols: LAYOUT, header: true }]);
export const knownHeaders = (s: State): Record<string, string> => ({
  ...Object.fromEntries(formatsOf(s).flatMap((f) => f.cols.filter((c) => c.key && c.key !== 'total').map((c) => [c.label.toLowerCase(), c.key]))),
  ...s.learned,
});
export const formatOf = (s: State) => formatsOf(s).find((f) => f.id === s.formatId) ?? formatsOf(s)[0]!;

export function table(items: Item[], vendorName: (id: string) => string, layout = LAYOUT, header = true) {
  const value = (i: Item, c: Column | '') => {
    const each = unit(i, i.qty);
    return c === '' ? '' : c === 'vendor' ? vendorName(i.vendor) : c === 'unit' ? (each == null ? '' : each / 100) : c === 'total' ? ((each ?? 0) * i.qty) / 100 : c === 'sku' ? shownSku(i) : i[c];
  };
  return [...(header ? [layout.map((c) => c.label)] : []), ...items.map((i) => layout.map((c) => value(i, c.key)))];
}

export function put(c: Cart, next: Item): Cart {
  const old = c.items.find((x) => x.id === next.id);
  const rest = c.items.filter((x) => x !== old);
  const twin = old && key(old) !== key(next) && rest.some((x) => key(x) === key(next) && x.subteam === next.subteam && x.priority === next.priority && x.notes === next.notes);
  return twin ? addItems({ ...c, items: rest }, [next]) : { ...c, items: c.items.map((x) => (x === old ? next : x)) };
}
