import * as React from 'react';

export type AppearanceMode = 'system' | 'light' | 'dark';

export interface MotionPreferences {
  prefersReducedMotion: boolean;
  prefersReducedTransparency: boolean;
  prefersHighContrast: boolean;
  prefersDarkColorScheme: boolean;
  forcedColors: boolean;
}

function getMatchMedia(query: string): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(query).matches;
}

export function readSystemMotionPreferences(): MotionPreferences {
  return {
    prefersReducedMotion: getMatchMedia('(prefers-reduced-motion: reduce)'),
    prefersReducedTransparency: getMatchMedia('(prefers-reduced-transparency: reduce)'),
    prefersHighContrast: getMatchMedia('(prefers-contrast: more)'),
    prefersDarkColorScheme: getMatchMedia('(prefers-color-scheme: dark)'),
    forcedColors: getMatchMedia('(forced-colors: active)'),
  };
}

export function useSystemMotionPreferences(): MotionPreferences {
  const [prefs, setPrefs] = React.useState<MotionPreferences>(() => readSystemMotionPreferences());

  React.useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    const queries = [
      '(prefers-reduced-motion: reduce)',
      '(prefers-reduced-transparency: reduce)',
      '(prefers-contrast: more)',
      '(prefers-color-scheme: dark)',
      '(forced-colors: active)',
    ];

    const mqls = queries.map((q) => window.matchMedia(q));
    const handleChange = () => {
      setPrefs(readSystemMotionPreferences());
    };

    for (const mql of mqls) {
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', handleChange);
      } else {
        mql.addListener(handleChange);
      }
    }

    return () => {
      for (const mql of mqls) {
        if (typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', handleChange);
        } else {
          mql.removeListener(handleChange);
        }
      }
    };
  }, []);

  return prefs;
}
