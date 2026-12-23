export type Theme = "dark" | "light";

export const THEME_STORAGE_KEY = "theme";
export const DEFAULT_THEME: Theme = "dark";

export const DARK_MEDIA_QUERY = "(prefers-color-scheme: dark)";
export const LIGHT_MEDIA_QUERY = "(prefers-color-scheme: light)";

export function getSavedTheme(): Theme | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (value === "light" || value === "dark") {
      return value;
    }
    return null;
  } catch {
    return null;
  }
}

export function getSystemTheme(): Theme | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return null;
  }
  try {
    if (window.matchMedia(DARK_MEDIA_QUERY).matches) return "dark";
    if (window.matchMedia(LIGHT_MEDIA_QUERY).matches) return "light";
    return null;
  } catch {
    return null;
  }
}

export function resolveTheme(
  savedTheme: Theme | null = getSavedTheme(),
  systemTheme: Theme | null = getSystemTheme()
): Theme {
  return savedTheme ?? systemTheme ?? DEFAULT_THEME;
}

export function applyTheme(
  theme: Theme,
  root: HTMLElement | null = typeof document !== "undefined" ? document.documentElement : null
): void {
  if (!root) return;
  root.classList.remove("theme-light");
  root.classList.toggle("light", theme === "light");
  root.classList.toggle("dark", theme === "dark");
}

export function persistThemeChoice(theme: Theme): void {
  if (typeof window === "undefined") return;
  try {
    const systemTheme = getSystemTheme();
    if (systemTheme !== null && theme === systemTheme) {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
    } else {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    }
  } catch {
    // Ignore storage errors (e.g. private mode / blocked storage)
  }
}

export const THEME_INIT_SCRIPT = `(function(){var s=null;try{var v=localStorage.getItem('${THEME_STORAGE_KEY}');if(v==='light'||v==='dark')s=v;}catch(e){}try{var d=document.documentElement;var m=typeof window.matchMedia==='function'?window.matchMedia:null;var t=s||(m&&m('${DARK_MEDIA_QUERY}').matches?'dark':m&&m('${LIGHT_MEDIA_QUERY}').matches?'light':'${DEFAULT_THEME}');d.classList.remove('theme-light');d.classList.toggle('light',t==='light');d.classList.toggle('dark',t==='dark');}catch(e){}})();`;
