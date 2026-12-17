<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Icon } from '@iconify/vue'
import CodeBlock from '@/components/CodeBlock.vue'
import { installCode, helloCode, annotatedHelloCode, runCode, annotatedRunCode, configureCode } from '@/content/samples'
import { revealOnScroll } from '@/lib/motion'

const { t } = useI18n()
const root = ref<HTMLElement | null>(null)
const modes = ['manual', 'annotated'] as const
const mode = ref<(typeof modes)[number]>('manual')

const steps = computed(() => [
  { n: '01', titleKey: 'quickstart.step1', descKey: 'quickstart.step1Desc', code: installCode, lang: 'bash', icon: 'lucide:download' },
  { n: '02', titleKey: 'quickstart.step2', descKey: 'quickstart.step2Desc', code: mode.value === 'manual' ? helloCode : annotatedHelloCode, lang: 'go', icon: 'lucide:code-2' },
  { n: '03', titleKey: 'quickstart.step3', descKey: mode.value === 'manual' ? 'quickstart.manualRunDesc' : 'quickstart.annotatedRunDesc', code: mode.value === 'manual' ? runCode : annotatedRunCode, lang: 'bash', icon: 'lucide:play' },
])

function onModeKeydown(e: KeyboardEvent, index: number) {
  let next: number
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (index + 1) % modes.length
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (index + modes.length - 1) % modes.length
  else if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = modes.length - 1
  else return
  e.preventDefault()
  mode.value = modes[next]!
  const button = e.currentTarget as HTMLButtonElement
  button.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
}

onMounted(() => {
  if (root.value) revealOnScroll(root.value)
})
</script>

<template>
  <section id="quickstart" ref="root" class="section quickstart">
    <div class="container">
      <div class="section-head reveal">
        <p class="eyebrow">{{ t('quickstart.eyebrow') }}</p>
        <h2 class="section-title">{{ t('quickstart.title') }}</h2>
        <p class="section-sub">{{ t('quickstart.sub') }}</p>
      </div>

      <div class="workflow-bar reveal">
        <div class="mode-tabs" role="tablist" :aria-label="t('quickstart.modeLabel')">
          <button
            v-for="(m, i) in modes"
            :id="`quickstart-tab-${m}`"
            :key="m"
            class="mode-btn"
            :class="{ active: mode === m }"
            role="tab"
            :aria-selected="mode === m"
            aria-controls="quickstart-panel"
            :tabindex="mode === m ? 0 : -1"
            @click="mode = m"
            @keydown="onModeKeydown($event, i)"
          >{{ t(`quickstart.${m}`) }}</button>
        </div>
        <p class="workflow-note">{{ t(`quickstart.${mode}Note`) }}</p>
      </div>

      <div id="quickstart-panel" class="steps-grid" role="tabpanel" :aria-labelledby="`quickstart-tab-${mode}`" tabindex="0">
        <article v-for="s in steps" :key="s.n" class="step-card glass-card reveal">
          <header class="step-head">
            <span class="step-n">{{ s.n }}</span>
            <span class="step-icon"><Icon :icon="s.icon" width="18" /></span>
            <h3>{{ t(s.titleKey) }}</h3>
          </header>
          <p class="step-desc">{{ t(s.descKey) }}</p>
          <CodeBlock :code="s.code" :lang="s.lang" :title="s.lang === 'go' ? 'main.go' : 'terminal'" />
        </article>
      </div>

      <div class="quickstart-help reveal">
        <p>{{ t('quickstart.shellNote') }}</p>
        <router-link :to="mode === 'manual' ? '/docs/getting-started' : '/docs/annotations'">
          {{ t(mode === 'manual' ? 'quickstart.docsCta' : 'quickstart.annotatedDocsCta') }}
          <Icon icon="lucide:arrow-right" width="15" />
        </router-link>
      </div>

      <div class="config-row reveal">
        <div class="config-copy">
          <h3><Icon icon="lucide:settings-2" width="18" />{{ t('quickstart.configureTitle') }}</h3>
          <p>{{ t('quickstart.configureNote') }}</p>
          <div class="config-links">
            <router-link to="/docs/configuration">{{ t('quickstart.configLink') }}</router-link>
            <router-link to="/docs/cors">{{ t('quickstart.corsLink') }}</router-link>
            <router-link to="/docs/compression">{{ t('quickstart.compressionLink') }}</router-link>
          </div>
        </div>
        <CodeBlock :code="configureCode" lang="go" title="main.go" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.section-head {
  max-width: 720px;
}
.workflow-bar {
  margin-top: calc(40px * var(--site-space, 1));
}
.mode-tabs {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 8px;
}
.mode-btn {
  padding: 11px 18px;
  border: 1px solid var(--site-border);
  border-radius: var(--radius-sm);
  background: rgba(8, 18, 38, 0.6);
  color: var(--text-muted);
  font-size: 14px;
  transition: border-color var(--dur-fast) ease, color var(--dur-fast) ease;
}
.mode-btn:hover,
.mode-btn.active {
  border-color: var(--blue-electric);
  color: var(--blue-ice);
  background: rgba(30, 86, 176, 0.25);
}
.workflow-note {
  margin-top: 14px;
  color: var(--text-muted);
  font-size: 14px;
  line-height: 1.75;
}
.steps-grid {
  margin-top: 24px;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 18px;
  align-items: start;
}
.step-card {
  padding: 24px 22px;
  transition: transform var(--dur-fast) ease, border-color var(--dur-fast) ease, box-shadow var(--dur-fast) ease;
}
.step-card:hover {
  transform: translateY(-5px);
  border-color: rgba(61, 139, 255, 0.5);
  box-shadow: 0 16px 42px rgba(2, 6, 18, 0.6), var(--glow-accent);
}
.step-head {
  display: flex;
  align-items: center;
  gap: 12px;
}
.step-n {
  font-family: var(--font-mono);
  font-size: 26px;
  font-weight: 700;
  background: linear-gradient(140deg, var(--blue-ice), var(--glow-cyan));
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
}
.step-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 9px;
  color: var(--blue-ice);
  background: rgba(30, 86, 176, 0.25);
  border: 1px solid rgba(61, 139, 255, 0.35);
}
.step-head h3 {
  font-size: calc(17px * var(--site-type, 1));
}
.step-desc {
  margin: 12px 0 16px;
  font-size: calc(14px * var(--site-type, 1));
  color: var(--text-muted);
  min-height: 44px;
}
.config-row {
  margin-top: 22px;
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
  gap: 24px;
  align-items: center;
  padding: 28px;
  border-radius: var(--radius-md);
  border: 1px dashed rgba(61, 139, 255, 0.35);
  background: rgba(8, 18, 38, 0.5);
}
.config-copy h3 {
  display: flex;
  align-items: center;
  gap: 9px;
  font-size: calc(18px * var(--site-type, 1));
  color: var(--blue-pale);
}
.config-copy p {
  margin-top: 10px;
  color: var(--text-muted);
  font-size: calc(14.5px * var(--site-type, 1));
}
.quickstart-help,
.config-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 20px;
  margin-top: 18px;
  font-size: 13.5px;
}
.quickstart-help p {
  color: var(--text-faint);
}
.quickstart-help a {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
@media (max-width: 1080px) {
  .steps-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .step-desc {
    min-height: 0;
  }
  .config-row {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>