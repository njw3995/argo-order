import { expect, test } from 'vitest';
import { revisions, twins, type Entry } from '@/src/catalog';

const listing = (vendor: string, sku: string, name: string, variant = ''): Entry => {
  const p = { vendor, sku, name, variant, variantId: '', price: null, url: '' };
  return { ...p, kind: '', spec: null, twin: twins(p) };
};

test('two SKUs a vendor sells under one name are revisions, so they are similar and never exact', () => {
  const wheel = '3" OD x 1" Wide Straight Flex Wheel (1-1/4" Round Stretch, 30A)';
  const pulley = '12t x 9mm Wide Aluminum Pulley (HTD 5mm, 8mm SplineXS Bore)';
  const pool = [
    listing('wcp', 'WCP-1358', wheel),
    listing('wcp', 'WCP-2327', wheel),
    listing('ctre', 'WCP-1358', 'WCP Straight Flex Wheels – Durable, High-Traction Compliant Wheels', '3" OD x 1" Wide, 1-1/4" Round Bore / 30A'),
    listing('wcp', 'WCP-1359', '3" OD x 1" Wide Straight Flex Wheel (1-1/4" Round Stretch, 45A)'),
    listing('wcp', 'WCP-1017', pulley),
    listing('wcp', 'WCP-2576', pulley),
    listing('ctre', 'WCP-1017', 'WCP HTD Timing Pulleys – High-Strength Aluminum Pulleys', '12T (HTD 5mm) / 9mm / 8mm SplineXS'),
  ];
  const revised = revisions(pool);
  const [w1358, w2327, c1358, w1359, w1017, w2576, c1017] = pool.map((e) => e.twin[1]);
  expect(revised(w1358, w2327)).toBe(true);
  expect(revised(c1358, w2327)).toBe(true);
  expect(revised(w1017, w2576)).toBe(true);
  expect(revised(c1017, w2576)).toBe(true);
  expect(revised(c1017, w1017)).toBe(false);
  expect(revised(w1358, w1359)).toBe(false);
  expect(revised(w2327, w2576)).toBe(false);
  expect(revised(undefined, w2327)).toBe(false);
});

test('a vendor pack shares its single SKU twin, so the two are exact', () => {
  const pack = listing('rev', 'REV-21-1998-PK2', 'Speed Option - Slow - 10 Tooth Pinions for 2 Motor Drivetrain Gearbox - Through Bore');
  const single = listing('rev', 'REV-21-1998', 'NEO Pinions', '20DP NEO Pinion Gear - 8mm Keyed - 10T');
  expect(pack.twin[1]).toBe(single.twin[1]);
  expect(pack.twin[1]).not.toBe(listing('rev', 'REV-21-1999-PK2', 'Speed Option - Medium').twin[1]);
});

test('a SKU equal to the variant id is no twin', () => {
  expect(twins({ vendor: 'swyft', sku: '8', name: 'SWYFT Robotics Gift Cards', variant: '$$10.00', variantId: '8', price: null, url: '' })).toHaveLength(1);
});

test('a kit sold under a plain part name never shares the part name twin', () => {
  const kit = listing('ctre', 'WCP-KIT-0001', 'WCP Friction Brake (1/2" Hex)');
  expect(kit.twin[0]).not.toBe(listing('wcp', 'WCP-0200', 'Friction Brake (1/2" Hex)').twin[0]);
  expect(kit.twin[1]).toBe(listing('wcp', 'KIT-0001', 'Kit: Friction Brake (1/2" Hex)').twin[1]);
  expect(listing('ctre', '24-757083', 'Kraken X44 Screw & Terminal Cover Kit').twin[0]).toBe(listing('wcp', 'WCP-1890', 'Kraken X44 Screw & Terminal Cover Kit').twin[0]);
});
