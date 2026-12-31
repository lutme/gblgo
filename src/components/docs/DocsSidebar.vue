<script setup lang="ts">
import { nextTick, ref, useId, watch } from 'vue'
import type { DocArea } from '@/content/docs'
import { useAppStore } from '@/stores/app'
import Icon from '@/components/Icon.vue'
import { useNavMarker } from '@/lib/useNavMarker'

const props = defineProps<{ area: DocArea; active: string }>()
defineEmits<{ navigate: [] }>()
const app = useAppStore()
const nav = ref<HTMLElement>()
const prefix = useId()
const collapsed = ref<number[]>([])

function toggle(index: number) {
  const list = collapsed.value
  if (list.includes(index)) list.splice(list.indexOf(index), 1)
  else list.push(index)
}
useNavMarker(nav, 'a.current')
watch(() => props.active, async () => {
  const current = props.area.groups.findIndex(group => group.sections.some(page => page.slug === props.active))
  collapsed.value = collapsed.value.filter(index => index !== current)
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
    <section v-for="(group, index) in area.groups" :key="group.title['en-US']">
      <h3>
        <button :aria-expanded="!collapsed.includes(index)" :aria-controls="prefix + index" @click="toggle(index)">
          {{ group.title[app.locale] }}<Icon name="down" :size="15" />
        </button>
      </h3>
      <div v-show="!collapsed.includes(index)" :id="prefix + index">
        <RouterLink v-for="page in group.sections" :key="page.slug" :to="'/docs/' + page.slug"
          :class="{ current: active === page.slug }" @click="$emit('navigate')">
          {{ page.title[app.locale] }}
        </RouterLink>
      </div>
    </section>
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
  border-radius: 0 7px 7px 0;
  box-shadow: inset 2px 0 var(--accent);
  transition: transform var(--slide), height var(--slide), background-color 150ms;
  pointer-events: none;
  z-index: -1;
}
nav { isolation: isolate; overflow: auto; scrollbar-width: thin; scrollbar-color: var(--line) transparent; padding: 0 14px 20px 0; }
section + section { margin-top: 18px; }
h3 { font-size: 14px; letter-spacing: 0; }
button { display: flex; align-items: center; text-align: left; width: 100%; justify-content: space-between; gap: 6px; padding: 9px 10px 10px 0; }
button:hover { color: var(--accent); }
.icon { transition: transform var(--slide); color: var(--muted); }
[aria-expanded=false] .icon { transform: rotate(-90deg); }
div { border-left: 1px solid var(--line); }
a { transition: color 150ms, background-color 150ms; display: block; font-size: 14px; padding: 7px 14px; margin-left: -1px; color: var(--body); }
a:not(.current):hover { color: var(--accent); background: var(--soft); }
a.current { color: var(--accent); font-weight: 600; }
</style>
