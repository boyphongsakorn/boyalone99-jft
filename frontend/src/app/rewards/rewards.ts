import {
  Component,
  DOCUMENT,
  ElementRef,
  OnInit,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import {
  DISCORD_INVITE_URL,
  Reward,
  effectiveRewardCost,
  rewardDiscountCost,
  rewardRequiresDiscordMember,
} from '../reward-detail/reward-data';
import { SiteHeader } from '../site-header/site-header';
import { ClaimAlert } from '../claim-alert/claim-alert';
import { clearLocalAuth, setPostLoginRedirect, startDiscordLogin } from '../auth-session';
import { TWITCH_LIVE_DELAY_WARNING, TwitchLiveService } from '../twitch-live.service';

type ContactType = 'email' | 'epic_id' | 'warframe_ign' | 'slap_em_up_uid';
type ClaimState = 'ready' | 'login' | 'short' | 'claimed' | 'soldout' | 'closed';

@Component({
  imports: [DecimalPipe, RouterLink, FormsModule, SiteHeader, ClaimAlert],
  selector: 'app-rewards',
  styleUrl: './rewards.css',
  templateUrl: './rewards.html',
  host: {
    '(document:keydown.escape)': 'onEscape()',
  },
})
export class Rewards implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly twitchLive = inject(TwitchLiveService);
  private readonly isBrowser = typeof window !== 'undefined';

  private readonly modalClose = viewChild<ElementRef<HTMLButtonElement>>('modalClose');
  private lastFocused: HTMLElement | null = null;

  protected readonly isLoggedIn = signal(false);
  protected readonly balance = signal(0);
  protected readonly notice = signal<string | null>(null);
  protected readonly rewards = signal<readonly Reward[]>([]);
  protected readonly loading = signal(true);
  protected readonly claimEnabled = signal(false);
  protected readonly searchQuery = signal('');
  protected readonly affordableOnly = signal(false);
  protected readonly profileEmail = signal<string | null>(null);
  protected readonly profileEpic = signal<string | null>(null);
  protected readonly profileWarframe = signal<string | null>(null);
  protected readonly profileSlapEmUpUid = signal<string | null>(null);
  protected readonly claimedIds = signal<ReadonlySet<number>>(new Set());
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

  protected readonly filteredRewards = computed(() => {
    const query = this.searchQuery().toLowerCase().trim();
    let list = this.rewards();

    if (query) {
      list = list.filter((reward) => {
        const haystack = [
          reward.title,
          reward.description,
          reward.contact_type ? this.contactTag(reward.contact_type) : '',
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(query);
      });
    }

    if (this.affordableOnly()) {
      list = list.filter((reward) => this.canRedeemNow(reward));
    }

    return list;
  });

  constructor() {
    // Read auth after hydration so the server and first client render match.
    afterNextRender(() => {
      if (!this.isBrowser) return;
      const user = localStorage.getItem('user_profile');
      if (!user) return;
      this.isLoggedIn.set(true);
      void this.loadUserData();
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

  private async loadUserData(): Promise<void> {
    await Promise.allSettled([
      this.fetchBalance(),
      this.fetchProfileContact(),
      this.fetchRedemptions(),
      this.fetchDiscordMembership(),
    ]);
  }

  private async fetchDiscordMembership(force = false): Promise<boolean | null> {
    if (!this.isBrowser) return null;
    if (!force) {
      const cached = this.discordMember();
      if (cached !== null) return cached;
    }
    const raw = localStorage.getItem('user_profile');
    if (!raw) return null;
    let userId: string | null = null;
    try {
      userId = JSON.parse(raw).id || null;
    } catch {
      return null;
    }
    if (!userId) return null;
    try {
      const res = await this.http
        .get<{ inGuild?: boolean }>(
          `${environment.apiUrl}/discord/membership?userId=${encodeURIComponent(userId)}`,
        )
        .toPromise();
      const member = res?.inGuild === true;
      this.discordMember.set(member);
      return member;
    } catch {
      return null;
    }
  }

  async ngOnInit() {
    if (typeof window === 'undefined') return;
    this.loading.set(true);
    // Cache-bust so F5/refresh never serves a stale prerendered response
    const bust = `t=${Date.now()}`;
    // Fetch independently — one failing should not block the other.
    const [rewardsResult, settingsResult] = await Promise.allSettled([
      this.http.get<Reward[]>(`${environment.apiUrl}/rewards?${bust}`).toPromise(),
      this.http.get<{ claim_enabled: boolean }>(`${environment.apiUrl}/settings?${bust}`).toPromise(),
    ]);

    if (rewardsResult.status === 'fulfilled' && rewardsResult.value) {
      this.rewards.set(
        rewardsResult.value.filter(
          (reward) =>
            reward.enabled === undefined || reward.enabled === 1 || reward.enabled === true,
        ),
      );
    } else {
      console.error('Failed to fetch rewards', rewardsResult);
      this.notice.set('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ — ลองอีกครั้งภายหลัง');
    }

    if (settingsResult.status === 'fulfilled') {
      this.claimEnabled.set(settingsResult.value?.claim_enabled === true);
    } else {
      console.error('Failed to fetch settings', settingsResult);
      this.claimEnabled.set(false);
    }

    this.loading.set(false);
  }

  private async fetchRedemptions() {
    if (typeof window === 'undefined') return;
    const raw = localStorage.getItem('user_profile');
    if (!raw) return;
    let userId: string | null = null;
    try {
      userId = JSON.parse(raw).id || null;
    } catch {
      return;
    }
    if (!userId) return;
    try {
      const redemptions = await this.http
        .get<{ reward_id?: number | string; status?: string | null }[]>(
          `${environment.apiUrl}/users/${encodeURIComponent(userId)}/redemptions?t=${Date.now()}`,
        )
        .toPromise();
      if (Array.isArray(redemptions)) {
        const ids = redemptions
          .filter((row) => (row.status || '') !== 'rolled_back')
          .map((row) => Number(row.reward_id))
          .filter((id) => Number.isInteger(id));
        this.claimedIds.set(new Set(ids));
      }
    } catch {
      /* button stays enabled until the backend rejects */
    }
  }

  async fetchProfileContact() {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem('user_profile');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed?.id) return;
      const profile = await this.http
        .get<{
          email?: string | null;
          epic_username?: string | null;
          warframe_ign?: string | null;
          slap_em_up_uid?: string | null;
        }>(`${environment.apiUrl}/users/${encodeURIComponent(parsed.id)}`)
        .toPromise();
      this.profileEmail.set(profile?.email || null);
      this.profileEpic.set(profile?.epic_username || null);
      this.profileWarframe.set(profile?.warframe_ign || null);
      this.profileSlapEmUpUid.set(profile?.slap_em_up_uid || null);
    } catch (e) {
      console.error('Failed to fetch profile contact', e);
    }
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

  async fetchBalance() {
    if (typeof window === 'undefined') return;
    const user = localStorage.getItem('user_profile');
    if (!user) return;

    try {
      const parsed = JSON.parse(user);
      const response = await this.http
        .get<{ balance?: number }>(`${environment.apiUrl}/balance/${parsed.id}`)
        .toPromise();
      if (response && typeof response.balance === 'number') {
        this.balance.set(response.balance);
      }
    } catch (e) {
      console.error('Failed to fetch balance', e);
    }
  }

  protected isClaimable(reward: Reward): boolean {
    return reward.claimable === undefined || reward.claimable === 1 || reward.claimable === true;
  }

  protected alreadyClaimed(reward: Reward): boolean {
    return this.isOnePerUser(reward) && this.claimedIds().has(reward.id);
  }

  protected isOnePerUser(reward: Reward): boolean {
    return reward.one_per_user === 1 || reward.one_per_user === true;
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

  protected claimAriaLabel(reward: Reward): string {
    const cost = this.effectiveCost(reward);
    return cost <= 0
      ? `แลก ${reward.title} ฟรี`
      : `แลก ${reward.title} ด้วย ${cost} Alone Coin`;
  }

  protected canRedeemNow(reward: Reward): boolean {
    return (
      this.claimEnabled() &&
      this.isClaimable(reward) &&
      !this.alreadyClaimed(reward) &&
      this.isLoggedIn() &&
      reward.stock > 0 &&
      this.balance() >= this.effectiveCost(reward)
    );
  }

  protected shortfall(reward: Reward): number {
    return Math.max(0, this.effectiveCost(reward) - this.balance());
  }

  protected claimState(reward: Reward): ClaimState {
    if (reward.enabled === 0 || reward.enabled === false) return 'closed';
    if (reward.stock <= 0) return 'soldout';
    if (this.alreadyClaimed(reward)) return 'claimed';
    if (!this.isClaimable(reward) || !this.claimEnabled()) return 'closed';
    if (!this.isLoggedIn()) return 'login';
    if (this.balance() < this.effectiveCost(reward)) return 'short';
    return 'ready';
  }

  protected contactTag(type: ContactType): string {
    if (type === 'email') return 'อีเมล';
    if (type === 'epic_id') return 'Epic ID';
    if (type === 'warframe_ign') return 'Warframe IGN';
    return "Slap 'em UP! UID";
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

  protected toggleAffordable(): void {
    this.affordableOnly.update((value) => !value);
  }

  protected clearFilters(): void {
    this.searchQuery.set('');
    this.affordableOnly.set(false);
  }

  protected async onClaimClick(reward: Reward): Promise<void> {
    // Discord-only rewards need a Discord account to verify guild membership.
    if (!this.isLoggedIn()) {
      const back = this.router.url || '/';
      if (rewardRequiresDiscordMember(reward) && startDiscordLogin(back)) return;
      setPostLoginRedirect(back);
      this.router.navigateByUrl('/login');
      return;
    }
    if (rewardRequiresDiscordMember(reward)) {
      const member = await this.fetchDiscordMembership(true);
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

  protected async redeem(reward: Reward): Promise<void> {
    if (reward.enabled === 0 || reward.enabled === false) {
      this.notice.set('รางวัลนี้ปิดให้แลกชั่วคราว');
      return;
    }
    if (reward.claimable === 0 || reward.claimable === false) {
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
    if (!this.isLoggedIn()) {
      return;
    }

    if (!this.canRedeemNow(reward)) {
      this.notice.set(
        this.isFree(reward) ? 'ยังไม่สามารถรับรางวัลนี้ได้' : 'Alone Coin ยังไม่พอสำหรับรางวัลนี้',
      );
      return;
    }

    if (reward.contact_type) {
      const raw = localStorage.getItem('user_profile') || '{}';
      let user: { id?: string } = {};
      try {
        user = JSON.parse(raw);
      } catch {
        user = {};
      }
      // Always verify against DB (localStorage email is stale / OAuth-cached)
      try {
        const profile = await this.http
          .get<{
            email?: string | null;
            epic_username?: string | null;
            warframe_ign?: string | null;
            slap_em_up_uid?: string | null;
          }>(`${environment.apiUrl}/users/${encodeURIComponent(String(user.id))}`)
          .toPromise();
        this.profileEmail.set(profile?.email || null);
        this.profileEpic.set(profile?.epic_username || null);
        this.profileWarframe.set(profile?.warframe_ign || null);
        this.profileSlapEmUpUid.set(profile?.slap_em_up_uid || null);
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
      } catch (e) {
        this.notice.set('ไม่สามารถตรวจสอบข้อมูลโปรไฟล์ได้ ลองใหม่อีกครั้ง');
        return;
      }
    }

    try {
      const user = JSON.parse(localStorage.getItem('user_profile') || '{}');
      const res = await this.http
        .post<{ balance: number }>(`${environment.apiUrl}/redeem`, {
          userId: user.id,
          rewardId: reward.id,
        })
        .toPromise();

      if (res && typeof res.balance === 'number') {
        this.balance.set(res.balance);
      }
      // Update local stock so the card shows the new count immediately
      this.rewards.set(
        this.rewards().map((row) =>
          row.id === reward.id ? { ...row, stock: Math.max(0, row.stock - 1) } : row,
        ),
      );
      if (this.isOnePerUser(reward)) {
        this.claimedIds.update((ids) => new Set([...ids, reward.id]));
      }
      this.notice.set(`แลกรางวัล ${reward.title} สำเร็จแล้ว! กำลังดำเนินการจัดส่ง`);
    } catch (e) {
      const message =
        typeof e === 'object' && e !== null && 'error' in e
          ? (e as { error?: { error?: string } }).error?.error
          : undefined;
      this.notice.set(message || 'การแลกรางวัลล้มเหลว');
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
    const raw = localStorage.getItem('user_profile') || '{}';
    let userId = '';
    try {
      userId = String(JSON.parse(raw).id || '');
    } catch {
      userId = '';
    }
    if (!userId) {
      this.contactError.set('ไม่พบข้อมูลผู้ใช้ กรุณาเข้าสู่ระบบใหม่');
      return;
    }
    this.contactSaving.set(true);
    this.contactError.set(null);
    try {
      await this.http
        .put(`${environment.apiUrl}/users/${encodeURIComponent(userId)}`, {
          email: prompt.type === 'email' ? value : (this.profileEmail() ?? ''),
          epic_username: prompt.type === 'epic_id' ? value : (this.profileEpic() ?? ''),
          warframe_ign: prompt.type === 'warframe_ign' ? value : (this.profileWarframe() ?? ''),
          slap_em_up_uid:
            prompt.type === 'slap_em_up_uid' ? value : (this.profileSlapEmUpUid() ?? ''),
        })
        .toPromise();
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

  protected logout(): void {
    clearLocalAuth();
    this.isLoggedIn.set(false);
    this.router.navigateByUrl('/login');
  }
}
