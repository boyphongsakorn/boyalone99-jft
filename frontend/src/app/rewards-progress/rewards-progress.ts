import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { ThaiDatePipe } from '../thai-date.pipe';
import { TWITCH_LIVE_DELAY_WARNING, TwitchLiveService } from '../twitch-live.service';

interface RedemptionProcess {
  id: number;
  reward_title: string;
  cost: number;
  redeemed_at: string;
  status: string;
}

@Component({
  selector: 'app-rewards-progress',
  imports: [CommonModule, RouterLink, ThaiDatePipe],
  templateUrl: './rewards-progress.html',
  styleUrl: './rewards-progress.css',
})
export class RewardsProgress implements OnInit {
  protected readonly processes = signal<readonly RedemptionProcess[]>([]);
  protected readonly loading = signal(true);
  protected readonly notice = signal<string | null>(null);
  protected readonly isLive = signal(false);
  protected readonly liveWarning = TWITCH_LIVE_DELAY_WARNING;

  protected readonly statusMap: Record<string, string> = {
    'processing': 'กำลังดำเนินการ',
    'shipped': 'จัดส่งแล้ว',
    'delivered': 'ได้รับแล้ว',
    'cancelled': 'ยกเลิกแล้ว',
    'failed': 'ล้มเหลว',
  };

  constructor(private http: HttpClient, private twitchLive: TwitchLiveService) {}

  protected getStatus(status: string | null | undefined): string {
    if (!status) return 'กำลังดำเนินการ';
    return this.statusMap[status.toLowerCase()] || status;
  }

  async ngOnInit() {
    if (typeof window === 'undefined') return;
    const livePromise = this.twitchLive.isBoyaloneLiveNow();
    const saved = localStorage.getItem('user_profile');
    if (!saved) {
      this.isLive.set(await livePromise);
      this.loading.set(false);
      return;
    }

    try {
      const userId = JSON.parse(saved).id;
      const bust = `t=${Date.now()}`;
      const [redemptionsResult, liveResult] = await Promise.allSettled([
        this.http.get<RedemptionProcess[]>(`${environment.apiUrl}/users/${encodeURIComponent(userId)}/redemptions?${bust}`).toPromise(),
        livePromise,
      ]);
      if (liveResult.status === 'fulfilled') this.isLive.set(liveResult.value);
      if (redemptionsResult.status === 'fulfilled') {
        const rows = Array.isArray(redemptionsResult.value) ? redemptionsResult.value : [];
        this.processes.set(
          rows.filter((row) => (row.status || '').toLowerCase() !== 'rolled_back'),
        );
      } else {
        this.notice.set('โหลดความคืบหน้าไม่สำเร็จ ลองอีกครั้ง');
      }
    } catch (e) {
      this.notice.set('โหลดความคืบหน้าไม่สำเร็จ ลองอีกครั้ง');
    } finally {
      this.loading.set(false);
    }
  }
}
