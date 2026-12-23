import { Routes } from '@angular/router';
import { AloneCoin } from './alone-coin/alone-coin';
import { Login } from './login/login';
import { LoginCallback } from './login/login-callback';
import { guestOnlyGuard } from './login/guest-guard';
import { authGuard } from './login/auth-guard';
import { Profile } from './profile/profile';
import { Rewards } from './rewards/rewards';
import { History } from './history/history';
import { RewardsProgress } from './rewards-progress/rewards-progress';
import { rewardResolver } from './reward-detail/reward-data';
import { TermsComponent } from './terms/terms';
import { PrivacyComponent } from './privacy/privacy';
import { Sso } from './sso/sso';

export const routes: Routes = [
  { path: '', component: Rewards },
  { path: 'profile', component: Profile, canActivate: [authGuard] },
  { path: 'history', component: History, canActivate: [authGuard] },
  { path: 'progress', component: RewardsProgress, canActivate: [authGuard] },
  {
    path: 'reward/:id',
    loadComponent: () => import('./reward-detail/reward-detail').then((m) => m.RewardDetail),
    resolve: { reward: rewardResolver },
  },
  { path: 'terms', component: TermsComponent, title: 'ข้อกำหนดการใช้งาน | BoyAlone99 Community' },
  { path: 'privacy', component: PrivacyComponent, title: 'นโยบายความเป็นส่วนตัว | BoyAlone99 Community' },
  { path: 'alone-coin', component: AloneCoin, title: 'วิธีรับ Alone Coin | BoyAlone99 Community' },
  {
    path: 'obs-alone-coin',
    loadComponent: () => import('./obs-alone-coin/obs-alone-coin').then((m) => m.ObsAloneCoin),
    title: 'OBS Alone Coin | BoyAlone99',
  },
  { path: 'login', component: Login, canActivate: [guestOnlyGuard], title: 'เข้าสู่ระบบ | BoyAlone99 Community' },
  { path: 'login/callback', component: LoginCallback },
  { path: 'sso', component: Sso, title: 'Alone Coin SSO | BoyAlone99 Community' },
  { path: '**', redirectTo: '' },
];
