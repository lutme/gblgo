<script setup lang="ts">
import Icon from '@/components/Icon.vue'
import ModuleMark from './ModuleMark.vue'
import { areas, sectionsIn } from '@/content/docs'
import { useAppStore } from '@/stores/app'

defineProps<{ showCount?: boolean }>()
const app = useAppStore()
</script>

<template>
  <div class="areas">
    <RouterLink v-for="area in areas" :key="area.id" :to="'/docs/' + area.id" :data-area="area.id">
      <Icon name="out" :size="20" />
      <ModuleMark :area="area.id" />
      <h3>{{ area.title[app.locale] }}</h3>
      <p>{{ area.description[app.locale] }}</p>
      <span v-if="showCount">{{ $t('directory.count', { n: sectionsIn(area).length }) }}</span>
    </RouterLink>
  </div>
</template>

<style scoped>
.areas { display: grid; grid-template-columns: repeat(4, 1fr); gap: clamp(14px, 1.5vw, 23px); }
a {
  position: relative;
  overflow: hidden;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  padding: clamp(20px, 2vw, 30px);
  border: 1px solid var(--line);
  border-radius: 19px;
  background: radial-gradient(ellipse 94% 98% at -9% -27%, var(--tint), transparent), var(--surface);
  box-shadow: 0 4px 16px -6px #003d660d;
  transition: transform .22s, border-color .22s, box-shadow .22s;
}
a::before {
  content: '';
  position: absolute;
  z-index: -1;
  left: -15%;
  bottom: -12%;
  width: 130%;
  height: 55%;
  background: linear-gradient(var(--tint), transparent);
  border-radius: 45% 55% 0 0 / 26% 37% 0 0;
  opacity: 0;
  transform: translateY(80%) rotate(5deg);
  transition: transform 570ms var(--ease-out), opacity 340ms;
}
a:hover::before, a:focus-visible::before { transform: translateY(0) rotate(-6deg); opacity: .9; }
.mark { transition: transform 440ms var(--ease-out); }
a:hover .mark { transform: translateY(-4px) rotate(-6deg); }
.icon { position: absolute; top: 25px; right: 24px; color: var(--muted); transition: transform .22s, color .22s; }
a:hover { border-color: color-mix(in srgb, var(--accent) 45%, var(--line)); box-shadow: var(--shadow); transform: translateY(-5px); }
a:hover .icon { transform: translate(3px, -3px); color: var(--accent); }
.mark { margin-left: -3px; }
h3 { margin: 15px 0 9px; font-size: clamp(20px, 1.65vw, 24px); }
p { font-size: 15px; color: var(--body); text-wrap: balance; flex: 1; }
p:lang(zh) { word-break: keep-all; overflow-wrap: anywhere; }
span { display: block; font-size: 13px; font-weight: 600; color: var(--accent); margin-top: 16px; }
@media (min-width: 1001px) and (max-height: 850px) {
  a { padding: 20px 22px; }
  .mark { width: 42px; }
  h3 { margin: 11px 0 7px; }
}
@media (max-width: 1000px) {
  .areas { grid-template-columns: repeat(2, 1fr); }
}
@media (max-width: 600px) {
  .areas { gap: 12px; }
  a { padding: 16px; border-radius: 15px; }
  .mark { width: 38px; }
  .icon { top: 15px; right: 14px; width: 16px; }
  h3 { margin: 14px 0 7px; font-size: 18px; }
  p { font-size: 13px; }
}
@media (max-width: 370px) {
  .areas { grid-template-columns: 1fr; }
}
</style>
