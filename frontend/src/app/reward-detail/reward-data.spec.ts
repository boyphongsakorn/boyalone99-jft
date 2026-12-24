import {
  effectiveRewardCost,
  rewardDiscountCost,
  rewardRequiresDiscordMember,
} from './reward-data';

describe('reward discount pricing', () => {
  it('uses the discount only when it is a valid price below full cost', () => {
    expect(rewardDiscountCost({ cost: 200, discount_cost: 150 })).toBe(150);
    expect(effectiveRewardCost({ cost: 200, discount_cost: 150 })).toBe(150);
    expect(rewardDiscountCost({ cost: 200, discount_cost: 0 })).toBe(0);
    expect(effectiveRewardCost({ cost: 200, discount_cost: 0 })).toBe(0);
  });

  it('falls back to full cost for missing or invalid discounts', () => {
    expect(rewardDiscountCost({ cost: 200, discount_cost: 200 })).toBeNull();
    expect(rewardDiscountCost({ cost: 200, discount_cost: 250 })).toBeNull();
    expect(rewardDiscountCost({ cost: 200, discount_cost: -1 })).toBeNull();
    expect(rewardDiscountCost({ cost: 200 })).toBeNull();
    expect(effectiveRewardCost({ cost: 200, discount_cost: 250 })).toBe(200);
  });
});

describe('reward Discord membership requirement', () => {
  it('requires membership only when the flag is enabled', () => {
    expect(rewardRequiresDiscordMember({ require_discord_member: 1 })).toBe(true);
    expect(rewardRequiresDiscordMember({ require_discord_member: true })).toBe(true);
    expect(rewardRequiresDiscordMember({ require_discord_member: 0 })).toBe(false);
    expect(rewardRequiresDiscordMember({ require_discord_member: false })).toBe(false);
    expect(rewardRequiresDiscordMember({})).toBe(false);
  });
});
