<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useDocumentVisibility, usePreferredReducedMotion } from '@vueuse/core'
import CodeBlock from '@/components/CodeBlock.vue'
import Icon from '@/components/Icon.vue'
import { bindingStages as stages, scenarios } from '@/content/samples'

const stepMs = 2200
const flow = ref<HTMLElement>()
const demo = ref(scenarios[0])
const current = ref(0)
const stage = computed(() => stages[current.value])
const playing = ref(false)
const paused = ref(false)
const visibility = useDocumentVisibility()
const motion = usePreferredReducedMotion()
const finished = computed(() => current.value === stages.length - 1)
const action = computed(() => {
  if (playing.value) return 'pause'
  if (finished.value) return 'replay'
  return paused.value || current.value > 0 ? 'resume' : 'run'
})

function selectStep(index: number) {
  playing.value = false
  paused.value = false
  current.value = index
}

function toggle() {
  if (finished.value) current.value = 0
  paused.value = playing.value
  playing.value = !playing.value
  // Bring both panels into view once. Never move the page between steps.
  const panel = flow.value?.querySelector('.output')
  if (playing.value && panel && panel.getBoundingClientRect().bottom > window.innerHeight) {
    flow.value?.scrollIntoView({ block: 'start', behavior: motion.value === 'reduce' ? 'instant' : 'smooth' })
  }
}

// The watcher clears the pending step on pause, scenario change or unmount.
watch([playing, current, visibility], (_, __, onCleanup) => {
  if (!playing.value || visibility.value !== 'visible') return
  const timer = window.setTimeout(() => {
    current.value++
    if (finished.value) playing.value = false
  }, stepMs)
  onCleanup(() => window.clearTimeout(timer))
})
</script>

<template>
  <div class="choices">
    <button v-for="sample in scenarios" :key="sample.id" :aria-pressed="demo.id === sample.id"
      @click="demo = sample; selectStep(0)">
      {{ $t('showcase.scenarios.' + sample.id) }}
    </button>
  </div>
  <div ref="flow" class="lab-grid flow">
    <div class="controls">
      <div class="transport">
        <button class="button primary" @click="toggle">
          <Icon :name="playing ? 'pause' : finished ? 'replay' : 'play'" :size="17" />
          {{ $t('showcase.' + action) }}
        </button>
        <span class="count">{{ current + 1 }} / {{ stages.length }}</span>
        <div class="progress" aria-hidden="true" :style="{ '--duration': stepMs + 'ms' }">
          <span v-for="(_, i) in stages" :key="i"
            :class="{ reached: i <= current, ticking: i === current && playing && visibility === 'visible' }" />
        </div>
      </div>
      <ol :aria-label="$t('showcase.title')">
        <li v-for="(key, i) in stages" :key="key">
          <button :aria-current="current === i ? 'step' : undefined" :class="{ done: i < current }"
            aria-controls="binding-code" @click="selectStep(i)">
            <span class="number" aria-hidden="true">
              <Icon v-if="i < current" name="check" :size="16" />
              <template v-else>{{ i + 1 }}</template>
            </span>
            <strong>{{ $t('showcase.' + key) }}</strong>
            <span class="detail">{{ $t('showcase.steps.' + demo.id + '[' + i + ']') }}</span>
          </button>
        </li>
      </ol>
      <p class="mobile-detail">{{ $t('showcase.steps.' + demo.id + '[' + current + ']') }}</p>
      <p class="hint">{{ $t('showcase.sub') }}</p>
    </div>
    <div id="binding-code" class="stack" :class="{ playing, finished }">
      <CodeBlock :code="demo.code" :title="'handler.go · ' + $t('showcase.' + stage)" :highlight-lines="demo.lines[stage]" />
      <div class="output" aria-live="polite" aria-atomic="true">
        <CodeBlock :key="demo.id + stage" :code="demo[stage]" :title="$t('showcase.output.' + stage)"
          :lang="stage === 'request' || stage === 'response' ? 'http' : 'go'" />
      </div>
      <p class="hint"><span class="mobile-hint">{{ $t('showcase.sub') }} </span>{{ $t('showcase.snippetNote') }}
        <RouterLink class="link" :to="demo.doc">{{ $t('showcase.docsCta') }}</RouterLink>
      </p>
    </div>
  </div>
</template>

<style scoped>
.transport { display: flex; align-items: center; gap: 14px; }
.transport button { min-width: 130px; min-height: 42px; padding: 0 16px; font-size: 15px; }
.count { font: 500 13px var(--font-mono); color: var(--body); white-space: nowrap; }
.progress { display: flex; gap: 5px; flex: 1; }
.progress span { flex: 1; height: 4px; border-radius: 3px; background: var(--line); transition: background-color .24s; }
.progress .reached { background: var(--ocean); }
.progress .ticking { overflow: hidden; }
@media (prefers-reduced-motion: no-preference) {
  .ticking::after { content: ''; display: block; height: 100%; background: var(--line); animation: advance var(--duration) linear forwards; }
  .playing :deep(.highlighted) { animation: trace-line .65s ease-out; }
}
@keyframes advance { to { transform: translateX(100%); } }
@keyframes trace-line { from { background-color: #21c9ff55; } to { background-color: transparent; } }
ol { list-style: none; padding: 0; margin: 18px 0 12px; }
li + li { margin-top: 4px; }
li button {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 2px 14px;
  text-align: left;
  align-items: center;
  width: 100%;
  padding: 12px 14px;
  border-radius: 12px;
  transition: background-color .2s, color .2s;
}
li button:hover { background: var(--surface); }
li button[aria-current] { color: var(--ocean); background: var(--foam); }
.number {
  grid-row: span 2;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  background: var(--surface);
  color: var(--body);
  border: 1px solid var(--line);
  border-radius: 50%;
  font: 600 14px var(--font-mono);
}
.done .number { color: var(--ocean); border-color: currentColor; }
[aria-current] .number { background: var(--ocean); color: var(--surface); border-color: transparent; }
.detail { font-size: 14px; color: var(--body); line-height: 1.65; overflow-wrap: anywhere; }
.flow .hint { font-size: 14px; }
.mobile-detail, .mobile-hint { display: none; }
.output { border-radius: 14px; background: #061b30; }
.output :deep(.code-shell) { animation: fade-in .22s ease-out; }
.output :deep(.code-title) { color: #82eaff; }
.output :deep(pre) { min-height: calc(7em + 36px); white-space: pre-wrap; overflow-wrap: anywhere; }
.finished :deep(.code-title) { color: #72f3be; }
.finished :deep(.numbered .highlighted) { background: #14bd8638; box-shadow: inset 3px 0 #72f3be; }
.finished .output :deep(.line:last-child) { background: #14bd8638; box-shadow: 0 0 0 4px #14bd8638; border-radius: 2px; }
@media (max-width: 840px) {
  .showcase .flow { gap: 12px; }
  .flow .stack { gap: 10px; }
  ol { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; margin: 12px 0 6px; }
  li + li { margin: 0; }
  li button { display: flex; flex-direction: column; padding: 7px 2px; gap: 5px; font-size: 13px; text-align: center; height: 100%; }
  .detail, .controls .hint { display: none; }
  .flow .mobile-detail { display: grid; place-items: center; min-height: 3.2em; font-size: 14px; text-align: center; line-height: 1.6; }
  .mobile-hint { display: inline; }
  .flow :deep(.code-head) { padding: 9px 12px; }
  .flow :deep(.code-title) { margin-left: 3px; }
  .flow :deep(pre) { font-size: 12px; line-height: 1.6; }
  .output :deep(pre) { padding: 12px; min-height: calc(6.4em + 24px); max-height: max(145px, 25svh); }
  .flow :deep(.numbered pre) { max-height: max(148px, 31svh); }
}
</style>
