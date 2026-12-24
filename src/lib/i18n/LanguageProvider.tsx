import { createContext, useContext, useState, type ReactNode } from "react";
import { TRANSLATIONS, type AppLanguage, type TranslationBundle } from "@/lib/i18n/translations";

const LANG_STORAGE_KEY = "cir_ui_lang_v1";

interface LanguageContextValue {
  lang: AppLanguage;
  t: TranslationBundle;
  toggleLang: () => void;
  setLang: (next: AppLanguage) => void;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

function loadInitialLang(): AppLanguage {
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === "hi" || saved === "en") return saved;
  } catch {
    // Ignore storage failures
  }
  return "en";
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>(loadInitialLang);

  const setLang = (next: AppLanguage) => {
    setLangState(next);
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // Ignore storage failures
    }
  };

  const toggleLang = () => setLang(lang === "en" ? "hi" : "en");

  return (
    <LanguageContext.Provider value={{ lang, t: TRANSLATIONS[lang], toggleLang, setLang }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    return {
      lang: "en",
      t: TRANSLATIONS.en,
      toggleLang: () => {},
      setLang: () => {},
    };
  }
  return ctx;
}
