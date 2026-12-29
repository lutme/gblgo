<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import CodeBlock from '@/components/CodeBlock.vue'
import Icon from '@/components/Icon.vue'
import QuickstartSection from './QuickstartSection.vue'
import ExamplesSection from './ExamplesSection.vue'
import { middlewareCode, scenarios } from '@/content/samples'

const panels = { quickstart: 'quick', showcase: 'bind', onion: 'middleware', examples: 'apps' } as const
const route = useRoute()
const active = ref<keyof typeof panels>('quickstart')
watch(() => route.hash, hash => {
  const key = hash.slice(1) as keyof typeof panels
  if (Object.hasOwn(panels, key)) active.value = key
}, { immediate: true })

const selected = ref(0)
const demo = computed(() => scenarios[selected.value])
const replay = ref(0)
const stages = ['request', 'binding', 'handler', 'response']
</script>

<template>
  <section class="showcase">
    <div class="container">
      <div class="section-header">
        <h2 class="section-title">{{ $t('lab.title') }}</h2>
        <RouterLink class="link" to="/examples">{{ $t('nav.examples') }}<Icon name="right" :size="17" /></RouterLink>
      </div>
      <div class="tabs">
        <RouterLink v-for="(label, id) in panels" :id="id" :key="id" :to="'/#' + id" :class="{ selected: active === id }">
          {{ $t('lab.' + label) }}
        </RouterLink>
      </div>
      <QuickstartSection v-if="active === 'quickstart'" />
      <ExamplesSection v-else-if="active === 'examples'" />
      <template v-else-if="active === 'showcase'">
        <div class="choices">
          <button v-for="(s, i) in scenarios" :key="s.id" :aria-pressed="selected === i" @click="selected = i">
            {{ $t('showcase.scenarios.' + s.id) }}
          </button>
        </div>
        <div class="lab-grid">
          <div>
            <p>{{ $t('showcase.sub') }}</p>
            <ol :key="demo.id + replay">
              <li v-for="(stage, i) in stages" :key="stage" :style="{ animationDelay: i * 0.52 + 's' }">
                <strong>{{ $t('showcase.' + stage) }}</strong>
                <p>{{ $t('showcase.steps.' + demo.id + '[' + i + ']') }}</p>
              </li>
            </ol>
            <button class="link" @click="replay++"><Icon name="play" :size="16"/>{{ $t('showcase.run') }}</button>
          </div>
          <div class="stack">
            <CodeBlock lang="http" :code="demo.request" :title="$t('showcase.request')" />
            <CodeBlock :code="demo.code" title="handler.go" />
            <CodeBlock lang="http" :code="demo.response" :title="$t('showcase.response')" />
            <p>{{ $t('showcase.snippetNote') }} <RouterLink class="link" :to="demo.doc">{{ $t('showcase.docsCta') }}</RouterLink></p>
          </div>
        </div>
      </template>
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
.tabs { display: flex; gap: clamp(16px, 3vw, 46px); margin-bottom: 32px; border-bottom: 1px solid var(--line); }
.tabs a { transition: color 160ms, border-color 160ms; font-size: 16px; padding: 12px 0; font-weight: 600; color: var(--body); border-bottom: 3px solid transparent; margin-bottom: -1px; }
.tabs .selected, .tabs a:hover { border-color: var(--ocean); color: var(--ocean); }
ol { padding-left: 23px; }
li { padding: 10px 0 10px 10px; animation: step .6s ease backwards; }
li::marker { font: 700 14px var(--font-mono); color: var(--ocean); }
@keyframes step { from { opacity: .35; transform: translateX(6px); } }
@media (max-width: 600px) {
  .tabs { justify-content: space-between; gap: 4px; }
  .tabs a { font-size: 13px; }
  .section-title { font-size: 23px; }
  .section-header { flex-wrap: wrap; }
}
</style>

<style>
.showcase .lab-grid { animation: lift-in var(--enter); display: grid; grid-template-columns: minmax(0, .8fr) minmax(0, 1.2fr); gap: 5%; align-items: start; }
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
