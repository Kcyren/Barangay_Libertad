/**
 * "Install app" support. The browser's install event fires once, early, often
 * before any button is on screen, so it is caught here for the whole app and
 * any Install button can use it later. Browsers without it (iPhone Safari,
 * some in-app browsers) get step-by-step instructions instead.
 */
import { useEffect, useState } from 'react';

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

let saved: InstallEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    saved = e as InstallEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    saved = null;
    localStorage.setItem('brgy-installed', '1');
    notify();
  });
}

export function isInstalled(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export type Platform = 'ios' | 'android' | 'desktop';
export function platform(): Platform {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

/** Facebook, Messenger and similar in-app browsers cannot install: the page must be opened in Chrome or Safari. */
export function inAppBrowser(): boolean {
  return /FBAN|FBAV|FB_IAB|Messenger|Instagram|Line\/|TikTok/i.test(navigator.userAgent);
}

/** Opens the browser's own install prompt. Returns false when it is not available (show instructions then). */
export async function promptInstall(): Promise<boolean> {
  if (!saved) return false;
  const e = saved;
  await e.prompt();
  await e.userChoice;
  saved = null;
  notify();
  return true;
}

export function useInstall() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return { canPrompt: !!saved, installed: isInstalled() };
}
