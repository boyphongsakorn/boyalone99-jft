import { resolveTwitchSubAmount } from './alone-coin';

describe('Twitch sub monthly amount', () => {
  it('uses the flat base amount over a legacy tenure-inflated nextAmount', () => {
    expect(resolveTwitchSubAmount({ baseAmount: 200, nextAmount: 400 })).toBe(200);
  });

  it('falls back to nextAmount when baseAmount is missing', () => {
    expect(resolveTwitchSubAmount({ nextAmount: 200 })).toBe(200);
    expect(resolveTwitchSubAmount({})).toBeNull();
  });
});
