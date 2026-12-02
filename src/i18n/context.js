import { createContext } from 'react';

export const I18nContext = createContext({
  lang: 'zh',
  setLang: () => {},
  t: (key) => key,
});
