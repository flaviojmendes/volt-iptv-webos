/**
 * VOLT // TV Companion Sync URL & Persistent TV Device Code
 */
const DEFAULT_PRODUCTION_COMPANION_URL = 'https://volt-iptv-webos-5yoo.vercel.app';
const LS_DEVICE_CODE = 'volt_tv_device_code_v1';
const LS_SYNC_REVISION = 'volt_tv_sync_revision_v1';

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

export function generateTvDeviceCode(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += chars[Math.floor(Math.random() * chars.length)];
  }
  return `VOLT-${suffix}`;
}

export function getOrCreateTvDeviceCode(): string {
  try {
    const existing = localStorage.getItem(LS_DEVICE_CODE);
    if (existing && existing.length >= 4) return existing;
    const fresh = generateTvDeviceCode();
    localStorage.setItem(LS_DEVICE_CODE, fresh);
    return fresh;
  } catch {
    return generateTvDeviceCode();
  }
}

export function resetTvDeviceCode(): string {
  const fresh = generateTvDeviceCode();
  try {
    localStorage.setItem(LS_DEVICE_CODE, fresh);
    localStorage.removeItem(LS_SYNC_REVISION);
  } catch {
    // ignore
  }
  return fresh;
}

export function getLastSyncedRevision(): number {
  try {
    return parseInt(localStorage.getItem(LS_SYNC_REVISION) || '0', 10) || 0;
  } catch {
    return 0;
  }
}

export function setLastSyncedRevision(rev: number): void {
  try {
    localStorage.setItem(LS_SYNC_REVISION, String(rev));
  } catch {
    // ignore
  }
}
