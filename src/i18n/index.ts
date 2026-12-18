import { createI18n } from 'vue-i18n'
import zhCN from './zh-CN'
import enUS from './en-US'

export type Locale = 'zh-CN' | 'en-US'

const STORAGE_KEY = 'gbl-locale'

function detectLocale(): Locale {
  const saved = localStorage.getItem(STORAGE_KEY)
  if (saved === 'zh-CN' || saved === 'en-US') return saved
  return 'zh-CN'
}

export const i18n = createI18n({
  legacy: false,
  locale: detectLocale(),
  fallbackLocale: 'en-US',
  messages: {
    'zh-CN': zhCN,
    'en-US': enUS,
  },
})

export function setLocale(locale: Locale) {
  i18n.global.locale.value = locale
  localStorage.setItem(STORAGE_KEY, locale)
  document.documentElement.lang = locale
  const title = i18n.global.t('meta.title')
  const description = i18n.global.t('meta.description')
  document.title = title
  document.querySelector<HTMLMetaElement>('meta[property="og:title"]')!.content = title
  document.querySelector<HTMLMetaElement>('meta[name="description"]')!.content = description
  document.querySelector<HTMLMetaElement>('meta[property="og:description"]')!.content = description
}

export function currentLocale(): Locale {
  return i18n.global.locale.value as Locale
}

document.documentElement.lang = i18n.global.locale.value