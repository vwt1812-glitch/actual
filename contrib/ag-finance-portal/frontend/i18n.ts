import { initReactI18next } from 'react-i18next';

import i18next from 'i18next';
// German source strings are the initial locale. Additional locales can supply
// these same keys without changing components or financial formatting.
await i18next.use(initReactI18next).init({
  lng: 'de',
  fallbackLng: 'de',
  resources: { de: { translation: {} } },
  interpolation: { escapeValue: false },
  keySeparator: false,
});
export function t(text: string): string {
  return i18next.t(text);
}
