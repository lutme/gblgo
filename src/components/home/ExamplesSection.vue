<script setup lang="ts">
import { ref, computed } from 'vue'
import CodeBlock from '@/components/CodeBlock.vue'
import Icon from '@/components/Icon.vue'
import { crudCode, authCode, uploadCode, envelopeCode, sseCode, exampleRunCode, exampleRequests } from '@/content/samples'

const examples = [
  { id: 'crud', code: crudCode, doc: 'groups' },
  { id: 'auth', code: authCode, doc: 'values' },
  { id: 'upload', code: uploadCode, doc: 'uploads' },
  { id: 'envelope', code: envelopeCode, doc: 'errors' },
  { id: 'sse', code: sseCode, doc: 'sse' },
] as const
const active = ref(0)
const example = computed(() => examples[active.value])
</script>

<template>
  <div class="choices">
    <button v-for="(item, i) in examples" :key="item.id" :aria-pressed="active === i" @click="active = i">
      {{ $t('examples.tabs.' + item.id) }}
    </button>
  </div>
  <div class="lab-grid">
    <div class="stack">
      <h3>{{ $t('examples.tabs.' + example.id) }}</h3>
      <p>{{ $t('examples.descriptions.' + example.id) }}</p>
      <p>{{ $t('examples.sub') }}</p>
      <CodeBlock :code="exampleRunCode" lang="bash" :title="$t('examples.runTitle')" />
      <CodeBlock :code="exampleRequests[example.id]" lang="bash" :title="$t('examples.tryTitle')" />
      <h3>{{ $t('examples.outcomeTitle') }}</h3>
      <p>{{ $t('examples.outcomes.' + example.id) }}</p>
      <RouterLink class="link" :to="'/docs/' + example.doc">{{ $t('examples.docsCta') }}<Icon name="right" :size="16" /></RouterLink>
    </div>
    <div class="stack">
      <CodeBlock :key="example.id" :code="example.code" title="main.go" />
      <p>{{ $t('examples.structNote') }}</p>
    </div>
  </div>
</template>

<style scoped>
.stack:last-child :deep(pre) { max-height: 560px; }
</style>
