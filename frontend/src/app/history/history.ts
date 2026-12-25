import { Component, OnInit, signal } from '@angular/core';
import { RouterLink, Router } from '@angular/router';
import { HttpClient, HttpClientModule } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { ThaiDatePipe } from '../thai-date.pipe';
import { clearLocalAuth } from '../auth-session';

interface CoinRow {
  readonly id: number;
  readonly amount: number;
  readonly reason: string | null;
  readonly created_at: string;
}

interface RedeemRow {
  readonly id: number;
  readonly redeemed_at: string;
  readonly rolled_back_at?: string | null;
  readonly reward_title: string | null;
  readonly cost: number | null;
  readonly status?: string | null;
}

@Component({
  selector: 'app-history',
  standalone: true,
  imports: [RouterLink, HttpClientModule, ThaiDatePipe],
  templateUrl: './history.html',
  styleUrl: './history.css',
})
export class History implements OnInit {
  protected readonly coins = signal<readonly CoinRow[]>([]);
  protected readonly redeems = signal<readonly RedeemRow[]>([]);
  protected readonly loading = signal(true);
  protected readonly notice = signal<string | null>(null);

  protected readonly statusMap: Record<string, string> = {
    'processing': 'กำลังดำเนินการ',
    'shipped': 'จัดส่งแล้ว',
    'delivered': 'ได้รับแล้ว',
    'cancelled': 'ยกเลิกแล้ว',
    'failed': 'ล้มเหลว',
  };

  constructor(private http: HttpClient, private router: Router) {}

  protected getStatus(status: string | null | undefined): string {
    if (!status) return 'กำลังดำเนินการ';
    return this.statusMap[status.toLowerCase()] || status;
  }

  protected isZeroCoinSpend(row: CoinRow): boolean {
    const amount = Number(row.amount) || 0;
    return amount === 0 && (row.reason || '').toLowerCase().startsWith('redeem:');
  }

  protected isRollbackRedeem(row: CoinRow): boolean {
    return (row.reason || '').toLowerCase().startsWith('rollback redeem #');
  }

  protected coinAmountLabel(row: CoinRow): string {
    const amount = Number(row.amount) || 0;
    if (this.isZeroCoinSpend(row)) return '-0 AC';
    if (amount === 0 && this.isRollbackRedeem(row)) return '+0 AC';
    return `${amount > 0 ? '+' : ''}${amount} AC`;
  }

  async ngOnInit() {
    if (typeof window === 'undefined') return;
    const saved = localStorage.getItem('user_profile');
    if (!saved) {
      this.router.navigateByUrl('/login');
      return;
    }
    let userId = '';
    try {
      userId = JSON.parse(saved).id || '';
    } catch { /* ignore */ }
    if (!userId) {
      this.router.navigateByUrl('/login');
      return;
    }
    const bust = `t=${Date.now()}`;
    try {
      const [c, r]: any[] = await Promise.all([
        this.http.get(`${environment.apiUrl}/users/${encodeURIComponent(userId)}/coin-history?${bust}`).toPromise().catch(() => []),
        this.http.get(`${environment.apiUrl}/users/${encodeURIComponent(userId)}/redemptions?${bust}`).toPromise().catch(() => []),
      ]);
      this.coins.set(Array.isArray(c) ? c : []);
      const redeems = Array.isArray(r) ? r : [];
      this.redeems.set(
        redeems.filter((row) => (row.status || '').toLowerCase() !== 'rolled_back'),
      );
    } catch {
      this.notice.set('โหลดประวัติไม่สำเร็จ ลองรีเฟรชอีกครั้ง');
    } finally {
      this.loading.set(false);
    }
  }

  protected logout(): void {
    clearLocalAuth();
    this.router.navigateByUrl('/login');
  }
}
