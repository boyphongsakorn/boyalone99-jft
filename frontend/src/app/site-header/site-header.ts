import { Component, input, output } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

@Component({
  selector: 'app-site-header',
  imports: [RouterLink, RouterLinkActive],
  template: `
    <header class="site-header">
      <div class="header-inner">
        <a class="brand" routerLink="/" aria-label="BoyAlone99 Community — หน้าแรก">
          <span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>
          <span class="brand-name">BoyAlone99 <small>Community</small></span>
        </a>

        <nav class="site-nav" aria-label="เมนูหลัก">
          <a
            routerLink="/"
            routerLinkActive="is-active"
            [routerLinkActiveOptions]="{ exact: true }"
            ariaCurrentWhenActive="page"
          >ของรางวัล</a>
          <a routerLink="/alone-coin" routerLinkActive="is-active" ariaCurrentWhenActive="page">วิธีรับเหรียญ</a>
          @if (isLoggedIn()) {
            <a routerLink="/history" routerLinkActive="is-active" ariaCurrentWhenActive="page">ประวัติ</a>
            <a routerLink="/progress" routerLinkActive="is-active" ariaCurrentWhenActive="page">สถานะจัดส่ง</a>
          }
        </nav>

        <div class="header-actions">
          @if (isLoggedIn()) {
            <a class="profile-link" routerLink="/profile">โปรไฟล์</a>
            <button type="button" class="logout-btn" (click)="logout.emit()">ออกจากระบบ</button>
          } @else {
            <a class="login-btn" routerLink="/login">เข้าสู่ระบบ</a>
          }
        </div>
      </div>
    </header>
  `,
  styles: `
    :host {
      display: block;
      --header-ink: #23221f;
      --header-paper: #f7f4ec;
      --header-line: #d6d0c2;
      --header-coral: #a8482f;
      --header-teal: #456b60;
      --header-gold: #b8860b;
      font-family: 'IBM Plex Sans Thai', system-ui, -apple-system, 'Segoe UI', sans-serif;
    }

    * { box-sizing: border-box; }

    .site-header {
      background: rgba(247, 244, 236, 0.94);
      border-bottom: 1px solid var(--header-line);
      padding-top: env(safe-area-inset-top);
      position: sticky;
      top: 0;
      z-index: 60;
      backdrop-filter: blur(8px);
    }

    .header-inner {
      align-items: center;
      display: flex;
      gap: 24px;
      margin-inline: auto;
      max-width: 1200px;
      min-height: 64px;
      padding: 10px clamp(20px, 5vw, 64px);
    }

    .brand {
      align-items: center;
      min-height: 44px;
      color: var(--header-ink);
      display: flex;
      flex: 0 0 auto;
      gap: 10px;
      line-height: 1;
      text-decoration: none;
    }

    .brand-name {
      font-family: 'Playpen Sans Thai', 'Segoe Print', cursive;
      font-size: 1rem;
      font-weight: 700;
      letter-spacing: -0.02em;
    }

    .brand-name small {
      color: var(--header-teal);
      display: block;
      font-family: 'IBM Plex Sans Thai', system-ui, sans-serif;
      font-size: 0.62rem;
      font-weight: 600;
      letter-spacing: 0.14em;
      margin-top: 5px;
      text-transform: uppercase;
    }

    .brand-mark { display: flex; gap: 3px; height: 23px; transform: skew(-18deg); width: 26px; }
    .brand-mark i { background: #c9553c; display: block; width: 6px; }
    .brand-mark i:nth-child(2) { background: #c09427; height: 78%; margin-top: auto; }
    .brand-mark i:nth-child(3) { background: var(--header-teal); height: 54%; margin-top: auto; }

    .site-nav { align-items: center; display: flex; gap: 2px; margin-inline: auto; }
    .site-nav a {
      align-items: center;
      border-radius: 999px;
      color: #4c4943;
      display: inline-flex;
      font-size: 0.82rem;
      font-weight: 500;
      min-height: 44px;
      padding: 0 12px;
      text-decoration: none;
      white-space: nowrap;
    }
    .site-nav a:hover { background: #efece3; color: var(--header-ink); }
    .site-nav a.is-active { background: #e7e2d6; color: var(--header-ink); font-weight: 600; }

    .header-actions { align-items: center; display: flex; flex: 0 0 auto; gap: 8px; }
    .profile-link {
      align-items: center;
      color: var(--header-ink);
      display: inline-flex;
      font-size: 0.78rem;
      font-weight: 600;
      min-height: 44px;
      padding: 0 8px;
      text-decoration: none;
    }
    .profile-link:hover { color: var(--header-coral); text-decoration: underline; text-underline-offset: 4px; }

    .logout-btn {
      background: transparent;
      border: 1px solid var(--header-line);
      border-radius: 999px;
      color: var(--header-ink);
      cursor: pointer;
      font: 500 0.74rem 'IBM Plex Sans Thai', system-ui, sans-serif;
      min-height: 44px;
      padding: 0 14px;
    }
    .logout-btn:hover { background: var(--header-ink); border-color: var(--header-ink); color: var(--header-paper); }

    .login-btn {
      align-items: center;
      background: var(--header-ink);
      border: 1px solid var(--header-ink);
      border-radius: 999px;
      color: var(--header-paper);
      display: inline-flex;
      font-size: 0.8rem;
      font-weight: 600;
      min-height: 44px;
      padding: 0 16px;
      text-decoration: none;
      transition: background-color 140ms ease, transform 140ms ease;
    }
    .login-btn:hover { background: var(--header-coral); border-color: var(--header-coral); }
    .login-btn:active { transform: translateY(1px); }

    a:focus-visible,
    button:focus-visible {
      outline: 3px solid var(--header-gold);
      outline-offset: 3px;
    }

    @media (max-width: 900px) {
      .header-inner { flex-wrap: wrap; justify-content: space-between; row-gap: 2px; }
      .site-nav {
        justify-content: flex-start;
        margin: 0;
        order: 3;
        overflow-x: auto;
        padding: 2px 0;
        scrollbar-width: none;
        width: 100%;
      }
      .site-nav::-webkit-scrollbar { display: none; }
      .header-actions { margin-left: auto; }
    }

    @media (max-width: 420px) {
      .brand-name { font-size: 0.9rem; }
      .brand-name small { letter-spacing: 0.1em; }
      .profile-link { padding: 0 4px; }
      .logout-btn { padding: 0 10px; }
    }

    @media (prefers-reduced-motion: reduce) {
      .login-btn { transition: none; }
    }
  `,
})
export class SiteHeader {
  readonly isLoggedIn = input(false);
  readonly logout = output<void>();
}
