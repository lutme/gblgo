import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { currentLocale, setLocale, type Locale } from '@/i18n'

export const useAppStore = defineStore('app', () => {
  const locale = ref<Locale>(currentLocale())
  const dark = ref(localStorage.getItem('gbl-theme') === 'dark')
  const searchOpen = ref(false)
  watch(locale, setLocale, { immediate: true })
  watch(dark, value => {
    const theme = value ? 'dark' : 'light'
    document.documentElement.dataset.theme = theme
    localStorage.setItem('gbl-theme', theme)
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = value ? '#061825' : '#fbfdfd'
  }, { immediate: true })
  const shortcut = navigator.platform.includes('Mac') ? '⌘ K' : 'Ctrl K'
  return { locale, dark, searchOpen, shortcut }
})
