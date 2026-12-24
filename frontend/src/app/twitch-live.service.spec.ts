import { isBoyaloneLive } from './twitch-live.service';

describe('Twitch live status', () => {
  it('matches BoyAlone99 live payloads', () => {
    expect(isBoyaloneLive({ type: 'live', user_login: 'boyalone99' })).toBe(true);
    expect(isBoyaloneLive({ is_live: true, user_login: 'BoyAlone99' })).toBe(true);
  });

  it('ignores offline, other channels, and malformed payloads', () => {
    expect(isBoyaloneLive({ type: 'offline', user_login: 'boyalone99' })).toBe(false);
    expect(isBoyaloneLive({ type: 'live', user_login: 'someoneelse' })).toBe(false);
    expect(isBoyaloneLive(null)).toBe(false);
    expect(isBoyaloneLive('live')).toBe(false);
  });
});
