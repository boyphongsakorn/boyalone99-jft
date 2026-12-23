import { Routes } from '@angular/router';
import { Admin } from './admin/admin';
import { AdminAuth } from './admin/admin-auth';
import { adminAuthGuard } from './admin/admin-guard';
import { ObsScoreboard } from './obs-scoreboard/obs-scoreboard';
import { ObsNextEvent } from './obs-next-event/obs-next-event';

export const routes: Routes = [
  { path: 'auth', component: AdminAuth, title: 'เข้าสู่ระบบ | BoyAlone99 Admin' },
  { path: 'obs-scoreboard', component: ObsScoreboard, title: 'OBS Scoreboard | BoyAlone99' },
  { path: 'obs-next-event', component: ObsNextEvent, title: 'OBS Next Event | BoyAlone99' },
  { path: '', component: Admin, canActivate: [adminAuthGuard] },
  { path: '**', redirectTo: 'auth' },
];
