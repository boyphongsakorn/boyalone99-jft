import { Component, OnDestroy, OnInit, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router, NavigationEnd } from '@angular/router';
import { Subscription, filter } from 'rxjs';
import { environment } from '../../environments/environment';

const TWITCH_STATUS_URL = 'https://localpost.teamquadb.in.th/twitchstatus';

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

@Component({
  selector: 'app-alert-bar',
  template: `
    @if (liveVisible()) {
      <div class="alert-bar live-warning" role="status">
        <span aria-hidden="true">!</span>
        <p>ขณะนี้ BoyAlone99 กำลังไลฟ์อยู่ — การจัดส่งของรางวัลอาจล่าช้า</p>
        <button type="button" (click)="dismissLive()" aria-label="ปิดแจ้งเตือนการจัดส่งล่าช้า">✕</button>
      </div>
    }
    @if (visible()) {
      <div class="alert-bar" role="status">
        <span aria-hidden="true">✦</span>
        <p>{{ message() }}</p>
        <button type="button" (click)="dismiss()" aria-label="Dismiss announcement">✕</button>
      </div>
    }
  `,
  styles: [`
    .alert-bar { align-items: center; background: #252525; color: #fff6d9; display: flex; font-family: 'Playpen Sans Thai', 'Segoe Print', cursive; font-size: .78rem; gap: 10px; justify-content: center; padding: 8px 14px; position: relative; z-index: 50; }
    .alert-bar.live-warning { background: #6a4300; color: #fff8e8; }
    .alert-bar p { margin: 0; }
    .alert-bar button { background: transparent; border: 0; color: inherit; cursor: pointer; font: inherit; opacity: .7; }
    .alert-bar button:hover { opacity: 1; }
  `],
})
export class AlertBar implements OnInit, OnDestroy {
  protected readonly visible = signal(false);
  protected readonly message = signal('');
  protected readonly liveVisible = signal(false);
  private liveDismissKey = '';
  private routerSub?: Subscription;

  constructor(private http: HttpClient, private router: Router) {}

  async ngOnInit() {
    if (typeof window === 'undefined') return;
    // Hide on SSO pages and OBS overlays (clean capture sources)
    this.routerSub = this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe((e: NavigationEnd) => {
      if (this.isCleanRoute(e.urlAfterRedirects)) {
        this.visible.set(false);
        this.liveVisible.set(false);
      }
    });
    if (this.isCleanRoute(this.router.url)) return;
    await Promise.allSettled([this.loadAnnouncement(), this.checkTwitchLive()]);
  }

  private async loadAnnouncement() {
    try {
      const s = await this.http.get<{ alert_enabled: boolean; alert_message: string }>(`${environment.apiUrl}/settings?t=${Date.now()}`).toPromise();
      if (this.isCleanRoute(this.router.url)) {
        this.visible.set(false);
        return;
      }
      if (s?.alert_enabled && s.alert_message) {
        // Only auto-show if this exact message hasn't been dismissed yet.
        // A changed message or a re-enabled alert gets a fresh key, so it shows again.
        const key = `alert_dismissed:${s.alert_message}`;
        if (!sessionStorage.getItem(key)) {
          this.message.set(s.alert_message);
          this.visible.set(true);
        }
      }
    } catch { /* no alert */ }
  }

  private async checkTwitchLive() {
    try {
      const status = await this.http
        .get<TwitchLiveStatus>(`${TWITCH_STATUS_URL}?t=${Date.now()}`)
        .toPromise();
      if (this.isCleanRoute(this.router.url) || !isBoyaloneLive(status)) return;
      const startedAt = typeof status?.started_at === 'string' ? status.started_at : 'live';
      this.liveDismissKey = `live_delay_dismissed:${startedAt}`;
      if (!sessionStorage.getItem(this.liveDismissKey)) {
        this.liveVisible.set(true);
      }
    } catch { /* status unavailable */ }
  }

  private isCleanRoute(url: string): boolean {
    return url.startsWith('/sso') || url.startsWith('/obs-');
  }

  ngOnDestroy() {
    this.routerSub?.unsubscribe?.();
  }

  protected dismiss(): void {
    this.visible.set(false);
    // Remember the dismissed message text — new/changed messages use a new key and show again
    try { sessionStorage.setItem(`alert_dismissed:${this.message()}`, '1'); } catch { /* ignore */ }
  }

  protected dismissLive(): void {
    this.liveVisible.set(false);
    if (!this.liveDismissKey) return;
    try { sessionStorage.setItem(this.liveDismissKey, '1'); } catch { /* ignore */ }
  }
}
