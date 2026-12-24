const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildTwitchSubQuote,
  getCoveredMonthKeys,
  getMissingPriorMonthKeys,
} = require('./twitch-sub');

test('pays two months when last month was missed', () => {
  const quote = buildTwitchSubQuote({ baseAmount: 200, coveredMonths: 0, tenureMonths: 2 });
  assert.equal(quote.pendingMonths, 2);
  assert.equal(quote.amount, 400);
});

test('pays one month after the previous month was claimed', () => {
  const quote = buildTwitchSubQuote({ baseAmount: 200, coveredMonths: 1, tenureMonths: 2 });
  assert.equal(quote.pendingMonths, 1);
  assert.equal(quote.amount, 200);
});

test('still pays one month when tenure is unknown or behind claims', () => {
  assert.equal(buildTwitchSubQuote({ baseAmount: 200, coveredMonths: 0, tenureMonths: 0 }).amount, 200);
  assert.equal(buildTwitchSubQuote({ baseAmount: 200, coveredMonths: 4, tenureMonths: 2 }).amount, 200);
});

test('counts legacy plain claims by their claim month and skips them when seeding catch-up', () => {
  const covered = getCoveredMonthKeys([
    { platform: 'twitchsub', claimed_at: '2026-11-15T12:00:00.000Z' },
    { platform: 'twitchsub:2026-10', claimed_at: '2026-10-15T12:00:00.000Z' },
  ]);
  assert.equal(covered.size, 2);
  assert.deepEqual(
    getMissingPriorMonthKeys({ coveredKeys: covered, count: 2, currentMonthKey: '2026-12' }),
    ['twitchsub:2026-09', 'twitchsub:2026-08'],
  );
});

test('seeds only the missing prior month for a 2-month catch-up claim', () => {
  const covered = getCoveredMonthKeys([]);
  assert.deepEqual(
    getMissingPriorMonthKeys({ coveredKeys: covered, count: 1, currentMonthKey: '2026-12' }),
    ['twitchsub:2026-11'],
  );
});
