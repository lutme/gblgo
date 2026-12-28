<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Icon } from '@iconify/vue'
import CodeBlock from '@/components/CodeBlock.vue'
import { crudCode, authCode, uploadCode, envelopeCode, sseCode, exampleRunCode, exampleRequests } from '@/content/samples'
import { revealOnScroll } from '@/lib/motion'

const { t } = useI18n()
const root = ref<HTMLElement | null>(null)

const tabs = [
  { id: 'crud', icon: 'lucide:database', code: crudCode, doc: '/docs/groups', title: 'crud.go' },
  { id: 'auth', icon: 'lucide:key-round', code: authCode, doc: '/docs/values', title: 'auth.go' },
  { id: 'upload', icon: 'lucide:upload-cloud', code: uploadCode, doc: '/docs/uploads', title: 'upload.go' },
  { id: 'envelope', icon: 'lucide:shield-alert', code: envelopeCode, doc: '/docs/errors', title: 'errors.go' },
  { id: 'sse', icon: 'lucide:radio', code: sseCode, doc: '/docs/sse', title: 'sse.go' },
] as const

const active = ref<(typeof tabs)[number]['id']>('crud')
const current = computed(() => tabs.find((x) => x.id === active.value)!)

function onTabKeydown(e: KeyboardEvent, index: number) {
  let next: number
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (index + 1) % tabs.length
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (index + tabs.length - 1) % tabs.length
  else if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = tabs.length - 1
  else return
  e.preventDefault()
  active.value = tabs[next]!.id
  const button = e.currentTarget as HTMLButtonElement
  button.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
}

onMounted(() => {
  if (root.value) revealOnScroll(root.value)
})
</script>

<template>
  <section id="examples" ref="root" class="section examples">
    <div class="container">
      <div class="section-head reveal">
        <p class="eyebrow">{{ t('examples.eyebrow') }}</p>
        <h2 class="section-title">{{ t('examples.title') }}</h2>
        <p class="section-sub">{{ t('examples.sub') }}</p>
        <p class="examples-note">
          <Icon icon="lucide:info" width="15" />{{ t('examples.structNote') }}
        </p>
        <router-link to="/docs/examples" class="example-doc-link">
          <Icon icon="lucide:folder-code" width="15" />{{ t('examples.allExamples') }}
          <Icon icon="lucide:arrow-right" width="14" />
        </router-link>
      </div>

      <div class="examples-panel glass-card reveal">
        <div class="tab-bar" role="tablist" :aria-label="t('examples.title')">
          <button
            v-for="(tab, i) in tabs"
            :id="`example-tab-${tab.id}`"
            :key="tab.id"
            role="tab"
            :aria-selected="active === tab.id"
            aria-controls="example-panel"
            :tabindex="active === tab.id ? 0 : -1"
            class="tab-btn"
            :class="{ active: active === tab.id }"
            @click="active = tab.id"
            @keydown="onTabKeydown($event, i)"
          >
            <Icon :icon="tab.icon" width="16" />
            <span>{{ t(`examples.tabs.${tab.id}`) }}</span>
          </button>
        </div>
        <transition name="tab-fade" mode="out-in">
          <div id="example-panel" :key="active" class="tab-body" role="tabpanel" :aria-labelledby="`example-tab-${active}`" tabindex="0">
            <p class="example-description">{{ t(`examples.descriptions.${active}`) }}</p>
            <div class="example-layout">
              <CodeBlock class="example-source" :code="current.code" lang="go" :title="current.title" />
              <div class="example-verify">
                <h3>{{ t('examples.runTitle') }}</h3>
                <CodeBlock :code="exampleRunCode" lang="bash" title="terminal" />
                <h3>{{ t('examples.tryTitle') }}</h3>
                <CodeBlock :code="exampleRequests[active]" lang="bash" title="terminal" />
                <div class="example-outcome">
                  <h3>{{ t('examples.outcomeTitle') }}</h3>
                  <p>{{ t(`examples.outcomes.${active}`) }}</p>
                </div>
              </div>
            </div>
            <router-link :to="current.doc" class="example-doc-link">
              <Icon icon="lucide:book-open" width="15" />{{ t('examples.docsCta') }}
              <Icon icon="lucide:arrow-right" width="14" />
            </router-link>
          </div>
        </transition>
      </div>
    </div>
  </section>
</template>

<style scoped>
.section-head {
  max-width: 720px;
}
.examples-note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 14px;
  font-size: 13.5px;
  line-height: 1.7;
  color: var(--text-muted);
}
.examples-note :deep(svg) {
  flex-shrink: 0;
  margin-top: 4px;
  color: var(--glow-cyan);
}
.examples-panel {
  margin-top: calc(48px * var(--site-space, 1));
  overflow: hidden;
}
.tab-bar {
  display: flex;
  gap: 4px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--site-border);
  background: rgba(5, 11, 30, 0.55);
  overflow-x: auto;
}
.tab-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 9px 16px;
  font-size: 14px;
  white-space: nowrap;
  color: var(--text-muted);
  background: transparent;
  border: 1px solid transparent;
  border-radius: calc(var(--site-radius) * 0.6);
  transition: all var(--dur-fast) ease;
}
.tab-btn:hover {
  color: var(--text-hi);
  background: rgba(30, 86, 176, 0.14);
}
.tab-btn.active {
  color: var(--blue-ice);
  background: linear-gradient(120deg, rgba(30, 86, 176, 0.32), rgba(18, 60, 122, 0.16));
  border-color: rgba(61, 139, 255, 0.45);
}
.tab-body {
  padding: 22px;
}
.example-description {
  margin-bottom: 20px;
  color: var(--text-muted);
  font-size: 15px;
  line-height: 1.75;
}
.example-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  gap: 22px;
  align-items: start;
}
.example-source :deep(pre) {
  max-height: 580px;
  overflow: auto;
}
.example-verify h3 {
  margin-bottom: 12px;
  font-size: 16px;
  color: var(--blue-pale);
}
.example-outcome {
  margin-top: 22px;
  padding: 18px;
  border: 1px solid rgba(61, 220, 151, 0.25);
  border-radius: var(--radius-sm);
  background: rgba(8, 24, 20, 0.4);
}
.example-outcome p {
  color: var(--text-muted);
  font-size: 14px;
  line-height: 1.8;
}
.example-doc-link {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-top: 16px;
  font-size: 14px;
  color: var(--blue-ice);
  transition: gap var(--dur-fast) ease, color var(--dur-fast) ease;
}
.example-doc-link:hover {
  color: var(--glow-cyan);
  gap: 11px;
}
.tab-fade-enter-active,
.tab-fade-leave-active {
  transition: opacity calc(200ms * var(--site-motion, 1)) ease, transform calc(200ms * var(--site-motion, 1)) ease;
}
.tab-fade-enter-from {
  opacity: 0;
  transform: translateY(8px);
}
.tab-fade-leave-to {
  opacity: 0;
}
@media (max-width: 960px) {
  .example-layout {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 640px) {
  .tab-body {
    padding: 14px;
  }
  .tab-btn {
    padding: 8px 12px;
    font-size: 13px;
  }
}
</style>
