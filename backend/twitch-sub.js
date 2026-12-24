const TWITCH_SUB_PREFIX = 'twitchsub:';
const MONTH_KEY_RE = /^\d{4}-\d{2}$/;
const MAX_MONTH_WALK = 120;

const monthKeyOf = (value) => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 7);
};

const shiftMonthKey = (monthKey, delta) => {
  const [year, month] = String(monthKey).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + delta, 1)).toISOString().slice(0, 7);
};

/** Unique Twitch sub months covered by monthly claim locks (incl. legacy plain rows). */
const getCoveredMonthKeys = (rows) => {
  const keys = new Set();
  for (const row of rows || []) {
    const platform = String(row?.platform || '');
    if (platform.startsWith(TWITCH_SUB_PREFIX)) {
      const key = platform.slice(TWITCH_SUB_PREFIX.length);
      if (MONTH_KEY_RE.test(key)) keys.add(platform);
    } else if (platform === 'twitchsub') {
      const key = monthKeyOf(row?.claimed_at);
      if (key) keys.add(`${TWITCH_SUB_PREFIX}${key}`);
    }
  }
  return keys;
};

/**
 * A claim pays every accrued but uncovered sub month, minimum one month.
 * Example: 2-month cumulative tenure, 0 prior claims => 2 x base.
 */
const buildTwitchSubQuote = ({ baseAmount, coveredMonths, tenureMonths }) => {
  const base = Math.max(0, Math.floor(Number(baseAmount) || 0));
  const covered = Math.max(0, Math.floor(Number(coveredMonths) || 0));
  const tenure = Math.max(0, Math.floor(Number(tenureMonths) || 0));
  const pendingMonths = Math.max(1, tenure - covered);
  return {
    baseAmount: base,
    coveredMonths: covered,
    pendingMonths,
    amount: base * pendingMonths,
    coveredAfterClaim: covered + pendingMonths,
  };
};

/** Previous-month lock keys needed to represent a multi-month catch-up claim. */
const getMissingPriorMonthKeys = ({ coveredKeys, count, currentMonthKey }) => {
  const missing = [];
  let key = shiftMonthKey(currentMonthKey, -1);
  let guard = 0;
  while (missing.length < count && guard < MAX_MONTH_WALK) {
    const platform = `${TWITCH_SUB_PREFIX}${key}`;
    if (!coveredKeys.has(platform)) missing.push(platform);
    key = shiftMonthKey(key, -1);
    guard += 1;
  }
  return missing;
};

module.exports = {
  TWITCH_SUB_PREFIX,
  buildTwitchSubQuote,
  getCoveredMonthKeys,
  getMissingPriorMonthKeys,
  monthKeyOf,
  shiftMonthKey,
};
