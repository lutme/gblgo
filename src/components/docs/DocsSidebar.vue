<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import type { DocArea } from '@/content/docs'
import { useAppStore } from '@/stores/app'
import { useNavMarker } from '@/lib/useNavMarker'

const props = defineProps<{ area: DocArea; active: string }>()
defineEmits<{ navigate: [] }>()
const app = useAppStore()
const nav = ref<HTMLElement>()
useNavMarker(nav, 'a.current')
watch(() => props.active, async () => {
  await nextTick()
  const box = nav.value
  const link = box?.querySelector<HTMLElement>('.current')
  if (box && link && (link.offsetTop < box.scrollTop || link.offsetTop + link.offsetHeight > box.scrollTop + box.clientHeight)) {
    box.scrollTop = link.offsetTop - box.clientHeight / 2
  }
}, { immediate: true })
</script>

<template>
  <nav ref="nav" :aria-label="area.title[app.locale]">
    <div v-for="group in area.groups" :key="group.title['en-US']">
      <h3>{{ group.title[app.locale] }}</h3>
      <RouterLink v-for="page in group.sections" :key="page.slug" :to="'/docs/' + page.slug"
        :class="{ current: active === page.slug }" @click="$emit('navigate')">
        {{ page.title[app.locale] }}
      </RouterLink>
    </div>
  </nav>
</template>

<style scoped>
nav[data-marked]::before {
  content: '';
  position: absolute;
  inset: 0 auto auto 0;
  width: var(--marker-width);
  height: var(--marker-height);
  transform: translateY(var(--marker-y));
  background: var(--tint);
  border-radius: 8px;
  transition: transform var(--slide), height var(--slide), background-color 150ms;
  pointer-events: none;
  z-index: -1;
}
nav { isolation: isolate; overflow: auto; scrollbar-width: thin; scrollbar-color: var(--line) transparent; padding: 0 14px 20px 0; }
div + div { margin-top: 26px; }
h3 { font-size: 15px; margin: 5px 0 9px 12px; letter-spacing: 0; }
a { transition: color 150ms ease, background-color 150ms ease; display: block; font-size: 14px; padding: 7px 12px; border-radius: 8px; color: var(--body); }
a:not(.current):hover { color: var(--accent); background: var(--soft); }
a.current { color: var(--accent); font-weight: 600; }
</style>
