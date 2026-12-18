import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { alike, specOf } from '@/src/spec';

const pair = (a: string, b: string) => alike(specOf(a)!, specOf(b)!);

test('a chain tensioner only matches tensioners for the same chain', () => {
  expect(pair('Spartan #25 Chain Tensioner', '#25 Chain Tensioner')).toBe('similar');
  expect(pair('Spartan #25 Chain Tensioner', 'Spartan #35 Chain Tensioner')).toBeNull();
  expect(pair('#25 Chain Tensioner', '#25 Roller Chain (10 feet)')).toBeNull();
  expect(specOf('15mm Belt Tensioner')).toBeNull();
});

test('a gear matches on teeth, pitch and bore, and never a pulley, sprocket or rack', () => {
  const gear = '32t Aluminum Spur Gear (20 DP, 1/2" Hex Bore)';
  expect(alike(specOf(gear)!, specOf('Standard 20 DP Gears', '1/2 in Hex / 32 / No / Aluminum')!)).toBe('exact');
  expect(pair(gear, '32t Steel Spur Gear (20 DP, 1/2" Hex Bore)')).toBe('similar');
  expect(pair(gear, '32t Aluminum Spur Gear (20 DP, 3/8" Hex Bore)')).toBeNull();
  expect(pair(gear, '34t Aluminum Spur Gear (20 DP, 1/2" Hex Bore)')).toBeNull();
  expect(pair(gear, '32t Aluminum Spur Gear (32 DP, 1/2" Hex Bore)')).toBeNull();
  expect(pair(gear, '32t x 9mm Wide Aluminum Pulley (HTD 5mm, 1/2" Hex Bore)')).toBeNull();
  expect(pair(gear, '32t Aluminum Plate Sprocket (#25 Chain, 1/2" Hex Bore)')).toBeNull();
  expect(pair(gear, '20 DP Gear Rack (12")')).toBeNull();
});

test('belts and pulleys match on tooth count, profile and width', () => {
  expect(pair('120t x 15mm Wide Timing Belt (HTD 5mm)', 'Single Sided 15mm Wide HTD Timing Belts 120 Tooth - 600-5M-15')).toBe('exact');
  expect(pair('120t x 15mm Wide Timing Belt (HTD 5mm)', '120t x 9mm Wide Timing Belt (HTD 5mm)')).toBeNull();
  expect(pair('120t x 9mm Wide Timing Belt (HTD 5mm)', '120t x 9mm Wide Timing Belt (GT2 3mm)')).toBeNull();
});

test('bearings match on size and flange across naming styles', () => {
  const r8 = '0.500" ID x 1.125" OD x 0.313" WD (Radial Bearing)';
  expect(pair(r8, '1.125" OD x .50" ID x .313" Wide Radial Bearing')).toBe('exact');
  expect(pair(r8, 'Bearing, R8ZZ')).toBe('exact');
  expect(pair(r8, '0.500" ID x 1.125" OD x 0.313" WD (Flanged Bearing)')).toBeNull();
  expect(pair(r8, '0.375" ID x 1.125" OD x 0.313" WD (Radial Bearing)')).toBeNull();
});

test('devices match by model and ignore accessories', () => {
  expect(pair('LimeLight 4 Vision Camera', 'Limelight 4')).toBe('exact');
  expect(pair('LimeLight 4 Vision Camera', 'Limelight 3A')).toBeNull();
  expect(pair('Kraken X60 Powered by TalonFX', 'Kraken X44 Powered by TalonFX')).toBeNull();
  expect(specOf('Kraken X60 Screw & Terminal Cover Kit')).toBeNull();
  expect(specOf('Kit: LimeLight 4 Vision Camera + Hailo-8 Upgrade Kit')).toBeNull();
});

test('wire matches on gauge, type and color', () => {
  expect(pair('12AWG Red Silicone Wire (25-feet)', 'Silicon Wire - 12 AWG Red - 25 ft')).toBe('exact');
  expect(pair('12AWG Red Silicone Wire (25-feet)', '12AWG Black Silicone Wire (25-feet)')).toBeNull();
  expect(pair('12AWG Red Silicone Wire (25-feet)', '14AWG Red Silicone Wire (25-feet)')).toBeNull();
});

test('SDS parts match the same part for an overlapping module family', () => {
  expect(alike(specOf('Plate, Main (MK4i)', '', 'sds')!, specOf('SDS MK4i Main Plate', '', 'andymark')!)).toBe('exact');
  expect(alike(specOf('Kit, Bearing (MK5)', '', 'sds')!, specOf('SDS MK4 V3 Bearing Kit', '', 'andymark')!)).toBeNull();
});

const pairs: { a: [string, string, string]; b: [string, string, string]; expect: 'exact' | 'similar' | 'none'; why?: string }[] = JSON.parse(readFileSync('tests/fixtures/pairs.json', 'utf8'));

test.each(pairs)('$expect: $a.0 / $b.0', ({ a, b, expect: want }) => {
  const x = specOf(...a);
  const y = specOf(...b);
  expect((x && y && alike(x, y)) || 'none').toBe(want);
});

const parses: { item: [string, string, string]; kind: string | null; why?: string }[] = JSON.parse(readFileSync('tests/fixtures/parse.json', 'utf8'));
test.each(parses)('$item.0 / $item.1 reads as $kind', ({ item, kind }) => expect(specOf(...item)?.kind ?? null).toBe(kind));
