const GOOGLE_TOKEN_KEY = 'google_access_token';
const POST_LOGIN_KEY = 'post_login_redirect';

export function getGoogleAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return sessionStorage.getItem(GOOGLE_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setGoogleAccessToken(token: string): void {
  if (typeof window === 'undefined' || !token) return;
  try {
    sessionStorage.setItem(GOOGLE_TOKEN_KEY, token);
  } catch {
    /* ignore storage failures */
  }
}

export function clearGoogleAccessToken(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(GOOGLE_TOKEN_KEY);
  } catch {
    /* ignore storage failures */
  }
  try {
    localStorage.removeItem(GOOGLE_TOKEN_KEY);
  } catch {
    /* ignore legacy token cleanup failures */
  }
}

export function setPostLoginRedirect(path: string): void {
  if (typeof window === 'undefined') return;
  const safePath = normalizeInternalPath(path);
  if (!safePath) return;
  try {
    localStorage.setItem(POST_LOGIN_KEY, safePath);
  } catch {
    /* ignore storage failures */
  }
}

export function takePostLoginRedirect(): string | null {
  if (typeof window === 'undefined') return null;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(POST_LOGIN_KEY);
    localStorage.removeItem(POST_LOGIN_KEY);
  } catch {
    return null;
  }
  return normalizeInternalPath(raw);
}

export function clearLocalAuth(): void {
  if (typeof window === 'undefined') return;
  clearGoogleAccessToken();
  try {
    localStorage.removeItem('user_profile');
    localStorage.removeItem('linked_twitch');
    localStorage.removeItem('linked_youtube');
    localStorage.removeItem(POST_LOGIN_KEY);
  } catch {
    /* ignore storage failures */
  }
}

function normalizeInternalPath(raw: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return null;
  }
  try {
    const url = new URL(value, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}
