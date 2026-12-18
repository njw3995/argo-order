import { expect, test } from 'vitest';
import { addItems, dims, dropCart, group, link, moneyEach, parsePrice, stockText, subteamFor, newCart, substitute, table, tidy, toItem, total, unit, unlink, type Product } from '@/src/model';
import { blocks, parseCsv, STATUS } from '@/src/csv';
import { guess, layoutFrom, readSheets, sheetItems } from '@/src/files';

const p = (vendor: string, sku: string, name = sku, price = 100): Product => ({ vendor, sku, name, variant: '', variantId: '', price, url: '' });

test('adding the same product bumps quantity', () => {
  const cart = addItems(addItems(newCart('a'), [toItem(p('wcp', 'A'), 2)]), [toItem(p('wcp', 'a'), 3), toItem(p('rev', 'A'))]);
  expect(cart.items.map((i) => [i.vendor, i.qty])).toEqual([['wcp', 5], ['rev', 1]]);
  expect(total(cart.items)).toBe(600);
});

test('the unit price follows the quantity price breaks, and a re-read keeps them', () => {
  const bearing = { ...p('andymark', 'am-2986', 'Bearing', 400), breaks: [[1, 400], [10, 380], [20, 360]] as [number, number][] };
  expect([1, 9, 10, 19, 20, 50].map((q) => unit(bearing, q))).toEqual([400, 400, 380, 380, 360, 360]);
  expect(unit(p('wcp', 'A'), 50)).toBe(100);
  const cart = addItems(addItems(newCart('a'), [toItem(bearing, 6)]), [toItem(p('andymark', 'am-2986', 'Bearing', 400), 6)]);
  expect(cart.items[0]!.breaks).toEqual(bearing.breaks);
  expect(total(cart.items)).toBe(4560);
});

test('a per-line fee is counted once in the line total', () => {
  const reel = { ...p('mouser', '603-R', 'Resistor', 1.2), variantId: 'MouseReel', fee: 700 };
  expect(total([toItem(reel, 100)])).toBeCloseTo(820);
  expect(total([toItem(reel, 200)])).toBeCloseTo(940);
});

test('prices keep sub-cent tiers', () => {
  expect(parsePrice('$0.49280')).toBe(49.28);
  expect(parsePrice('$0.00824')).toBe(0.824);
  expect(parsePrice('$1,234.50')).toBe(123450);
  expect(parsePrice('1.15 1.95')).toBe(115);
  expect(parsePrice('')).toBeNull();
  expect(total([{ ...toItem(p('digikey', '221-412', 'Wago', 62), 26), breaks: [[1, 62], [25, 49.28]] }])).toBeCloseTo(1281.28);
});

test('substitution keeps qty and organization', () => {
  const item = { ...toItem(p('wcp', 'A'), 4), subteam: 'Design' as const };
  expect(substitute(item, p('ctre', 'B', 'B', 90))).toMatchObject({ vendor: 'ctre', sku: 'B', qty: 4, subteam: 'Design', id: item.id });
});

test('linking merges equivalence groups and unlinking removes', () => {
  const [a, b, c] = [p('wcp', 'A'), p('ctre', 'B'), p('andymark', 'C')];
  const links = link(link([], a, b), c, a);
  expect(links).toHaveLength(1);
  expect(links[0]).toHaveLength(3);
  expect(unlink(unlink(links, a), b)).toEqual([]);
});

test('the same part tagged differently stays its own line, and an untagged one joins the line that is there', () => {
  const bearing = toItem(p('wcp', 'WCP-0783', 'Bearing', 400), 4);
  const cart = addItems(newCart('a'), [{ ...bearing, subteam: 'Design', notes: 'intake' }, { ...bearing, subteam: 'Electrical', notes: 'climber', qty: 6 }, { ...bearing, qty: 1 }, { ...bearing, subteam: 'Electrical', notes: 'climber', qty: 2 }]);
  expect(cart.items.map((i) => [i.subteam, i.notes, i.qty])).toEqual([['Design', 'intake', 5], ['Electrical', 'climber', 8]]);
});

test('import leaves out a total row, keeps commas in copied rows, and takes the price and name from the right columns', async () => {
  const [sheet] = await readSheets('Part Number\tName\tUnits\tTotal Qty\tCost\tLink\nWCP-1\tBolt, 1/4", steel\t4\t9\t2.50\tsee page\nWCP-2\tNut\t2\t9\t1\thttp://wcproducts.com/products/wcp-2\n\tTotal\t6\t18\t12\t');
  expect(sheetItems(sheet!).map((i) => [i.sku, i.name, i.qty, i.price, i.url])).toEqual([['WCP-1', 'Bolt, 1/4", steel', 4, 250, ''], ['WCP-2', 'Nut', 2, 100, 'https://wcproducts.com/products/wcp-2']]);
});

test('the price of one keeps its parts of a cent', () => {
  expect([1.2, 0.3, 299, 500, null].map(moneyEach)).toEqual(['$0.012', '$0.003', '$2.99', '$5.00', '—']);
});

test('imports BOM rows with loose headers', async () => {
  const sheets = [
    ...(await readSheets('Part Number,Description,QTY,Unit Price,Subteam,Priority\nWCP-1381,Bearing,4,$2.50,electrical,Low')),
    ...(await readSheets('Vendor,SKU,Name,Quantity\nMcMaster-Carr,91251A540,Screw,10')),
  ];
  expect(sheets.flatMap((s) => sheetItems(s)).map((i) => [i.vendor, i.sku, i.qty, i.price, i.subteam, i.priority])).toEqual([
    ['wcp', 'WCP-1381', 4, 250, 'Electrical', 'Low'],
    ['mcmaster', '91251A540', 10, null, 'Mechanical', 'High'],
  ]);
});

test('dims reads labeled and unlabeled sizes in inches', () => {
  expect(dims('0.250" ID x 0.625" OD x 0.196" WD (Flanged Bearing)')).toEqual([
    { label: 'ID', value: 0.25 },
    { label: 'OD', value: 0.625 },
    { label: 'W', value: 0.196 },
  ]);
  expect(dims('1/2" Hex x 36" Long Shaft (10-Pack), 20 DP')).toEqual([
    { label: 'HEX', value: 0.5 },
    { label: 'L', value: 36 },
  ]);
  expect(dims('8mm ID Bearing').map((d) => d.value)).toEqual([0.315]);
});

test('guesses a subteam from the part name', () => {
  expect(subteamFor('Kraken X60 Powered by TalonFX')).toBe('Electrical');
  expect(subteamFor('9t Steel Spur Gear (20 DP)')).toBe('Design');
  expect(subteamFor('10T Spline XS Pinion')).toBe('Design');
  expect(subteamFor('Tread, Spike Grip, 4"OD x 2.25"W (MK5)', 'sds')).toBe('Mechanical');
  expect(subteamFor('MK4i Swerve Wheel')).toBe('Mechanical');
  expect(subteamFor('Narrow Thrifty Swerve Starter Bundle')).toBe('Mechanical');
  expect(subteamFor('Pre-Set Torque Wrench', 'ctre')).toBe('Electrical');
  expect(subteamFor('#10-32 x 0.5" Button Head Bolt')).toBe('Mechanical');
  expect(subteamFor('0.250" ID x 0.625" OD Flanged Bearing')).toBe('Mechanical');
  expect(subteamFor('Team Shirt')).toBe('Marketing');
  expect(subteamFor('BIOCORE FRC Scoring Element Pre-Orders')).toBe('General');
  expect(subteamFor('Power Distribution Hub')).toBe('Electrical');
  expect(subteamFor('Blinkin LED Driver')).toBe('Electrical');
  expect(subteamFor('Bearing Retention Hats')).toBe('Mechanical');
  expect(subteamFor('SB50 Battery Flag')).toBe('Electrical');
  expect(subteamFor('#10-32 x .500" L SHCS (Steel, Black Oxide) (50-Pack)')).toBe('Mechanical');
  expect(subteamFor('Bambu Lab Black PLA Basic')).toBe('Design');
  expect(subteamFor('1/8" NPT, 1/4" Hose, Straight Pneumatic Fitting')).toBe('Mechanical');
  expect(subteamFor('6mm Single Flute Carbide Endmill')).toBe('Mechanical');
  expect(subteamFor('MaxPlanetary 5:1 Cartridge')).toBe('Design');
  expect(subteamFor('WCP #25 Steel Motor Pinion Sprocket')).toBe('Design');
  expect(subteamFor('Ratcheting Wire Crimper')).toBe('Electrical');
  expect(subteamFor('3/16" Hex Key')).toBe('Mechanical');
  expect(subteamFor('#25 Chain Breaker Tool')).toBe('Mechanical');
  expect(subteamFor('T25 Torx Wrench', 'ctre')).toBe('Electrical');
  expect(subteamFor('Elevator Belt in Tube Block (#10-32 Tapped)')).toBe('Design');
  expect(subteamFor('8mm SplineXS to 3D Print Adapter (1/4" WD) (5-Pack)')).toBe('Design');
  expect(subteamFor('8mm SplineXS to 1/2" Rounded Hex Adapter (1" WD) (2-Pack)')).toBe('Design');
  expect(subteamFor('Bore Inserts for 3D Printed Parts')).toBe('Design');
  expect(subteamFor('SWYFT Axles')).toBe('Mechanical');
  expect(subteamFor('1/2 in. Hex Churro')).toBe('Mechanical');
  expect(subteamFor('3/8 in. Hex Churro Lite')).toBe('Mechanical');
  expect(subteamFor('.500" OD x .159" ID Rounded Hex Stock (36")')).toBe('Mechanical');
  expect(subteamFor('MK ES17-12 12V SLA batteries (set of 2)')).toBe('Electrical');
  expect(subteamFor('MK ES17-12 12V SLA Battery (Set of 2)')).toBe('Electrical');
  expect(subteamFor('Belt, Timing, HTD 320-5M-15', 'sds')).toBe('Mechanical');
  expect(subteamFor('Mk4i steering belt, HTD 320-5M-15 (64T)')).toBe('Mechanical');
  expect(subteamFor('Mk4i V3 bearing kit')).toBe('Mechanical');
});

test('pasted spreadsheet rows import even with a title above the headers', async () => {
  const [sheet] = await readSheets('Robot BOM\t\t\n\t\t\nPart #\tDescription\tQty\nWCP-1381\tBearing\t4\nam-5991\tUSB cable\t2');
  expect(sheetItems(sheet!).map((i) => [i.vendor, i.sku, i.name, i.qty])).toEqual([
    ['wcp', 'WCP-1381', 'Bearing', 4],
    ['andymark', 'am-5991', 'USB cable', 2],
  ]);
});

test('columns can be mapped by hand and the header row moved', async () => {
  const [sheet] = await readSheets('Build list\nThing,How many,Where\nWCP-1381,1,x\nBearing,4,West Coast Products');
  expect(sheetItems({ ...sheet!, head: 1 }, { sku: 'Thing', qty: 'How many', vendor: 'Where' }).map((i) => [i.sku, i.qty])).toEqual([
    ['WCP-1381', 1],
    ['Bearing', 4],
  ]);
});

test('exports use the chosen columns, names and order', () => {
  const item = { ...toItem({ vendor: 'wcp', sku: 'WCP-1', name: 'Bolt', variant: '', variantId: '', price: 125, url: '' }, 4) };
  expect(table([item], () => 'WCP', [{ key: 'qty', label: 'Count' }, { key: 'sku', label: 'Part #' }, { key: 'total', label: 'Total' }])).toEqual([
    ['Count', 'Part #', 'Total'],
    [4, 'WCP-1', 5],
  ]);
  expect(table([item], () => 'WCP', [{ key: 'vendor', label: 'Vendor' }], false)).toEqual([['WCP']]);
});

test('a template copies the columns of an existing spreadsheet, blanks included', () => {
  expect(layoutFrom(['Line', 'Part #', 'Approved by', 'How Many', 'Total Cost', 'Description'], { 'how many': 'qty' })).toEqual([
    { key: '', label: 'Line' },
    { key: 'sku', label: 'Part #' },
    { key: '', label: 'Approved by' },
    { key: 'qty', label: 'How Many' },
    { key: 'total', label: 'Total Cost' },
    { key: 'name', label: 'Description' },
  ]);
  const item = toItem({ vendor: 'wcp', sku: 'WCP-1', name: 'Bolt', variant: '', variantId: '', price: 125, url: '' }, 4);
  expect(table([item], () => 'WCP', layoutFrom(['Line', 'Part #', 'Qty']), false)).toEqual([['', 'WCP-1', 4]]);
});

test('remembered headers win over guesses on import', () => {
  expect(guess(['Thing', 'Name', 'Count'], { thing: 'sku', count: 'notes' })).toEqual({ sku: 'Thing', name: 'Name', notes: 'Count' });
});

test('a sheet that starts with a blank row and a blank column imports in the right columns', async () => {
  const [sheet] = await readSheets('\t\t\t\t\n\tVendor\tItem \tItem #\tQty\tCost\tExtended Cost\tLink \n\tWest Coast Products\tRobot Radio V2\tWCP-2212\t1\t$214.99\t$214.99\thttps://wcproducts.com/products/wcp-2212\n\t\t\t\t\t$214.99\t$214.99\t');
  expect(sheetItems(sheet!).map((i) => [i.vendor, i.sku, i.name, i.qty, i.price, i.url])).toEqual([['wcp', 'WCP-2212', 'Robot Radio V2', 1, 21499, 'https://wcproducts.com/products/wcp-2212']]);
});

test('the sheet status line is found in exported CSV, quotes and all', () => {
  const grid = parseCsv('Vendor,Name\r\nWCP,"Bolt, 1/4"""\n,\n"Live from Argo Order. “A, B” last changed Dec 14, 3:42 PM. order.argofrc.com/c/abcdefghjk",');
  expect(grid[1]).toEqual(['WCP', 'Bolt, 1/4"']);
  expect(grid[3]![0]!.match(STATUS)?.[2]).toBe('abcdefghjk');
  expect(STATUS.test('Frozen Dec 14, 2026. “A” no longer changes. order.argofrc.com/c/abcdefghjk')).toBe(true);
});

test('each cart in a sheet is found with the cells it covers', () => {
  const line = (id: string) => `Live from Argo Order. “A” last changed recently. order.argofrc.com/c/${id}`;
  const grid = [
    ['Vendor', 'SKU', 'Qty', '', '', ''],
    ['WCP', 'WCP-1', '2', '', 'next cart', ''],
    ['', '', '', '', '', ''],
    [line('abcdefghjk'), '', '', '', '', ''],
    ['', '', '', '', '', ''],
    ['', '', '', '', 'Vendor', 'Name'],
    ['', '', '', '', 'REV', ''],
    ['', '', '', '', '', ''],
    ['', '', '', '', line('mnpqrstuvw'), ''],
  ];
  expect(blocks(grid).map(({ id, top, row, col, right }) => [id, top, row, col, right])).toEqual([['abcdefghjk', 0, 3, 0, 2], ['mnpqrstuvw', 5, 8, 4, 5]]);
});

test('a UTF-8 CSV file keeps accents and symbols', async () => {
  const { readSheets, sheetItems } = await import('@/src/files');
  const bytes = new TextEncoder().encode('SKU,Name,Qty\nam-5901,BIOCORE™ Größe “x” 日本,2\n');
  const [sheet] = await readSheets(bytes.buffer as ArrayBuffer);
  expect(sheetItems(sheet!).map((i) => [i.sku, i.name, i.qty])).toEqual([['am-5901', 'BIOCORE™ Größe “x” 日本', 2]]);
});

test('a title row that mentions column names does not beat the real header row', async () => {
  const { readSheets, sheetItems } = await import('@/src/files');
  const [sheet] = await readSheets('Vendor order\tName of team: 1234\nSKU\tName\tQty\tVendor\nWCP-0783\tFlanged Bearing\t3\tWest Coast Products\n');
  expect(sheet!.head).toBe(1);
  expect(sheetItems(sheet!).map((i) => [i.sku, i.qty])).toEqual([['WCP-0783', 3]]);
});

test('import keeps SKUs as written, reads "10 pcs" as 10 and leaves out rows with quantity 0', async () => {
  const [sheet] = await readSheets('SKU,Name,Qty\n0012,1/2,10 pcs\n3-4,Spare,0\n1e5,Wire,"1,200"');
  expect(sheetItems(sheet!).map((i) => [i.sku, i.name, i.qty])).toEqual([['0012', '1/2', 10], ['1e5', 'Wire', 1200]]);
});

test('a bare list of links imports with its quantities', async () => {
  const links = 'https://wcproducts.com/products/wcp-0783\t4\nhttps://www.revrobotics.com/rev-11-2158/\t2';
  for (const text of [links, `Link\tQty\n${links}`]) expect(sheetItems((await readSheets(text))[0]!).map((i) => [i.vendor, i.qty, i.url])).toEqual([['wcp', 4, 'https://wcproducts.com/products/wcp-0783'], ['rev', 2, 'https://www.revrobotics.com/rev-11-2158/']]);
  expect(sheetItems((await readSheets('https://wcproducts.com/products/wcp-0783'))[0]!)).toHaveLength(1);
});

test('import knows a vendor by a looser name, a link without https, and the same link twice', async () => {
  const [sheet] = await readSheets('SKU,Name,Supplier,Qty,Link\nELEV-DRIVE-006,,Thrifty Bot,4,\n,,,2,www.thethriftybot.com/products/pulsar-775\n,,,3,www.thethriftybot.com/products/pulsar-775\n,V2 kit,,1,www.thethriftybot.com/products/pulsar-775');
  expect(addItems(newCart('x'), sheetItems(sheet!).map(tidy)).items.map((i) => [i.vendor, i.url, i.qty])).toEqual([
    ['ttb', '', 4],
    ['ttb', 'https://www.thethriftybot.com/products/pulsar-775', 5],
    ['ttb', 'https://www.thethriftybot.com/products/pulsar-775', 1],
  ]);
});

test('a quantity the vendor does not sell says so, unless the part is out of stock', () => {
  const i = { ...toItem({ vendor: 'andymark', sku: 'am-1026', name: 'Washer', variant: '', variantId: '1', price: 1, url: '', stock: 'In Stock', step: 100 }), qty: 7 };
  expect(stockText(i)).toBe('Sold in 100s');
  expect(stockText({ ...i, qty: 200 })).toBe('In Stock');
  expect(stockText({ ...i, stock: 'Out Of Stock' })).toBe('Out Of Stock');
});

test('a subteam written in a sheet stays, one Argo does not know goes to the notes, and a nameless row waits for its name', async () => {
  const [sheet] = await readSheets('SKU\tQty\tSubteam\tNotes\nWCP-1\t1\tgeneral\t\nWCP-2\t1\tDrivetrain\tleft side\nWCP-3\t1\t\t');
  expect(sheetItems(sheet!).map((i) => [i.subteam, i.notes])).toEqual([['General', ''], [undefined, 'left side · Drivetrain'], [undefined, '']]);
});

test('columns such as Part Notes, Extra Notes and External Link are what they say', () => {
  expect(guess(['Part Name', 'Part Notes', 'Qty', 'Link']).sku).toBeUndefined();
  expect(guess(['Part No', 'Qty', 'Extra Notes', 'External Link'])).toMatchObject({ sku: 'Part No', notes: 'Extra Notes', url: 'External Link' });
  expect(layoutFrom(['SKU', 'Ext. Price'])[1]!.key).toBe('total');
});

test('vendors whose tab names differ only in capitals share one tab, and the last cart leaves an empty one', () => {
  const items = [toItem(p('Home Depot', 'A')), toItem(p('Home depot', 'B')), toItem(p('wcp', 'C'))];
  expect(group(items, 'vendor', (v) => v, (i) => i.vendor.toLowerCase()).map(([, l]) => l.length)).toEqual([2, 1]);
  const left = dropCart({ carts: [newCart('x', items)], activeId: 'x', links: [] }, newCart('x').id);
  expect(left.carts).toHaveLength(1);
  expect(dropCart(left, left.carts[0]!.id).carts.map((c) => [c.name, c.items.length])).toEqual([['My BOM', 0]]);
});

test('a product link in the SKU or Name column is read as the link', async () => {
  const [sheet] = await readSheets('SKU\tName\tQty\nhttps://wcproducts.com/products/wcp-2\t\t2\nam-1\tandymark.com/products/nut\t1');
  expect(sheetItems(sheet!).map((i) => [i.vendor, i.sku, i.name, i.url])).toEqual([
    ['wcp', '', 'https://wcproducts.com/products/wcp-2', 'https://wcproducts.com/products/wcp-2'],
    ['andymark', 'am-1', 'am-1', 'https://andymark.com/products/nut'],
  ]);
});

test('a pasted list of part numbers with no header keeps its first row', async () => {
  for (const text of ['WCP-0307\t4\nWCP-0940\t2', 'WCP-0307,4\nWCP-0940,2']) expect(sheetItems((await readSheets(text))[0]!).map((i) => [i.vendor, i.sku, i.qty])).toEqual([['wcp', 'WCP-0307', 4], ['wcp', 'WCP-0940', 2]]);
  expect(sheetItems((await readSheets('WCP-0307\nWCP-0940'))[0]!).map((i) => i.sku)).toEqual(['WCP-0307', 'WCP-0940']);
});
