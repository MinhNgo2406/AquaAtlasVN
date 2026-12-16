import assert from 'node:assert/strict';
import test from 'node:test';
import fish from '../src/data/fish.js';
import { assessStock, fitsTank, hasConflictingWater, matchesFish, normalizeSearch, sharedRange, suggestFish } from '../src/utils/catalog.js';

test('search handles aliases, Vietnamese accents and extra spacing', () => {
  assert.equal(normalizeSearch('  Cá   ĐĨA '), 'ca dia');
  assert.equal(fish.find((item) => matchesFish(item, ' ca  lia thia '))?.id, 'betta');
  assert.equal(fish.find((item) => matchesFish(item, 'Cá Đĩa'))?.id, 'discus');
  assert.equal(suggestFish(fish, 'ca neonn')[0]?.id, 'neon');
});

test('tank size requires a known positive minimum', () => {
  assert.equal(fitsTank({ minTankLiters: 40 }, 40), true);
  assert.equal(fitsTank({ minTankLiters: 45 }, 40), false);
  assert.equal(fitsTank({ minTankLiters: null }, 40), false);
});

test('comparison handles partial, missing and disjoint water ranges', () => {
  const first = { temperature: '20–28°C', ph: '6,0–7,5' };
  const second = { temperature: '24–29°C (tham khảo)', ph: '7.0–8.0' };
  assert.deepEqual(sharedRange([first, second], 'temperature'), [24, 28]);
  assert.deepEqual(sharedRange([first, second], 'ph'), [7, 7.5]);
  assert.equal(sharedRange([first, {}], 'temperature'), null);
  assert.equal(hasConflictingWater(first, second), false);
  assert.equal(hasConflictingWater(first, { temperature: '29–30°C' }), true);
});

test('stock assessment flags conflicts and incomplete information for all residents', () => {
  const neon = fish.find((item) => item.id === 'neon');
  const result = assessStock(fish, neon, {
    liters: 30, fishIds: ['betta', 'removed-fish', 'goldfish'], fishCounts: {}, quantity: 2,
  });
  assert.ok(result.conflicts.some((item) => item.includes('dung tích')));
  assert.ok(result.conflicts.some((item) => item.includes('nuôi riêng')));
  assert.ok(result.missing.some((item) => item.includes('rời danh mục')));
  assert.ok(result.missing.some((item) => item.includes('dưới nhóm 5')));
  const incomplete = assessStock([], { ...neon, temperature: '' }, { liters: 60, fishIds: [], quantity: 5 });
  assert.ok(incomplete.missing.some((item) => item.includes('nhiệt độ')));
});
