/**
 * Companion Web App Base URL Resolution
 * - When hosted on Vercel / HTTP(S), uses the live origin (or VITE_COMPANION_URL override).
 * - When packaged as an LG webOS `.ipk` running over `file://`, falls back to the
 *   deployed production Vercel companion URL so scanning the QR on a phone reaches the live API.
 */
const DEFAULT_PRODUCTION_COMPANION_URL = 'https://volt-iptv-webos.vercel.app';

export function getCompanionBaseUrl(): string {
  const envUrl = (import.meta as any).env?.VITE_COMPANION_URL as string | undefined;
  if (envUrl && /^https?:\/\//i.test(envUrl.trim())) {
    return envUrl.trim().replace(/\/+$/, '');
  }

  if (
    typeof window !== 'undefined' &&
    window.location &&
    (window.location.protocol === 'http:' || window.location.protocol === 'https:')
  ) {
    return window.location.origin.replace(/\/+$/, '');
  }

  return DEFAULT_PRODUCTION_COMPANION_URL;
}
