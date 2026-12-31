<script setup lang="ts">
import { ref } from 'vue'
import CodeBlock from '@/components/CodeBlock.vue'
import Icon from '@/components/Icon.vue'
import { installCode, helloCode, runCode, configureCode } from '@/content/samples'

const steps = [
  { code: installCode, lang: 'bash', title: 'Go 1.27+ · CLI' },
  { code: helloCode, lang: 'go', title: 'main.go' },
  { code: runCode, lang: 'bash', title: 'gbl run' },
  { code: configureCode, lang: 'go', title: 'gbl.SetConfig' },
]
const active = ref(0)
</script>

<template>
  <div class="lab-grid">
    <div class="stack">
      <button v-for="(_, i) in steps" :key="i" :aria-pressed="active === i" @click="active = i">
        <span>0{{ i + 1 }}</span>{{ $t('lab.step' + (i + 1)) }}
        <Icon name="chevron" :size="17"/>
      </button>
      <RouterLink class="link" to="/docs/getting-started">{{ $t('lab.go') }}<Icon name="right" :size="16"/></RouterLink>
    </div>
    <div class="stack">
      <CodeBlock v-bind="steps[active]" />
      <p>{{ $t('lab.help' + (active + 1)) }}</p>
    </div>
  </div>
</template>

<style scoped>
button { display: flex; align-items: center; gap: 18px; background: var(--surface); padding: 15px 20px; border-radius: 12px; border: 1px solid var(--line); font-weight: 600; }
button:hover, [aria-pressed=true] { color: var(--ocean); border-color: var(--ocean); }
span { color: var(--ocean); font: 500 13px var(--font-mono); }
button .icon { margin-left: auto; }
@media (max-width: 640px) {
  .stack:first-child { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  button { padding: 10px; font-size: 14px; gap: 8px; }
  button .icon { display: none; }
}
</style>
