import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en';
import ru from './ru';

export const deviceLanguage = () =>
  navigator.languages?.[0]?.toLowerCase().split('-')[0] === 'ru' ? 'ru' : 'en';

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, ru: { translation: ru } },
  lng: deviceLanguage(),
  fallbackLng: 'en',
  supportedLngs: ['en', 'ru'],
  initAsync: false,
  interpolation: { escapeValue: false },
});

export default i18n;
