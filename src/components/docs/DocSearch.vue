<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { getDocContent } from '@/content/docs/sources'
import { articles } from '@/content/docs'
import { useAppStore } from '@/stores/app'
import Icon from '@/components/Icon.vue'

const app = useAppStore()
const router = useRouter()
const dialog = ref<HTMLDialogElement>()
const field = ref<HTMLInputElement>()
const query = ref('')
const selection = ref(0)
const popular = ['getting-started', 'boot-overview', 'microservices', 'ide', 'swagger']
const index = computed(() => articles.map(page => ({
  ...page,
  text: (getDocContent(page.slug, app.locale) ?? '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[`#*]/g, '').replace(/\s+/g, ' '),
})))
const results = computed(() => {
  const key = query.value.trim().toLowerCase()
  return index.value.map(page => {
    const title = page.title[app.locale].toLowerCase()
    const other = page.title[app.locale === 'zh-CN' ? 'en-US' : 'zh-CN'].toLowerCase()
    const pos = page.text.toLowerCase().indexOf(key)
    const rank = !key ? popular.indexOf(page.slug)
      : title === key || page.slug === key ? 0
      : title.includes(key) || other.includes(key) || page.slug.includes(key) ? 1
      : page.area?.title[app.locale].toLowerCase().includes(key) ? 2
      : pos >= 0 ? 3 : -1
    const excerpt = key && pos >= 0 ? page.text.slice(Math.max(0, pos - 18), pos + 68) : ''
    return { page, rank, excerpt }
  }).filter(result => result.rank >= 0).sort((a, b) => a.rank - b.rank)
})

function navigate(offset: number) {
  const length = results.value.length
  if (!length) return
  selection.value = (selection.value + length + offset) % length
  document.getElementById('result-' + selection.value)?.scrollIntoView({ block: 'nearest' })
}
function open(path?: string) {
  if (!path) return
  app.searchOpen = false
  router.push(path)
}
watch(query, () => {
  selection.value = 0
  dialog.value?.querySelector('.results')?.scrollTo(0, 0)
})
onMounted(() => {
  dialog.value?.showModal()
  field.value?.focus()
})
</script>

<template>
  <dialog ref="dialog" :aria-label="$t('nav.search')" @cancel="app.searchOpen = false" @click.self="app.searchOpen = false">
    <div class="panel">
      <div class="field">
        <Icon name="search" />
        <input ref="field" v-model="query" :placeholder="$t('directory.hint')" :aria-label="$t('nav.search')"
          role="combobox" aria-expanded="true" aria-controls="matches"
          :aria-activedescendant="results.length ? 'result-' + selection : undefined"
          @keydown.down.prevent="navigate(1)" @keydown.up.prevent="navigate(-1)"
          @keydown.enter.prevent="!$event.isComposing && open(results[selection]?.page.path)" />
        <button class="icon-btn" :title="$t('nav.close')" @click="app.searchOpen = false"><Icon name="close" /></button>
      </div>
      <div class="results">
        <h3>{{ $t(query.trim() ? 'directory.results' : 'directory.featured') }}</h3>
        <p v-if="!results.length">{{ $t('directory.none') }}</p>
        <div id="matches" role="listbox" :aria-label="$t('directory.results')">
          <button v-for="({ page, excerpt }, i) in results" :id="'result-' + i" :key="page.slug" role="option"
            :data-area="page.area?.id ?? 'core'" :aria-selected="selection === i" tabindex="-1"
            @click="open(page.path)" @pointermove="selection = i">
            <Icon :name="page.area?.id ?? 'book'" /><span><strong>{{ page.title[app.locale] }}</strong>
              <small>{{ [page.area?.title[app.locale], excerpt].filter(Boolean).join(' · ') }}</small>
            </span>
            <Icon name="enter" :size="17" />
          </button>
        </div>
      </div>
      <footer><kbd>↑ ↓</kbd>{{ $t('directory.choose') }}<kbd>↵</kbd>{{ $t('directory.go') }}<kbd>Esc</kbd>{{ $t('nav.close') }}</footer>
    </div>
  </dialog>
</template>

<style scoped>
dialog[open] { animation: panel-in 190ms var(--ease-out); }
dialog[open]::backdrop { animation: fade-in 160ms ease-out; }
dialog { border: 1px solid var(--line); border-radius: 20px; padding: 0; background: var(--surface); color: var(--ink); width: min(620px, 94vw); margin: 10dvh auto 0; box-shadow: var(--shadow); }
dialog::backdrop { background: #02182d70; backdrop-filter: blur(5px); }
.field, footer, .results button { display: flex; align-items: center; gap: 12px; }
.field { padding: 14px 18px 14px 24px; color: var(--ocean); border-bottom: 1px solid var(--line); }
input { border: 0; background: transparent; outline: none; min-width: 0; flex: 1; color: var(--ink); }
.results { padding: 12px; max-height: 56dvh; overflow: auto; overscroll-behavior: contain; }
h3, p { padding: 9px 12px; font-size: 14px; color: var(--muted); }
.results button { width: 100%; padding: 12px; text-align: left; border-radius: 11px; color: var(--accent); }
[aria-selected=true] { background: var(--tint); }
span { flex: 1; min-width: 0; }
strong { font-size: 15px; color: var(--ink); }
small { display: block; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 12px; }
footer { border-top: 1px solid var(--line); color: var(--muted); gap: 7px; padding: 13px 16px; font-size: 12px; }
kbd { margin-left: 6px; }
</style>
