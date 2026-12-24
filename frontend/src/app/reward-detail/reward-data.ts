import { inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ResolveFn } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { environment } from '../../environments/environment';

export interface Reward {
  readonly id: number;
  readonly title: string;
  readonly description: string;
  readonly cost: number;
  readonly discount_cost?: number | null;
  readonly accent: string;
  readonly icon: string;
  readonly stock: number;
  readonly enabled?: number | boolean;
  readonly claimable?: number | boolean;
  readonly one_per_user?: number | boolean;
  readonly contact_type?: 'email' | 'epic_id' | 'warframe_ign' | 'slap_em_up_uid' | null;
  readonly pre_claim_alert_enabled?: number | boolean;
  readonly pre_claim_alert_message?: string | null;
  readonly require_discord_member?: number | boolean;
}

export const DISCORD_INVITE_URL = 'https://discord.gg/bJzpRzYnR4';

/** True when claiming this reward requires membership in the Discord server. */
export function rewardRequiresDiscordMember(
  reward: Pick<Reward, 'require_discord_member'>,
): boolean {
  return reward.require_discord_member === 1 || reward.require_discord_member === true;
}

/** Promo price when valid (integer >= 0 and below full cost), else null. */
export function rewardDiscountCost(reward: Pick<Reward, 'cost' | 'discount_cost'>): number | null {
  const discount = reward.discount_cost;
  if (discount === null || discount === undefined) return null;
  const parsed = Number(discount);
  const fullCost = Number(reward.cost);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed >= fullCost) return null;
  return parsed;
}

/** Price actually charged when redeeming the reward. */
export function effectiveRewardCost(reward: Pick<Reward, 'cost' | 'discount_cost'>): number {
  return rewardDiscountCost(reward) ?? (Number(reward.cost) || 0);
}

/**
 * Loads a single reward for the shareable detail page.
 * Runs during SSR too, so link previews get the real title and description.
 */
export const rewardResolver: ResolveFn<Reward | null> = (route) => {
  const http = inject(HttpClient);
  const id = Number(route.paramMap.get('id'));

  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }

  // Keep the URL stable so the built-in HTTP transfer cache can reuse the
  // server response during hydration instead of fetching twice.
  return http.get<Reward[]>(`${environment.apiUrl}/rewards`).pipe(
    map((rewards) => rewards.find((reward) => reward.id === id) ?? null),
    catchError(() => of(null)),
  );
};
