<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import CodeBlock from '@/components/CodeBlock.vue'
import Icon from '@/components/Icon.vue'
import QuickstartSection from './QuickstartSection.vue'
import ExamplesSection from './ExamplesSection.vue'
import BindingFlow from './BindingFlow.vue'
import { middlewareCode } from '@/content/samples'

const panels = { showcase: 'bind', quickstart: 'quick', onion: 'middleware', examples: 'apps' } as const
const route = useRoute()
const active = ref<keyof typeof panels>('showcase')
watch(() => route.hash, hash => {
  const key = hash.slice(1) as keyof typeof panels
  if (Object.hasOwn(panels, key)) active.value = key
}, { immediate: true })
</script>

<template>
  <section class="showcase">
    <div class="container">
      <div class="section-header">
        <h2 class="section-title">{{ $t('lab.title') }}</h2>
        <RouterLink class="link" to="/examples">{{ $t('nav.examples') }}<Icon name="right" :size="17" /></RouterLink>
      </div>
      <div class="tabs">
        <RouterLink v-for="(label, id) in panels" :id="id" :key="id" :to="'/#' + id"
          :aria-current-value="active === id ? 'location' : 'false'" :class="{ selected: active === id }">
          {{ $t('lab.' + label) }}
        </RouterLink>
      </div>
      <QuickstartSection v-if="active === 'quickstart'" />
      <ExamplesSection v-else-if="active === 'examples'" />
      <BindingFlow v-else-if="active === 'showcase'" />
      <div v-else class="lab-grid">
        <div class="stack">
          <h3>{{ $t('onion.title') }}</h3>
          <p>{{ $t('onion.sub') }}</p>
          <ol>
            <li>{{ $t('onion.requestPhase') }} · {{ $t('onion.engineMw') }}</li>
            <li style="animation-delay:.52s">c.Next() → {{ $t('onion.handlerNode') }}</li>
            <li style="animation-delay:1.04s">{{ $t('onion.responsePhase') }} · defer</li>
          </ol>
          <p>{{ $t('onion.note') }}</p>
          <RouterLink class="link" to="/docs/middleware">{{ $t('onion.docsCta') }}<Icon name="right" :size="16"/></RouterLink>
        </div>
        <div class="stack">
          <CodeBlock :code="middlewareCode" :title="$t('onion.codeTitle')" />
          <p>{{ $t('onion.snippetNote') }}</p>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.showcase { background: var(--soft); border-top: 1px solid var(--line); padding: clamp(45px, 6vw, 86px) 0; }
.tabs { display: flex; width: fit-content; max-width: 100%; background: var(--page); border: 1px solid var(--line); gap: 4px; padding: 5px; border-radius: 13px; margin-bottom: 30px; }
.tabs a { border-radius: 8px; transition: background-color .2s, color .2s; font-size: 15px; padding: 9px 21px; font-weight: 500; color: var(--body); }
.tabs a:hover { color: var(--ocean); }
.tabs .selected { background: var(--ocean); color: var(--page); }
ol { padding-left: 23px; }
li { padding: 10px 0 10px 10px; animation: step .6s ease backwards; }
li::marker { font: 700 14px var(--font-mono); color: var(--ocean); }
@keyframes step { from { opacity: .35; transform: translateX(6px); } }
@media (max-width: 600px) {
  .tabs { text-align: center; width: 100%; }
  .tabs a { padding: 7px 5px; font-size: 13px; flex: 1; }
  .tabs:lang(en) { display: grid; grid-template-columns: 1fr 1fr; }
  .section-title { font-size: 23px; }
  .section-header { flex-wrap: wrap; }
}
</style>

<style>
.showcase .lab-grid { animation: lift-in var(--enter); display: grid; grid-template-columns: minmax(0, .8fr) minmax(0, 1.2fr); gap: 6%; align-items: start; }
.showcase .stack { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.showcase p { font-size: 15px; color: var(--body); line-height: 1.85; }
.showcase .link { align-self: start; }
.showcase .choices { display: flex; flex-wrap: wrap; gap: 9px; margin-bottom: 24px; }
.showcase .choices button { border: 1px solid var(--line); color: var(--body); background: var(--surface); padding: 7px 13px; font-size: 14px; border-radius: 10px; }
.showcase .choices button[aria-pressed=true] { color: var(--ocean); background: var(--foam); border-color: var(--ocean); }
@media (max-width: 840px) {
  .showcase .lab-grid { grid-template-columns: minmax(0, 1fr); gap: 24px; }
}
</style>
