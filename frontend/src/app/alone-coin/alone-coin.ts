import {
  Component,
  DOCUMENT,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DecimalPipe, NgOptimizedImage } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { SiteHeader } from '../site-header/site-header';
import { clearLocalAuth, getGoogleAccessToken, setPostLoginRedirect } from '../auth-session';

type Platform = 'twitch' | 'youtube' | 'booster' | 'lfg' | 'twitchsub' | 'channel';
type FollowPlatform = Exclude<Platform, 'channel'>;

interface TaskMessage {
  readonly text: string;
  readonly ok: boolean;
}

interface ProfileResponse {
  readonly id?: string;
}

interface TwitchFollowResponse {
  readonly followUrl?: string;
  readonly following?: boolean | null;
  readonly claimed?: boolean;
  readonly reason?: string;
}

interface YoutubeFollowResponse {
  readonly channelUrl?: string;
  readonly subscribed?: boolean | null;
  readonly claimed?: boolean;
  readonly reason?: string;
  readonly needsToken?: boolean;
}

interface DiscordRolesResponse {
  readonly booster?: boolean;
  readonly lfg?: boolean;
  readonly claimedBooster?: boolean;
  readonly claimedLfg?: boolean;
}

interface ChannelPointsResponse {
  readonly redeemable?: boolean;
  readonly pending?: number;
}

interface TwitchSubResponse {
  readonly subscribeUrl?: string;
  readonly subscribed?: boolean;
  readonly claimed?: boolean;
  readonly monthsClaimed?: number;
  readonly baseAmount?: number;
  readonly pendingMonths?: number;
  readonly tenureAuto?: boolean;
  readonly effectiveTenure?: number;
  readonly nextAmount?: number;
  readonly reason?: string;
}

/** nextAmount includes any catch-up months; baseAmount is the fallback. */
export function resolveTwitchSubAmount(
  value: Pick<TwitchSubResponse, 'baseAmount' | 'nextAmount'>,
): number | null {
  if (typeof value.nextAmount === 'number') return value.nextAmount;
  if (typeof value.baseAmount === 'number') return value.baseAmount;
  return null;
}

interface BalanceResponse {
  readonly balance?: number;
}

interface ClaimResponse {
  readonly granted?: number;
  readonly balance?: number;
}

@Component({
  imports: [RouterLink, DecimalPipe, NgOptimizedImage, SiteHeader],
  selector: 'app-alone-coin',
  styleUrl: './alone-coin.css',
  templateUrl: './alone-coin.html',
  host: {
    '(document:keydown.escape)': 'closeHowto()',
  },
})
export class AloneCoin {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly isBrowser = typeof window !== 'undefined';

  private readonly howtoClose = viewChild<ElementRef<HTMLButtonElement>>('howtoClose');
  private lastFocused: HTMLElement | null = null;

  protected readonly authReady = signal(false);
  protected readonly isLoggedIn = signal(false);
  protected readonly userId = signal<string | null>(null);
  protected readonly twitchLinked = signal(true);
  protected readonly twitchUrl = signal('https://www.twitch.tv/boyalone99');
  protected readonly twitchChatUrl = signal('https://www.twitch.tv/popout/boyalone99/chat?popout=');
  protected readonly youtubeUrl = signal('https://youtube.com/@BoyAlone99Gaming?sub_confirmation=1');
  protected readonly youtubeSubscribed = signal<boolean | null>(null);
  protected readonly youtubeReconnect = signal(false);
  protected readonly twitchClaimed = signal(false);
  protected readonly youtubeClaimed = signal(false);
  protected readonly hasBooster = signal<boolean | null>(null);
  protected readonly hasLfg = signal<boolean | null>(null);
  protected readonly boosterClaimed = signal(false);
  protected readonly lfgClaimed = signal(false);
  protected readonly hasSub = signal<boolean | null>(null);
  protected readonly subClaimed = signal(false);
  protected readonly subUrl = signal('https://www.twitch.tv/subs/boyalone99');
  protected readonly subBaseAmount = signal(200);
  protected readonly subPendingMonths = signal(1);
  protected readonly subNextAmount = signal(200);
  protected readonly channelPending = signal(0);
  protected readonly channelRedeemable = signal(false);
  protected readonly balance = signal<number | null>(null);
  protected readonly checking = signal(false);
  protected readonly claiming = signal<Platform | null>(null);
  protected readonly messages = signal<Readonly<Partial<Record<Platform, TaskMessage>>>>({});
  protected readonly showChannelHowto = signal(false);

  /** Tasks that can be completed once per account. */
  protected readonly oneTimeDone = computed(
    () =>
      [this.twitchClaimed(), this.youtubeClaimed(), this.boosterClaimed(), this.lfgClaimed()].filter(
        (done) => done,
      ).length,
  );

  protected readonly oneTimeTotal = 4;

  private readonly taskAmounts: Readonly<Record<FollowPlatform, number>> = {
    twitch: 100,
    youtube: 100,
    booster: 150,
    lfg: 100,
    twitchsub: 200,
  };

  // Twitch chat popup handle — reused instead of spawning tabs
  private chatPopup: Window | null = null;

  constructor() {
    // Read auth after hydration so the server and first client render match.
    afterNextRender(() => {
      if (!this.isBrowser) return;
      try {
        const saved = localStorage.getItem('user_profile');
        const parsed = saved ? (JSON.parse(saved) as ProfileResponse) : null;
        if (parsed?.id) {
          this.isLoggedIn.set(true);
          this.userId.set(String(parsed.id));
          this.youtubeReconnect.set(!this.getGoogleToken());
          void this.refreshStatus();
        }
      } catch {
        /* ignore malformed cache */
      } finally {
        this.authReady.set(true);
      }
    });

    effect((onCleanup) => {
      if (!this.isBrowser) return;
      const open = this.showChannelHowto();
      this.document.body.style.overflow = open ? 'hidden' : '';
      if (open) {
        window.setTimeout(() => this.howtoClose()?.nativeElement.focus(), 0);
      }
      onCleanup(() => {
        this.document.body.style.overflow = '';
      });
    });
  }

  protected async checkYoutube(): Promise<void> {
    const id = this.userId();
    if (!id) return;
    this.checking.set(true);
    try {
      const token = this.getGoogleToken();
      const query = `userId=${encodeURIComponent(id)}${token ? `&accessToken=${encodeURIComponent(token)}` : ''}`;
      const res = await this.http
        .get<YoutubeFollowResponse>(`${environment.apiUrl}/follow/youtube?${query}`)
        .toPromise();
      if (res?.channelUrl) this.youtubeUrl.set(res.channelUrl);
      this.youtubeSubscribed.set(res?.subscribed === true ? true : res?.subscribed === false ? false : null);
      if (res?.claimed) this.youtubeClaimed.set(true);
      if (res?.reason === 'token_invalid' || res?.needsToken) {
        this.youtubeReconnect.set(true);
      } else if (typeof res?.subscribed === 'boolean') {
        this.youtubeReconnect.set(false);
      }
    } catch {
      this.setMessage('youtube', 'ตรวจสอบสถานะ YouTube ไม่สำเร็จ ลองใหม่อีกครั้ง', false);
    } finally {
      this.checking.set(false);
    }
  }

  protected async followAndCheckYoutube(): Promise<void> {
    if (this.isBrowser) window.open(this.youtubeUrl(), '_blank', 'noopener');
    await this.checkYoutube();
  }

  /** Open Twitch chat in a popup window (OBS-friendly), reuse if already open. */
  protected openTwitchChat(): void {
    if (!this.isBrowser) return;
    const features = 'popup=yes,width=400,height=640,left=120,top=80,resizable=yes,scrollbars=yes';
    const existing = this.chatPopup;
    if (existing && !existing.closed) {
      existing.focus();
      return;
    }
    this.chatPopup = window.open(this.twitchChatUrl(), 'twitch_chat_boyalone99', features);
  }

  protected openChatFromHowto(): void {
    this.closeHowto();
    this.openTwitchChat();
  }

  /**
   * Re-run Google OAuth in link mode. Google access tokens last ~1 hour, so the
   * YouTube task needs a fresh one even when the account is already linked.
   */
  protected reconnectGoogle(): void {
    if (!this.isBrowser) return;
    const id = this.userId();
    const clientId = environment.youtubeClientId;
    if (!id || !clientId || clientId.startsWith('YOUR_')) {
      this.setMessage('youtube', 'ยังไม่ได้ตั้งค่า Google Client ID — แจ้งผู้ดูแลระบบ', false);
      return;
    }
    setPostLoginRedirect('/alone-coin');
    const root = window.location.origin;
    const state = btoa(JSON.stringify({ provider: 'youtube', link: true, linkUserId: id }));
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: `${root}/login/callback`,
      response_type: 'code',
      scope: 'openid email profile https://www.googleapis.com/auth/youtube.readonly',
      state,
    });
    window.location.href = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  protected openHowto(): void {
    if (this.isBrowser) {
      this.lastFocused = this.document.activeElement as HTMLElement | null;
    }
    this.showChannelHowto.set(true);
  }

  protected closeHowto(): void {
    if (!this.showChannelHowto()) return;
    this.showChannelHowto.set(false);
    this.lastFocused?.focus();
  }

  protected async claimChannelPoints(): Promise<void> {
    if (this.claiming()) return;
    const id = this.userId();
    if (!id) {
      this.setMessage('channel', 'กรุณาเข้าสู่ระบบก่อนรับเหรียญ', false);
      return;
    }
    this.claiming.set('channel');
    try {
      const res = await this.http
        .post<ClaimResponse>(`${environment.apiUrl}/claim/channel-points`, { userId: id })
        .toPromise();
      const granted = res?.granted ?? 0;
      if (typeof res?.balance === 'number') this.balance.set(res.balance);
      this.channelRedeemable.set(false);
      this.channelPending.set(0);
      this.setMessage(
        'channel',
        `รับแล้ว +${granted} AC${typeof res?.balance === 'number' ? ` · ยอดคงเหลือ ${res.balance} AC` : ''}`,
        true,
      );
    } catch (error) {
      this.setMessage('channel', this.errorMessage(error, 'รับเหรียญไม่สำเร็จ'), false);
    } finally {
      this.claiming.set(null);
    }
  }

  protected async claim(platform: FollowPlatform): Promise<void> {
    if (this.claiming()) return;
    const id = this.userId();
    if (!id) {
      this.setMessage(platform, 'กรุณาเข้าสู่ระบบก่อนรับเหรียญ', false);
      return;
    }

    this.claiming.set(platform);
    try {
      const body: { userId: string; platform: FollowPlatform; accessToken?: string } = {
        userId: id,
        platform,
      };

      if (platform === 'youtube') {
        const token = this.getGoogleToken();
        if (!token) {
          this.youtubeReconnect.set(true);
          this.setMessage(
            platform,
            'ยังไม่มีการยืนยัน Google — กด “เชื่อม Google ใหม่” แล้วลองอีกครั้ง',
            false,
          );
          return;
        }
        body.accessToken = token;
      }

      const res = await this.http
        .post<ClaimResponse>(`${environment.apiUrl}/claim/follow`, body)
        .toPromise();
      // Normal follow claims omit `granted`; fall back to the published amounts.
      const granted = res?.granted ?? this.taskAmounts[platform];
      if (typeof res?.balance === 'number') this.balance.set(res.balance);

      if (platform === 'twitch') this.twitchClaimed.set(true);
      else if (platform === 'youtube') this.youtubeClaimed.set(true);
      else if (platform === 'booster') this.boosterClaimed.set(true);
      else if (platform === 'lfg') this.lfgClaimed.set(true);
      else {
        this.subClaimed.set(true);
        this.subPendingMonths.set(1);
        this.subNextAmount.set(this.subBaseAmount());
      }

      this.setMessage(
        platform,
        `รับแล้ว +${granted} AC${typeof res?.balance === 'number' ? ` · ยอดคงเหลือ ${res.balance} AC` : ''}`,
        true,
      );
    } catch (error) {
      const text = this.errorMessage(error, 'รับเหรียญไม่สำเร็จ');
      if (platform === 'youtube' && /google|youtube|token/i.test(text)) {
        this.youtubeReconnect.set(true);
      }
      this.setMessage(platform, text, false);
    } finally {
      this.claiming.set(null);
    }
  }

  protected logout(): void {
    if (this.isBrowser) clearLocalAuth();
    this.isLoggedIn.set(false);
    void this.router.navigateByUrl('/login');
  }

  protected messageFor(platform: Platform): TaskMessage | null {
    return this.messages()[platform] ?? null;
  }

  protected isClaiming(platform: Platform): boolean {
    return this.claiming() === platform;
  }

  private setMessage(platform: Platform, text: string, ok: boolean): void {
    this.messages.update((current) => ({ ...current, [platform]: { text, ok } }));
  }

  private getGoogleToken(): string | null {
    if (!this.isBrowser) return null;
    return getGoogleAccessToken();
  }

  private async refreshStatus(): Promise<void> {
    const id = this.userId();
    if (!id) {
      return;
    }
    this.checking.set(true);
    try {
      const token = this.getGoogleToken();
      const [twitch, youtube, roles, channelPoints, sub, balance] = await Promise.allSettled([
        this.http
          .get<TwitchFollowResponse>(`${environment.apiUrl}/follow/twitch?userId=${encodeURIComponent(id)}`)
          .toPromise(),
        this.http
          .get<YoutubeFollowResponse>(
            `${environment.apiUrl}/follow/youtube?userId=${encodeURIComponent(id)}${token ? `&accessToken=${encodeURIComponent(token)}` : ''}`,
          )
          .toPromise(),
        this.http
          .get<DiscordRolesResponse>(`${environment.apiUrl}/discord/roles?userId=${encodeURIComponent(id)}`)
          .toPromise(),
        this.http
          .get<ChannelPointsResponse>(`${environment.apiUrl}/twitch/channel-points?userId=${encodeURIComponent(id)}`)
          .toPromise(),
        this.http
          .get<TwitchSubResponse>(`${environment.apiUrl}/follow/twitchsub?userId=${encodeURIComponent(id)}`)
          .toPromise(),
        this.http
          .get<BalanceResponse>(`${environment.apiUrl}/balance/${encodeURIComponent(id)}`)
          .toPromise(),
      ]);

      if (twitch.status === 'fulfilled' && twitch.value) {
        const value = twitch.value;
        if (value.followUrl) this.twitchUrl.set(value.followUrl);
        if (value.reason === 'twitch_not_linked') {
          this.twitchLinked.set(false);
        } else {
          this.twitchLinked.set(true);
        }
        if (value.claimed) this.twitchClaimed.set(true);
      }

      if (youtube.status === 'fulfilled' && youtube.value) {
        const value = youtube.value;
        if (value.channelUrl) this.youtubeUrl.set(value.channelUrl);
        this.youtubeSubscribed.set(
          value.subscribed === true ? true : value.subscribed === false ? false : null,
        );
        if (value.claimed) this.youtubeClaimed.set(true);
        if (value.reason === 'token_invalid' || value.needsToken) {
          this.youtubeReconnect.set(true);
        } else if (typeof value.subscribed === 'boolean') {
          this.youtubeReconnect.set(false);
        }
      }

      if (roles.status === 'fulfilled' && roles.value) {
        const value = roles.value;
        this.hasBooster.set(value.booster === true);
        this.hasLfg.set(value.lfg === true);
        if (value.claimedBooster) this.boosterClaimed.set(true);
        if (value.claimedLfg) this.lfgClaimed.set(true);
      }

      if (channelPoints.status === 'fulfilled' && channelPoints.value) {
        this.channelRedeemable.set(channelPoints.value.redeemable === true);
        this.channelPending.set(channelPoints.value.pending ?? 0);
      }

      if (sub.status === 'fulfilled' && sub.value) {
        const value = sub.value;
        if (value.subscribeUrl) this.subUrl.set(value.subscribeUrl);
        this.hasSub.set(value.reason === 'twitch_not_linked' ? false : value.subscribed === true);
        if (value.claimed) this.subClaimed.set(true);
        if (typeof value.baseAmount === 'number') this.subBaseAmount.set(value.baseAmount);
        if (typeof value.pendingMonths === 'number' && value.pendingMonths >= 1) {
          this.subPendingMonths.set(value.pendingMonths);
        }
        const nextAmount = resolveTwitchSubAmount(value);
        if (nextAmount !== null) this.subNextAmount.set(nextAmount);
      }

      if (balance.status === 'fulfilled' && typeof balance.value?.balance === 'number') {
        this.balance.set(balance.value.balance);
      }
    } finally {
      this.checking.set(false);
    }
  }

  private errorMessage(error: unknown, fallback: string): string {
    if (typeof error === 'object' && error !== null && 'error' in error) {
      const inner = (error as { error?: { error?: unknown } }).error;
      if (typeof inner?.error === 'string') return inner.error;
    }
    return fallback;
  }
}
