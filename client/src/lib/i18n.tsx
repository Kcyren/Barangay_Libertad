import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

/**
 * English / Filipino switch. Text is written in place, both languages side
 * by side, so any screen can be translated without a key file:
 *
 *   const { t } = useLang();
 *   t('Services', 'Mga Serbisyo')
 *
 * The choice is saved on the device. Screens not yet translated stay in English.
 */
export type Lang = 'en' | 'fil';

type Ctx = { lang: Lang; setLang: (l: Lang) => void; t: (en: string, fil: string) => string };

const LangContext = createContext<Ctx>({ lang: 'en', setLang: () => undefined, t: (en) => en });

function initial(): Lang {
  try {
    const saved = localStorage.getItem('lang');
    if (saved === 'en' || saved === 'fil') return saved;
  } catch {
    /* storage blocked */
  }
  return navigator.language?.toLowerCase().startsWith('fil') || navigator.language?.toLowerCase().startsWith('tl') ? 'fil' : 'en';
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initial);
  useEffect(() => {
    document.documentElement.lang = lang === 'fil' ? 'fil' : 'en';
  }, [lang]);
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try {
      localStorage.setItem('lang', l);
    } catch {
      /* storage blocked */
    }
  }, []);
  const t = useCallback((en: string, fil: string) => (lang === 'fil' ? fil : en), [lang]);
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang() {
  return useContext(LangContext);
}

export function LanguageToggle({ className = '' }: { className?: string }) {
  const { lang, setLang } = useLang();
  return (
    <div role="group" aria-label="Language / Wika" className={`inline-flex h-10 overflow-hidden rounded-full border border-[#dfeae5] bg-surface p-0.5 text-xs font-bold shadow-sm ${className}`}>
      {(['en', 'fil'] as const).map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={lang === l}
          onClick={() => setLang(l)}
          className={`rounded-full px-3 transition ${lang === l ? 'bg-brand text-on-brand shadow-sm' : 'text-ink hover:bg-brand-soft'}`}
        >
          {l === 'en' ? 'EN' : 'FIL'}
        </button>
      ))}
    </div>
  );
}
