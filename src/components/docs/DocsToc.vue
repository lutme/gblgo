<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { useWindowScroll } from '@vueuse/core'
import Icon from '@/components/Icon.vue'
import type { TocItem } from '@/lib/markdown'

const props = defineProps<{ items: TocItem[] }>()
const { y } = useWindowScroll()
const headings = shallowRef<HTMLElement[]>([])
watch(() => props.items, items => {
  headings.value = items.flatMap(item => document.getElementById(item.id) ?? [])
}, { flush: 'post' })
const active = computed(() => {
  let id = ''
  for (const heading of headings.value) {
    if (heading.offsetTop > y.value + 110) break
    id = heading.id
  }
  return id
})
</script>

<template>
  <aside v-if="items.length">
    <h3><Icon name="list" :size="17" />{{ $t('docs.tocTitle') }}</h3>
    <RouterLink v-for="item in items" :key="item.id" :to="{ hash: '#' + item.id }"
      :aria-current-value="active === item.id ? 'location' : 'false'"
      :class="{ active: active === item.id, sub: item.level === 3 }">
      {{ item.text }}
    </RouterLink>
  </aside>
</template>

<style scoped>
aside { overflow: auto; scrollbar-width: thin; }
h3 { display: flex; align-items: center; gap: 8px; font-size: 14px; margin-bottom: 14px; }
a { transition: color 140ms ease, border-color 140ms ease; color: var(--muted); font-size: 13px; border-left: 2px solid var(--line); padding: 6px 14px; display: block; overflow-wrap: anywhere; }
a.sub { padding-left: 25px; }
a:hover, a.active { color: var(--accent); }
a.active { border-color: var(--accent); font-weight: 600; }
</style>
