import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { environment } from '../../environments/environment';

interface AuthStatus {
  hasSecret?: boolean;
}

interface QrResponse {
  qrCode?: string;
}

interface VerifyResponse {
  success?: boolean;
  adminToken?: string;
}

@Component({
  selector: 'app-admin-auth',
  imports: [FormsModule],
  templateUrl: './admin-auth.html',
  styleUrl: './admin-auth.css',
})
export class AdminAuth implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly isBrowser = typeof window !== 'undefined';

  protected readonly otp = signal('');
  protected readonly qrCode = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly loading = signal(false);
  protected readonly checked = signal(false);

  async ngOnInit(): Promise<void> {
    if (!this.isBrowser) return;

    if (localStorage.getItem('admin_token')) {
      // Only the backend can confirm the token is still valid.
      try {
        await this.http.get(`${environment.apiUrl}/admin/settings`).toPromise();
        void this.router.navigateByUrl('/');
        return;
      } catch {
        localStorage.removeItem('admin_token');
      }
    }

    try {
      const status = await this.http
        .get<AuthStatus>(`${environment.apiUrl}/admin/auth/status`)
        .toPromise();
      if (!status?.hasSecret) {
        const res = await this.http
          .get<QrResponse>(`${environment.apiUrl}/admin/auth/qr`)
          .toPromise();
        if (res?.qrCode) this.qrCode.set(res.qrCode);
      }
    } catch {
      this.error.set('เริ่มต้นระบบยืนยันตัวตนไม่สำเร็จ — ตรวจสอบว่า backend ทำงานอยู่');
    } finally {
      this.checked.set(true);
    }
  }

  protected async verify(): Promise<void> {
    const token = this.otp().replace(/\s/g, '');
    if (!/^\d{6}$/.test(token)) {
      this.error.set('กรอกรหัส 6 หลัก (ตัวเลขเท่านั้น)');
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.http
        .post<VerifyResponse>(`${environment.apiUrl}/admin/auth/verify`, { token })
        .toPromise();
      if (res?.success && res.adminToken) {
        localStorage.setItem('admin_token', res.adminToken);
        void this.router.navigateByUrl('/');
        return;
      }
      this.error.set('รหัสไม่ถูกต้อง — ตรวจสอบนาฬิกาเครื่องนี้ให้ตรงเวลา แล้วลองใหม่');
    } catch (error) {
      this.error.set(this.readError(error) ?? 'รหัสไม่ถูกต้องหรือหมดอายุ — ลองรหัสใหม่');
    } finally {
      this.loading.set(false);
    }
  }

  protected onOtpInput(value: string): void {
    this.otp.set(value.replace(/\D/g, '').slice(0, 6));
    if (this.error()) this.error.set(null);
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
