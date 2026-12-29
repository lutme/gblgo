<script setup lang="ts">
import { ref, watch } from 'vue'
import { useClipboard, useIntersectionObserver } from '@vueuse/core'

const props = withDefaults(
  defineProps<{
    code: string
    lang?: string
    title?: string
    head?: boolean
  }>(),
  { lang: 'go', title: '', head: true },
)

const html = ref('')
const block = ref<HTMLElement>()
const { copied, copy } = useClipboard({ source: () => props.code, legacy: true })
const visible = ref(false)
const { stop } = useIntersectionObserver(block, ([entry]) => {
  if (!entry?.isIntersecting) return
  visible.value = true
  stop()
}, { rootMargin: '250px' })
let renderVersion = 0

async function render() {
  const version = ++renderVersion
  html.value = ''
  if (!visible.value) return
  const { highlightCode } = await import('@/lib/markdown')
  const highlighted = await highlightCode(props.code, props.lang)
  if (version === renderVersion) html.value = highlighted
}

watch(() => [visible.value, props.code, props.lang], render)
</script>

<template>
  <div ref="block" class="code-shell">
    <div v-if="head" class="code-head">
      <span class="dot dot-r"></span>
      <span class="dot dot-y"></span>
      <span class="dot dot-g"></span>
      <span class="code-title">{{ title || lang }}</span>
      <button type="button" class="code-copy" :class="{ copied }" @click="copy()">
        <svg v-if="!copied" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <rect x="9" y="9" width="12" height="12" rx="2" />
          <path d="M5 15V5a2 2 0 0 1 2-2h10" />
        </svg>
        <svg v-else width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
          <path d="M20 6L9 17l-5-5" />
        </svg>
        <span>{{ copied ? $t('common.copied') : $t('common.copy') }}</span>
      </button>
    </div>
    <div v-if="html" class="code-body" v-html="html"></div>
    <pre v-else class="code-fallback"><code>{{ code }}</code></pre>
  </div>
</template>
