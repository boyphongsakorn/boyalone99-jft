import {
  Component,
  DestroyRef,
  DOCUMENT,
  ElementRef,
  OnInit,
  PLATFORM_ID,
  REQUEST,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DecimalPipe, isPlatformBrowser } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Meta, Title } from '@angular/platform-browser';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  DISCORD_INVITE_URL,
  Reward,
  effectiveRewardCost,
  rewardDiscountCost,
  rewardRequiresDiscordMember,
} from './reward-data';
import { SiteHeader } from '../site-header/site-header';
import { ClaimAlert } from '../claim-alert/claim-alert';
import { clearLocalAuth, setPostLoginRedirect, startDiscordLogin } from '../auth-session';
import { TWITCH_LIVE_DELAY_WARNING, TwitchLiveService } from '../twitch-live.service';

interface UserProfile {
  readonly id?: string | number;
  readonly email?: string | null;
  readonly epic_username?: string | null;
  readonly warframe_ign?: string | null;
  readonly slap_em_up_uid?: string | null;
}

interface BalanceResponse {
  readonly balance?: number;
}

interface ClaimResponse {
  readonly balance?: number;
}

interface RedemptionRow {
  readonly reward_id?: number | string;
  readonly status?: string | null;
}

interface SettingsResponse {
  readonly claim_enabled?: boolean;
}

type ContactType = 'email' | 'epic_id' | 'warframe_ign' | 'slap_em_up_uid';

function apiErrorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'error' in error) {
    const body = (error as { error?: unknown }).error;
    if (typeof body === 'object' && body !== null && 'error' in body) {
      const message = (body as { error?: unknown }).error;
      if (typeof message === 'string' && message.length > 0) {
        return message;
      }
    }
    if (typeof body === 'string' && body.length > 0) {
      return body;
    }
  }
  return 'การแลกรางวัลล้มเหลว';
}

@Component({
  imports: [DecimalPipe, FormsModule, RouterLink, SiteHeader, ClaimAlert],
  selector: 'app-reward-detail',
  styleUrl: './reward-detail.css',
  templateUrl: './reward-detail.html',
  host: {
    '(document:keydown.escape)': 'onEscape()',
  },
})
export class RewardDetail implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly document = inject(DOCUMENT);
  private readonly request = inject(REQUEST, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly twitchLive = inject(TwitchLiveService);

  private readonly modalClose = viewChild<ElementRef<HTMLButtonElement>>('modalClose');
  private lastFocused: HTMLElement | null = null;

  private readonly origin = this.resolveOrigin();
  private readonly initialReward =
    (this.route.snapshot.data['reward'] as Reward | null | undefined) ?? null;

  protected readonly reward = signal<Reward | null>(this.initialReward);
  protected readonly isLoggedIn = signal(false);
  protected readonly balance = signal(0);
  protected readonly claimEnabled = signal(false);
  protected readonly claimedIds = signal<ReadonlySet<number>>(new Set());
  protected readonly profileEmail = signal<string | null>(null);
  protected readonly profileEpic = signal<string | null>(null);
  protected readonly profileWarframe = signal<string | null>(null);
  protected readonly profileSlapEmUpUid = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected readonly copied = signal(false);
  protected readonly canNativeShare = signal(false);
  protected readonly discordMember = signal<boolean | null>(null);
  protected readonly discordInviteUrl = DISCORD_INVITE_URL;
  protected readonly contactPrompt = signal<{
    reward: Reward;
    rewardTitle: string;
    type: ContactType;
  } | null>(null);
  protected readonly contactValue = signal('');
  protected readonly contactSaving = signal(false);
  protected readonly contactError = signal<string | null>(null);
  protected readonly discordPrompt = signal<{ rewardTitle: string } | null>(null);
  protected readonly claimConfirm = signal<{ reward: Reward; message: string } | null>(null);

  protected readonly shareUrl = computed(() => {
    const reward = this.reward();
    return reward ? `${this.origin}/reward/${reward.id}` : this.origin;
  });

  protected readonly shareMessage = computed(() => {
    const reward = this.reward();
    if (!reward) return 'BoyAlone99 Community';
    const cost = effectiveRewardCost(reward);
    return cost <= 0
      ? `แลก "${reward.title}" ฟรี`
      : `แลก "${reward.title}" ด้วย ${cost.toLocaleString()} Alone Coin`;
  });

  protected readonly twitterHref = computed(
    () =>
      `https://twitter.com/intent/tweet?text=${encodeURIComponent(this.shareMessage())}&url=${encodeURIComponent(this.shareUrl())}`,
  );

  protected readonly facebookHref = computed(
    () => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(this.shareUrl())}`,
  );

  protected readonly lineHref = computed(
    () =>
      `https://social-plugins.line.me/lineit/share?url=${encodeURIComponent(this.shareUrl())}&text=${encodeURIComponent(this.shareMessage())}`,
  );

  constructor() {
    // Set after the first render so hydration matches the server markup.
    afterNextRender(() => {
      this.canNativeShare.set(typeof navigator !== 'undefined' && typeof navigator.share === 'function');
    });

    effect((onCleanup) => {
      if (!this.isBrowser) return;
      const prompt = this.contactPrompt();
      const discordPrompt = this.discordPrompt();
      const confirm = this.claimConfirm();
      this.document.body.style.overflow = prompt || discordPrompt || confirm ? 'hidden' : '';
      if (prompt || discordPrompt) {
        window.setTimeout(() => this.modalClose()?.nativeElement.focus(), 0);
      }
      onCleanup(() => {
        this.document.body.style.overflow = '';
      });
    });
  }

  ngOnInit(): void {
    this.route.data.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((data) => {
      const reward = (data['reward'] as Reward | null | undefined) ?? null;
      this.reward.set(reward);
      this.notice.set(null);
      if (reward) {
        this.applyMeta(reward);
      } else {
        this.applyMissingMeta();
      }
      void this.refreshLiveState();
    });
  }

  private resolveOrigin(): string {
    if (this.request) {
      try {
        return new URL(this.request.url).origin;
      } catch {
        /* fall through to document origin */
      }
    }
    try {
      return this.document.location?.origin ?? '';
    } catch {
      return '';
    }
  }

  private applyMeta(reward: Reward): void {
    const url = `${this.origin}/reward/${reward.id}`;
    const cost = effectiveRewardCost(reward);
    const title =
      cost <= 0
        ? `${reward.title} — ฟรี`
        : `${reward.title} — แลกด้วย ${cost.toLocaleString()} Alone Coin`;
    const description = reward.description;
    const image = `${this.origin}/icon-1.png`;

    this.title.setTitle(`${title} | BoyAlone99 Community`);
    this.meta.updateTag({ name: 'description', content: description });
    this.meta.updateTag({ property: 'og:type', content: 'article' });
    this.meta.updateTag({ property: 'og:site_name', content: 'BoyAlone99 Community' });
    this.meta.updateTag({ property: 'og:title', content: title });
    this.meta.updateTag({ property: 'og:description', content: description });
    this.meta.updateTag({ property: 'og:url', content: url });
    this.meta.updateTag({ property: 'og:image', content: image });
    this.meta.updateTag({ name: 'twitter:card', content: 'summary' });
    this.meta.updateTag({ name: 'twitter:title', content: title });
    this.meta.updateTag({ name: 'twitter:description', content: description });
    this.meta.updateTag({ name: 'twitter:image', content: image });
    this.setCanonical(url);
  }

  private applyMissingMeta(): void {
    const title = 'ไม่พบของรางวัลนี้ | BoyAlone99 Community';
    this.title.setTitle(title);
    this.meta.updateTag({ name: 'description', content: 'ของรางวัลนี้อาจถูกนำออกหรือปิดใช้งานแล้ว' });
    this.meta.updateTag({ property: 'og:title', content: title });
    this.meta.updateTag({ property: 'og:description', content: 'ของรางวัลนี้อาจถูกนำออกหรือปิดใช้งานแล้ว' });
    this.meta.updateTag({ name: 'robots', content: 'noindex' });
  }

  private setCanonical(url: string): void {
    let link = this.document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) {
      link = this.document.createElement('link');
      link.rel = 'canonical';
      this.document.head.appendChild(link);
    }
    link.href = url;
  }

  private readUser(): UserProfile | null {
    if (!this.isBrowser) return null;
    const raw = localStorage.getItem('user_profile');
    if (!raw) return null;
    try {
      return JSON.parse(raw) as UserProfile;
    } catch {
      return null;
    }
  }

  private async refreshLiveState(): Promise<void> {
    await this.fetchSettings();
    if (!this.isBrowser) return;

    const user = this.readUser();
    if (!user?.id) {
      this.isLoggedIn.set(false);
      return;
    }

    this.isLoggedIn.set(true);
    await Promise.allSettled([
      this.fetchBalance(user.id),
      this.fetchRedemptions(user.id),
      this.fetchProfile(user.id),
      this.fetchDiscordMembership(user.id),
    ]);
  }

  private async fetchDiscordMembership(
    userId: string | number,
    force = false,
  ): Promise<boolean | null> {
    if (!force) {
      const cached = this.discordMember();
      if (cached !== null) return cached;
    }
    try {
      const res = await firstValueFrom(
        this.http.get<{ inGuild?: boolean }>(
          `${environment.apiUrl}/discord/membership?userId=${encodeURIComponent(String(userId))}`,
        ),
      );
      const member = res?.inGuild === true;
      this.discordMember.set(member);
      return member;
    } catch {
      return null;
    }
  }

  private async fetchSettings(): Promise<void> {
    try {
      const settings = await firstValueFrom(
        this.http.get<SettingsResponse>(`${environment.apiUrl}/settings`),
      );
      this.claimEnabled.set(settings?.claim_enabled === true);
    } catch {
      this.claimEnabled.set(false);
    }
  }

  private async fetchBalance(userId: string | number): Promise<void> {
    try {
      const response = await firstValueFrom(
        this.http.get<BalanceResponse>(`${environment.apiUrl}/balance/${encodeURIComponent(String(userId))}`),
      );
      if (typeof response?.balance === 'number') {
        this.balance.set(response.balance);
      }
    } catch {
      /* keep the current balance */
    }
  }

  private async fetchRedemptions(userId: string | number): Promise<void> {
    try {
      const rows = await firstValueFrom(
        this.http.get<RedemptionRow[]>(
          `${environment.apiUrl}/users/${encodeURIComponent(String(userId))}/redemptions`,
        ),
      );
      if (Array.isArray(rows)) {
        const ids = rows
          .filter((row) => (row.status || '') !== 'rolled_back')
          .map((row) => Number(row.reward_id))
          .filter((id) => Number.isInteger(id));
        this.claimedIds.set(new Set(ids));
      }
    } catch {
      /* button stays available until the backend rejects */
    }
  }

  private async fetchProfile(userId: string | number): Promise<void> {
    try {
      const profile = await firstValueFrom(
        this.http.get<UserProfile>(`${environment.apiUrl}/users/${encodeURIComponent(String(userId))}`),
      );
      this.profileEmail.set(profile?.email ?? null);
      this.profileEpic.set(profile?.epic_username ?? null);
      this.profileWarframe.set(profile?.warframe_ign ?? null);
      this.profileSlapEmUpUid.set(profile?.slap_em_up_uid ?? null);
    } catch {
      /* leave existing values */
    }
  }

  protected isClaimable(reward: Reward): boolean {
    return reward.claimable === undefined || reward.claimable === 1 || reward.claimable === true;
  }

  protected discountCost(reward: Reward): number | null {
    return rewardDiscountCost(reward);
  }

  protected effectiveCost(reward: Reward): number {
    return effectiveRewardCost(reward);
  }

  protected isFree(reward: Reward): boolean {
    return this.effectiveCost(reward) <= 0;
  }

  protected costAriaLabel(reward: Reward): string {
    const cost = this.effectiveCost(reward);
    const price = cost <= 0 ? 'ฟรี' : `${cost} Alone Coin`;
    if (this.discountCost(reward) !== null) {
      return `ราคาลด ${price} จากราคาเต็ม ${reward.cost} Alone Coin`;
    }
    return `ราคา ${price}`;
  }

  protected shortfall(reward: Reward): number {
    return Math.max(0, this.effectiveCost(reward) - this.balance());
  }

  protected alreadyClaimed(reward: Reward): boolean {
    return (
      (reward.one_per_user === 1 || reward.one_per_user === true) && this.claimedIds().has(reward.id)
    );
  }

  protected isClaimDisabled(reward: Reward): boolean {
    if (reward.stock <= 0) return true;
    if (!this.isClaimable(reward)) return true;
    if (!this.isLoggedIn()) return false;
    return !this.claimEnabled() || this.alreadyClaimed(reward);
  }

  protected claimLabel(reward: Reward): string {
    if (reward.stock <= 0) return 'ของหมด';
    if (!this.isClaimable(reward)) return 'ยังไม่เปิดให้รับ';
    if (!this.isLoggedIn()) {
      return this.requiresDiscordMember(reward) ? 'เข้าสู่ระบบด้วย Discord' : 'ล็อกอินเพื่อรับ';
    }
    if (!this.claimEnabled()) return 'ยังไม่เปิดให้รับ';
    if (this.alreadyClaimed(reward)) return this.isFree(reward) ? 'รับแล้ว' : 'แลกแล้ว';
    return this.isFree(reward) ? 'รับฟรี' : 'แลกเลย';
  }

  protected claimAlert(reward: Reward): string {
    const enabled =
      reward.pre_claim_alert_enabled === 1 || reward.pre_claim_alert_enabled === true;
    return enabled ? (reward.pre_claim_alert_message ?? '').trim() : '';
  }

  protected needsEmail(reward: Reward): boolean {
    return reward.contact_type === 'email';
  }

  protected needsEpic(reward: Reward): boolean {
    return reward.contact_type === 'epic_id';
  }

  protected needsWarframe(reward: Reward): boolean {
    return reward.contact_type === 'warframe_ign';
  }

  protected needsSlapEmUp(reward: Reward): boolean {
    return reward.contact_type === 'slap_em_up_uid';
  }

  protected missingEmail(reward: Reward): boolean {
    return this.needsEmail(reward) && this.isLoggedIn() && !this.profileEmail();
  }

  protected missingEpic(reward: Reward): boolean {
    return this.needsEpic(reward) && this.isLoggedIn() && !this.profileEpic();
  }

  protected missingWarframe(reward: Reward): boolean {
    return this.needsWarframe(reward) && this.isLoggedIn() && !this.profileWarframe();
  }

  protected missingSlapEmUp(reward: Reward): boolean {
    return this.needsSlapEmUp(reward) && this.isLoggedIn() && !this.profileSlapEmUpUid();
  }

  protected requiresDiscordMember(reward: Reward): boolean {
    return rewardRequiresDiscordMember(reward);
  }

  protected missingDiscordMember(reward: Reward): boolean {
    return (
      this.requiresDiscordMember(reward) &&
      this.isLoggedIn() &&
      this.discordMember() === false
    );
  }

  protected contactLabel(type: ContactType): string {
    if (type === 'email') return 'Email';
    if (type === 'epic_id') return 'Epic Games ID';
    if (type === 'warframe_ign') return 'Warframe IGN';
    return "Slap 'em UP! UID";
  }

  protected contactAdvice(type: ContactType): string {
    if (type === 'email') {
      return 'รางวัลนี้จะส่งผ่าน Email — กรอกอีเมลด้านล่างแล้วกดแลกเลย';
    }
    if (type === 'epic_id') {
      return 'รางวัลนี้จะส่งผ่าน Epic Games — กรอก Epic ID ด้านล่างแล้วกดแลกเลย (แอด BoyAlone99 ล่วงหน้า 3 วัน)';
    }
    if (type === 'warframe_ign') {
      return 'รางวัลนี้จะส่งผ่านในเกม Warframe — กรอกชื่อในเกม (IGN) ด้านล่างแล้วกดแลกเลย';
    }
    return "รางวัลนี้จะส่งผ่าน Slap 'em UP! — กรอก UID ด้านล่างแล้วกดแลกเลย";
  }

  protected contactInputType(type: ContactType): string {
    return type === 'email' ? 'email' : 'text';
  }

  protected contactPlaceholder(type: ContactType): string {
    if (type === 'email') return 'name@example.com';
    if (type === 'epic_id') return 'Epic Games ID';
    if (type === 'warframe_ign') return 'ชื่อในเกม Warframe (IGN)';
    return "Slap 'em UP! UID";
  }

  protected async onClaimClick(reward: Reward): Promise<void> {
    if (!this.isLoggedIn()) {
      const back = `/reward/${reward.id}`;
      if (rewardRequiresDiscordMember(reward) && startDiscordLogin(back)) return;
      if (this.isBrowser) {
        try {
          setPostLoginRedirect(back);
        } catch {
          /* ignore storage failures */
        }
      }
      await this.router.navigateByUrl('/login');
      return;
    }
    if (rewardRequiresDiscordMember(reward)) {
      const user = this.readUser();
      const member = user?.id ? await this.fetchDiscordMembership(user.id, true) : null;
      if (member === false) {
        this.openDiscordPrompt(reward.title);
        return;
      }
    }
    const confirmMessage = await this.claimConfirmMessage(reward);
    if (confirmMessage) {
      this.openClaimConfirm(reward, confirmMessage);
      return;
    }
    await this.redeem(reward);
  }

  private async claimConfirmMessage(reward: Reward): Promise<string> {
    const parts: string[] = [];
    if (await this.twitchLive.isBoyaloneLiveNow()) {
      parts.push(TWITCH_LIVE_DELAY_WARNING);
    }
    const alertMessage = this.claimAlert(reward);
    if (alertMessage) parts.push(alertMessage);
    return parts.join('\n\n');
  }

  private openClaimConfirm(reward: Reward, message: string): void {
    if (this.isBrowser) {
      this.lastFocused = this.document.activeElement as HTMLElement | null;
    }
    this.claimConfirm.set({ reward, message });
  }

  protected confirmClaim(): void {
    const pending = this.claimConfirm();
    if (!pending) return;
    this.claimConfirm.set(null);
    void this.redeem(pending.reward);
  }

  protected cancelClaim(): void {
    if (!this.claimConfirm()) return;
    this.claimConfirm.set(null);
    this.lastFocused?.focus();
  }

  protected onEscape(): void {
    if (this.claimConfirm()) {
      this.cancelClaim();
      return;
    }
    if (this.discordPrompt()) {
      this.closeDiscordPrompt();
      return;
    }
    this.closeContactPrompt();
  }

  private async redeem(reward: Reward): Promise<void> {
    if (!this.isClaimable(reward)) {
      this.notice.set('รางวัลนี้ยังไม่เปิดให้แลก');
      return;
    }
    if (this.alreadyClaimed(reward)) {
      this.notice.set('คุณแลกของรางวัลนี้ไปแล้ว (จำกัด 1 ครั้งต่อคน)');
      return;
    }
    if (!this.claimEnabled()) {
      this.notice.set('ตอนนี้ปิดระบบแลกของรางวัลชั่วคราว');
      return;
    }
    if (reward.stock <= 0) {
      this.notice.set('ของรางวัลนี้หมดแล้ว');
      return;
    }
    if (!this.isFree(reward) && this.balance() < this.effectiveCost(reward)) {
      this.notice.set('Alone Coin ยังไม่พอสำหรับรางวัลนี้');
      return;
    }

    const user = this.readUser();
    if (!user?.id) return;

    if (reward.contact_type) {
      try {
        const profile = await firstValueFrom(
          this.http.get<UserProfile>(`${environment.apiUrl}/users/${encodeURIComponent(String(user.id))}`),
        );
        this.profileEmail.set(profile?.email ?? null);
        this.profileEpic.set(profile?.epic_username ?? null);
        this.profileWarframe.set(profile?.warframe_ign ?? null);
        this.profileSlapEmUpUid.set(profile?.slap_em_up_uid ?? null);

        if (reward.contact_type === 'email' && !profile?.email) {
          this.openContactPrompt(reward, 'email');
          return;
        }
        if (reward.contact_type === 'epic_id' && !profile?.epic_username) {
          this.openContactPrompt(reward, 'epic_id');
          return;
        }
        if (reward.contact_type === 'warframe_ign' && !profile?.warframe_ign) {
          this.openContactPrompt(reward, 'warframe_ign');
          return;
        }
        if (reward.contact_type === 'slap_em_up_uid' && !profile?.slap_em_up_uid) {
          this.openContactPrompt(reward, 'slap_em_up_uid');
          return;
        }
      } catch {
        this.notice.set('ไม่สามารถตรวจสอบข้อมูลโปรไฟล์ได้ ลองใหม่อีกครั้ง');
        return;
      }
    }

    try {
      const response = await firstValueFrom(
        this.http.post<ClaimResponse>(`${environment.apiUrl}/redeem`, {
          userId: user.id,
          rewardId: reward.id,
        }),
      );

      if (typeof response?.balance === 'number') {
        this.balance.set(response.balance);
      }
      this.reward.update((current) =>
        current && current.id === reward.id
          ? { ...current, stock: Math.max(0, current.stock - 1) }
          : current,
      );
      if (reward.one_per_user === 1 || reward.one_per_user === true) {
        this.claimedIds.update((ids) => new Set([...ids, reward.id]));
      }
      this.notice.set(`แลกรางวัล ${reward.title} สำเร็จแล้ว! กำลังดำเนินการจัดส่ง`);
    } catch (error) {
      this.notice.set(apiErrorMessage(error));
    }
  }

  private openContactPrompt(reward: Reward, type: ContactType): void {
    if (this.isBrowser) {
      this.lastFocused = this.document.activeElement as HTMLElement | null;
    }
    this.contactValue.set('');
    this.contactError.set(null);
    this.contactSaving.set(false);
    this.contactPrompt.set({ reward, rewardTitle: reward.title, type });
  }

  protected async saveContactAndClaim(): Promise<void> {
    const prompt = this.contactPrompt();
    if (!prompt || this.contactSaving()) return;
    const value = this.contactValue().trim();
    if (!value) {
      this.contactError.set(`กรุณากรอก ${this.contactLabel(prompt.type)}`);
      return;
    }
    if (prompt.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      this.contactError.set('รูปแบบอีเมลไม่ถูกต้อง');
      return;
    }
    const user = this.readUser();
    if (!user?.id) {
      this.contactError.set('ไม่พบข้อมูลผู้ใช้ กรุณาเข้าสู่ระบบใหม่');
      return;
    }
    this.contactSaving.set(true);
    this.contactError.set(null);
    try {
      await firstValueFrom(
        this.http.put(`${environment.apiUrl}/users/${encodeURIComponent(String(user.id))}`, {
          email: prompt.type === 'email' ? value : (this.profileEmail() ?? ''),
          epic_username: prompt.type === 'epic_id' ? value : (this.profileEpic() ?? ''),
          warframe_ign: prompt.type === 'warframe_ign' ? value : (this.profileWarframe() ?? ''),
          slap_em_up_uid:
            prompt.type === 'slap_em_up_uid' ? value : (this.profileSlapEmUpUid() ?? ''),
        }),
      );
      if (prompt.type === 'email') this.profileEmail.set(value);
      else if (prompt.type === 'epic_id') this.profileEpic.set(value);
      else if (prompt.type === 'warframe_ign') this.profileWarframe.set(value);
      else this.profileSlapEmUpUid.set(value);
      this.contactPrompt.set(null);
      this.contactValue.set('');
      this.contactSaving.set(false);
      await this.redeem(prompt.reward);
    } catch {
      this.contactError.set('บันทึกข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง');
      this.contactSaving.set(false);
    }
  }

  protected closeContactPrompt(): void {
    if (!this.contactPrompt() || this.contactSaving()) return;
    this.contactPrompt.set(null);
    this.contactValue.set('');
    this.contactError.set(null);
    this.lastFocused?.focus();
  }

  private openDiscordPrompt(rewardTitle: string): void {
    if (this.isBrowser) {
      this.lastFocused = this.document.activeElement as HTMLElement | null;
    }
    this.discordPrompt.set({ rewardTitle });
  }

  protected closeDiscordPrompt(): void {
    if (!this.discordPrompt()) return;
    this.discordPrompt.set(null);
    this.lastFocused?.focus();
  }

  protected async copyShareLink(): Promise<void> {
    const url = this.shareUrl();
    try {
      await navigator.clipboard.writeText(url);
      this.markCopied();
    } catch {
      this.notice.set('คัดลอกลิงก์ไม่สำเร็จ กรุณาคัดลอกลิงก์ด้านล่างด้วยตัวเอง');
    }
  }

  protected async shareNative(): Promise<void> {
    const reward = this.reward();
    if (!reward) return;
    try {
      await navigator.share({
        title: reward.title,
        text: this.shareMessage(),
        url: this.shareUrl(),
      });
    } catch {
      /* user cancelled the share sheet */
    }
  }

  private markCopied(): void {
    this.copied.set(true);
    if (this.isBrowser) {
      window.setTimeout(() => this.copied.set(false), 2000);
    }
  }

  protected logout(): void {
    if (this.isBrowser) clearLocalAuth();
    this.isLoggedIn.set(false);
    void this.router.navigateByUrl('/login');
  }
}
