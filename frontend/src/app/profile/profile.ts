import { Component, signal, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { SiteHeader } from '../site-header/site-header';
import { clearGoogleAccessToken, clearLocalAuth } from '../auth-session';

@Component({
  selector: 'app-profile',
  imports: [FormsModule, RouterLink, SiteHeader],
  templateUrl: './profile.html',
  styleUrl: './profile.css',
})
export class Profile implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  protected email = signal('');
  protected epicUsername = signal('');
  protected warframeIgn = signal('');
  protected slapEmUpUid = signal('');
  protected displayName = signal('');
  protected userAvatar = signal('https://cdn.discordapp.com/embed/avatars/0.png');
  protected isEditing = signal(false);
  protected saveStatus = signal<'idle' | 'saving' | 'saved' | 'error'>('idle');
  protected pendingEmail = signal(0);
  protected pendingEpic = signal(0);
  protected pendingWarframe = signal(0);
  protected pendingSlapEmUp = signal(0);
  protected lockNotice = signal<string | null>(null);
  // Originals — used to detect "clearing" a value that an in-process redemption needs
  private origEmail = '';
  private origEpic = '';
  private origWarframe = '';
  private origSlapEmUp = '';
  protected linkedDiscord = signal<string | null>(null);
  protected linkedTwitch = signal<string | null>(null);
  protected linkedYoutube = signal<string | null>(null);
  protected mainProvider = signal<string | null>(null);

  async ngOnInit() {
    if (typeof window === 'undefined') return;
    if (!localStorage.getItem('user_profile')) {
      this.router.navigateByUrl('/login');
      return;
    }

    // Try to load profile from local session first
    const savedUser = localStorage.getItem('user_profile');
    let userId: string | null = null;
    if (savedUser) {
      try {
        const parsed = JSON.parse(savedUser);
        userId = parsed.id || null;
        this.displayName.set(parsed.username || parsed.global_name || '');
        const rawProvider = (parsed.provider || '').toLowerCase();
        this.mainProvider.set(rawProvider === 'google' ? 'youtube' : (rawProvider || null));
        this.email.set(parsed.email || '');
        // Avatar priority: avatarUrl (Google/Twitch full URL) → avatar
        // (may be Discord hash or full URL) → default
        if (parsed.avatarUrl) {
          this.userAvatar.set(parsed.avatarUrl);
        } else if (parsed.avatar) {
          const raw = String(parsed.avatar);
          if (raw.startsWith('http')) {
            this.userAvatar.set(raw);
          } else {
            const rawId = String(parsed.id || '').replace(/^discord:/, '');
            this.userAvatar.set(`https://cdn.discordapp.com/avatars/${rawId}/${raw}.png`);
          }
        }
        if (parsed.provider === 'discord') {
          this.linkedDiscord.set(parsed.username || 'Linked');
        } else if (parsed.provider === 'twitch') {
          this.linkedTwitch.set(parsed.twitch_username || parsed.username || 'Linked');
        } else if (parsed.provider === 'google' || parsed.provider === 'youtube') {
          this.linkedYoutube.set(parsed.username || 'Linked');
        }
        if (parsed.linkedDiscord) this.linkedDiscord.set(parsed.linkedDiscord);
        if (parsed.linkedTwitch) this.linkedTwitch.set(parsed.linkedTwitch);
        if (parsed.linkedYoutube) this.linkedYoutube.set(parsed.linkedYoutube);
        // Check separate linked socials
        const twitch = localStorage.getItem('linked_twitch');
        if (twitch) this.linkedTwitch.set(twitch);
        const youtube = localStorage.getItem('linked_youtube');
        if (youtube) this.linkedYoutube.set(youtube);
      } catch (e) {
        console.error('Failed to parse saved profile', e);
      }
    }
    // Then load real data from database
    if (userId) {
      try {
        void this.refreshEditLock(userId);
        const profile: any = await this.http
          .get(`${environment.apiUrl}/users/${encodeURIComponent(userId)}`)
          .toPromise();
        if (profile) {
          this.email.set(profile.email || '');
          this.epicUsername.set(profile.epic_username || '');
          this.warframeIgn.set(profile.warframe_ign || '');
          this.slapEmUpUid.set(profile.slap_em_up_uid || '');
          this.origEmail = (profile.email || '').trim();
          this.origEpic = (profile.epic_username || '').trim();
          this.origWarframe = (profile.warframe_ign || '').trim();
          this.origSlapEmUp = (profile.slap_em_up_uid || '').trim();
          if (profile.username) this.displayName.set(profile.username);
          // DB is source of truth for links — show linked even if localStorage missed it
          if (profile.twitch_id || profile.twitch_username) {
            this.linkedTwitch.set(profile.twitch_username || 'Linked');
            try { localStorage.setItem('linked_twitch', profile.twitch_username || 'Linked'); } catch { /* ignore */ }
          }
          if (profile.google_sub || profile.google_email) {
            const name = profile.google_email ? profile.google_email.split('@')[0] : 'Linked';
            this.linkedYoutube.set(name);
            try { localStorage.setItem('linked_youtube', name); } catch { /* ignore */ }
          }
          // Avatar fallback: if current avatar is the default placeholder but
          // the DB still has a stored Discord/Twitch avatar, use that instead
          const current = this.userAvatar();
          const isPlaceholder = !current || current.includes('embed/avatars/0.png');
          if (isPlaceholder && profile.avatar) {
            const raw = String(profile.avatar);
            if (raw.startsWith('http')) {
              this.userAvatar.set(raw);
            } else {
              const rawId = String(profile.id || userId).replace(/^discord:/, '');
              this.userAvatar.set(`https://cdn.discordapp.com/avatars/${rawId}/${raw}.png`);
            }
          }
        }
      } catch (e) {
        console.error('Failed to fetch profile from database', e);
      }
    }
  }

  // Editing stays open, but a field tied to an in-process redemption cannot be
  // emptied — admin still needs it to deliver the gift.
  protected emailInProcess(): boolean {
    return this.pendingEmail() > 0;
  }
  protected epicInProcess(): boolean {
    return this.pendingEpic() > 0;
  }
  protected warframeInProcess(): boolean {
    return this.pendingWarframe() > 0;
  }
  protected slapEmUpInProcess(): boolean {
    return this.pendingSlapEmUp() > 0;
  }

  protected emailEmptied(): boolean {
    return this.isEditing() && this.emailInProcess() && !this.email().trim();
  }
  protected epicEmptied(): boolean {
    return this.isEditing() && this.epicInProcess() && !this.epicUsername().trim();
  }
  protected warframeEmptied(): boolean {
    return this.isEditing() && this.warframeInProcess() && !this.warframeIgn().trim();
  }
  protected slapEmUpEmptied(): boolean {
    return this.isEditing() && this.slapEmUpInProcess() && !this.slapEmUpUid().trim();
  }
  protected hasEmptiedLockedField(): boolean {
    return (
      this.emailEmptied() ||
      this.epicEmptied() ||
      this.warframeEmptied() ||
      this.slapEmUpEmptied()
    );
  }

  private async refreshEditLock(userId: string): Promise<void> {
    try {
      const res = await this.http
        .get(`${environment.apiUrl}/users/${encodeURIComponent(userId)}/redemptions`)
        .toPromise();
      const rows = Array.isArray(res) ? res : [];
      const pending = rows.filter(
        (r: any) => !r.status || r.status === 'processing' || r.status === 'shipped',
      );
      this.pendingEmail.set(pending.filter((r: any) => r.contact_type === 'email').length);
      this.pendingEpic.set(pending.filter((r: any) => r.contact_type === 'epic_id').length);
      this.pendingWarframe.set(pending.filter((r: any) => r.contact_type === 'warframe_ign').length);
      this.pendingSlapEmUp.set(
        pending.filter((r: any) => r.contact_type === 'slap_em_up_uid').length,
      );
    } catch (e) {
      console.error('Failed to fetch redemptions for edit lock', e);
    }
  }

  protected linkSocial(provider: 'Discord' | 'Twitch' | 'YouTube'): void {
    if (typeof window === 'undefined') return;
    const root = window.location.origin;
    // Link flow via state (redirect_uri stays static for Twitch)
    const saved = localStorage.getItem('user_profile');
    const mainId = saved ? (JSON.parse(saved).id || '') : '';
    const redirectUri = `${root}/login/callback`;
    const state = btoa(JSON.stringify({ provider: provider.toLowerCase(), link: true, linkUserId: mainId }));
    const providerSettings = {
      Discord: {
        clientId: environment.discordClientId,
        endpoint: 'https://discord.com/api/oauth2/authorize',
        scope: 'identify email',
      },
      Twitch: {
        clientId: environment.twitchClientId,
        endpoint: 'https://id.twitch.tv/oauth2/authorize',
        scope: 'user:read:email',
      },
      YouTube: {
        clientId: environment.youtubeClientId,
        endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
        scope: 'openid email profile https://www.googleapis.com/auth/youtube.readonly',
      },
    } as const;
    const settings = providerSettings[provider];
    if (!settings || settings.clientId.startsWith('YOUR_')) {
      return;
    }
    const params = new URLSearchParams({
      client_id: settings.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: settings.scope,
      state,
    });
    window.location.href = `${settings.endpoint}?${params.toString()}`;
  }

  protected async unlinkSocial(provider: 'twitch' | 'youtube'): Promise<void> {
    if (typeof window === 'undefined') return;
    if (provider === 'twitch') {
      const saved = localStorage.getItem('user_profile');
      const userId = saved ? (JSON.parse(saved).id || '') : '';
      try {
        if (userId) {
          await this.http
            .delete(`${environment.apiUrl}/auth/twitch/link?userId=${encodeURIComponent(userId)}`)
            .toPromise();
        }
      } catch (e) {
        console.error('Failed to unlink Twitch', e);
      }
      localStorage.removeItem('linked_twitch');
      this.linkedTwitch.set(null);
    } else {
      localStorage.removeItem('linked_youtube');
      clearGoogleAccessToken();
      this.linkedYoutube.set(null);
    }
  }

  protected toggleEdit(): void {
    if (this.isEditing()) {
      this.lockNotice.set(null);
      if (this.hasEmptiedLockedField()) {
        this.lockNotice.set(
          'มีของรางวัลที่กำลังจัดส่งอยู่ — ห้ามลบข้อมูลที่ต้องใช้ส่งของออกจนกว่าจะส่งมอบครบทุกชิ้น',
        );
        return;
      }
      void this.saveProfile();
      return;
    }
    this.lockNotice.set(null);
    this.saveStatus.set('idle');
    this.isEditing.set(true);
  }

  protected cancelEdit(): void {
    if (this.saveStatus() === 'saving') return;
    this.email.set(this.origEmail);
    this.epicUsername.set(this.origEpic);
    this.warframeIgn.set(this.origWarframe);
    this.slapEmUpUid.set(this.origSlapEmUp);
    this.lockNotice.set(null);
    this.saveStatus.set('idle');
    this.isEditing.set(false);
  }

  protected dismissLockNotice(): void {
    this.lockNotice.set(null);
  }

  protected async saveProfile(): Promise<void> {
    if (this.hasEmptiedLockedField()) {
      this.lockNotice.set(
        'มีของรางวัลที่กำลังจัดส่งอยู่ — ห้ามลบข้อมูลที่ต้องใช้ส่งของออกจนกว่าจะส่งมอบครบทุกชิ้น',
      );
      return;
    }
    this.saveStatus.set('saving');
    try {
      const saved = localStorage.getItem('user_profile');
      const userId = saved ? (JSON.parse(saved).id || '') : '';
      if (!userId) throw new Error('Not logged in');
      const updated: any = await this.http
        .put(`${environment.apiUrl}/users/${encodeURIComponent(userId)}`, {
          email: this.email().trim(),
          epic_username: this.epicUsername().trim(),
          warframe_ign: this.warframeIgn().trim(),
          slap_em_up_uid: this.slapEmUpUid().trim(),
        })
        .toPromise();
      if (updated) {
        this.email.set(updated.email || '');
        this.epicUsername.set(updated.epic_username || '');
        this.warframeIgn.set(updated.warframe_ign || '');
        this.slapEmUpUid.set(updated.slap_em_up_uid || '');
        this.origEmail = (updated.email || '').trim();
        this.origEpic = (updated.epic_username || '').trim();
        this.origWarframe = (updated.warframe_ign || '').trim();
        this.origSlapEmUp = (updated.slap_em_up_uid || '').trim();
      }
      this.saveStatus.set('saved');
      this.isEditing.set(false);
      setTimeout(() => {
        if (this.saveStatus() === 'saved') this.saveStatus.set('idle');
      }, 3000);
      // Saved contact info may affect pending deliveries — re-check the lock
      try { await this.refreshEditLock(userId); } catch { /* ignore */ }
    } catch (e) {
      console.error('Failed to save profile', e);
      this.saveStatus.set('error');
    }
  }

  protected logout(): void {
    clearLocalAuth();
    this.router.navigateByUrl('/');
  }
}
