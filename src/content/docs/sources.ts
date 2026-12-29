import type { Locale } from '@/i18n'

const zhModules = import.meta.glob('./zh/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const enModules = import.meta.glob('./en/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

export function getDocContent(slug: string, locale: Locale): string | undefined {
  const modules = locale === 'zh-CN' ? zhModules : enModules
  return modules[`./${locale === 'zh-CN' ? 'zh' : 'en'}/${slug}.md`]
}
