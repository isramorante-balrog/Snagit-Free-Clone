let lang: 'es' | 'en' = 'es';
export const setLang = (l: 'es' | 'en') => { lang = l; };
export const getLang = () => lang;
/** Both languages live next to each other, so a missing translation cannot compile. */
export const t = (es: string, en: string) => lang === 'es' ? es : en;
