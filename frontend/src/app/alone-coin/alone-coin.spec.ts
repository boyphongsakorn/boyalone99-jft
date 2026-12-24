import { resolveTwitchSubAmount } from './alone-coin';

describe('Twitch sub claim amount', () => {
  it('uses nextAmount when it includes a missed-month catch-up', () => {
    expect(resolveTwitchSubAmount({ baseAmount: 200, nextAmount: 400 })).toBe(400);
  });

  it('falls back to baseAmount when nextAmount is missing', () => {
    expect(resolveTwitchSubAmount({ baseAmount: 200 })).toBe(200);
    expect(resolveTwitchSubAmount({})).toBeNull();
  });
});
