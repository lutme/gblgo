<script setup lang="ts">
import { useRouter } from 'vue-router'
import { areas, sectionsIn, type DocArea } from '@/content/docs'
import { useAppStore } from '@/stores/app'
import Icon from '@/components/Icon.vue'

defineProps<{ area?: DocArea }>()
const app = useAppStore()
const router = useRouter()

function changeArea(event: Event) {
  router.push((event.target as HTMLSelectElement).value)
}
</script>

<template>
  <section class="directory" :data-area="area?.id">
    <header class="container">
      <h1>{{ area?.title[app.locale] ?? $t('nav.docs') }}</h1>
      <p>{{ area?.description[app.locale] ?? $t('directory.intro') }}</p>
    </header>
    <div class="container">
      <nav :aria-label="$t('directory.all')">
        <RouterLink to="/docs" exact-active-class="selected">{{ $t('directory.all') }}</RouterLink>
        <RouterLink v-for="item in areas" :key="item.id" :to="'/docs/' + item.id" exact-active-class="selected">
          {{ item.title[app.locale] }}
        </RouterLink>
      </nav>
      <label class="picker">
        <Icon :name="area?.id ?? 'book'" :size="18" />
        <select :aria-label="$t('directory.all')" :value="$route.path" @change="changeArea">
          <option value="/docs">{{ $t('directory.all') }}</option>
          <option v-for="item in areas" :key="item.id" :value="'/docs/' + item.id">{{ item.title[app.locale] }}</option>
        </select>
        <Icon name="down" :size="16" />
      </label>
      <div v-if="!area" class="catalog">
        <section v-for="item in areas" :key="item.id" :data-area="item.id" class="module">
          <RouterLink class="summary" :to="'/docs/' + item.id">
            <span class="symbol"><Icon :name="item.id" :size="25" /></span>
            <h2>{{ item.title[app.locale] }}<Icon name="right" :size="20" /></h2>
            <p>{{ item.description[app.locale] }}</p>
            <span class="count">{{ $t('directory.count', { n: sectionsIn(item).length }) }}</span>
          </RouterLink>
          <div class="links">
            <RouterLink v-for="page in sectionsIn(item).slice(0, 3)" :key="page.slug" :to="'/docs/' + page.slug">
              {{ page.title[app.locale] }}<Icon name="chevron" :size="16" />
            </RouterLink>
          </div>
        </section>
      </div>
      <div v-else class="chapters">
        <div class="section-header">
          <h2>{{ $t('directory.contents') }}<span class="count">{{ $t('directory.count', { n: sectionsIn(area).length }) }}</span></h2>
          <RouterLink class="link" :to="'/docs/' + sectionsIn(area)[0].slug">
            {{ $t('directory.open') }}<Icon name="right" :size="16" />
          </RouterLink>
        </div>
        <section v-for="(group, index) in area.groups" :key="group.title['en-US']">
          <h3><span>0{{ index + 1 }}</span>{{ group.title[app.locale] }}</h3>
          <div class="links">
            <RouterLink v-for="page in group.sections" :key="page.slug" :to="'/docs/' + page.slug">
              {{ page.title[app.locale] }}<Icon name="chevron" :size="16" />
            </RouterLink>
          </div>
        </section>
      </div>
    </div>
  </section>
</template>

<style scoped>
.directory { padding-bottom: 70px; }
.container { max-width: 1140px; }
header { padding: clamp(36px, 4vw, 58px) 0 18px; }
.picker { display: none; }
h1 { font-size: clamp(32px, 3.2vw, 44px); }
p { font-size: 15px; color: var(--body); }
header p { margin-top: 10px; text-wrap: pretty; }
nav, h2, .symbol, .links a, h3 { display: flex; align-items: center; }
nav { gap: clamp(18px, 3.2vw, 60px); border-bottom: 1px solid var(--line); color: var(--body); }
nav a { white-space: nowrap; padding: 19px 0; font-weight: 500; font-size: 15px; border-bottom: 3px solid transparent; margin-bottom: -1px; }
nav a:hover, .selected { color: var(--accent, var(--ocean)); }
.selected { border-color: currentColor; }
.catalog { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 7%; }
.module { padding: 40px 0 28px; border-bottom: 1px solid var(--line); display: flex; flex-direction: column; }
.summary { display: grid; grid-template-columns: auto 1fr auto; gap: 8px 17px; align-items: center; flex: 1; align-content: start; }
.symbol { grid-row: 1 / 3; background: var(--tint); color: var(--accent); width: 50px; height: 50px; border-radius: 14px; justify-content: center; align-self: start; }
.summary p { grid-column: 2 / -1; font-size: 14px; }
.count { color: var(--muted); font: 400 13px/1.5 var(--font); letter-spacing: normal; white-space: nowrap; }
.summary .count { grid-column: 3; grid-row: 1; }
h2 { font-size: 23px; gap: 12px; }
h2 .icon { color: var(--accent); }
.summary:hover h2, .links a:hover { color: var(--accent); }
.links { margin: 15px 0 0 67px; }
.links a { color: var(--body); font-size: 15px; padding: 10px 0; gap: 14px; justify-content: space-between; }
.links .icon { color: var(--muted); }
.icon { transition: translate var(--slide); }
.summary:hover h2 .icon, .links a:hover .icon { color: var(--accent); translate: 4px 0; }
.chapters { padding-top: 40px; }
.chapters section { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); gap: 32px; border-top: 1px solid var(--line); padding-block: 26px; }
.chapters .links { margin: 0; }
.chapters .links a + a { border-top: 1px solid var(--line); }
.chapters .link { color: var(--accent); }
h3 { align-self: start; font-size: 19px; margin-top: 8px; gap: 14px; }
h3 span { color: var(--accent); font: 500 15px var(--font-mono); }
.catalog, .chapters { animation: lift-in var(--enter); }
@media (max-width: 950px) {
  .catalog { column-gap: 5%; }
  .links { margin-left: 0; }
  .summary { grid-template-columns: 1fr auto; }
  .symbol { display: none; }
  .summary p { grid-column: 1 / -1; }
  .summary .count { grid-column: 2; }
}
@media (max-width: 760px) {
  .directory { padding-bottom: 40px; }
  header { padding: 30px 0 12px; }
  header p { font-size: 14px; }
  nav { gap: 8px 18px; flex-wrap: wrap; padding-top: 12px; }
  nav a { font-size: 14px; padding: 6px 0 10px; }
  .catalog { display: block; }
  .module { padding: 26px 0 16px; }
  h2 { font-size: 21px; gap: 8px; }
  .chapters { padding-top: 26px; }
  .chapters section { display: block; padding: 20px 0 10px; }
  h3 { margin: 0 0 10px; font-size: 17px; }
  .section-header { flex-wrap: wrap; }
}
@media (max-width: 540px) {
  nav { display: none; }
  .picker { display: flex; align-items: center; position: relative; color: var(--accent, var(--ocean)); border-bottom: 1px solid var(--line); }
  .picker .icon { position: absolute; left: 0; pointer-events: none; }
  .picker .icon:last-child { left: auto; right: 0; }
  select { appearance: none; background: var(--page); color: inherit; font: 600 16px var(--font); width: 100%; padding: 14px 28px; border: 0; }
}
</style>
