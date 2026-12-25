import { Component, OnInit, computed, inject, signal, viewChild, type ElementRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { DOCUMENT } from '@angular/common';
import { environment } from '../../environments/environment';

type AdminTab = 'overview' | 'rewards' | 'users' | 'redemptions' | 'history' | 'events' | 'settings' | 'sso';
type Toggle = number | boolean;
type RewardAccent = 'peach' | 'mint' | 'lilac' | 'gold';
type ContactType = 'email' | 'epic_id' | 'warframe_ign' | 'slap_em_up_uid';
type RedemptionStatus = 'processing' | 'shipped' | 'delivered' | 'cancelled';
type ToastTone = 'ok' | 'error';

interface AdminReward {
  id?: number;
  title: string;
  description: string;
  cost: number;
  discount_cost?: number | null;
  discount_percent?: number | null;
  accent: RewardAccent;
  icon: string;
  stock: number;
  enabled: Toggle;
  claimable?: Toggle;
  one_per_user?: Toggle;
  contact_type?: ContactType | null;
  pre_claim_alert_enabled?: Toggle;
  pre_claim_alert_message?: string | null;
  require_discord_member?: Toggle;
}

interface AdminUser {
  id: string;
  username: string;
  email: string | null;
  avatar: string | null;
  alone_coin: number;
  disabled?: Toggle;
  created_at?: string;
}

interface SsoClient {
  id: number;
  name: string;
  redirect_uri: string;
  enabled: Toggle;
  providers?: string[];
  created_at: string;
}

interface SettingRow {
  key: string;
  value: string;
}

interface RedemptionRow {
  id: number;
  user_id?: string | null;
  username?: string | null;
  reward_title?: string | null;
  reward_cost?: number | null;
  contact_type?: ContactType | null;
  email?: string | null;
  epic_username?: string | null;
  warframe_ign?: string | null;
  slap_em_up_uid?: string | null;
  status?: RedemptionStatus | 'rolled_back' | null;
  redeemed_at?: string | null;
  rolled_back_at?: string | null;
}

interface CoinRow {
  id: number;
  user_id?: string | null;
  userId?: string | null;
  username?: string | null;
  amount: number;
  reason?: string | null;
  created_at?: string | null;
}

interface SubClaimRow {
  user_id: string;
  username?: string | null;
  platform: string;
  granted_ac?: number | null;
  claimed_at?: string | null;
}

interface EventsubSubscription {
  id?: string;
  type?: string;
  status?: string;
}

interface ChannelReward {
  id: string;
  title: string;
  cost: number;
  is_enabled?: boolean;
}

interface QueueRedemption {
  id: string;
  user_login?: string;
  user_id?: string;
  created_at?: string;
  already_granted?: boolean;
}

interface HistoryUser {
  id: string;
  username: string;
  count: number;
}

interface Toast {
  text: string;
  tone: ToastTone;
}

interface EventWindow {
  id: string;
  name: string;
  start: string;
  end: string;
  rewardIds: number[];
  enabled: boolean;
}

type EventWindowStatus = 'upcoming' | 'active' | 'ended';

interface EventWindowView extends EventWindow {
  status: EventWindowStatus;
  rewardTitles: string[];
  overlaps: string[];
}

interface EventOverlap {
  a: EventWindow;
  b: EventWindow;
}

interface NavItem {
  id: AdminTab;
  label: string;
  count: number | null;
}

interface OverviewStats {
  users: number;
  active: number;
  disabled: number;
  coins: number;
  rewards: number;
  enabled: number;
  hidden: number;
  pending: number;
  redemptions: number;
}

const STREAMER_MODE_KEY = 'admin_streamer_mode';
const STREAMER_MASK = '••••••';

const TAB_TITLES: Record<AdminTab, string> = {
  overview: 'ภาพรวม',
  rewards: 'รางวัล',
  users: 'ผู้ใช้',
  redemptions: 'รายการแลก',
  history: 'ประวัติ',
  events: 'Event Window',
  settings: 'ตั้งค่า',
  sso: 'SSO Allowlist',
};

const REDEMPTION_STATUSES: { value: RedemptionStatus; label: string }[] = [
  { value: 'processing', label: 'กำลังดำเนินการ' },
  { value: 'shipped', label: 'จัดส่งแล้ว' },
  { value: 'delivered', label: 'ส่งถึงแล้ว' },
  { value: 'cancelled', label: 'ยกเลิก' },
];

@Component({
  selector: 'app-admin',
  imports: [FormsModule],
  templateUrl: './admin.html',
  styleUrl: './admin.css',
})
export class Admin implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly document = inject(DOCUMENT);
  private readonly isBrowser = typeof window !== 'undefined';

  private readonly coinDialog = viewChild<ElementRef<HTMLDialogElement>>('coinDialog');
  private readonly historyDialog = viewChild<ElementRef<HTMLDialogElement>>('historyDialog');
  private readonly rewardDialog = viewChild<ElementRef<HTMLDialogElement>>('rewardDialog');
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  protected readonly tab = signal<AdminTab>('overview');
  protected readonly loading = signal(false);
  protected readonly loaded = signal(false);
  protected readonly lastUpdated = signal<Date | null>(null);
  protected readonly notice = signal<Toast | null>(null);
  protected readonly streamerMode = signal(this.readStreamerMode());

  protected readonly rewards = signal<AdminReward[]>([]);
  protected readonly users = signal<AdminUser[]>([]);
  protected readonly redemptions = signal<RedemptionRow[]>([]);
  protected readonly rolledBackRedemptions = signal<RedemptionRow[]>([]);
  protected readonly coinHistory = signal<CoinRow[]>([]);
  protected readonly subClaims = signal<SubClaimRow[]>([]);
  protected readonly ssoClients = signal<SsoClient[]>([]);

  protected readonly claimEnabled = signal(true);
  protected readonly alertEnabled = signal(false);
  protected alertMessage = '';

  /** Keys of rows with an in-flight write, so a control can show busy state. */
  protected readonly busyKeys = signal<ReadonlySet<string>>(new Set());
  protected readonly savingSetting = signal<string | null>(null);

  // Reward editor
  protected readonly editingId = signal<number | null>(null);
  protected readonly rewardSaving = signal(false);
  protected form: AdminReward = this.emptyForm();
  protected draggedIndex: number | null = null;

  // Filters
  protected readonly rewardQuery = signal('');
  protected readonly userQuery = signal('');
  protected readonly userStatus = signal<'all' | 'active' | 'disabled'>('all');
  protected readonly redemptionQuery = signal('');
  protected readonly redemptionUserFilter = signal('');
  protected readonly redemptionStatusFilter = signal<'' | RedemptionStatus>('');
  protected readonly coinUserFilter = signal('');
  protected readonly subUserFilter = signal('');

  // Coin grant dialog
  protected readonly coinUser = signal<AdminUser | null>(null);
  protected coinAmount: number | null = null;
  protected coinReason = '';
  protected readonly coinError = signal<string | null>(null);
  protected readonly coinSaving = signal(false);

  // Per-user coin history dialog
  protected readonly historyUser = signal<AdminUser | null>(null);
  protected readonly historyRows = signal<CoinRow[]>([]);
  protected readonly historyLoading = signal(false);

  // Settings tab state
  protected readonly eventsubStatus = signal<EventsubSubscription[] | null>(null);
  protected readonly channelRewards = signal<ChannelReward[]>([]);
  protected channelTitle = 'แลก Alone Coin';
  protected channelCost = 1000;
  protected readonly fulfillQueue = signal<QueueRedemption[]>([]);
  protected readonly fulfillLoading = signal(false);
  protected manualRedemptionId = '';

  // Event window scheduler
  protected readonly eventWindows = signal<EventWindow[]>([]);
  protected readonly eventEditingId = signal<string | null>(null);
  protected readonly eventName = signal('');
  protected readonly eventStart = signal('');
  protected readonly eventEnd = signal('');
  protected readonly eventRewardIds = signal<number[]>([]);
  protected readonly eventEnabled = signal(true);

  // SSO form
  protected readonly ssoProviders = ['discord', 'twitch', 'youtube'] as const;
  protected ssoForm: { name: string; redirect_uri: string; providers: string[] } = {
    name: '',
    redirect_uri: '',
    providers: [...this.ssoProviders],
  };

  protected readonly redemptionStatuses = REDEMPTION_STATUSES;

  protected readonly pageTitle = computed(() => TAB_TITLES[this.tab()]);

  protected readonly pendingRedemptions = computed(() =>
    this.redemptions().filter((r) => !r.status || r.status === 'processing'),
  );

  protected readonly recentCoins = computed(() => this.coinHistory().slice(0, 6));

  protected readonly eventOverlaps = computed<EventOverlap[]>(() => {
    const rows = this.eventWindows();
    const pairs: EventOverlap[] = [];
    for (let i = 0; i < rows.length; i += 1) {
      const a = rows[i];
      const aStart = this.localMs(a.start);
      const aEnd = this.localMs(a.end);
      if (aStart === null || aEnd === null || aEnd <= aStart) continue;
      for (let j = i + 1; j < rows.length; j += 1) {
        const b = rows[j];
        const bStart = this.localMs(b.start);
        const bEnd = this.localMs(b.end);
        if (bStart === null || bEnd === null || bEnd <= bStart) continue;
        if (this.rangesOverlap(aStart, aEnd, bStart, bEnd)) pairs.push({ a, b });
      }
    }
    return pairs;
  });

  protected readonly draftEventOverlaps = computed<EventWindow[]>(() => {
    const startMs = this.localMs(this.eventStart());
    const endMs = this.localMs(this.eventEnd());
    if (startMs === null || endMs === null || endMs <= startMs) return [];
    const editingId = this.eventEditingId();
    return this.eventWindows().filter((row) => {
      if (row.id === editingId) return false;
      const rowStart = this.localMs(row.start);
      const rowEnd = this.localMs(row.end);
      return (
        rowStart !== null &&
        rowEnd !== null &&
        rowEnd > rowStart &&
        this.rangesOverlap(startMs, endMs, rowStart, rowEnd)
      );
    });
  });

  protected readonly allRewardIds = computed(() =>
    this.rewards()
      .map((reward) => reward.id)
      .filter((id): id is number => typeof id === 'number'),
  );

  protected readonly allEventRewardsSelected = computed(() => {
    const all = this.allRewardIds();
    const selected = new Set(this.eventRewardIds());
    return all.length > 0 && all.every((id) => selected.has(id));
  });

  protected readonly eventWindowViews = computed<EventWindowView[]>(() => {
    const rows = this.eventWindows();
    const now = Date.now();
    const rewardTitles = new Map<number, string>();
    for (const reward of this.rewards()) {
      if (reward.id !== undefined) rewardTitles.set(reward.id, reward.title);
    }
    return [...rows]
      .sort((a, b) => (this.localMs(a.start) ?? 0) - (this.localMs(b.start) ?? 0))
      .map((row) => {
        const startMs = this.localMs(row.start) ?? 0;
        const endMs = this.localMs(row.end) ?? 0;
        const status: EventWindowStatus =
          now >= endMs ? 'ended' : now >= startMs ? 'active' : 'upcoming';
        const overlaps = rows
          .filter((other) => {
            if (other.id === row.id) return false;
            const otherStart = this.localMs(other.start);
            const otherEnd = this.localMs(other.end);
            return (
              otherStart !== null &&
              otherEnd !== null &&
              otherEnd > otherStart &&
              this.rangesOverlap(startMs, endMs, otherStart, otherEnd)
            );
          })
          .map((other) => other.name);
        return {
          ...row,
          status,
          rewardTitles: row.rewardIds.map(
            (rewardId) => rewardTitles.get(rewardId) ?? `รางวัล #${rewardId}`,
          ),
          overlaps,
        };
      });
  });

  protected readonly stats = computed<OverviewStats>(() => {
    const users = this.users();
    const rewards = this.rewards();
    const enabled = rewards.filter((r) => !!r.enabled).length;
    const disabled = users.filter((u) => !!u.disabled).length;
    return {
      users: users.length,
      active: users.length - disabled,
      disabled,
      coins: users.reduce((sum, u) => sum + Number(u.alone_coin || 0), 0),
      rewards: rewards.length,
      enabled,
      hidden: rewards.length - enabled,
      pending: this.pendingRedemptions().length,
      redemptions: this.redemptions().length,
    };
  });

  protected readonly navItems = computed<NavItem[]>(() => [
    { id: 'overview', label: 'ภาพรวม', count: null },
    { id: 'rewards', label: 'รางวัล', count: this.rewards().length },
    { id: 'users', label: 'ผู้ใช้', count: this.users().length },
    { id: 'redemptions', label: 'รายการแลก', count: this.stats().pending },
    { id: 'history', label: 'ประวัติ', count: null },
    { id: 'events', label: 'Event Window', count: this.eventWindows().length },
    { id: 'settings', label: 'ตั้งค่า', count: null },
    { id: 'sso', label: 'SSO', count: this.ssoClients().length },
  ]);

  protected readonly filteredRewards = computed(() => {
    const q = this.rewardQuery().trim().toLowerCase();
    if (!q) return this.rewards();
    return this.rewards().filter((r) =>
      [r.title, r.description, String(r.id ?? '')].some((v) => (v ?? '').toLowerCase().includes(q)),
    );
  });

  protected readonly filteredUsers = computed(() => {
    const q = this.userQuery().trim().toLowerCase();
    const status = this.userStatus();
    return this.users().filter((u) => {
      if (status === 'active' && u.disabled) return false;
      if (status === 'disabled' && !u.disabled) return false;
      if (!q) return true;
      return [u.username, u.email ?? '', u.id].some((v) => v.toLowerCase().includes(q));
    });
  });

  protected readonly redemptionUsers = computed(() => this.historyUsers(this.redemptions()));
  protected readonly coinUsers = computed(() => this.historyUsers(this.coinHistory()));
  protected readonly subClaimUsers = computed(() => this.historyUsers(this.subClaims()));

  protected readonly filteredRedemptions = computed(() => {
    const user = this.redemptionUserFilter();
    const status = this.redemptionStatusFilter();
    const q = this.redemptionQuery().trim().toLowerCase();
    return this.redemptions().filter((r) => {
      if (user && String(r.user_id ?? '') !== user) return false;
      if (status && (r.status ?? 'processing') !== status) return false;
      if (!q) return true;
      return [
        r.username ?? '',
        r.user_id ?? '',
        r.reward_title ?? '',
        r.email ?? '',
        r.epic_username ?? '',
        r.warframe_ign ?? '',
        r.slap_em_up_uid ?? '',
        String(r.id),
      ].some((v) => v.toLowerCase().includes(q));
    });
  });

  protected readonly coinHistoryQuery = signal('');

  protected readonly filteredCoinHistory = computed(() => {
    const user = this.coinUserFilter();
    const q = this.coinHistoryQuery().trim().toLowerCase();
    return this.coinHistory().filter((h) => {
      if (user && String(h.user_id ?? h.userId ?? '') !== user) return false;
      if (!q) return true;
      return [h.username ?? '', h.reason ?? '', String(h.amount)].some((v) =>
        v.toLowerCase().includes(q),
      );
    });
  });

  protected readonly filteredSubClaims = computed(() => {
    const user = this.subUserFilter();
    return this.subClaims().filter((s) => !user || String(s.user_id) === user);
  });

  async ngOnInit(): Promise<void> {
    if (!this.isBrowser) return;
    const requested = this.route.snapshot.queryParamMap.get('tab');
    if (requested && requested in TAB_TITLES) {
      this.tab.set(requested as AdminTab);
    }
    this.syncTitle();
    await this.refreshAll();
  }

  // --- Navigation -------------------------------------------------------

  protected setTab(next: AdminTab): void {
    this.tab.set(next);
    this.syncTitle();
    if (!this.isBrowser) return;
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: next === 'overview' ? null : next },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  private syncTitle(): void {
    const title = `${this.pageTitle()} | BoyAlone99 Admin`;
    this.document.title = title;
  }

  protected goToRedemptions(status: '' | RedemptionStatus = ''): void {
    this.redemptionStatusFilter.set(status);
    this.setTab('redemptions');
  }

  protected startCreateAndOpen(): void {
    this.setTab('rewards');
    this.startCreate();
  }

  protected logout(): void {
    if (this.isBrowser) localStorage.removeItem('admin_token');
    void this.router.navigateByUrl('/auth');
  }

  protected toggleStreamerMode(): void {
    const next = !this.streamerMode();
    this.streamerMode.set(next);
    if (this.isBrowser) {
      try {
        localStorage.setItem(STREAMER_MODE_KEY, next ? '1' : '0');
      } catch {
        /* ignore storage failures */
      }
    }
    this.notify(
      next ? 'เปิดโหมดสตรีมเมอร์ — ซ่อนข้อมูลส่วนตัวแล้ว' : 'ปิดโหมดสตรีมเมอร์ — แสดงข้อมูลตามปกติ',
      'ok',
    );
  }

  private readStreamerMode(): boolean {
    if (!this.isBrowser) return false;
    try {
      return localStorage.getItem(STREAMER_MODE_KEY) === '1';
    } catch {
      return false;
    }
  }

  // --- Loading ----------------------------------------------------------

  async refreshAll(): Promise<void> {
    this.loading.set(true);
    try {
      const [rewards, users, redemptions, rolledBack, coins, settings, subs, sso] = await Promise.all([
        this.http.get<AdminReward[]>(`${environment.apiUrl}/rewards`).toPromise(),
        this.http.get<AdminUser[]>(`${environment.apiUrl}/admin/users`).toPromise(),
        this.http.get<RedemptionRow[]>(`${environment.apiUrl}/admin/redemptions`).toPromise(),
        this.http
          .get<RedemptionRow[]>(`${environment.apiUrl}/admin/redemptions?status=rolled_back`)
          .toPromise()
          .catch(() => null),
        this.http.get<CoinRow[]>(`${environment.apiUrl}/admin/coin-history`).toPromise(),
        this.http.get<SettingRow[]>(`${environment.apiUrl}/admin/settings`).toPromise(),
        this.http.get<SubClaimRow[]>(`${environment.apiUrl}/admin/sub-claims`).toPromise().catch(() => null),
        this.http.get<SsoClient[]>(`${environment.apiUrl}/admin/sso/clients`).toPromise().catch(() => []),
      ]);
      if (rewards) this.rewards.set(rewards);
      if (users) this.users.set(users);
      if (redemptions) this.redemptions.set(redemptions);
      if (rolledBack) this.rolledBackRedemptions.set(rolledBack);
      if (coins) this.coinHistory.set(coins);
      if (subs) this.subClaims.set(subs);
      if (sso) this.ssoClients.set(sso);
      this.pruneHistoryFilters();
      if (settings) {
        const claim = settings.find((s) => s.key === 'claim_enabled');
        this.claimEnabled.set(!claim || claim.value !== '0');
        const alert = settings.find((s) => s.key === 'alert_enabled');
        this.alertEnabled.set(alert?.value === '1');
        const message = settings.find((s) => s.key === 'alert_message');
        this.alertMessage = message?.value ?? '';
        const eventWindows = settings.find((s) => s.key === 'event_windows');
        this.eventWindows.set(this.parseEventWindows(eventWindows?.value));
      }
      this.lastUpdated.set(new Date());
    } catch (error) {
      this.notify(this.readError(error) ?? 'โหลดข้อมูลไม่สำเร็จ — ตรวจสอบว่า backend ทำงานอยู่', 'error');
    } finally {
      this.loading.set(false);
      this.loaded.set(true);
    }
  }

  // --- Reward editor ----------------------------------------------------

  protected startCreate(): void {
    this.editingId.set(null);
    this.form = this.emptyForm();
    this.openRewardEditor();
  }

  protected startEdit(reward: AdminReward): void {
    this.editingId.set(reward.id ?? null);
    this.form = { ...reward };
    this.openRewardEditor();
  }

  private openRewardEditor(): void {
    if (!this.isBrowser) return;
    setTimeout(() => this.showDialog(this.rewardDialog(), '#reward-title'), 0);
  }

  protected closeRewardEditor(): void {
    this.rewardDialog()?.nativeElement.close();
    this.editingId.set(null);
    this.form = this.emptyForm();
  }

  protected toggleForm(
    field: 'enabled' | 'claimable' | 'one_per_user' | 'pre_claim_alert_enabled' | 'require_discord_member',
  ): void {
    this.form[field] = this.form[field] ? 0 : 1;
  }

  protected async saveReward(): Promise<void> {
    const title = this.form.title.trim();
    if (!title) {
      this.notify('ต้องใส่ชื่อรางวัล', 'error');
      return;
    }
    const cost = Number(this.form.cost);
    if (!Number.isFinite(cost) || !Number.isInteger(cost) || cost < 0) {
      this.notify('ราคาต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป', 'error');
      return;
    }
    const rawDiscount = this.form.discount_cost;
    const rawPercent = this.form.discount_percent;
    let discountCost: number | null = null;
    let discountPercent: number | null = null;
    if (
      rawPercent !== null &&
      rawPercent !== undefined &&
      String(rawPercent).trim() !== ''
    ) {
      const parsed = Number(rawPercent);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
        this.notify('เปอร์เซ็นต์ลดต้องเป็นจำนวนเต็ม 1–100', 'error');
        return;
      }
      if (cost <= 0) {
        this.notify('ต้องมีราคาเต็มมากกว่า 0 เพื่อใช้ส่วนลดเปอร์เซ็นต์', 'error');
        return;
      }
      const computed = Math.max(0, Math.round((cost * (100 - parsed)) / 100));
      if (computed >= cost) {
        this.notify('เปอร์เซ็นต์ลดน้อยเกินไปสำหรับราคานี้', 'error');
        return;
      }
      discountPercent = parsed;
      discountCost = computed;
    } else if (
      rawDiscount !== null &&
      rawDiscount !== undefined &&
      String(rawDiscount).trim() !== ''
    ) {
      const parsed = Number(rawDiscount);
      if (!Number.isInteger(parsed) || parsed < 0) {
        this.notify('ราคาลดต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป', 'error');
        return;
      }
      if (parsed >= cost) {
        this.notify('ราคาลดต้องน้อยกว่าราคาเต็ม', 'error');
        return;
      }
      discountCost = parsed;
    }
    this.rewardSaving.set(true);
    const payload = {
      ...this.form,
      title,
      cost,
      discount_cost: discountCost,
      discount_percent: discountPercent,
      pre_claim_alert_message: (this.form.pre_claim_alert_message ?? '').trim(),
    };
    try {
      if (this.editingId() === null) {
        const created = await this.http
          .post<AdminReward>(`${environment.apiUrl}/admin/rewards`, payload)
          .toPromise();
        if (created) this.rewards.update((list) => [...list, created]);
        this.notify(`เพิ่มรางวัล “${title}” แล้ว`, 'ok');
      } else {
        const updated = await this.http
          .put<AdminReward>(`${environment.apiUrl}/admin/rewards/${this.editingId()}`, payload)
          .toPromise();
        if (updated) {
          this.rewards.update((list) => list.map((r) => (r.id === updated.id ? updated : r)));
        }
        this.notify(`บันทึก “${title}” แล้ว`, 'ok');
      }
      this.editingId.set(null);
      this.form = this.emptyForm();
      this.rewardDialog()?.nativeElement.close();
    } catch (error) {
      this.notify(this.readError(error) ?? 'บันทึกรางวัลไม่สำเร็จ', 'error');
    } finally {
      this.rewardSaving.set(false);
    }
  }

  protected onDragStart(index: number): void {
    this.draggedIndex = index;
  }

  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
  }

  protected async onDrop(index: number): Promise<void> {
    if (this.draggedIndex === null) return;
    const next = [...this.rewards()];
    const [moved] = next.splice(this.draggedIndex, 1);
    next.splice(index, 0, moved);
    this.draggedIndex = null;
    await this.persistOrder(next);
  }

  /** Keyboard/tap alternative to dragging a reward row. */
  protected async moveReward(index: number, delta: -1 | 1): Promise<void> {
    const next = [...this.rewards()];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    const [row] = next.splice(index, 1);
    next.splice(target, 0, row);
    await this.persistOrder(next);
  }

  private async persistOrder(next: AdminReward[]): Promise<void> {
    this.rewards.set(next);
    try {
      const updated = await this.http
        .put<AdminReward[]>(`${environment.apiUrl}/admin/rewards/reorder`, {
          order: next.map((r) => r.id),
        })
        .toPromise();
      if (updated) this.rewards.set(updated);
      this.notify('อัปเดตลำดับรางวัลแล้ว', 'ok');
    } catch {
      this.notify('จัดลำดับไม่สำเร็จ — โหลดข้อมูลใหม่แล้ว', 'error');
      await this.refreshAll();
    }
  }

  protected async toggleReward(
    reward: AdminReward,
    field: 'enabled' | 'claimable' | 'one_per_user' | 'pre_claim_alert_enabled' | 'require_discord_member',
  ): Promise<void> {
    if (reward.id === undefined) return;
    const key = `reward:${reward.id}:${field}`;
    if (this.isBusy(key)) return;
    const full = this.rewards().find((r) => r.id === reward.id);
    if (!full) return;
    const previous = full[field];
    const next: 0 | 1 = previous ? 0 : 1;
    this.markBusy(key);
    this.rewards.update((list) =>
      list.map((r) => (r.id === reward.id ? { ...r, [field]: next } : r)),
    );
    try {
      const updated = await this.http
        .put<AdminReward>(`${environment.apiUrl}/admin/rewards/${reward.id}`, { ...full, [field]: next })
        .toPromise();
      if (updated) this.rewards.update((list) => list.map((r) => (r.id === updated.id ? updated : r)));
    } catch (error) {
      this.rewards.update((list) =>
        list.map((r) => (r.id === reward.id ? { ...r, [field]: previous } : r)),
      );
      this.notify(this.readError(error) ?? 'สลับสถานะรางวัลไม่สำเร็จ', 'error');
    } finally {
      this.clearBusy(key);
    }
  }

  protected async duplicateReward(reward: AdminReward): Promise<void> {
    if (reward.id === undefined) return;
    const key = `reward:${reward.id}:duplicate`;
    if (this.isBusy(key)) return;
    const payload: AdminReward = { ...reward, title: `${reward.title} (สำเนา)` };
    delete payload.id;
    this.markBusy(key);
    try {
      const created = await this.http
        .post<AdminReward>(`${environment.apiUrl}/admin/rewards`, payload)
        .toPromise();
      if (created) this.rewards.update((list) => [...list, created]);
      this.notify(`ทำซ้ำรางวัล “${reward.title}” แล้ว`, 'ok');
    } catch (error) {
      this.notify(this.readError(error) ?? 'ทำซ้ำรางวัลไม่สำเร็จ', 'error');
    } finally {
      this.clearBusy(key);
    }
  }

  protected async deleteReward(reward: AdminReward): Promise<void> {
    if (reward.id === undefined) return;
    const label = reward.title || `#${reward.id}`;
    if (!this.confirm(`ลบรางวัล “${label}” ใช่ไหม? การลบย้อนกลับไม่ได้`)) return;
    try {
      await this.http.delete(`${environment.apiUrl}/admin/rewards/${reward.id}`).toPromise();
      this.rewards.update((list) => list.filter((r) => r.id !== reward.id));
      if (this.editingId() === reward.id) {
        this.editingId.set(null);
        this.form = this.emptyForm();
      }
      this.notify(`ลบรางวัล “${label}” แล้ว`, 'ok');
    } catch (error) {
      this.notify(this.readError(error) ?? 'ลบรางวัลไม่สำเร็จ', 'error');
    }
  }

  // --- Users and coins --------------------------------------------------

  protected openCoinDialog(user: AdminUser): void {
    this.coinUser.set(user);
    this.coinAmount = 100;
    this.coinReason = 'admin grant';
    this.coinError.set(null);
    this.showDialog(this.coinDialog(), '#coin-amount');
  }

  protected closeCoinDialog(): void {
    this.coinDialog()?.nativeElement.close();
    this.coinUser.set(null);
  }

  protected setCoinAmount(value: number): void {
    this.coinAmount = value;
    this.coinError.set(null);
  }

  protected async grantCoins(): Promise<void> {
    const user = this.coinUser();
    if (!user) return;
    const amount = Number(this.coinAmount ?? 0);
    if (!Number.isInteger(amount) || amount === 0) {
      this.coinError.set('ใส่จำนวนเต็มที่ไม่ใช่ 0 (ค่าติดลบ = หักเหรียญ)');
      return;
    }
    this.coinError.set(null);
    this.coinSaving.set(true);
    try {
      const res = await this.http
        .post<{ balance: number }>(`${environment.apiUrl}/admin/users/${user.id}/coins`, {
          amount,
          reason: this.coinReason.trim() || 'admin grant',
        })
        .toPromise();
      if (res) {
        this.users.update((list) =>
          list.map((u) => (u.id === user.id ? { ...u, alone_coin: res.balance } : u)),
        );
        if (this.historyUser()?.id === user.id) {
          this.historyUser.update((u) => (u ? { ...u, alone_coin: res.balance } : u));
        }
      }
      this.notify(
        `${amount > 0 ? 'เพิ่ม' : 'หัก'} ${this.formatNumber(Math.abs(amount))} AC ให้ ${user.username} แล้ว`,
        'ok',
      );
      this.closeCoinDialog();
      const coins = await this.http
        .get<CoinRow[]>(`${environment.apiUrl}/admin/coin-history`)
        .toPromise();
      if (coins) {
        this.coinHistory.set(coins);
        this.syncHistoryRows();
      }
    } catch (error) {
      this.coinError.set(this.readError(error) ?? 'เติมเหรียญไม่สำเร็จ');
    } finally {
      this.coinSaving.set(false);
    }
  }

  protected async toggleUserDisabled(user: AdminUser): Promise<void> {
    const key = `user:${user.id}`;
    if (this.isBusy(key)) return;
    const next = user.disabled ? 0 : 1;
    const previous = user.disabled;
    this.markBusy(key);
    this.users.update((list) => list.map((u) => (u.id === user.id ? { ...u, disabled: next } : u)));
    try {
      const updated = await this.http
        .put<AdminUser>(`${environment.apiUrl}/admin/users/${encodeURIComponent(user.id)}/disabled`, {
          disabled: next,
        })
        .toPromise();
      if (updated) this.users.update((list) => list.map((u) => (u.id === user.id ? updated : u)));
      this.notify(`${user.username}: ${next ? 'ระงับการใช้งาน' : 'เปิดใช้งาน'}`, 'ok');
    } catch (error) {
      this.users.update((list) =>
        list.map((u) => (u.id === user.id ? { ...u, disabled: previous } : u)),
      );
      this.notify(this.readError(error) ?? 'เปลี่ยนสถานะผู้ใช้ไม่สำเร็จ', 'error');
    } finally {
      this.clearBusy(key);
    }
  }

  protected openHistory(user: AdminUser): void {
    this.historyUser.set(user);
    this.historyRows.set(this.rowsFor(user.id));
    this.historyLoading.set(true);
    this.http
      .get<CoinRow[]>(`${environment.apiUrl}/admin/coin-history`)
      .toPromise()
      .then((coins) => {
        if (coins) {
          this.coinHistory.set(coins);
          this.historyRows.set(this.rowsFor(user.id));
        }
      })
      .catch(() => {
        /* keep client-side filtered rows */
      })
      .finally(() => {
        this.historyLoading.set(false);
        if (this.historyUser()) this.showDialog(this.historyDialog(), '.dialog-actions .btn');
      });
  }

  protected closeHistory(): void {
    this.historyDialog()?.nativeElement.close();
    this.historyUser.set(null);
    this.historyRows.set([]);
  }

  private rowsFor(userId: string): CoinRow[] {
    return this.coinHistory().filter((h) => String(h.user_id ?? h.userId ?? '') === String(userId));
  }

  private syncHistoryRows(): void {
    const user = this.historyUser();
    if (user) this.historyRows.set(this.rowsFor(user.id));
  }

  // --- Redemptions ------------------------------------------------------

  protected async updateRedemptionStatus(id: number, status: string): Promise<void> {
    const key = `redemption:${id}`;
    if (this.isBusy(key)) return;
    this.markBusy(key);
    try {
      await this.http
        .put(`${environment.apiUrl}/admin/redemptions/${id}/status`, { status })
        .toPromise();
      this.notify(`อัปเดตรายการ #${id} เป็น “${this.statusLabel(status)}”`, 'ok');
      await this.refreshHistory();
    } catch (error) {
      this.notify(this.readError(error) ?? 'อัปเดตสถานะไม่สำเร็จ', 'error');
      await this.refreshHistory();
    } finally {
      this.clearBusy(key);
    }
  }

  protected async rollbackRedemption(id: number): Promise<void> {
    if (!this.confirm(`ย้อนรายการแลก #${id} ใช่ไหม? ระบบจะคืน AC และคืนสต็อก`)) return;
    try {
      const res = await this.http
        .post<{ refunded?: number }>(`${environment.apiUrl}/admin/redemptions/${id}/rollback`, {})
        .toPromise();
      this.notify(`ย้อนรายการ #${id} แล้ว — คืน ${this.formatNumber(res?.refunded ?? 0)} AC`, 'ok');
      await this.refreshHistory();
    } catch (error) {
      this.notify(this.readError(error) ?? 'ย้อนรายการไม่สำเร็จ', 'error');
    }
  }

  // --- Coin history -----------------------------------------------------

  protected async rollbackCoin(id: number): Promise<void> {
    if (!this.confirm(`ย้อนรายการเหรียญ #${id} ใช่ไหม? ยอดคงเหลือจะถูกกลับรายการ`)) return;
    try {
      const res = await this.http
        .post<{ reverted?: number; balance?: number; freedClaim?: string | null }>(
          `${environment.apiUrl}/admin/coin-history/${id}/rollback`,
          {},
        )
        .toPromise();
      this.notify(
        `ย้อนรายการ #${id} แล้ว (${this.formatNumber(res?.reverted ?? 0)} AC) · คงเหลือ ${this.formatNumber(res?.balance ?? 0)} AC`,
        'ok',
      );
      await this.refreshHistory();
    } catch (error) {
      this.notify(this.readError(error) ?? 'ย้อนรายการไม่สำเร็จ', 'error');
    }
  }

  protected async revokeSubClaim(userId: string, platform: string): Promise<void> {
    const monthKey = (platform.split(':')[1] || '').trim();
    if (!this.confirm(`เพิกถอนสิทธิ์ Sub ${platform} ของ ${this.sensitive(userId)} ใช่ไหม? คืน AC และผู้ใช้จะรับซ้ำไม่ได้`)) return;
    try {
      const res = await this.http
        .post<{ monthKey?: string; reverted?: number }>(
          `${environment.apiUrl}/admin/sub-claims/revoke`,
          { userId, monthKey: /^\d{4}-\d{2}$/.test(monthKey) ? monthKey : undefined },
        )
        .toPromise();
      this.notify(`เพิกถอน Sub ${res?.monthKey ?? monthKey} แล้ว (${this.formatNumber(res?.reverted ?? 0)} AC)`, 'ok');
      await this.refreshHistory();
    } catch (error) {
      this.notify(this.readError(error) ?? 'เพิกถอน Sub ไม่สำเร็จ', 'error');
    }
  }

  protected async resetSubClaim(userId: string, platform: string): Promise<void> {
    const monthKey = (platform.split(':')[1] || '').trim();
    if (!this.confirm(`รีเซ็ต Sub ${platform} ของ ${this.sensitive(userId)} ใช่ไหม? ผู้ใช้จะรับเดือนนั้นใหม่ได้`)) return;
    try {
      const res = await this.http
        .post<{ monthKey?: string; reverted?: number }>(
          `${environment.apiUrl}/admin/sub-claims/reset`,
          { userId, monthKey: /^\d{4}-\d{2}$/.test(monthKey) ? monthKey : undefined },
        )
        .toPromise();
      this.notify(`รีเซ็ต Sub ${res?.monthKey ?? monthKey} แล้ว (${this.formatNumber(res?.reverted ?? 0)} AC)`, 'ok');
      await this.refreshHistory();
    } catch (error) {
      this.notify(this.readError(error) ?? 'รีเซ็ต Sub ไม่สำเร็จ', 'error');
    }
  }

  private async refreshHistory(): Promise<void> {
    try {
      const [redemptions, rolledBack, coins, subs] = await Promise.all([
        this.http.get<RedemptionRow[]>(`${environment.apiUrl}/admin/redemptions`).toPromise(),
        this.http
          .get<RedemptionRow[]>(`${environment.apiUrl}/admin/redemptions?status=rolled_back`)
          .toPromise()
          .catch(() => null),
        this.http.get<CoinRow[]>(`${environment.apiUrl}/admin/coin-history`).toPromise(),
        this.http.get<SubClaimRow[]>(`${environment.apiUrl}/admin/sub-claims`).toPromise().catch(() => null),
      ]);
      if (redemptions) this.redemptions.set(redemptions);
      if (rolledBack) this.rolledBackRedemptions.set(rolledBack);
      if (coins) this.coinHistory.set(coins);
      if (subs) this.subClaims.set(subs);
      this.pruneHistoryFilters();
      this.syncHistoryRows();
    } catch (error) {
      this.notify(this.readError(error) ?? 'รีเฟรชประวัติไม่สำเร็จ', 'error');
    }
  }

  private pruneHistoryFilters(): void {
    const keep = (list: HistoryUser[], current: string): string =>
      !current || list.some((u) => u.id === current) ? current : '';
    this.redemptionUserFilter.set(keep(this.redemptionUsers(), this.redemptionUserFilter()));
    this.coinUserFilter.set(keep(this.coinUsers(), this.coinUserFilter()));
    this.subUserFilter.set(keep(this.subClaimUsers(), this.subUserFilter()));
  }

  private historyUsers(rows: (RedemptionRow | CoinRow | SubClaimRow)[]): HistoryUser[] {
    const nameById = new Map<string, string>();
    for (const user of this.users()) nameById.set(String(user.id), user.username);
    const map = new Map<string, { username: string; count: number }>();
    for (const row of rows) {
      const id = row.user_id ?? ('userId' in row ? row.userId : null);
      if (id === undefined || id === null || id === '') continue;
      const key = String(id);
      const entry = map.get(key);
      const label = nameById.get(key) || row.username || key;
      if (entry) entry.count += 1;
      else map.set(key, { username: label, count: 1 });
    }
    return [...map.entries()]
      .map(([id, value]) => ({ id, username: value.username, count: value.count }))
      .sort((a, b) => a.username.localeCompare(b.username));
  }

  // --- Settings ---------------------------------------------------------

  protected async toggleClaim(): Promise<void> {
    const next = !this.claimEnabled();
    this.savingSetting.set('claim');
    try {
      await this.http
        .put(`${environment.apiUrl}/admin/settings/claim_enabled`, { value: next ? '1' : '0' })
        .toPromise();
      this.claimEnabled.set(next);
      this.notify(next ? 'เปิดให้แลกรางวัลแล้ว' : 'ปิดการแลกรางวัลแล้ว', 'ok');
    } catch (error) {
      this.notify(this.readError(error) ?? 'บันทึกการตั้งค่าไม่สำเร็จ', 'error');
    } finally {
      this.savingSetting.set(null);
    }
  }

  protected async toggleAlert(): Promise<void> {
    const next = !this.alertEnabled();
    this.savingSetting.set('alert');
    try {
      await this.http
        .put(`${environment.apiUrl}/admin/settings/alert_enabled`, { value: next ? '1' : '0' })
        .toPromise();
      this.alertEnabled.set(next);
      this.notify(next ? 'เปิดแถบประกาศแล้ว' : 'ปิดแถบประกาศแล้ว', 'ok');
    } catch (error) {
      this.notify(this.readError(error) ?? 'บันทึกแถบประกาศไม่สำเร็จ', 'error');
    } finally {
      this.savingSetting.set(null);
    }
  }

  protected async saveAlert(): Promise<void> {
    this.savingSetting.set('alert-message');
    try {
      await this.http
        .put(`${environment.apiUrl}/admin/settings/alert_message`, { value: this.alertMessage })
        .toPromise();
      this.notify('บันทึกข้อความประกาศแล้ว', 'ok');
    } catch (error) {
      this.notify(this.readError(error) ?? 'บันทึกข้อความประกาศไม่สำเร็จ', 'error');
    } finally {
      this.savingSetting.set(null);
    }
  }

  protected async checkEventsub(): Promise<void> {
    this.savingSetting.set('eventsub-check');
    try {
      const res = await this.http
        .get<{ data?: EventsubSubscription[] }>(`${environment.apiUrl}/eventsub/subscriptions`)
        .toPromise();
      const list = res?.data ?? [];
      this.eventsubStatus.set(list);
      this.notify(`EventSub: ${list.length} subscription`, list.length > 0 ? 'ok' : 'error');
    } catch (error) {
      this.notify(this.readError(error) ?? 'ตรวจสอบ EventSub ไม่สำเร็จ', 'error');
    } finally {
      this.savingSetting.set(null);
    }
  }

  protected async subscribeEventsub(): Promise<void> {
    this.savingSetting.set('eventsub-subscribe');
    try {
      await this.http.post(`${environment.apiUrl}/eventsub/subscribe`, {}).toPromise();
      this.notify('สมัคร EventSub แล้ว — Twitch จะส่งรายการแลกเข้ามา', 'ok');
      await this.checkEventsub();
    } catch (error) {
      this.notify(this.readError(error) ?? 'สมัคร EventSub ไม่สำเร็จ', 'error');
    } finally {
      this.savingSetting.set(null);
    }
  }

  protected async authorizeEventsub(): Promise<void> {
    this.savingSetting.set('eventsub-authorize');
    try {
      const res = await this.http
        .get<{ url?: string }>(`${environment.apiUrl}/eventsub/authorize`)
        .toPromise();
      if (res?.url && this.isBrowser) window.open(res.url, '_blank');
      this.notify('เปิดหน้า Twitch authorize แล้ว — ล็อกอินเป็น broadcaster', 'ok');
    } catch (error) {
      this.notify(this.readError(error) ?? 'Authorize ไม่สำเร็จ', 'error');
    } finally {
      this.savingSetting.set(null);
    }
  }

  protected async loadChannelRewards(): Promise<void> {
    this.savingSetting.set('channel-list');
    try {
      const res = await this.http
        .get<ChannelReward[]>(`${environment.apiUrl}/twitch/channel-rewards`)
        .toPromise();
      this.channelRewards.set(res ?? []);
      this.notify(`พบรางวัลบน Twitch ${(res ?? []).length} รายการ`, 'ok');
    } catch (error) {
      this.notify(this.readError(error) ?? 'โหลดรางวัล Twitch ไม่สำเร็จ', 'error');
    } finally {
      this.savingSetting.set(null);
    }
  }

  protected async createChannelReward(): Promise<void> {
    const title = this.channelTitle.trim();
    if (!title || !(this.channelCost >= 1)) {
      this.notify('ใส่ชื่อรางวัลและต้นทุนตั้งแต่ 1 ขึ้นไป', 'error');
      return;
    }
    this.savingSetting.set('channel-create');
    try {
      const res = await this.http
        .post<ChannelReward>(`${environment.apiUrl}/admin/twitch/channel-rewards`, {
          title,
          cost: Math.floor(this.channelCost),
        })
        .toPromise();
      this.notify(`สร้างรางวัล “${res?.title ?? title}” แล้ว — ตั้ง TWITCH_CHANNEL_REWARD_ID=${res?.id ?? ''}`, 'ok');
      await this.loadChannelRewards();
    } catch (error) {
      this.notify(this.readError(error) ?? 'สร้างรางวัล Twitch ไม่สำเร็จ', 'error');
    } finally {
      this.savingSetting.set(null);
    }
  }

  protected async loadFulfillQueue(): Promise<void> {
    this.fulfillLoading.set(true);
    try {
      const res = await this.http
        .get<{ configured?: boolean; redemptions?: QueueRedemption[] }>(
          `${environment.apiUrl}/admin/twitch/queue`,
        )
        .toPromise();
      if (res?.configured === false) {
        this.fulfillQueue.set([]);
        this.notify('ยังไม่ได้ตั้ง TWITCH_CHANNEL_REWARD_ID ที่ backend', 'error');
        return;
      }
      const rows = res?.redemptions ?? [];
      this.fulfillQueue.set(rows);
      this.notify(`คิวที่ยังไม่ fulfill: ${rows.length} รายการ`, 'ok');
    } catch (error) {
      this.notify(this.readError(error) ?? 'โหลดคิว Twitch ไม่สำเร็จ', 'error');
    } finally {
      this.fulfillLoading.set(false);
    }
  }

  protected async fulfillRedemption(redemptionId: string): Promise<void> {
    if (!redemptionId) {
      this.notify('ใส่ redemption ID ก่อน', 'error');
      return;
    }
    this.savingSetting.set('fulfill');
    try {
      const res = await this.http
        .post<{ granted?: boolean }>(`${environment.apiUrl}/admin/twitch/fulfill`, { redemptionId })
        .toPromise();
      this.notify(
        res?.granted
          ? `ให้ AC + fulfill ${redemptionId} แล้ว`
          : `fulfill ${redemptionId} แล้ว (AC ถูกให้ไปก่อนหน้านี้)`,
        'ok',
      );
      this.manualRedemptionId = '';
      await this.loadFulfillQueue();
    } catch (error) {
      this.notify(this.readError(error) ?? 'fulfill ไม่สำเร็จ', 'error');
    } finally {
      this.savingSetting.set(null);
    }
  }

  // --- Event windows ----------------------------------------------------

  protected async saveEventWindow(): Promise<void> {
    const name = this.eventName().trim();
    const start = this.eventStart();
    const end = this.eventEnd();
    const startMs = this.localMs(start);
    const endMs = this.localMs(end);
    if (!name) {
      this.notify('ต้องใส่ชื่ออีเวนต์', 'error');
      return;
    }
    if (startMs === null || endMs === null) {
      this.notify('ต้องเลือกเวลาเริ่มและเวลาสิ้นสุด', 'error');
      return;
    }
    if (endMs <= startMs) {
      this.notify('เวลาสิ้นสุดต้องหลังเวลาเริ่ม', 'error');
      return;
    }
    const overlapping = this.draftEventOverlaps();
    if (overlapping.length > 0) {
      this.notify(`ช่วงเวลาซ้อนทับกับ: ${overlapping.map((row) => row.name).join(', ')}`, 'error');
      return;
    }
    const editingId = this.eventEditingId();
    const item: EventWindow = {
      id: editingId ?? `ew-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name,
      start,
      end,
      rewardIds: [...this.eventRewardIds()],
      enabled: this.eventEnabled(),
    };
    const next = editingId
      ? this.eventWindows().map((row) => (row.id === editingId ? item : row))
      : [...this.eventWindows(), item];
    const saved = await this.persistEventWindows(
      next,
      editingId ? `บันทึกอีเวนต์ “${name}” แล้ว` : `เพิ่มอีเวนต์ “${name}” แล้ว`,
    );
    if (saved) this.resetEventWindowForm();
  }

  protected editEventWindow(row: EventWindow): void {
    this.eventEditingId.set(row.id);
    this.eventName.set(row.name);
    this.eventStart.set(row.start);
    this.eventEnd.set(row.end);
    this.eventRewardIds.set([...row.rewardIds]);
    this.eventEnabled.set(row.enabled);
  }

  protected resetEventWindowForm(): void {
    this.eventEditingId.set(null);
    this.eventName.set('');
    this.eventStart.set('');
    this.eventEnd.set('');
    this.eventRewardIds.set([]);
    this.eventEnabled.set(true);
  }

  protected selectAllEventRewards(): void {
    this.eventRewardIds.set([...this.allRewardIds()]);
  }

  protected clearEventRewards(): void {
    this.eventRewardIds.set([]);
  }

  protected setEventRewardIds(value: number[] | null): void {
    this.eventRewardIds.set(
      Array.isArray(value)
        ? value.filter((id): id is number => typeof id === 'number' && Number.isFinite(id))
        : [],
    );
  }

  protected async toggleEventWindow(row: EventWindowView): Promise<void> {
    const key = `event-window:${row.id}`;
    if (this.isBusy(key)) return;
    const next = this.eventWindows().map((w) =>
      w.id === row.id ? { ...w, enabled: !w.enabled } : w,
    );
    this.markBusy(key);
    try {
      await this.persistEventWindows(next, `${row.name}: ${row.enabled ? 'ปิด' : 'เปิด'}อัตโนมัติ`);
    } finally {
      this.clearBusy(key);
    }
  }

  protected async deleteEventWindow(row: EventWindowView): Promise<void> {
    if (!this.confirm(`ลบอีเวนต์ “${row.name}” ใช่ไหม?`)) return;
    const key = `event-window:${row.id}`;
    if (this.isBusy(key)) return;
    this.markBusy(key);
    try {
      const saved = await this.persistEventWindows(
        this.eventWindows().filter((w) => w.id !== row.id),
        `ลบอีเวนต์ “${row.name}” แล้ว`,
      );
      if (saved && this.eventEditingId() === row.id) this.resetEventWindowForm();
    } finally {
      this.clearBusy(key);
    }
  }

  protected eventStatusLabel(status: EventWindowStatus): string {
    switch (status) {
      case 'active':
        return 'กำลังทำงาน';
      case 'ended':
        return 'จบแล้ว';
      default:
        return 'รอเริ่ม';
    }
  }

  protected eventStatusTone(status: EventWindowStatus): string {
    switch (status) {
      case 'active':
        return 'is-ok';
      case 'ended':
        return '';
      default:
        return 'is-info';
    }
  }

  private async persistEventWindows(next: EventWindow[], message: string): Promise<boolean> {
    this.savingSetting.set('event-window');
    try {
      await this.http
        .put(`${environment.apiUrl}/admin/settings/event_windows`, { value: JSON.stringify(next) })
        .toPromise();
      this.eventWindows.set(next);
      this.notify(message, 'ok');
      return true;
    } catch (error) {
      this.notify(this.readError(error) ?? 'บันทึกอีเวนต์ไม่สำเร็จ', 'error');
      return false;
    } finally {
      this.savingSetting.set(null);
    }
  }

  private parseEventWindows(raw: string | undefined): EventWindow[] {
    if (!raw) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const rows: EventWindow[] = [];
      for (const item of parsed) {
        if (typeof item !== 'object' || item === null) continue;
        const row = item as Record<string, unknown>;
        const rawName = row['name'];
        const rawStart = row['start'];
        const rawEnd = row['end'];
        const name = typeof rawName === 'string' ? rawName.trim() : '';
        const start = typeof rawStart === 'string' ? rawStart : '';
        const end = typeof rawEnd === 'string' ? rawEnd : '';
        const startMs = this.localMs(start);
        const endMs = this.localMs(end);
        if (!name || startMs === null || endMs === null || endMs <= startMs) continue;
        const rawRewardIds = row['rewardIds'];
        let rewardIds: number[] = [];
        if (Array.isArray(rawRewardIds)) {
          rewardIds = rawRewardIds.filter(
            (id): id is number => typeof id === 'number' && Number.isFinite(id),
          );
        } else {
          const legacyRewardId = row['rewardId'];
          if (typeof legacyRewardId === 'number' && Number.isFinite(legacyRewardId)) {
            rewardIds = [legacyRewardId];
          }
        }
        const rawId = row['id'];
        const id =
          typeof rawId === 'string' && rawId
            ? rawId
            : `ew-${Date.now()}-${rows.length}-${Math.random().toString(36).slice(2, 8)}`;
        rows.push({ id, name, start, end, rewardIds, enabled: row['enabled'] !== false });
      }
      return rows;
    } catch {
      return [];
    }
  }

  private localMs(value: string): number | null {
    if (!value) return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
    if (match) {
      const date = new Date(
        Number(match[1]),
        Number(match[2]) - 1,
        Number(match[3]),
        Number(match[4]),
        Number(match[5]),
        Number(match[6] ?? 0),
      );
      const time = date.getTime();
      return Number.isNaN(time) ? null : time;
    }
    const parsed = new Date(value);
    const time = parsed.getTime();
    return Number.isNaN(time) ? null : time;
  }

  private rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
    return aStart < bEnd && bStart < aEnd;
  }

  // --- SSO --------------------------------------------------------------

  protected toggleSsoFormProvider(provider: string): void {
    const has = this.ssoForm.providers.includes(provider);
    this.ssoForm.providers = has
      ? this.ssoForm.providers.filter((p) => p !== provider)
      : [...this.ssoForm.providers, provider];
  }

  protected clientAllows(client: SsoClient, provider: string): boolean {
    return (client.providers || []).map((p) => p.toLowerCase()).includes(provider);
  }

  protected async toggleSsoClientProvider(client: SsoClient, provider: string): Promise<void> {
    const key = `sso:${client.id}:${provider}`;
    if (this.isBusy(key)) return;
    const current = (client.providers || []).map((p) => p.toLowerCase());
    const next = current.includes(provider)
      ? current.filter((p) => p !== provider)
      : [...current, provider];
    if (next.length === 0) {
      this.notify('ต้องเลือกอย่างน้อย 1 ช่องทาง', 'error');
      return;
    }
    const previous = client.providers;
    this.markBusy(key);
    this.ssoClients.update((list) =>
      list.map((c) => (c.id === client.id ? { ...c, providers: next } : c)),
    );
    try {
      const updated = await this.http
        .put<SsoClient>(`${environment.apiUrl}/admin/sso/clients/${client.id}`, { providers: next })
        .toPromise();
      if (updated) this.ssoClients.update((list) => list.map((c) => (c.id === client.id ? updated : c)));
    } catch (error) {
      this.ssoClients.update((list) =>
        list.map((c) => (c.id === client.id ? { ...c, providers: previous } : c)),
      );
      this.notify(this.readError(error) ?? 'อัปเดตช่องทาง SSO ไม่สำเร็จ', 'error');
    } finally {
      this.clearBusy(key);
    }
  }

  protected async saveSsoClient(): Promise<void> {
    const name = this.ssoForm.name.trim();
    const redirect = this.ssoForm.redirect_uri.trim();
    if (!name || !redirect) {
      this.notify('ต้องใส่ชื่อเว็บและ redirect URI', 'error');
      return;
    }
    if (this.ssoForm.providers.length === 0) {
      this.notify('ต้องเลือกอย่างน้อย 1 ช่องทาง', 'error');
      return;
    }
    this.savingSetting.set('sso-create');
    try {
      await this.http
        .post(`${environment.apiUrl}/admin/sso/clients`, { ...this.ssoForm, name, redirect_uri: redirect })
        .toPromise();
      this.notify(`เพิ่ม SSO client “${name}” แล้ว`, 'ok');
      this.ssoForm = { name: '', redirect_uri: '', providers: [...this.ssoProviders] };
      await this.refreshSso();
    } catch (error) {
      this.notify(this.readError(error) ?? 'เพิ่ม SSO client ไม่สำเร็จ', 'error');
    } finally {
      this.savingSetting.set(null);
    }
  }

  protected async deleteSsoClient(client: SsoClient): Promise<void> {
    if (!this.confirm(`ลบ SSO client “${client.name}” ใช่ไหม? เว็บนี้จะล็อกอินผ่าน SSO ไม่ได้อีก`)) return;
    try {
      await this.http.delete(`${environment.apiUrl}/admin/sso/clients/${client.id}`).toPromise();
      this.notify(`ลบ SSO client “${client.name}” แล้ว`, 'ok');
      await this.refreshSso();
    } catch (error) {
      this.notify(this.readError(error) ?? 'ลบ SSO client ไม่สำเร็จ', 'error');
    }
  }

  protected async refreshSso(): Promise<void> {
    const sso = await this.http
      .get<SsoClient[]>(`${environment.apiUrl}/admin/sso/clients`)
      .toPromise();
    if (sso) this.ssoClients.set(sso);
  }

  // --- Display helpers --------------------------------------------------

  /** Hide personal data while sharing the admin screen on stream. */
  protected sensitive(value: string | number | null | undefined, fallback = '—'): string {
    const text = value === null || value === undefined ? '' : String(value).trim();
    if (!text) return fallback;
    return this.streamerMode() ? STREAMER_MASK : text;
  }

  protected formatNumber(value: number | null | undefined): string {
    return new Intl.NumberFormat('th-TH').format(Number(value ?? 0));
  }

  protected formatDate(value: string | null | undefined): string {
    if (!value) return '—';
    const parsed = new Date(value.replace(' ', 'T'));
    if (Number.isNaN(parsed.getTime())) return value;
    return new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short' }).format(parsed);
  }

  protected lastUpdatedLabel = computed(() => {
    const at = this.lastUpdated();
    if (!at) return '';
    return `อัปเดต ${new Intl.DateTimeFormat('th-TH', { timeStyle: 'short' }).format(at)}`;
  });

  protected statusLabel(status: string): string {
    return REDEMPTION_STATUSES.find((s) => s.value === status)?.label ?? status;
  }

  protected indexOf(reward: AdminReward): number {
    return this.rewards().indexOf(reward);
  }

  protected hasDiscount(reward: AdminReward): boolean {
    const discount = reward.discount_cost;
    if (discount === null || discount === undefined) return false;
    const parsed = Number(discount);
    const fullCost = Number(reward.cost);
    return Number.isInteger(parsed) && parsed >= 0 && parsed < fullCost;
  }

  protected discountPercent(reward: AdminReward): number | null {
    const raw = reward.discount_percent;
    if (raw === null || raw === undefined || String(raw).trim() === '') return null;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed >= 1 && parsed <= 100 ? parsed : null;
  }

  protected onCostChange(value: number | null): void {
    this.form.cost = value as number;
    this.syncPercentDiscount();
  }

  protected onDiscountPercentChange(value: number | null): void {
    this.form.discount_percent = value;
    if (value === null || value === undefined || String(value).trim() === '') {
      this.form.discount_cost = null;
      return;
    }
    this.syncPercentDiscount();
  }

  protected onDiscountCostChange(value: number | null): void {
    this.form.discount_cost = value;
    if (value !== null && value !== undefined && String(value).trim() !== '') {
      this.form.discount_percent = null;
    }
  }

  private syncPercentDiscount(): void {
    const raw = this.form.discount_percent;
    if (raw === null || raw === undefined || String(raw).trim() === '') return;
    const percent = Number(raw);
    const cost = Number(this.form.cost);
    if (!Number.isInteger(percent) || percent < 1 || percent > 100 || !Number.isFinite(cost) || cost <= 0) {
      return;
    }
    this.form.discount_cost = Math.max(0, Math.round((cost * (100 - percent)) / 100));
  }

  /** Delivery detail the reward asked for, or '' when the user left it empty. */
  protected deliveryValue(row: RedemptionRow): string {
    switch (row.contact_type) {
      case 'email':
        return (row.email ?? '').trim();
      case 'epic_id':
        return (row.epic_username ?? '').trim();
      case 'warframe_ign':
        return (row.warframe_ign ?? '').trim();
      case 'slap_em_up_uid':
        return (row.slap_em_up_uid ?? '').trim();
      default:
        return '';
    }
  }

  protected contactName(type: ContactType | null | undefined): string {
    switch (type) {
      case 'email':
        return 'อีเมล';
      case 'epic_id':
        return 'Epic ID';
      case 'warframe_ign':
        return 'Warframe IGN';
      case 'slap_em_up_uid':
        return "Slap 'em UP! UID";
      default:
        return '';
    }
  }
  protected statusTone(status: string | null | undefined): string {
    switch (status) {
      case 'delivered':
        return 'is-ok';
      case 'shipped':
        return 'is-info';
      case 'cancelled':
        return 'is-danger';
      default:
        return 'is-warn';
    }
  }

  protected userInitial(name: string): string {
    return (name || '?').trim().charAt(0).toUpperCase() || '?';
  }

  protected isBusy(key: string): boolean {
    return this.busyKeys().has(key);
  }

  protected dismissNotice(): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.notice.set(null);
  }

  protected async copy(text: string, label: string): Promise<void> {
    if (!this.isBrowser) return;
    try {
      await navigator.clipboard.writeText(text);
      this.notify(`คัดลอก${label}แล้ว`, 'ok');
    } catch {
      this.notify(`คัดลอก${label}ไม่สำเร็จ — เลือกข้อความแล้วกด Ctrl+C`, 'error');
    }
  }

  // --- Internals --------------------------------------------------------

  private emptyForm(): AdminReward {
    return {
      title: '',
      description: '',
      cost: 100,
      discount_cost: null,
      discount_percent: null,
      accent: 'peach',
      icon: '✦',
      stock: 10,
      enabled: 1,
      claimable: 1,
      one_per_user: 0,
      contact_type: null,
      pre_claim_alert_enabled: 0,
      pre_claim_alert_message: '',
      require_discord_member: 0,
    };
  }

  private markBusy(key: string): void {
    this.busyKeys.update((keys) => new Set(keys).add(key));
  }

  private clearBusy(key: string): void {
    this.busyKeys.update((keys) => {
      const next = new Set(keys);
      next.delete(key);
      return next;
    });
  }

  private showDialog(ref: ElementRef<HTMLDialogElement> | undefined, focus?: string): void {
    if (!this.isBrowser || !ref) return;
    const dialog = ref.nativeElement;
    if (!dialog.open) dialog.showModal();
    if (focus && this.isBrowser) {
      setTimeout(() => dialog.querySelector<HTMLElement>(focus)?.focus(), 0);
    }
  }

  private confirm(message: string): boolean {
    return !this.isBrowser || window.confirm(message);
  }

  private notify(text: string, tone: ToastTone): void {
    this.notice.set({ text, tone });
    if (!this.isBrowser) return;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.notice.set(null), tone === 'error' ? 9000 : 5000);
  }

  private readError(error: unknown): string | null {
    if (typeof error !== 'object' || error === null) return null;
    const body = (error as { error?: unknown }).error;
    if (typeof body === 'string') return body;
    if (typeof body === 'object' && body !== null) {
      const message = (body as { error?: unknown }).error;
      if (typeof message === 'string') return message;
    }
    return null;
  }
}
