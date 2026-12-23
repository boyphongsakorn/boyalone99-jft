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
  readonly accent: string;
  readonly icon: string;
  readonly stock: number;
  readonly enabled?: number | boolean;
  readonly claimable?: number | boolean;
  readonly one_per_user?: number | boolean;
  readonly contact_type?: 'email' | 'epic_id' | 'warframe_ign' | 'slap_em_up_uid' | null;
  readonly pre_claim_alert_enabled?: number | boolean;
  readonly pre_claim_alert_message?: string | null;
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
