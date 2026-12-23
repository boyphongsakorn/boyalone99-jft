import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { NgOptimizedImage } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';

type EventPhase = 'active' | 'upcoming';

interface EventWindow {
  id: string;
  name: string;
  start: string;
  end: string;
}

interface EventWindowView extends EventWindow {
  phase: EventPhase;
  startMs: number;
  endMs: number;
}

interface Countdown {
  days: number;
  clock: string;
}

interface PublicSettings {
  event_windows?: unknown;
}

const DATE_FORMAT = new Intl.DateTimeFormat('th-TH', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const TIME_FORMAT = new Intl.DateTimeFormat('th-TH', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

@Component({
  selector: 'app-obs-next-event',
  imports: [NgOptimizedImage],
  templateUrl: './obs-next-event.html',
  styleUrl: './obs-next-event.css',
  host: {
    class: 'obs-event-host',
  },
})
export class ObsNextEvent implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly isBrowser = typeof window !== 'undefined';
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;

  protected readonly now = signal(Date.now());
  protected readonly windows = signal<readonly EventWindow[]>([]);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  protected readonly selected = computed<EventWindowView | null>(() => {
    const now = this.now();
    const candidates: Array<Omit<EventWindowView, 'phase'>> = [];

    for (const row of this.windows()) {
      const startMs = this.localMs(row.start);
      const endMs = this.localMs(row.end);
      if (startMs === null || endMs === null || endMs <= startMs || endMs <= now) continue;
      candidates.push({ ...row, startMs, endMs });
    }

    const active = candidates
      .filter((row) => now >= row.startMs)
      .sort((a, b) => a.endMs - b.endMs || a.startMs - b.startMs)[0];
    if (active) return { ...active, phase: 'active' };

    const upcoming = candidates
      .filter((row) => row.startMs > now)
      .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)[0];
    return upcoming ? { ...upcoming, phase: 'upcoming' } : null;
  });

  protected readonly countdown = computed<Countdown | null>(() => {
    const item = this.selected();
    if (!item) return null;
    const target = item.phase === 'active' ? item.endMs : item.startMs;
    const remainingSeconds = Math.max(0, Math.ceil((target - this.now()) / 1000));
    const days = Math.floor(remainingSeconds / 86400);
    const hours = Math.floor((remainingSeconds % 86400) / 3600);
    const minutes = Math.floor((remainingSeconds % 3600) / 60);
    const seconds = remainingSeconds % 60;
    return {
      days,
      clock: [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':'),
    };
  });

  protected readonly scheduleDate = computed(() => {
    const item = this.selected();
    if (!item) return '';
    const startDay = DATE_FORMAT.format(new Date(item.startMs));
    const endDay = DATE_FORMAT.format(new Date(item.endMs));
    return startDay === endDay ? startDay : `${startDay} – ${endDay}`;
  });

  protected readonly scheduleTime = computed(() => {
    const item = this.selected();
    if (!item) return '';
    const startTime = TIME_FORMAT.format(new Date(item.startMs));
    const endTime = TIME_FORMAT.format(new Date(item.endMs));
    return `${startTime} – ${endTime} น.`;
  });

  protected readonly countdownLabel = computed(() =>
    this.selected()?.phase === 'active' ? 'เหลือเวลา' : 'เริ่มใน',
  );

  protected readonly targetLabel = computed(() => {
    const item = this.selected();
    if (!item) return '';
    const target = item.phase === 'active' ? item.endMs : item.startMs;
    const prefix = item.phase === 'active' ? 'สิ้นสุด' : 'เริ่ม';
    return `${prefix} ${DATE_FORMAT.format(new Date(target))} · ${TIME_FORMAT.format(new Date(target))} น.`;
  });

  async ngOnInit(): Promise<void> {
    if (!this.isBrowser) return;
    this.now.set(Date.now());
    this.tickTimer = setInterval(() => this.now.set(Date.now()), 1000);
    await this.loadEventWindows();
    this.refreshTimer = setInterval(() => void this.loadEventWindows(), 30000);
  }

  ngOnDestroy(): void {
    if (this.tickTimer !== null) clearInterval(this.tickTimer);
    if (this.refreshTimer !== null) clearInterval(this.refreshTimer);
  }

  private async loadEventWindows(): Promise<void> {
    try {
      const settings = await firstValueFrom(
        this.http.get<PublicSettings>(`${environment.apiUrl}/settings?t=${Date.now()}`),
      );
      this.windows.set(this.parseWindows(settings?.event_windows));
      this.loadFailed.set(false);
    } catch {
      this.loadFailed.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  private parseWindows(raw: unknown): EventWindow[] {
    if (!Array.isArray(raw)) return [];
    const rows: EventWindow[] = [];
    for (const item of raw) {
      if (typeof item !== 'object' || item === null) continue;
      const row = item as Record<string, unknown>;
      if (row['enabled'] === false) continue;
      const name = typeof row['name'] === 'string' ? row['name'].trim() : '';
      const start = typeof row['start'] === 'string' ? row['start'].trim() : '';
      const end = typeof row['end'] === 'string' ? row['end'].trim() : '';
      if (!name || !start || !end) continue;
      if (this.localMs(start) === null || this.localMs(end) === null) continue;
      const rawId = row['id'];
      const id = typeof rawId === 'string' && rawId ? rawId : `${name}:${start}`;
      rows.push({ id, name, start, end });
    }
    return rows;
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
    const time = new Date(value).getTime();
    return Number.isNaN(time) ? null : time;
  }
}
