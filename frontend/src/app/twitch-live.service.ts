import { Service, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';

const TWITCH_STATUS_URL = 'https://localpost.teamquadb.in.th/twitchstatus';
const STATUS_CACHE_MS = 15_000;

export const TWITCH_LIVE_DELAY_WARNING =
  'ขณะนี้ BoyAlone99 กำลังไลฟ์อยู่ — การจัดส่งของรางวัลอาจล่าช้า';

export interface TwitchLiveStatus {
  readonly type?: unknown;
  readonly user_login?: unknown;
  readonly started_at?: unknown;
  readonly is_live?: unknown;
  readonly live?: unknown;
}

/** True only for BoyAlone99's live stream status payload. */
export function isBoyaloneLive(status: unknown): boolean {
  if (!status || typeof status !== 'object') return false;
  const value = status as TwitchLiveStatus;
  const type = typeof value.type === 'string' ? value.type.toLowerCase() : '';
  const live = type === 'live' || value.is_live === true || value.live === true;
  if (!live) return false;
  if (typeof value.user_login !== 'string' || !value.user_login) return true;
  return value.user_login.toLowerCase() === 'boyalone99';
}

@Service()
export class TwitchLiveService {
  private readonly http = inject(HttpClient);
  private readonly isBrowser = typeof window !== 'undefined';
  private live = false;
  private checkedAt = 0;
  private pending: Promise<boolean> | null = null;

  /** Checks BoyAlone99's live status; unavailable API counts as offline. */
  async isBoyaloneLiveNow(): Promise<boolean> {
    if (!this.isBrowser) return false;
    if (this.pending) return this.pending;
    if (this.checkedAt > 0 && Date.now() - this.checkedAt < STATUS_CACHE_MS) {
      return this.live;
    }
    this.pending = firstValueFrom(
      this.http.get<TwitchLiveStatus>(`${TWITCH_STATUS_URL}?t=${Date.now()}`).pipe(timeout(5_000)),
    )
      .then((status) => {
        this.live = isBoyaloneLive(status);
        return this.live;
      })
      .catch(() => {
        this.live = false;
        return false;
      })
      .finally(() => {
        this.checkedAt = Date.now();
        this.pending = null;
      });
    return this.pending;
  }
}
