import { dims, toNumber } from './model';

export type Spec = { kind: string } & Record<string, string | undefined>;

const SIZE = String.raw`(\d+-\d+\/\d+|\d+\/\d+|\d*\.\d+|\d+)\s*(mm|")?`;
const AWG = /\b((?:\d+-)?\d+)\s?(?:awg|gauge)\b/;
const PLASTIC = 'pla|petg?|abs|asa|tpu|pva|pa6|paht|ppa|pps|support';
const round = (n: number) => String(Math.round(n * 1000) / 1000);
const snap = (n: number) => round(Math.abs(n - Math.round(n * 32) / 32) < 0.002 ? Math.round(n * 32) / 32 : n);
const inches = (n: string, unit?: string) => round(toNumber(n) / (unit === 'mm' ? 25.4 : 1));
const pick = (s: string, re: RegExp) => s.match(re)?.slice(1).find(Boolean);
const flag = (re: RegExp) => (s: string) => (re.test(s) ? 'y' : 'n');
const first = (s: string, words: string[]) => words.find((w) => new RegExp(`\\b${w}`).test(s));

const clean = (s: string) =>
  s
    .toLowerCase()
    .replace(/[®™]/g, '')
    .replace(/[½¼¾⅜⅝⅛]/g, (c) => ` ${{ '½': '1/2', '¼': '1/4', '¾': '3/4', '⅜': '3/8', '⅝': '5/8', '⅛': '1/8' }[c]}`)
    .replace(/[”″]|''/g, '"')
    .replace(/\((\d*\.?\d+mm)\)(?= [oi]d\b)/g, '$1')
    .replace(/aluminium/g, 'aluminum')
    .replace(/transparent/g, 'clear')
    .replace(/smoked/g, 'gray')
    .replace(/\(\d*\.\d+\)/g, ' ')
    .replace(/\bhalf[- ]inch\b/g, '1/2"')
    .replace(/\b(375|500) hex\b/g, '.$1" hex')
    .replace(/(\d*\.?\d+)\s*-?\s*'?(?:ft\.?|feet|foot)(?![a-z])/g, (_, n) => `${round(n * 12)}"`)
    .replace(/(\d)\s*-?\s*(?:inch(?:es)?|in\.?)(?![a-z])/g, '$1"')
    .replace(/(\d+\/\d+)" nut strip/g, '$1 x $1 nut strip')
    .replace(/^1\/2" hex to 15t splinexs/, '15t splinexs to 1/2" hex')
    .replace(/\s+/g, ' ');

function bore(s: string) {
  const hex = s.match(new RegExp(`${SIZE}\\s*(?:rounded |thunder\\s?|steel )?hex`));
  if (hex) return `hex${inches(hex[1]!, hex[2])}`;
  if (/(?:thunder|ultra)\s?hex/.test(s)) return 'hex0.5';
  if (/spline\s?xs|kraken (?:spline|bore)|8\s?mm spline|15t spline|spline pinion/.test(s)) return 'splinexs';
  if (/spline\s?xl/.test(s)) return 'splinexl';
  if (/\bhxl\b/.test(s)) return 'hxl';
  if (/falcon/.test(s)) return 'falcon';
  if (/max\s?spline/.test(s)) return 'maxspline';
  if (/\bnub\b/.test(s)) return 'nub';
  const motor = s.match(/\b(?:rs)?(550(?:\/775)?|775) (?:motor|bore)/);
  if (motor) return `rs${motor[1]}`;
  const keyed = s.match(/(\d+)\s?mm key/);
  if (keyed) return `key${keyed[1]}`;
  const plain = s.match(new RegExp(`${SIZE}\\s*(?:round|id\\b|(?:bearing )?bore)`));
  return plain ? `round${inches(plain[1]!, plain[2])}` : /motionx/.test(s) ? 'hex0.5' : /bearing (?:\/ hub )?bore/.test(s) ? 'bearing' : undefined;
}

const BEARINGS: Record<string, [number, number, number]> = {
  r4: [0.25, 0.625, 0.196], r6: [0.375, 0.875, 0.28125], r8: [0.5, 1.125, 0.3125], r10: [0.625, 1.375, 0.34375], r188: [0.25, 0.5, 0.1875],
  '608': [8 / 25.4, 22 / 25.4, 7 / 25.4], '688': [8 / 25.4, 16 / 25.4, 5 / 25.4], '6804': [20 / 25.4, 32 / 25.4, 7 / 25.4], '6805': [25 / 25.4, 37 / 25.4, 7 / 25.4], '6806': [30 / 25.4, 42 / 25.4, 7 / 25.4],
  r3: [0.1875, 0.5, 0.196], r4a: [0.25, 0.75, 0.28125], '1614': [0.375, 1.125, 0.375], '689': [9 / 25.4, 17 / 25.4, 5 / 25.4], '6703': [17 / 25.4, 23 / 25.4, 4 / 25.4],
  '6800': [10 / 25.4, 19 / 25.4, 5 / 25.4], '6801': [12 / 25.4, 21 / 25.4, 5 / 25.4], '6802': [15 / 25.4, 24 / 25.4, 5 / 25.4], '6803': [17 / 25.4, 26 / 25.4, 5 / 25.4], '6807': [35 / 25.4, 47 / 25.4, 7 / 25.4],
  r6zzl: [0.375, 1.125, 0.3125], '1/2" hex ball': [0.5, 1.125, 0.3125], '10.25mm round': [0.375, 0.875, 0.28125], '13.75mm round': [0.5, 1.125, 0.3125],
};
const code = (s: string) => BEARINGS[Object.keys(BEARINGS).find((k) => new RegExp(`\\bf?${k}(?:zz|-?2rs|rs|ee)*\\b`).test(s)) ?? ''];

function ring(s: string) {
  const d = dims(s.replace(/(\d) (?=\d\/\d)/g, '$1-').replace(/(?<=") round\b/g, ' id'));
  const od = d.find((x) => x.label === 'OD')?.value;
  const id = d.find((x) => x.label === 'ID')?.value ?? (od && d.find((x) => x.label === 'HEX')?.value);
  if (id && od) return [id, od];
  const known = code(s);
  if (known) return known;
  const bare = d.filter((x) => !x.label).map((x) => x.value);
  const loose = s.match(/(\d*\.\d+) x (\d*\.\d+) x \d*\.\d+/);
  const pair = bare.length > 1 ? bare : loose ? [Number(loose[1]), Number(loose[2])] : [];
  return pair.length > 1 ? [Math.min(pair[0]!, pair[1]!), Math.max(pair[0]!, pair[1]!)] : [];
}

const labelled = (label: string) => (s: string) => {
  const v = dims(s).find((x) => x.label === label)?.value;
  return v == null ? undefined : round(v);
};
const bare = (s: string) => dims(s).filter((x) => !x.label).map((x) => x.value);
const side = (s: string, n: number) => s.split(/\bto\b/)[n] ?? '';
const halves = (s: string, variant: string) => (variant.includes(' / ') ? variant.split(' / ').slice(0, 2).reverse() : s.split(' x '));
const key = (s: string) => s.match(new RegExp(`${SIZE}(?: x ${SIZE} x ${SIZE})? (?:machine )?key`)) ?? [];
const FITTING: [string, RegExp][] = [['hex plug', /hex (?:head )?plug/], ['socket plug', /socket plug/], ['plug', /plug/], ['banjo', /banjo/], ['ball valve', /ball valve/], ['hand valve', /hand valve/], ['manifold', /3 output/], ['nipple', /nipple|\bmale connector|reducing/], ['cross', /cross|[“"]x"/], ['y', /\by\b/], ['tee', /\b(?:tee|t)\b/], ['elbow', /elbow|90 deg/], ['straight', /straight|in-line/]];

const ATTR: Record<string, (s: string, variant: string, vendor?: string) => string | undefined> = {
  teeth(s, variant) {
    const code = s.match(/\b(\d+)-(\d)m-\d+\b/);
    if (code) return String(Number(code[1]) / Number(code[2]));
    return pick(s, /\b(?!15t spline)(\d+)\s?-?(?:t|tooth|teeth)\b/) ?? pick(variant, /(?:^|\/ )(\d+)(?= [\/-] |$)/);
  },
  cd: (s, variant) => pick(s, /\b(\d+)t (?:center distance|cd|c-c)\b/) ?? [ATTR.teeth!(s, variant)].find((t) => Number(t) >= 12),
  dp: (s) => pick(s, /\b(\d+)\s?dp\b/) ?? pick(s, /\b(\d*\.\d+) module\b/)?.replace(/^/, 'm'),
  chain: (s) => pick(s, /#\s?(25|35)h?\b|\b(25|35)h? (?:series|chain)/),
  heavy: flag(/\b(?:25|35)h\b/),
  link: (s) => pick(s, /\b(1\.5|master|connecting|half) link/)?.replace('connecting', 'master'),
  profile(s, variant) {
    const code = s.match(/\b\d+-(\d)m-\d+\b/);
    if (code) return `htd${code[1]}`;
    const type = pick(variant, /\b(htd|gt2|gt3|rt25)\b/) ?? pick(s, /\b(htd|gt2|gt3|rt25)\b/) ?? (/synchronous/.test(s) ? 'htd' : undefined);
    return type === 'rt25' ? type : type && `${type}${pick(s, /\b(?:htd|gt2|gt3) (\d)\s?mm(?! key)|\b(\d)\s?mm pitch/) ?? (type === 'htd' ? 5 : '')}`;
  },
  mmw: (s) => pick(s, /\b\d+-\dm-(\d+)\b|\b(\d+(?:\.\d+)?)\s?mm (?:wide|width|timing|belt)|[x\/] (\d+(?:\.\d+)?)\s?mm(?= \/| for|$)/)?.replace(/^9\.5$/, '9').replace(/^18\.5$/, '15'),
  sided: flag(/double sided/),
  coated: flag(/coated/),
  bore,
  hubbore: (s) => (/\bplate\b/.test(s) ? undefined : bore(s)),
  from: (s) => bore(side(s, 0))?.replace('key', 'mm') ?? pick(side(s, 0), /(\d+)\s?mm\s*$/)?.replace(/^/, 'mm') ?? (/falcon/.test(s) ? 'falcon' : side(s, 0).trim() || undefined),
  to: (s) => bore(side(s, 1)),
  id: labelled('ID'),
  od: (s, _variant, vendor) => labelled('OD')(s) ?? (/^acetal shaft spacers 3\/8" hex/.test(s) ? '0.625' : vendor === 'rev' && /^#10 spacers/.test(s) ? '0.375' : undefined),
  wide: (s) => labelled('W')(s) ?? pick(s, /(\d*\.?\d+)" \d+ lbs\b/)?.replace(/.+/, (n) => round(+n)),
  rw(s) {
    const t = s.match(new RegExp(`x ${SIZE}(?: [io]d)? x ${SIZE}`));
    const w = dims(s).find((x) => x.label === 'W')?.value ?? (t ? +inches(t[3]!, t[4] ?? t[2]) : /^sds .*x-contact/.test(s) ? 0.25 : (code(s) ?? Object.values(BEARINGS).find(([i, o]) => round(i) === ATTR.rid!(s, '') && round(o) === ATTR.rod!(s, '')))?.[2]);
    return w == null ? undefined : snap(w);
  },
  len: (s) => labelled('L')(s) ?? dims(s).filter((x) => !x.label || (x.label === 'HEX' && x.value > 1.5)).map((x) => round(x.value)).at(-1) ?? ATTR.reel!(s, ''),
  rid: (s) => ring(s).map(round)[0],
  rod: (s) => ring(s).map(round)[1],
  dia: (s) => labelled('OD')(s) ?? bare(s.replace(/(\d) (?=\d\/\d)/g, '$1-')).map(round)[0],
  size(s) {
    const t = s.replace(/(\d) (?=\d\/\d)/g, '$1-');
    const m = t.match(new RegExp(`${SIZE}\\s?x\\s?${SIZE.slice(0, -1)}`)) ?? t.match(new RegExp(`${SIZE}\\s?x\\s?${SIZE}`));
    return m ? [inches(m[1]!, m[2] ?? m[4]), inches(m[3]!, m[4])].sort((a, b) => +b - +a).join('x') : undefined;
  },
  area: (s) => ATTR.size!(s, '')?.split('x').map((n) => 2 * Math.round(+n / 2)).join('x'),
  cut: (s) => bare(s).filter((n) => n > 6).map(round).at(-1),
  wall: (s) => dims(s).filter((x) => x.label === 'WALL' || (!x.label && x.value < 0.2)).map((x) => snap(x.value))[0],
  sleeve: flag(/sleeve(?!s)/),
  thick: (s, variant) => labelled('W')(s) ?? bare(s).filter((n) => n < 1).map(round)[0] ?? pick(variant, /^(\d*\.\d+) \//)?.replace(/.+/, (n) => round(+n)),
  hex: (s) => [bore(s)?.match(/^hex(.+)/)?.[1], labelled('OD')(s)].find((h) => Number(h) < 1.5) ?? (/rounded hex/.test(s) ? '0.5' : undefined),
  duro: (s) => pick(s, /\b(\d\d)a\b/) ?? ({ soft: '30', medium: '45', hard: '60' } as Record<string, string>)[pick(s, /\b(soft|medium|hard)\b/) ?? ''],
  awg: (s) => pick(s, /\b(\d+)\s?(?:awg|gauge|ga)\b/),
  amps: (s, variant) => pick(s, /\b(\d+(?:\.\d)?)\s?(?:a|amps?)\b/) ?? pick(variant, /^(\d+(?:\.\d)?)$/),
  trip: (s, variant) =>
    first(s, ['atm', 'mini', 'ato', 'atc', 'vb3', 'mx5', 'at2'])?.replace('mini', 'atm').replace('atc', 'ato') ??
    (/pdp|power distribution/.test(s) ? (Number(ATTR.amps!(s, variant)) >= 40 ? 'mx5' : 'vb3') : undefined),
  volts: (s) => pick(s, /\b(\d+)\s?v\b/),
  thread: (s) => pick(s.replace(/(\d)"-(?=\d)/g, '$1-'), /(?:^|[\s#(])(0-80|2-28|2-56|3-48|4-24|4-40|6-8|6-18|6-32|8-8|8-15|8-16|8-32|9-11|10-12|10-24|10-32|1\/4-10|1\/4-20|1\/4-28|5\/16-18|5\/16-24|3\/8-16|m\d+(?:\.\d+)?)(?=[\s\-),]|$)/),
  screw: (s) => { const m = s.match(new RegExp(` x\\s*${SIZE}`)) ?? s.match(new RegExp(`#\\d+-\\d+ ${SIZE}(?<=["m])`)); return m ? inches(m[1]!, m[2]) : undefined; },
  head: (s) => first(s.replace(/-head/g, ' head'), ['shcs', 'socket head', 'bhcs', 'button head', 'phcs', 'pan head', 'fhcs', 'flat head', 'hex head', 'hex cap', 'elevator', 'shoulder', 'thumb', 'eye'])?.replace('socket head', 'shcs').replace('button head', 'bhcs').replace('flat head', 'fhcs').replace('hex cap', 'hex head'),
  forming: flag(/thread forming/),
  low: flag(/low profile/),
  patch: flag(/patch|nylon/),
  nut: (s) => [/nyloc|lock/.test(s) && 'lock', /jam|thin|low profile/.test(s) && 'thin', /wing/.test(s) && 'wing', /flange/.test(s) && 'flange'].filter(Boolean).join('+') || 'hex',
  color: (s) => [...new Set(s.match(/\b(?:black|red|white|blue|green|yellow|orange|clear|gray|grey|purple|gold)/g)?.map((c) => c.replace('grey', 'gray')))].sort().join('+') || undefined,
  material: (s) => first(s.replace(/\bal\d{4}\b/, 'aluminum').replace(/\bss\d{3}\b/, 'stainless'), ['carbon fiber', 'stainless', 'steel', 'aluminum', 'brass', 'bronze', 'polycarb', 'silicon', 'surgical', 'latex', 'urethane', 'hdpe', 'srpp', 'abs', 'delrin', 'nylon', 'plastic'])?.replace(/^polycarb$/, 'polycarbonate').replace(/^silicon$/, 'silicone'),
  flanged: flag(/flange|\bfr?\d|\b1508\b/),
  double: flag(/double(?! hub)/),
  pocketed: flag(/pocket|\/ yes \/|motionx/),
  cbore: flag(/counterbore/),
  groove: flag(/groove/),
  rounded: (s, _, vendor) => (vendor === 'ttb' || /rounded|thunder/.test(s) ? 'y' : 'n'),
  turned: flag(/" round\b/),
  oversized: flag(/oversized/),
  lite: (s) => first(s, ['lite', 'churro', 'ultra']) ?? 'n',
  shape: (s) => (/rounded|thunder|10\.25mm/.test(s) ? 'rounded' : /hex/.test(s) ? 'hex' : 'round'),
  bearing: (s) => first(s, ['x-contact', 'thrust', 'needle', 'one-way', 'linear']) ?? 'radial',
  style: (s) => first(s, ['mini turnbuckle', 'turnbuckle', 'spartan', 'inline', 'master', 'half', 'plate', 'double hub', 'symmetrical', 'hub', 'star', 'straight', 'grip', 'stealth', 'solid'])?.replace('symmetrical', 'double hub'),
  pattern: (s) => pick(s, /\b(1)" (?:pattern|sides only)|\b(2) faces|(perforated)/) ?? (/pattern|punched|pre-drilled|grid|all sides|4 faces/.test(s) ? 'grid' : 'n'),
  wire: (s) => first(s, ['can', 'pwm', 'silicon', 'thin', 'flex', 'twisted', 'pvc']),
  bonded: flag(/bonded|zip|parallel/),
  signal: flag(/pwm/),
  part: (s) => first(s.replace('with contacts', ''), ['contact', 'housing']) ?? 'connector',
  series: (s) => pick(s, /\bsb\s?(50|120)\b/),
  hand: (s) => first(s, ['left', 'right']),
  make: (s, _variant, vendor) => first(s, ['iwiss']) ?? (/^wcp /.test(s) ? 'wcp' : vendor),
  by: (s, variant, vendor) => (ATTR.od!(s, variant, vendor) && ATTR.material!(s, variant) ? undefined : ATTR.make!(s, variant, vendor)),
  edge: (s) => first(s, ['chamfer', 'sharp', '90 degree'])?.replace('90 degree', 'sharp'),
  gauge: (s, variant) => pick(variant, AWG) ?? pick(s, AWG) ?? ({ '221-2401': '12', '221-2411': '10' } as Record<string, string>)[pick(s, /\b(221-\d+)\b/) ?? ''],
  ways: (s) => pick(s, /\b(\d to \d|\d+)[- ](?:slot|pole)/) ?? (/inline/.test(s) ? '1' : undefined),
  inline: flag(/inline/),
  brand: (s) => first(s, ['wago', 'weidmuller', 'noco', 'andymark', 'thrifty', 'arducam']),
  insulated: (s) => (/non-?insulated|uninsulated/.test(s) ? 'n' : 'y'),
  stud: (s) => pick(s, /#(\d+) stud|(\d\/\d) stud/),
  banks: (s) => pick(s, /\b(\d) bank\b|\bgen5x(\d)\b/),
  plugs: (s) => [...new Set(s.match(/xt\d0|\bsb\s?\d+|jst[- ]vh|tamiya|alligator|anderson|power\s?pole|\bpp\d\d/g)?.map((w) => w.replace(/anderson|power\s?pole|pp\d\d/, 'powerpole').replace(/[- ]/g, '')))].sort().join('+') || undefined,
  lead: flag(/cable/),
  run(s) {
    const m = s.match(/(\d+\/\d+|\d*\.?\d+)\s?(cm|m|meters?)\b/);
    return m ? round(toNumber(m[1]!) / (m[2] === 'cm' ? 2.54 : 0.0254)) : bare(s).map(round)[0];
  },
  height: (s) => labelled('L')(s) ?? labelled('W')(s),
  core: (s) => labelled('ID')(s) ?? 'solid',
  mag: (s) => first(s, ['diametric']),
  slim: flag(/slim/),
  addressable: flag(/addressable/),
  cob: (s) => first(s, ['cob']),
  jacket: (s) => (/jacketed/.test(s) ? 'y' : /jacket/.test(s) ? undefined : 'n'),
  sheath: (s) => pick(s, /(\w+) jacketed/),
  hue: (s) => pick(s, /(\w+(?: \w+)?) & green/) ?? 'yellow',
  jst: (s) => pick(s, /\bjst[- ](ph|vh|xh|pa|sh|gh|zh)\b/),
  pins: (s) => pick(s, /\b(\d+)[- ]?p(?:in)?\b/),
  ext: flag(/extension/),
  mating: (s) => pick(s, /\b((?:fe)?male(?: to (?:fe)?male)?)\b/),
  awgs(s) {
    const m = s.match(/\b(\d+)-(\d+)\s?awg/);
    return m ? [Number(m[1]), Number(m[2])].sort((a, b) => a - b).join('-') : undefined;
  },
  wired: (s, variant) => ((v) => (/molex/.test(v) ? 'molex' : /\bwired|assembled/.test(v) ? 'y' : 'n'))(variant || s),
  through: flag(/through\s?bore/),
  pwm: flag(/absolute magnetic encoder|quadrature/),
  tof: (s) => first(s, ['canrange', 'lasercan', 'lidar']),
  can: flag(/can|pigeon/),
  gen: (s) => pick(s, /\bv(\d)\b|\bpigeon (\d)/),
  battery: (s) => first(s, ['es17-12', 'sla1116']),
  cable: (s, variant) => pick(s, /(\d+)" battery cable/) ?? pick(variant, /^(\d+)"$/),
  ports: (s) => s.match(/\b(micro|mini|[abc])(?:-type)?(?: male| locking)? to (?:usb[ -]?|type |male |female )*(micro|mini|[abc])\b/)?.slice(1).sort().join('-'),
  lock: flag(/locking/),
  bend: (s) => first(s, ['horizontal', 'vertical']),
  usb: (s) => pick(s, /\b([23]\.[01])\b/),
  split: flag(/\by[- ]cable/),
  shank: (s) => { const m = s.match(new RegExp(`${SIZE}\\s*(?:diameter|(?:blind )?rivet)`)); return m ? inches(m[1]!, m[2]) : undefined; },
  grip: (s) => { const m = s.match(/(\d*\.\d+)"? ?(?:-|to) ?(\d*\.?\d+)"? (?:grip|thick)/); return m ? `${(+m[1]!).toFixed(2)}-${(+m[2]!).toFixed(2)}` : undefined; },
  strong: flag(/high strength/),
  bulb: flag(/bulb/),
  lbs: (s) => pick(s, /\b(\d+(?:\.\d+)?)\s?lbs?\b/),
  travel: (s) => pick(s, /(\d+)" (?:extension|travel)/),
  fiber: (s) => first(s, ['uhmwpe', 'dyneema', 'polyester'])?.replace('dyneema', 'uhmwpe'),
  roll: (s) => dims(s).map((x) => x.value).filter((n) => n >= 12).map(round).at(-1),
  tape: (s) => first(s, ['gaffers', 'vhb', 'ptfe', 'cat tongue', 'hook and loop']),
  width: (s) => labelled('W')(s) ?? bare(s).map(round)[0],
  pin: (s) => pick(s, /(dowel|quick release|spring|shear) pin/),
  pair: (s) => { const m = s.match(new RegExp(`${SIZE}(?: od)? x ${SIZE}`)); return m ? [inches(m[1]!, m[2] ?? m[4]), inches(m[3]!, m[4] ?? m[2])].sort((a, b) => +a - +b).join('x') : undefined; },
  insert: (s) => pick(s, /(heat ?set|front side|back side|flanged|for wood)/)?.replace(' ', '').replace('flanged', 'backside'),
  combo: flag(/combo/),
  carrier: (s) => first(s, ['bi directional', 'semi-enclosed', 'hinged']),
  bay: (s) => pick(s, /(\d+mm x \d+mm)/) ?? labelled('ID')(s),
  beltthick: (s) => pick(s, /([\d.]+)" thick/)?.replace(/.+/, (n) => round(+n)),
  reel: (s) => pick(s, /(\d+)'(?!')/)?.replace(/.+/, (n) => String(+n * 12)) ?? pick(s, /(\d+ meter)/) ?? labelled('L')(s),
  cord: (s) => first(s, ['kevlar', 'steel']),
  hubfit: (s) => pick(s, /(splinexl id|[\d\/-]+" (?:hex )?od)/),
  xmodel: (s) => pick(s, /swerve ?(x\w*)/),
  cogs: (s) => s.match(/\d+t\b/g)?.join('/'),
  gearing: (s) => pick(s, /(?<!swerve )\b(x\d(?:\/x\d)?)\b/),
  flipped: flag(/flipped/),
  reduction: (s) => pick(s, /\b(\d+(?:\.\d+)?):1\b/),
  tube: (s) => [...new Set([...s.matchAll(new RegExp(`${SIZE}\\s*(?:hose|tub|press-in|3 output|fitting)`, 'g'))].map((m) => inches(m[1]!, m[2])))].join('x'),
  npt: (s) => [...s.matchAll(/(\d\/\d)"?(?:-| npt)/g)].map((m) => m[1]).join('x') || (/\bm5\b/.test(s) ? 'm5' : 'none'),
  form: (s) => FITTING.find(([, re]) => re.test(s))?.[0],
  gender: (s) => pick(s, /(\d f \d m)/)?.replace(/ /g, '') ?? (/female/.test(s) ? 'f' : /reducing/.test(s) ? undefined : 'm'),
  flow: flag(/flow/),
  dir: (_, variant) => pick(variant, /^(in|out) =/),
  acting: (s) => first(s, ['double acting', 'spring extend', 'spring return']),
  pancake: flag(/pancake/),
  maker: (s) => first(s, ['ckd', 'smc', 'mead', 'festo']),
  based: flag(/manifold|base mount/),
  tread: (s) => first(s, ['diamond', 'smoothgrip', 'centipede']),
  tool: (s, variant) => ATTR.hex!(s, variant) ?? ATTR.dia!(s, variant),
  paren: (s) => pick(s, /\((\d*\.?\d+\s?(?:mm|"))/),
  flutes: (s) => (/single flute/.test(s) ? '1' : pick(s, /\b(\d)[- ]flute/)),
  er: (s) => pick(s, /\ber\s?(\d+)\b/),
  plastic: (s) => pick(s, new RegExp(`\\b((?:${PLASTIC})\\b[^(]*?)\\s*(?:\\(|3d printer)`)),
  shade: (s) => pick(s.replace(/^bambu lab /, ''), new RegExp(`^(.+?) (?:bambu )?(?:${PLASTIC})\\b`))?.replace('grey', 'gray'),
  kg: (s) => pick(s, /(\d*\.?\d+)\s?kg\b/),
  mm: (s) => pick(s, /(\d+(?:\.\d+)?)\s?mm\b/),
  spool: (s) => first(s, ['spool', 'refill']),
  crimps: (s) => first(s, ['non-insulated', 'insulated', 'fer', 'powerpole']),
  auto: flag(/auto/),
  tip: (s, variant) => pick(variant || s, /\b(ip\d+|t\d+)\b/) ?? (/hex/.test(s) ? ATTR.tool!(s, variant) : undefined),
  ball: flag(/\bball\b/),
  nm: (s) => pick(s, /(\d*\.?\d+)\s?nm\b/),
  drill: (s, variant) => ({ 9: '0.196', 11: '0.191', 21: '0.159' } as Record<string, string>)[pick(s, /#(\d+)[^#]*drill bit/) ?? ''] ?? ATTR.dia!(s, variant),
  span: (s, variant) => [...new Set([...(variant || s).matchAll(new RegExp(SIZE, 'g'))].map((m) => inches(m[1]!, m[2])))].sort().join('+'),
  wrench: (s) => first(s, ['ratcheting', 'mini']) ?? 'plain',
  strength: (s) => first(s, ['low', 'medium', 'high']),
  stick: flag(/stick/),
  loop: flag(/closed-loop/),
  inner: (s, variant) => bore(halves(s, variant)[0]!),
  outer: (s, variant) => bore((halves(s, variant)[1] ?? '').replace('" od', '" round')),
  holes: (s) => first(s, ['tapped', 'clearance']),
  cc: (s) => pick(s, /([\d.\/-]+)" c-c/),
  offset: (s) => pick(s, /(\.\d+)" offset/) ?? (/centered/.test(s) ? '0' : undefined),
  cap: flag(/end ?cap/),
  plug: (s) => pick(s, /(1\/\d+)"? tube plug/) ?? 'none',
  plugmake: (s, _, vendor) => (ATTR.plug!(s, '') === 'none' ? undefined : vendor),
  hole(s, variant) {
    const mm = pick(s, /\bm(\d+)\b|\b(\d+)\s?mm shaft/);
    const b = pick(s, /(#\d+)\b(?!-)/) ?? bore(variant) ?? bore(s) ?? (mm ? `round${inches(mm, 'mm')}` : /^wcp .* od aluminum spacer/.test(s) ? '#10' : undefined);
    return /^round0\.19\d$/.test(b ?? '') ? '#10' : /hex bore/.test(s) ? b?.replace('round', 'hex') : b;
  },
  fits: (s, variant) => ATTR.hole!(s, variant) ?? bare(s).map((n) => `round${round(n)}`)[0],
  long: (s) => labelled('W')(s) ?? labelled('L')(s) ?? bare(s).map(round).at(-1),
  tall: (s, variant) => ATTR.long!(s, variant) ?? labelled('HEX')(s),
  across: (s, variant) => labelled('OD')(s) ?? (ATTR.long!(s, variant) && labelled('HEX')(s)),
  outline: (s) => first(s, ['hex', 'dia', 'round'])?.replace('dia', 'round'),
  male: flag(/\bmale/),
  snap: flag(/snap-on/),
  pieces: (s) => pick(s, /\b([12])[- ](?:piece|part)\b/) ?? (/split/.test(s) ? '2' : '1'),
  tubeid: (s) => labelled('ID')(s) ?? ((od, wall) => od && wall && round(Math.round((+od - 2 * +wall) * 16) / 16))(labelled('OD')(s), labelled('W')(s)),
  collar: (s) => s.match(/\b(?:narrow|slim|thin|high strength|balanced|ultra light|locking|set screw)\b/g)?.join('+').replace(/slim|thin|ultra light/, 'narrow') ?? 'std',
  band: (_, variant) => pick(variant, /\((\d*\.\d+)"\)/),
  washer: (s) => first(s, ['fender', 'lock', 'star', 'shim']) ?? (Number(labelled('W')(s)) < 0.02 || Number(labelled('OD')(s)) <= 1.5 * Number(ATTR.fits!(s, '')?.replace(/^round/, '')) ? 'shim' : 'flat'),
  wod: (s, variant) => labelled('OD')(s) ?? ATTR.screw!(s, variant) ?? (/cadmium-plated flat washer/.test(s) ? '0.375' : undefined),
  clip: (s) => first(s, ['e-clip', 'push on', 'press on', 'crescent', 'internal', 'bowed'])?.replace('press', 'push') ?? 'external',
  keyw: (s) => key(s)[1] && inches(key(s)[1]!, key(s)[2] ?? key(s)[6]),
  keyl: (s) => key(s)[5] && inches(key(s)[5]!, key(s)[6]),
  line: (s) => first(s, ['maxtube', 'swyft', 'thrifty', 'pre-drilled', 'ion', 'duo']),
  alloy: (s) => pick(s, /\b(?:al)?(6061|5052|7075)\b/),
  spokes: (s) => pick(s, /\b(\d+) spoke/),
  reach: (s, variant, vendor) => labelled('W')(s) ?? labelled('L')(s) ?? bare(variant).map(round)[0] ?? (vendor === 'ttb' ? '1' : undefined),
  sex: (s) => first(s, ['female', 'male']),
  punch: (s) => pick(s, /(\.\d+)" hole/),
  stages: (s) => pick(s, /\b(\d)[- ]stage/),
  stage: (s) => first(s, ['first stage', 'extra stage']),
  gusset: (s) => s.match(/\d+(?= degree)|3-4-5|internal|external|shallow|steep|sharp|elevator|straight|plus|joiner|square|2" t|\bt\b|(?:bearing|universal motor) plate/g)?.join(' '),
  ends: (s) => [...(s.match(/(?:hxl|spline\s?xl) [oi]d/g) ?? []), ...dims(s).filter((d) => !/W|L/.test(d.label)).map((d) => (d.label || 'OD') + d.value)].join(' ') || undefined,
  spot: (s) => first(s, ['center', 'end']),
  top: (s) => first(s, ['wedgetop', 'grippy', 'nitrile', 'roughtop', 'neoprene'])?.replace('neoprene', 'roughtop'),
  ply: (s) => pick(s, /\b(\d) ply\b/),
  build: (s) => first(s, ['molded', 'punched', 'colson', 'aluminum']),
  grade: (s) => pick(s, /\b(bb|hd)\b/),
  drive: (s) => pick(s, /\b(ip\d+|heavy duty)\b/),
  bundle: flag(/bundle/),
  license: (s) => first(s, ['canivore', 'season pass', 'single device']),
  year: (s) => pick(s, /\b(20\d\d) \//),
  smc: (s) => pick(s, /^smc (\S+)/),
  count: (s) => pick(s, /\b(\d+) (?:pos|holes|pieces)\b/),
  brg: flag(/bearing/),
  legacy: flag(/#35 steel\b/),
  units: (s) => pick(s, /\b(small imperial|imperial metric|metric|imperial)\b/),
  wider: flag(/\bwide\b/),
  fog: flag(/anti-?fog/),
};

const KINDS: [kind: string, on: RegExp, off: RegExp, hard: string, soft?: string][] = [
  ['swerve ratio set', /ratio set/, /bundle/, 'xmodel gearing | bore flipped'],
  ['planetaryx gear set', /planetaryx gear set/, /$^/, 'reduction |'],
  ['stub roller pulley', /pulley.*stub|stub.*pulley/, /bundle/, 'teeth hubfit | profile'],
  ['gear rack', /gear rack/, /$^/, 'dp | len', 'material'],
  ['energy chain', /energy chain/, /bracket/, 'carrier bay |'],
  ['chain breaker pins', /chain breaker.*pin set/, /$^/, 'chain |'],
  ['chain breaker', /chain (?:break|tool)/, /\bpin\b|bolt|bundle/, 'chain | combo heavy', 'make'],
  ['flat belting', /flat belt|belting/, /pulley|tread|track/, 'wide beltthick | material', 'reel'],
  ['open belt', /open (?:ended|loop)|kevlar (?:backed|cord)/, /bundle/, 'profile mmw | cord', 'reel'],
  ['usb cable', /\busb\b/, /female|adapter|\bhub\b/, 'ports | run lock bend usb'],
  ['pwm cable', /pwm.*cable/, /molex|jst|adapter|\bhub\b|clip|\bkit\b|spark/, 'len | split'],
  ['pwm cable clip', /pwm cable clip/, /$^/, '|', 'make'],
  ['poe injector', /poe injector/, /$^/, '|', 'make'],
  ['ftc power switch', /ftc power switch|^switch cable and bracket/, /$^/, '|', 'make'],
  ['poe wall adapter', /poe wall adapter/, /$^/, '|'],
  ['radio heatsink', /radio heatsink/, /$^/, '|'],
  ['sla battery', /\b(?:es17-12|sla1116|en18-12)\b/, /$^/, '|', 'battery'],
  ['ftc battery', /flat pack battery|slim battery/, /accessor/, '|', 'make'],
  ['battery strap', /battery (?:mount )?strap\b/, /plate/, '|', 'make'],
  ['grounding strap', /grounding (?:strap|cable)/, /$^/, '|'],
  ['can terminator', /terminating resistor|120 ohm axial resistor/, /$^/, '|', 'make'],
  ['distance sensor', /\bcanrange\b|lasercan|distance sensor/, /cable/, '| can', 'tof wired'],
  ['color sensor', /color (?:and proximity )?sensor/, /$^/, '| can gen'],
  ['imu', /\bimu\b|navx|pigeon/, /gadgeteer/, '| can gen', 'brand'],
  ['hall sensor', /hall effect|magnetic (?:limit )?switch/, /$^/, '| can', 'make'],
  ['touch sensor', /touch sensor|button sensor/, /$^/, '|', 'make'],
  ['usb camera', /ov9281|swyft usb camera/, /$^/, '|', 'brand'],
  ['throughbore wire bundle', /through\s?bore.*wire bundle/, /$^/, '|'],
  ['chain tensioner', /tensioner|turnbuckle/, /belt/, 'chain | heavy style'],
  ['sprocket', /sprocket/, /bundle|\bkit\b|gearbox|adapter|(?:metal|plastic) #25 sprocket/, 'chain teeth | hubbore double style legacy', 'material make bore'],
  ['chain link', /(?:master|half|1\.5|connecting) link/, /$^/, 'chain link | heavy'],
  ['chain', /chain/, /link|attachment|tool|break|energy|guard|\bkit\b|tube|bundle|\bpin\b|gearbox|wheel|block|lube/, 'chain | heavy', 'len'],
  ['belt', /belt/, /pulley|polybelt|flat belt|belting|bundle|tensioner|tread|\bkit\b|clamp|welder/, 'teeth profile | mmw sided coated'],
  ['pulley', /pulley/, /block|slice|holder|cascade|bundle|\bkit\b|\bset\b|hub(?! bore)|roller|extension/, 'teeth bore | profile mmw', 'material make'],
  ['sds bevel gear', /^gear, bevel|\bsds .*bevel gear/, /\bmk\d/, 'teeth |'],
  ['bevel gear', /bevel/, /shaft|swerve|\bkit\b|\bset\b|\bmk\d/, 'teeth dp | bore reduction', 'material'],
  ['gear', /gear|\d+ tooth \d+ dp .*(?:bore|hardware kit)/, /gearbox|rack|bevel|idler|stock|(?<!hardware )\bkit\b|ratio|\bset\b|double|\bswerve|shirt|sport|planetary|motor(?!\)| gear)|vortex shaft|grease|cover|worm|shifter|cluster|bundle|\bdog\b/, 'teeth dp bore | cd', 'material pocketed wide cbore'],
  ['pulley bearing', /pulley bearings?\b/, /$^/, '| rid rod'],
  ['bearing', /bearing/, /block|\bkit\b|hub|gear|adapter|bundle|tube|mount|bracket|plate|\bhat|puller|housing|wheel|pulley|assembly|press|tool|insert|carriage|shaft|spacer|bushing/, 'rid rod | flanged shape bearing', 'rw'],
  ['bushing', /bushing/, /drill|\bkit\b/, 'rid rod | flanged height', 'material'],
  ['nut strip', /nut ?strip/, /cnc/, '| thread len size count'],
  ['tube plug', /tube (?:plug|end ?cap)/, /block|robits|maxtube endcap(?!.*wall)/, 'size | wall thread sleeve', 'material cap line make'],
  ['rod end', /rod end/, /bracket/, 'thread sex | hand material id'],
  ['gusset', /wcp aluminum gussets|\(#10, 0\.\d+" thick\)/, /$^/, 'gusset |'],
  ['angle bracket', /mounting bracket.*\.5" spacing|^1 hole x 1 hole bracket/, /$^/, '| punch', 'make'],
  ['greyt telescope', /greyt .*telescope/, /gearbox|#|mixed/, 'stages wall |'],
  ['greyt elevator', /kit: greyt elevator|greyt cascade elevator/, /$^/, 'stage |'],
  ['print insert', /to 3d print|3d print.*insert|insert.*3d print/, /$^/, 'bore |', 'make'],
  ['shaft adapter', /adapter/, /cable|board|npt|powerpole|wall|poe|motor adapter|driver|xt30|\bsb\d|usb|gusset|encoder|bearing|wheel|omni/, 'to | from reach', 'rounded material'],
  ['hex shaft', /hex .*?(?:shaft|stock)\b|hex lite|churro|axles .*hex/, /adapter|collar|coupl|bundle|bearing|washer|spacer|hub|\bkit\b|encoder|stub|roller|polybelt|gusset|standoff|cluster|gearbox|toughbox|output|tube|hex id|servo| d to /, 'hex | rounded len oversized lite groove id', 'material alloy turned color'],
  ['hex tube', /hex id .*tube|tube.*hex id|hex .*spacer stock/, /$^/, 'hex | od material len'],
  ['round tube', /tube|tubing/, /plug|\bnut\b|connect|bearing|mount|insert|roller(?! tubing|s)|\bkit\b(?! polycarbonate tube only)|bundle|bracket|clamp|cutter|fitting|collar|block|punched|pattern|shrink|spacer/, 'od id | material len', 'duro'],
  ['box tube', /tube stock|(?:punched|plain) .*?tub|box (?:tub|extrusion)|maxtube|swyft tube/, /round|bundle|plug|\bkit\b|tapped|hex id|endcap|support|max pattern|max and|bore/, 'size wall | pattern material cut', 'line brg'],
  ['sheet', /sheets?\b/, /bambu|bundle|gription|foam|effect|adhesive|tray|cutter/, 'thick material | area pattern', 'alloy color'],
  ['bumper foam', /bumper foam|foam bumper/, /undersized|short/, '| edge lbs size len'],
  ['star wheel', /star flex wheel|compliant stars?\b/, /bundle/, 'dia | wide bore duro', 'color'],
  ['flex wheel', /flex wheel|compliant wheel|\bgrip wheel|squish wheel|stealth (?:and sushi )?wheel|urethane wheel|ion traction wheel/, /hub|flywheel|\bkit\b|bundle|insert|adapter/, 'dia | bore wide duro', 'style spokes color line'],
  ['aluminum wheel', /aluminum wheel/, /hub|\bkit\b|swerve/, 'dia | wide bore'],
  ['colson wheel', /colson/, /hub|\bkit\b|swerve|module|\bmk\d/, 'dia | wide bore'],
  ['drive wheel', /\b(?:hi|smooth)grip wheels\b/, /$^/, 'dia duro |', 'tread'],
  ['maxswerve wheel', /maxswerve wheel|wheel for maxswerve/, /$^/, '|', 'material make'],
  ['omni wheel', /omni(?:-directional intake)? wheel/, /hub|adapter|roller|\bkit\b|\bweb\b|plate/, 'dia | bore duro'],
  ['mecanum wheel', /mecanum wheel/, /roller|axle|hub|plate|\bset\b|drive train/, 'dia | bore hand', 'grade'],
  ['vector wheel', /vector(?:ed)? intake wheel/, /roller/, 'dia hand | bore', 'color'],
  ['flywheel', /flywheel/, /\bkit\b|stealth|mass disc/, 'dia | material bore'],
  ['swerve x wheel', /swerve x\w* \(\d+" wheel/, /$^/, 'dia bore |'],
  ['swerve x tread', /swerve x\w* .*tread/, /bundle|hub/, 'xmodel build |'],
  ['swerve x wheel hub', /swerve x\w* .*wheel hub/, /bundle|tread/, 'xmodel build |'],
  ['swerve x gear', /swerve ?x\w* .*gear\b/, /shaft|\bkit\b/, 'xmodel cogs |', 'material'],
  ['swerve drivetrain', /swerve x2st? (?:–|drivetrain bundle)|^fim swerve .*bundle/, /$^/, 'xmodel gearing |', 'bundle'],
  ['mk4 tread', /tread.*\bmk4|tread for 4" swerve wheels/, /$^/, '| wide'],
  ['tread', /\btread\b/, /imperfect|wheels? (?!tread)/, 'wide top |', 'len ply'],
  ['stub roller hub', /stub(?:bed)? roller hub/, /pulley|bundle/, 'ends |'],
  ['roller sleeve', /roller sleeve/, /$^/, 'ends |', 'material'],
  ['roller hub', /roller hub/, /stub|insert|pulley|bundle/, 'ends | thread'],
  ['roller flange', /roller flange/, /$^/, 'dia id |'],
  ['roller plate', /roller (?:center|end) plate/, /$^/, 'bore spot |'],
  ['stub shaft', /stub shaft/, /wrench/, 'len od |'],
  ['can wire', /\bcan(?: bus)? (?:wire|cable spooled)/, /shrink|cancoder/, '| awg jacket hue', 'sheath'],
  ['wire', /\bwire\b/, /\bnut\b|bundle|stripper|cutter|ferrule|shrink|contact|connector|\blug|crimp|breakout|extender|\bcable\b|loom|sleeve|rope|kraken|red power wire/, 'awg | signal bonded color', 'wire len'],
  ['breaker', /breakers?\b/, /chain|tool|pin set|hardware|breakout|board/, 'amps | trip'],
  ['powerpole', /powerpole/, /adapter|board|crimp|tool|bundle|\bkit\b|distribution|block|mount|clip|cover|bhcs|\bcable\b|\bsb\s?\d|motor/, 'part | amps color'],
  ['battery connector', /\bsb\s?(?:50|120)\b/, /adapter|\bcable|charger|handle|cover|mount|flag/, 'series | part awg'],
  ['screw', /screw|\b[sbpf]hcs\b|\bbolt\b/, /\bkit\b|strip|plug|rivet|insert|standoff|tube|grip|\bnut\b|bolt circle|bolt pattern|set screw|t-slot/, 'thread screw | head forming low', 'material patch drive'],
  ['nut', /\bnuts?\b/, /strip|rivet|tube|screw|\bt(?:ee)?[- ]nut|insert|plug|switch|lever|clamp|\bkit\b|grasshopper|connect/, 'thread | nut'],
  ['air cylinder', /(?:air|pneumatic) cylinder/, /mount|block|magnet|bracket|\bkit\b/, 'id len | acting pancake'],
  ['air tubing', /pneumatic.*tubing/, /cutter|\bkit\b/, 'tube |'],
  ['tube fitting', /fitting|press-in|pneumatic plug/, /\bkit\b|bundle|gauge|regulator|reservoir|solenoid|manifold|\bnut\b|tubing|cutter|wheel/, 'tube | form npt gender flow dir'],
  ['pipe fitting', /\bnpt\b/, /\bkit\b|\bnut\b|valve|gauge|solenoid|sensor|switch/, 'form | npt gender', 'material'],
  ['solenoid valve', /solenoid.*valve/, /gasket|hardware|fitting|\bkit\b/, 'maker | double based volts'],
  ['smc part', /^smc /, /valve/, 'smc |'],
  ['pneumatic tire', /pneumatic wheel tire/, /$^/, 'dia | tread'],
  ['can connector', /^can connector\b/, /$^/, '|', 'make'],
  ['lever nut', /lever[- ]nuts?\b|inline splicing connector/, /$^/, 'ways | inline gauge', 'brand color'],
  ['ferrule', /ferrule/, /crimper|tool/, 'gauge | insulated', 'brand'],
  ['heat shrink', /heat ?shrink/, /\bkit\b|assort/, 'gauge | color'],
  ['ring terminal', /ring terminals?\b|terminal connectors|compression lug/, /\bto\b|crimp|tool/, 'gauge | stud'],
  ['fuse', /\bfuses?\b/, /board|bundle|\bkit\b/, 'amps | trip'],
  ['battery cable', /battery (?:power )?cables?\b|power cable, offset/, /hardware|\bkit\b/, 'gauge | series', 'wire cable'],
  ['battery charger', /battery charger/, /$^/, 'banks series |', 'brand'],
  ['power cable', /extension cables?|\bto\b.*(?:cable|adapter)/, /\bor\b/, 'plugs | run', 'lead'],
  ['magnet', /magnet\b/, /encoder|adapter|\bkit\b|switch|column|shaft/, 'od height | core mag'],
  ['ethernet cable', /ethernet cable/, /retract|panel|adapter/, 'run |', 'slim color'],
  ['jst cable', /jst.*cables?\b/, / to |adapter|tooth/, 'jst pins run | ext'],
  ['jst joiner', /jst.*(?:joiner|connection|connector) board/, /$^/, 'jst pins |', 'make'],
  ['jst connector', /jst connectors?\b/, /board|tool/, 'jst pins | mating'],
  ['molex sl cable', /molex sl.*cables?\b/, /jst|\bkit\b|canrange|ring|power/, 'pins run | mating'],
  ['ribbon cable', /ribbon cable/, /$^/, 'pins run |'],
  ['led strip', /\bled (?:reel|strip)\b/, /$^/, 'run | addressable volts cob'],
  ['zip tie', /zip\s?ties?\b|cable ties?\b/, /holder|gun|base|mount|bundle/, 'len | wide', 'color'],
  ['solder seal connector', /solder seal/, /$^/, 'awgs |'],
  ['butt connector', /butt connector/, /$^/, 'awgs |'],
  ['kraken wire bundle', /kraken wire bundle/, /$^/, '| len'],
  ['can power cable kit', /can bus power & cable kit|cancoder.*wires only/, /molex/, '|'],
  ['cancoder', /^(?:ctr )?cancoder\b|through\s?bore (?:can )?(?:encoder|powered)|hex bore encoder|absolute magnetic encoder/, /wires only|insert|shaft|bundle/, '|', 'wired through pwm brand gen'],
  ['phoenix pro license', /phoenix pro/, /$^/, 'license | year'],
  ['set screw', /set screw/, /$^/, 'thread screw | patch'],
  ['threaded rod', /threaded rod/, /$^/, 'thread len |'],
  ['rivet nut', /rivet nut/, /$^/, 'thread | material grip bulb'],
  ['tube nut', /tube connect(?:ing|or) nut/, /$^/, 'thread tubeid |', 'make'],
  ['threaded insert', /insert/, /tool/, 'thread insert |', 'material len make'],
  ['rivet', /rivet/, /\bnut|tool/, 'shank grip | material strong'],
  ['pin', /(?:dowel|quick release|spring|shear) pin/, /$^/, 'pin pair | material'],
  ['constant force spring', /constant force spring/, /\bkit\b/, '| lbs travel wide'],
  ['rope', /\brope\b|uhmwpe cord/, /$^/, 'dia | fiber', 'color roll'],
  ['round belt', /polycord|round belt/, /pulley/, 'dia |', 'color roll'],
  ['tape', /\btape\b|hook and loop/, /strap|measure/, 'tape width | color', 'roll'],
  ['brake pad', /friction brake pad/, /$^/, 'duro |'],
  ['roller insert', /roller hub hex insert|wcp roller insert/, /$^/, 'len |'],
  ['endmill', /end\s?mill/, /bundle|\bkit\b|\bset\b/, 'dia flutes | paren', 'coated'],
  ['collet', /collet/, /\bkit\b|\bset\b/, 'er dia |'],
  ['reamer', /reamer/, /\bkit\b|\bset\b/, 'dia |'],
  ['nut driver', /nut\s?driver/, /\bset\b/, 'tool | screw', 'make'],
  ['filament', /bambu.*1\.75\s?mm/, /bundle/, 'plastic shade | kg', 'spool'],
  ['crimper', /crimper|crimp(?:ing)? tool/, /$^/, 'crimps | awgs amps', 'make'],
  ['wire stripper', /wire stripper/, /$^/, '| auto awgs'],
  ['flush cutter', /flush cutters?\b/, /$^/, '| dia'],
  ['bit', /\bbits?\b/, /drill|countersink|holder|socket|drive\b|\bset\b|check|ratchet/, 'tip | mm ball'],
  ['torque wrench', /pre-set torque wrench/, /$^/, 'nm |', 'make'],
  ['ratchet plate', /^(?:wcp |1\/2" hex )?ratchet plate/, /$^/, 'bore |'],
  ['ratchet pawl', /^(?:wcp )?ratchet & pawl/, /$^/, 'bore |'],
  ['drill bushing', /drill bushing/, /$^/, 'drill |', 'make'],
  ['wrench', /wrench/, /torque|allen|\btap\b|stub|\bset\b|\bbits?\b/, 'span | wrench', 'make'],
  ['hex key', /hex keys?\b|l-keys?\b/, /\bset\b/, 'dia |', 'make'],
  ['hex key set', /allen wrench sets|l-key set/, /$^/, 'units | count', 'make'],
  ['red tacky grease', /red (?:n )?tacky/, /$^/, '|', 'make span'],
  ['safety glasses', /safety glasses/, /$^/, '| wider', 'make fog'],
  ['threadlocker', /threadlocker/, /$^/, 'strength | stick', 'make'],
  ['instant adhesive', /\binstant\b/, /$^/, '|', 'make'],
  ['omio x8 usb', /omio x8 cnc router \(usb\)|omio cnc \(x8-2200l-usb/, /collet/, '| volts loop'],
  ['motionx hub', /motionx hub/, /$^/, 'inner outer holes |'],
  ['bearing retention plate', /bearing retention plate/, /$^/, 'id cc |'],
  ['bearing block', /bearing blocks? .*(?:centered|offset)/, /$^/, 'dia bore offset |'],
  ['elevator bearing block', /billet elevator bearing block/, /$^/, 'plug |', 'stages plugmake'],
  ['spline shaft', /(?:spline\s?xs|15t spline).*(?:stock|shaft|extrusion)|axles .*spline\s?xs/, /collar|spacer|adapter|ftc/, 'len | material'],
  ['hex coupler', /hex (?:shaft )?coupl/, /$^/, 'hex |', 'make'],
  ['broach', /broach/, /$^/, 'bore |'],
  ['standoff', /standoff/, /\bkit\b|bundle|not tapped/, 'thread tall | across outline male material'],
  ['spacer', /spacer/, /\bkit\b|bundle|stock|motor spacer|pattern|shoulder|churro/, 'hole long | od material snap', 'by'],
  ['shaft collar', /collar/, /\bhub|\bkit\b|bundle/, 'hole | pieces collar od band', 'material make'],
  ['washer', /washer|\bshim\b/, /spacer|battery|\bkit\b/, 'fits | washer wod wide material'],
  ['retaining ring', /snap\s?ring|retaining rings?\b|e-clip|crescent ring/, /groove|shaft|plier/, 'dia | clip'],
  ['machine key', /machine key|^\d+\s?mm key\b/, /adapter|bore/, 'keyw | keyl'],
  ['cam follower', /cam follower/, /$^/, 'dia | thread'],
  ['sds center column', /magnet encoder.*column|column.*magnet encoder/, /$^/, 'dia |'],
];

const DEVICES: [string, RegExp][] = [
  ['limelight 4', /limelight 4\b/],
  ['limelight 3a', /limelight 3a\b/],
  ['limelight 3g', /limelight 3g\b/],
  ['limelight 3', /limelight 3\b/],
  ['kraken x60', /kraken x60\b.*(?:powered by|brushless)/],
  ['kraken x44', /kraken x44\b.*(?:powered by|brushless)/],
  ['falcon 500', /falcon 500 powered/],
  ['candle', /\bcandle\b/],
  ['candi', /\bcandi\b/],
  ['talon fxs', /talon\s?fxs/],
  ['minion', /^(?:ctr )?minion\b/],
  ['canivore', /^(?:ctr )?canivore\b/],
  ['srx mag encoder', /^(?:ctr )?srx mag encoder/],
  ['talon srx', /talon srx\b/],
  ['pdp 2', /\bpdp 2\b/],
  ['radio vh-109 v2', /(?:robot|frc) radio v2|vh-109.*v2/],
  ['radio vh-109 v1.5', /vh-109.*v1\.5(?! upgrade)/],
  ['systemcore', /\bsystemcore\b(?! development)/],
  ['banner q20nd', /\bq20nd\b/],
  ['battery beak', /battery beak(?! ftc)/],
  ['rev pdh', /power distribution hub(?! repair)/],
  ['rev mini power module', /\bmini power module/],
  ['rev radio power module', /radio power module/],
  ['rev servo power module', /servo power module/],
  ['ctre pdp', /power distribution panel(?! 2)/],
  ['thrifty powerhub', /thrifty powerhub/],
  ['ampd', /\bampd\b/],
  ['victor spx', /victor spx/],
  ['neo vortex', /neo vortex brushless/],
  ['neo 550', /neo 550 brushless motor(?!.*tooth)/],
  ['neo 2', /neo 2\.0 brushless/],
  ['neo v1.1', /neo brushless motor v1\.1/],
  ['spark max', /spark max\b.*motor controller/],
  ['spark flex', /spark flex motor controller/],
  ['spark lite', /spark lite motor controller/],
  ['sparkmini', /sparkmini\b.*motor controller/],
  ['pcm', /pneumatic control module/],
  ['pneumatic hub', /pneumatic hub(?! repair)/],
  ['vrm', /voltage regulator module/],
  ['rev analog pressure sensor', /analog pressure sensor/],
  ['viair 90c', /viair 90c\b/],
  ['nason pressure switch', /nason pressure switch/],
  ['wcp cam', /^wcp cam\b/],
  ['rev srs programmer', /srs programmer|rev programmable servo programmer/],
];
const EXTRA = /\bcables?\b|\bwires?\b|\bkit\b|cover|mount|\bcase\b|heatsink|adapter|breaker|hardware|sticker|bundle|spacer|housing|shaft|board|connector|upgrade kit|shirt|\bhat\b|beanie|band|bottle|(?<!no )pinion|pulley|\bgear|tool|wrench|breakout|cn version|\+|sprocket|insert|magnet|gadgeteer/;

const RULES = new Map<string, { hard: string[]; soft: string[]; need?: number }>([
  ['device', { hard: ['model'], soft: [] }],
  ['swerve module', { hard: ['model', 'mount', 'ratio', 'wheel', 'motor'], soft: ['option'] }],
  ['sds part', { hard: ['family', 'part', 'teeth', 'ratio', 'motor', 'thread', 'rev', 'adds', 'shaft'], soft: ['option', 'copy'] }],
  ...KINDS.map(([kind, , , hard, soft = '']) => [kind, { hard: hard.replace('|', '').split(' ').filter(Boolean), soft: soft.split(' ').filter(Boolean), need: hard.split(' ').indexOf('|') }] as const),
]);

const FACTS: [RegExp, string][] = [
  [/^10t spline xs pinion\b/, 'gear (20 dp, 12t cd)'],
  [/^robits 20 dp gears\b/, '(3/8" hex, nylon)'],
  [/^neo pinions 20dp neo pinion gear\b|^20dp gears - maxspline\b/, 'steel'],
  [/^neo pinions 20dp neo pinion gear .*- 1[01]t\b/, '12t cd'],
  [/^neo pinions 20dp neo pinion gear .*- 13t\b/, '14t cd'],
  [/^20 dp pinion gears kraken spline\b/, '(1/2" wide, steel)'],
  [/^wcp 20dp pocketed aluminum spur gears\b/, '1/2" hex bore'],
  [/^wcp 15t steel bevel\b/, '1/2" hex'],
  [/^swyft htd 5mm pulleys\b/, '/ 1/2" hex'],
  [/^gt2 3mm pitch belts\b/, '9mm wide'],
  [/^custom colored 35a durometer (?:compliant|stealth) wheels\b/, '(1/2" hex)'],
  [/^custom colored 35a durometer compliant stars\b/, '5" (1/2" hex)'],
  [/^[123]" solid urethane wheel\b/, '(1/2" hex)'],
  [/^4" solid urethane wheel\b/, '(1.5" wide)'],
  [/\b[34]" thrifty squish wheels\b/, '(1/2" hex, 1" wide)'],
  [/thread forming screw hex washer head\b/, 'steel'],
  [/bonded 22 awg flexible silicone jacketed wire/, 'pwm black red white'],
  [/^anderson powerpole to jst vh cable/, '12 cm'],
  [/^kraken wire bundle\s*$/, '18"'],
  [/^battery power cable custom length\b/, '6 gauge sb50'],
  [/^frc battery charger\b/, 'noco'],
  [/^0\.236" od x 0\.098" long cylinder magnet/, 'diametric'],
  [/^anderson powerpole crimper by iwiss\b/, '45 amp'],
  [/^ferrule crimper by iwiss\b/, '23-10 awg'],
  [/^srx gadgeteer data cable\s*$/, '10 pin ribbon cable 12"'],
  [/^grease\s*$/, 'red n tacky'],
  [/^black cattongue gription tape\b/, 'cat tongue 2" wide 120"'],
  [/^allen wrench sets imperial ball end xl colorguard\b/, '13 pieces'],
  [/^sds colson wheel\b/, '(mk4/4c/4i/4n)'],
  [/^sds gear ratio kits\b/, '(mk3/4/4i/4n)'],
  [/^sds wheel mount a\b/, '(mk1/2/3/4/4c/4i/4n)'],
  [/^sds wheel mount b\b/, '(mk4/4c/4i/4n)'],
  [/^sds mk4i \/ mk4n bottom plate\b/, '10-32'],
  [/^47" x 24" aluminum sheets\b/, '6061'],
  [/^24" x 47" orange peel black hdpe sheet\b/, '1/2"'],
  [/^maxtube - 1\/2x1\/2\b/, '1/16" wall'],
  [/^polycarbonate and silicone tubing kit polycarbonate tube only/, '1.25" od x 1.125" id 47"'],
  [/^constant force spring - 16\.5 lbs\b/, '1.25" wide'],
  [/^constant force spring - 6 lbs 39" travel\b/, '.75" wide'],
  [/^12v individually addressable leds\b/, 'led reel (5m)'],
  [/^5m \(196\.8"\) addressable led reel\b/, '5v'],
  [/^duo (?:grip|compliant) wheels\b.*\bmedium\b/, '40a'],
  [/^20dp gear - 15t spline\b/, '(1/2" wide, steel)'],
  [/^3\/8 x 3\/8 nut strips\b/, '#10-32'],
  [/^wcp nut strips\s*$/, '6" l x 0.5" x 0.5" (#10-32)'],
  [/black polyurethane flat belt/, '2" wide 0.0625" thick'],
  [/^robits hex shafts\b/, '3/8" hex shaft, steel'],
  [/^small aluminum 8mm clamping shaft collar\b/, '7mm hex'],
  [/^molded glass filled nylon clamping collars\b/, '1/2" hex'],
  [/^axle adapters 15t splinexs to 1\/2" hex \| pack\b/, '1" wd aluminum'],
  [/^axle adapters 15t splinexs to 1\/2" hex steel\b/, '15mm wd'],
  [/^sb120 to sb50 battery adapter cable\b/, '4" wire'],
  [/^tube connecting nut for\b/, '1/4-20'],
  [/^aluminum insert for 3d printed parts\b/, '1/2" hex'],
  [/^sds elevator kit no\b/, 'tube plugs billet elevator bearing block'],
  [/^fim swerve x2i (?:discounted )?bundle\b/, 'x3/x4'],
];

const cache = new Map<string, Spec | null>();

export function specOf(name: string, variant = '', vendor = ''): Spec | null {
  const id = `${vendor}|${name}|${variant}`;
  if (!cache.has(id)) cache.set(id, read(clean(name), clean(variant), vendor));
  return cache.get(id)!;
}

function read(name: string, variant: string, vendor: string): Spec | null {
  const s = FACTS.reduce((t, [re, fact]) => (re.test(t) ? `${t} ${fact}` : t), `${name} ${variant}`).replace(/\b\d+[- ]pack\b|\bqty \d+\b/g, ' ');
  const config = { ratio: pick(s, /\b(l\d\+?)(?![\w+])/), motor: (pick(s, /\b(kraken|15t 8mm|falcon)/) ?? pick(s, /\b(neo vortex|neo)\b/))?.replace('15t 8mm', 'kraken'), option: variant || undefined };
  const module = pick(s, /\b(mk\d[a-z]?) swerve modules?\b|^wcp swerve (x\w+) (?!.*plate)(?=.*(?:mount|-hand)).*module\b/);
  if (module) return { kind: 'swerve module', model: pick(variant, /^(x2\w*) \//) ?? module, mount: first(s, ['tube', 'corner', 'left', 'right']), wheel: first(s, ['colson', 'billet']), ...config };
  const device = !EXTRA.test(s) && DEVICES.find(([, re]) => re.test(s));
  if (device) return { kind: 'device', model: device[0] };
  for (const [kind, on, off] of KINDS) {
    if (!on.test(s) || off.test(s)) continue;
    const { hard, soft, need } = RULES.get(kind)!;
    const spec: Spec = { kind };
    for (const k of [...hard, ...soft]) spec[k] = ATTR[k]!(s, variant, vendor) || undefined;
    if (hard.slice(0, need).every((k) => spec[k])) return spec;
  }
  const family = [...s.replace(/^.*\bto (?=mk)/, '').matchAll(/\bmk(\d[a-z]?)((?:\/\d?[a-z]?)*)/g)].flatMap((m) => [m[1]!, ...m[2]!.split('/').filter(Boolean).map((x) => (/^\d/.test(x) ? x : m[1]![0] + x))]);
  const adds = /quick-change|bevel gear/.test(variant) ? 'qc' : /wheel kit|with hub/.test(variant) ? 'hub' : /^(?:no|wheel only|billet wheel)$/.test(variant) ? 'n' : undefined;
  if (!family.length || (!adds && / \+ |include/.test(variant)) || (vendor !== 'sds' && !/\bsds\b/.test(name))) return null;
  const part = name
    .replace(/\([^)]*\)|\bmk[\w/]+|\bsds\b|\bv\d\b|\bcompatible\b|(?<=pinion) gear|\bratio\b|(?<=gear)set\b|\bsingle wheel\b/g, ' ')
    .split(/[^a-z]+/)
    .filter((w) => (w.length > 1 || /^[ab]$/.test(w)) && !/^(od|in|for|and|the|wide)$/.test(w))
    .map((w) => w.replace(/s$/, ''))
    .sort()
    .join(' ');
  const option = adds ? undefined : variant.split(/[^a-z0-9.]+/).filter((w) => w && !/^(?:or|neo|vortex|kraken|x60|falcon|spline|key|magnet|hex|[lv]\d|[\d.].*)$/.test(w)).join(' ') || undefined;
  const shaft = /spacer & shaft/.test(name) ? (/\bhex\b/.test(s) ? 'hex' : 'magnet') : undefined;
  return part ? { kind: 'sds part', family: family.sort().join('/'), part, teeth: ATTR.teeth!(name, ''), thread: ATTR.thread!(s, variant), rev: pick(s, /\bv(\d)\b/), ...config, adds, shaft, copy: flag(/\bcompatible\b/)(name), option } : null;
}

const within = (a: string, b: string) => a.split('/').every((f) => b.split('/').includes(f));

export function alike(a: Spec, b: Spec): 'exact' | 'similar' | null {
  if (a.kind !== b.kind) return null;
  const { hard, soft } = RULES.get(a.kind)!;
  let exact = soft.every((k) => a[k] === b[k] || (k === 'gen' && !(a[k] && b[k])));
  for (const k of hard) {
    if (a[k] === b[k]) continue;
    if (a[k] == null || b[k] == null) exact = false;
    else if (k !== 'family' || !(within(a[k]!, b[k]!) || within(b[k]!, a[k]!))) return null;
  }
  return exact ? 'exact' : 'similar';
}

export const nameKey = (s: string) => clean(s).replace(/&/g, 'and').replace(/^(?:wcp|ctr) |[^a-z0-9]/g, '');
