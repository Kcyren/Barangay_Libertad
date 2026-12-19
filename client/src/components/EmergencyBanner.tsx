import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { useLang } from '../lib/i18n';
import { useInterval } from '../lib/useInterval';
import type { ActiveAlerts } from '../lib/types';

const SEEN = 'brgy-alerts-seen';
const seenIds = (): string[] => { try { return JSON.parse(localStorage.getItem(SEEN) ?? '[]') as string[]; } catch { return []; } };

/** Two-tone siren made in the browser (no sound file to download). Returns a stop function. */
function startSiren(): () => void {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    gain.gain.value = 0.15;
    osc.connect(gain).connect(ctx.destination);
    const now = ctx.currentTime;
    for (let i = 0; i < 30; i++) {
      osc.frequency.setValueAtTime(700, now + i);
      osc.frequency.linearRampToValueAtTime(1200, now + i + 0.5);
      osc.frequency.linearRampToValueAtTime(700, now + i + 1);
    }
    osc.start();
    osc.stop(now + 30);
    navigator.vibrate?.([500, 250, 500, 250, 800]);
    return () => { try { osc.stop(); void ctx.close(); } catch { /* already stopped */ } };
  } catch {
    return () => undefined;
  }
}

/** Red banner on every page while an emergency alert is active, plus a full-screen warning with a siren the first time a new alert appears. */
export function EmergencyBanner() {
  const { session } = useAuth();
  const { t } = useLang();
  const [data, setData] = useState<ActiveAlerts | null>(null);
  const [fresh, setFresh] = useState<ActiveAlerts['alerts']>([]);
  const stop = useRef<() => void>(() => undefined);

  const load = useCallback(() => {
    api<ActiveAlerts>('/alerts/active')
      .then((d) => {
        setData(d);
        const seen = seenIds();
        setFresh(d.alerts.filter((a) => !seen.includes(a.id)));
        window.dispatchEvent(new CustomEvent('brgy:alerts', { detail: d }));
      })
      .catch(() => undefined);
  }, []);
  useEffect(load, [load, session?.user.id]);
  useInterval(load, 60_000);
  useEffect(() => {
    window.addEventListener('brgy:alerts-refresh', load);
    return () => window.removeEventListener('brgy:alerts-refresh', load);
  }, [load]);

  useEffect(() => {
    if (!fresh.length) return;
    stop.current = startSiren();
    return () => stop.current();
  }, [fresh.length]);

  const acknowledge = () => {
    stop.current();
    localStorage.setItem(SEEN, JSON.stringify([...seenIds(), ...fresh.map((a) => a.id)].slice(-50)));
    setFresh([]);
  };

  if (!data || (data.alerts.length === 0 && !data.calamity)) return null;
  return (
    <>
      {fresh.length > 0 && (
        <div role="alertdialog" aria-modal="true" aria-labelledby="emg-title" className="fixed inset-0 z-[70] grid place-items-center bg-[#7a0f12] p-6 text-center text-white print:hidden">
          <div className="max-w-lg">
            <div aria-hidden className="mx-auto mb-4 grid h-24 w-24 animate-pulse place-items-center rounded-full bg-white/15 text-6xl">⚠️</div>
            <p className="text-sm font-bold uppercase tracking-[0.2em] text-white/80">{t('Emergency alert', 'Babala sa emerhensiya')}</p>
            <h2 id="emg-title" className="mt-2 font-[family-name:var(--font-display)] text-3xl font-extrabold leading-tight">{fresh[0]!.title}</h2>
            {fresh.length > 1 && <p className="mt-2 text-white/80">{t(`and ${fresh.length - 1} more`, `at ${fresh.length - 1} pa`)}</p>}
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
              <Link to={`/posts/${fresh[0]!.id}`} onClick={acknowledge} className="inline-flex min-h-12 items-center justify-center rounded-xl bg-white px-6 font-bold text-[#7a0f12]">{t('Read what to do', 'Basahin ang gagawin')}</Link>
              <button type="button" onClick={acknowledge} className="min-h-12 rounded-xl border-2 border-white px-6 font-bold">{t('I understand, stop the siren', 'Naiintindihan ko, itigil ang siren')}</button>
            </div>
            <a href="tel:911" className="mt-4 inline-block font-semibold underline">{t('Call 911', 'Tumawag sa 911')}</a>
          </div>
        </div>
      )}
      <div role="alert" className="bg-danger text-white">
        <div className="mx-auto max-w-5xl space-y-1 px-4 py-3">
          {data.alerts.map((a) => (
            <p key={a.id} className="font-semibold">
              <span aria-hidden>⚠️ </span>
              <Link to={`/posts/${a.id}`} className="underline">{a.title}</Link>
            </p>
          ))}
          {data.calamity && (
            <p className="text-sm">
              {t('Calamity check-in is open.', 'Bukas ang calamity check-in.')}{' '}
              {session ? (
                <Link to="/checkin" className="font-semibold underline">
                  {data.calamity.my_checkin ? t('Update your check-in', 'I-update ang iyong check-in') : t('Tell us you are safe or need help', 'Sabihin kung ligtas ka o kailangan ng tulong')}
                </Link>
              ) : (
                <Link to="/login" className="font-semibold underline">{t('Log in to check in', 'Mag-log in para mag-check in')}</Link>
              )}
              {data.calamity.can_view_board && (
                <>
                  {' · '}
                  <Link to={`/calamity/${data.calamity.id}`} className="font-semibold underline">{t('Open the check-in board', 'Buksan ang check-in board')}</Link>
                </>
              )}
            </p>
          )}
        </div>
      </div>
    </>
  );
}
