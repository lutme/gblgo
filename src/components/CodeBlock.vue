<script setup lang="ts">
import { ref, watch } from 'vue'
import { useClipboard, useIntersectionObserver } from '@vueuse/core'

const props = withDefaults(
  defineProps<{
    code: string
    lang?: string
    title?: string
    head?: boolean
    highlightLines?: number[]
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

// Keep Shiki's tokens and the reader's selection intact when only the active lines change.
watch([block, html, () => props.code, () => props.highlightLines], () => {
  const lines = props.highlightLines
  const pre = block.value?.querySelector('pre')
  if (!lines || !pre) return
  pre.querySelectorAll('.line').forEach((line, index) => {
    line.classList.toggle('highlighted', lines.includes(index + 1))
  })
  // Long handlers wrap on small screens. Scroll only the code pane to the last active line.
  const focus = pre.querySelectorAll<HTMLElement>('.highlighted')
  const last = focus[focus.length - 1]
  if (!last || pre.scrollHeight <= pre.clientHeight) return
  if (last.offsetTop < pre.scrollTop || last.offsetTop + last.offsetHeight > pre.scrollTop + pre.clientHeight) {
    pre.scrollTop = Math.max(0, last.offsetTop + last.offsetHeight - pre.clientHeight + 12)
  }
}, { flush: 'post' })
</script>

<template>
  <div ref="block" class="code-shell" :class="{ numbered: highlightLines }">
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
    <pre v-else-if="highlightLines"><code><span v-for="(line, i) in code.split('\n')" :key="i" class="line">{{ line }}</span></code></pre>
    <pre v-else class="code-fallback"><code>{{ code }}</code></pre>
  </div>
</template>

<style scoped>
.numbered :deep(pre) { position: relative; padding: 12px 0; }
.numbered :deep(code) { display: block; counter-reset: row; white-space: normal; }
.numbered :deep(.line) {
  display: block;
  position: relative;
  padding: 1px 14px 1px 52px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  min-height: 1.75em;
  transition: background-color .24s, box-shadow .24s;
}
.numbered :deep(.line::before) {
  counter-increment: row;
  content: counter(row);
  position: absolute;
  left: 0;
  width: 34px;
  text-align: right;
  color: #819cb9;
}
.numbered :deep(.line.highlighted) {
  background: linear-gradient(90deg, #087da866, #0086ba38);
  box-shadow: inset 3px 0 #52e6ff;
}
.numbered :deep(.highlighted::before) { color: #79eaff; }
@media (max-width: 640px) {
  .numbered :deep(.line) { padding-inline: 36px 10px; }
  .numbered :deep(.line::before) { width: 24px; }
}
</style>
