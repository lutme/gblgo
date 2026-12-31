<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { getDocContent } from '@/content/docs/sources'
import { articles, getSection, adjacentSections } from '@/content/docs'
import { bindCopyButtons, renderDoc, type TocItem } from '@/lib/markdown'
import { useAppStore } from '@/stores/app'
import DocsSidebar from '@/components/docs/DocsSidebar.vue'
import DocsToc from '@/components/docs/DocsToc.vue'
import Icon from '@/components/Icon.vue'

const props = defineProps<{ section: string }>()
const app = useAppStore()
const router = useRouter()
const page = computed(() => getSection(props.section)!)
const area = computed(() => page.value.area)
const adjacent = computed(() => adjacentSections(props.section))
const raw = computed(() => getDocContent(props.section, app.locale) ?? '')
const minutes = computed(() => Math.max(1, Math.round(app.locale === 'zh-CN'
  ? raw.value.length / 450 : raw.value.split(/\s+/).length / 200)))
const html = ref('')
const toc = ref<TocItem[]>([])
const content = ref<HTMLElement>()
const backwards = ref(false)

watch(page, (next, previous) => {
  backwards.value = next.area === previous.area && articles.indexOf(next) < articles.indexOf(previous)
})

watch(raw, async (source, _, onCleanup) => {
  let cancelled = false
  onCleanup(() => { cancelled = true })
  html.value = ''
  toc.value = []
  const rendered = await renderDoc(source, app.locale)
  if (cancelled) return
  html.value = rendered.html
  toc.value = rendered.toc
  await nextTick()
  if (content.value) bindCopyButtons(content.value, app.locale)
}, { immediate: true })

function collapseContents(event: MouseEvent) {
  const details = (event.currentTarget as HTMLElement).closest('details')
  if (details) details.open = false
}

function follow(event: MouseEvent) {
  if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const link = event.target instanceof Element ? event.target.closest('a') : null
  if (!link || link.target === '_blank' || link.origin !== location.origin) return
  event.preventDefault()
  router.push(link.pathname + link.search + link.hash)
}
</script>

<template>
  <div class="reading" :class="{ standalone: !area }" :data-area="area?.id">
    <DocsSidebar v-if="area" class="sidebar" :area="area" :active="section" />
    <article :key="section + app.locale" :class="{ backwards }">
      <header>
        <RouterLink to="/docs">{{ $t('nav.docs') }}</RouterLink>
        <template v-if="area">
          <Icon name="chevron" :size="14" />
          <RouterLink :to="'/docs/' + area.id">{{ area.title[app.locale] }}</RouterLink>
        </template>
        <span><Icon name="clock" :size="15" />{{ $t('docs.readingTime', { n: minutes }) }}</span>
      </header>
      <h1>{{ page.title[app.locale] }}</h1>
      <details v-if="toc.length" :key="section" class="contents">
        <summary>{{ $t('docs.tocTitle') }}</summary>
        <RouterLink v-for="item in toc" :key="item.id" :to="{ hash: '#' + item.id }"
          @click="collapseContents">{{ item.text }}</RouterLink>
      </details>
      <div v-if="html" ref="content" class="prose" @click="follow" v-html="html"></div>
      <p v-else>{{ $t('common.loading') }}</p>
      <nav v-if="area" class="pagination">
        <RouterLink v-if="adjacent.prev" :to="'/docs/' + adjacent.prev.slug">
          <span><Icon name="left" :size="16"/>{{ $t('docs.prev') }}</span>{{ adjacent.prev.title[app.locale] }}
        </RouterLink>
        <RouterLink v-else :to="'/docs/' + area.id">
          <span><Icon name="left" :size="16"/>{{ $t('directory.back') }}</span>{{ area.title[app.locale] }}
        </RouterLink>
        <RouterLink v-if="adjacent.next" :to="'/docs/' + adjacent.next.slug">
          <span>{{ $t('docs.next') }}<Icon name="right" :size="16"/></span>{{ adjacent.next.title[app.locale] }}
        </RouterLink>
        <RouterLink v-else to="/docs">
          <span>{{ $t('directory.all') }}<Icon name="right" :size="16"/></span>{{ $t('nav.docs') }}
        </RouterLink>
      </nav>
    </article>
    <DocsToc class="toc" :items="toc" />
  </div>
</template>

<style scoped>
.reading {
  width: min(1460px, 93vw);
  margin: 0 auto;
  display: grid;
  grid-template-columns: clamp(211px, 18vw, 266px) minmax(0, 1fr) clamp(175px, 15vw, 228px);
  gap: clamp(28px, 4vw, 64px);
}
.reading.standalone {
  --accent: var(--ocean);
  width: min(1140px, 100% - var(--gutter) * 2);
  grid-template-columns: minmax(0, 1fr) clamp(195px, 19vw, 255px);
  gap: clamp(32px, 5vw, 80px);
}
@supports (animation-timeline: scroll()) {
  .reading::before {
    content: '';
    position: fixed;
    z-index: 11;
    top: var(--header);
    left: 0;
    width: 100%;
    height: 2px;
    background: var(--accent);
    transform-origin: 0;
    transform: scaleX(0);
    animation: progress linear both;
    animation-timeline: scroll(root);
  }
  @keyframes progress { to { transform: scaleX(1); } }
}
/* Horizontal motion keeps the scroll target of deep links at its final height. */
article { min-width: 0; padding: 42px 0 76px; --distance: 14px; animation: read-in var(--enter); }
article.backwards { --distance: -14px; }
@keyframes read-in {
  from { opacity: 0; translate: var(--distance) 0; }
  to { opacity: 1; translate: 0 0; }
}
.toc { animation: fade-in var(--enter); }
@media (max-width: 480px) {
  article { --distance: 9px; }
  article.backwards { --distance: -9px; }
}
.contents { display: none; }
.sidebar, .toc { position: sticky; align-self: start; }
.sidebar {
  top: var(--header);
  height: calc(100dvh - var(--header));
  padding: 32px 18px 36px 0;
  border-right: 1px solid var(--line);
}
.toc { top: calc(var(--header) + 46px); max-height: calc(100dvh - var(--header) - 70px); }
header, span { display: flex; gap: 7px; align-items: center; font-size: 13px; color: var(--muted); }
header { flex-wrap: wrap; gap: 8px; }
header span { margin-left: auto; }
header a:last-of-type, header a:hover { color: var(--accent); }
h1 { font-size: clamp(31px, 3vw, 45px); margin: 18px 0 24px; overflow-wrap: anywhere; }
.pagination { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 48px; }
.pagination a { transition: border-color 160ms ease; padding: 18px 0; border-top: 2px solid var(--line); color: var(--ink); font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
.pagination a:hover { border-color: var(--accent); color: var(--accent); }
.pagination .icon { transition: translate var(--slide); }
.pagination a:first-child:hover .icon { translate: -3px 0; }
.pagination a:last-child:hover .icon { translate: 3px 0; }
.pagination span { margin-bottom: 4px; font-weight: 400; }
.pagination a:last-child { text-align: right; }
.pagination a:last-child span { justify-content: end; }
@media (max-width: 1120px) {
  .reading { grid-template-columns: 208px minmax(0, 1fr); }
  .reading:not(.standalone) .toc, .standalone .contents { display: none; }
  .contents { display: block; margin-bottom: 24px; background: var(--soft); border-radius: 10px; padding: 12px 16px; font-size: 14px; }
  .contents summary { cursor: pointer; font-weight: 600; }
  .contents a { display: block; margin-top: 10px; color: var(--body); }
  .contents[open] { max-height: 46vh; overflow: auto; }
}
@media (max-width: 820px) {
  .reading, .reading.standalone { display: block; width: calc(100% - 2 * var(--gutter)); }
  article { padding: 24px 0 44px; }
  .sidebar, .toc { display: none; }
  .standalone .contents { display: block; }
  .pagination a { padding-block: 12px; }
}
</style>

<style>
.prose { color: var(--body); line-height: 1.9; overflow-wrap: anywhere; }
.prose > * + * { margin-top: 1.15em; }
.prose h2, .prose h3, .prose h4 { margin: 1.7em 0 .7em; line-height: 1.45; color: var(--ink); }
.prose h2 { font-size: 1.5em; border-top: 1px solid var(--line); padding-top: 1.1em; }
.prose h3 { font-size: 1.24em; }
.prose strong { color: var(--ink); }
.prose a { color: var(--accent); text-decoration: underline; text-underline-offset: 4px; }
.prose :not(pre) > code { background: var(--foam); color: var(--ocean); border-radius: 5px; padding: .16em .34em; font-size: .875em; }
.prose blockquote { border-radius: 0 8px 8px 0; margin: 20px 0; padding: 14px 20px; background: var(--soft); border-left: 3px solid var(--accent); }
.prose ol, .prose ul { padding-left: 1.45em; }
.prose li + li { margin-top: 6px; }
.prose li::marker { color: var(--ocean); }
.prose table { display: block; max-width: 100%; overflow-x: auto; border-collapse: collapse; font-size: .9em; line-height: 1.7; }
.prose th, .prose td { padding: 10px 14px; border: 1px solid var(--line); vertical-align: top; min-width: 110px; word-break: normal; overflow-wrap: normal; }
.prose td code { overflow-wrap: anywhere; }
.prose th { background: var(--soft); text-align: left; color: var(--ink); }
.prose img { max-width: 100%; }
@media (max-width: 640px) {
  .prose { font-size: 15px; }
}
</style>
