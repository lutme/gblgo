<script setup lang="ts">
import { areas, sectionsIn, type DocArea } from '@/content/docs'
import { useAppStore } from '@/stores/app'
import AreaCards from '@/components/docs/AreaCards.vue'
import ModuleMark from '@/components/docs/ModuleMark.vue'
import Icon from '@/components/Icon.vue'

defineProps<{ area?: DocArea }>()
const app = useAppStore()
</script>

<template>
  <section v-if="!area" class="directory">
    <div class="container">
      <header>
        <h1>{{ $t('nav.docs') }}</h1>
        <p>{{ $t('directory.intro') }}</p>
        <button class="search" @click="app.searchOpen = true">
          <Icon name="search" />{{ $t('directory.hint') }}<kbd>{{ app.shortcut }}</kbd>
        </button>
      </header>
      <AreaCards show-count />
      <h2>{{ $t('directory.featured') }}</h2>
      <div class="popular">
        <RouterLink v-for="item in areas" :key="item.id" :data-area="item.id" :to="'/docs/' + sectionsIn(item)[0].slug">
          <Icon :name="item.id" />{{ sectionsIn(item)[0].title[app.locale] }}<Icon name="right" :size="16"/>
        </RouterLink>
      </div>
    </div>
  </section>
  <section v-else class="directory" :data-area="area.id">
    <div class="container">
      <RouterLink class="link back" to="/docs"><Icon name="left" :size="16" />{{ $t('nav.docs') }}</RouterLink>
      <div class="intro">
        <ModuleMark :area="area.id" />
        <div>
          <h1>{{ area.title[app.locale] }}</h1>
          <p>{{ area.description[app.locale] }}</p>
        </div>
        <RouterLink class="button primary" :to="'/docs/' + sectionsIn(area)[0].slug">
          {{ $t('directory.open') }}<Icon name="right" :size="18" />
        </RouterLink>
      </div>
      <div class="section-header">
        <h2>{{ $t('directory.contents') }}</h2>
        <span>{{ $t('directory.count', { n: sectionsIn(area).length }) }}</span>
      </div>
      <div class="chapters">
        <section v-for="(group, index) in area.groups" :key="group.title['en-US']">
          <h3><b>0{{ index + 1 }}</b>{{ group.title[app.locale] }}</h3>
          <RouterLink v-for="page in group.sections" :key="page.slug" :to="'/docs/' + page.slug">
            {{ page.title[app.locale] }}<Icon name="chevron" :size="16" />
          </RouterLink>
        </section>
      </div>
    </div>
  </section>
</template>

<style scoped>
.directory header, .intro, .section-header { animation: lift-in var(--enter); }
.chapters section, .directory :deep(.areas > a) { animation: lift-in var(--enter) backwards; }
.chapters section:nth-child(2), .directory :deep(.areas > a:nth-child(2)) { animation-delay: 35ms; }
.chapters section:nth-child(3), .directory :deep(.areas > a:nth-child(3)) { animation-delay: 70ms; }
.chapters section:nth-child(4), .directory :deep(.areas > a:nth-child(4)) { animation-delay: 105ms; }
.chapters a { transition: color 160ms; }
.chapters a .icon { transition: translate var(--slide); }
.chapters a:hover .icon { translate: 3px 0; }
.directory { padding: 44px 0 80px; background: radial-gradient(ellipse 74% 380px at 50% -100px, var(--tint, var(--wash)), transparent); }
header { text-align: center; margin: 28px auto 54px; }
h1 { font-size: clamp(36px, 4vw, 54px); }
p { color: var(--body); margin-top: 10px; }
.search { display: flex; gap: 12px; align-items: center; width: min(490px, 100%); margin: 28px auto 0; box-shadow: var(--shadow); padding: 16px 20px; background: var(--surface); border: 1px solid var(--line); border-radius: 14px; color: var(--muted); font-size: 15px; }
.search:hover { border-color: var(--ocean); }
kbd { margin-left: auto; }
header + div + h2 { margin: 52px 0 20px; }
.popular, .chapters { display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px 24px; }
.popular a, .chapters section, .intro { border: 1px solid var(--line); background: var(--surface); border-radius: 16px; padding: 22px 26px; }
.popular a, .chapters a, .intro, h3 { display: flex; align-items: center; gap: 12px; }
.popular .icon, b, .popular a:hover, .chapters a:hover { color: var(--accent); }
.icon:last-child { margin-left: auto; }
.back { margin-bottom: 16px; }
.intro { margin: 0 0 44px; padding: 36px; gap: 28px; background: linear-gradient(115deg, var(--tint), var(--surface)); }
.mark { width: 88px; }
.intro .button { margin-left: auto; }
.section-header span { color: var(--muted); font-size: 14px; }
.chapters { align-items: start; }
.chapters a { padding-block: 12px; color: var(--body); border-bottom: 1px solid var(--line); font-size: 15px; }
.chapters a:last-child { border: 0; padding-bottom: 2px; }
h3 { font-size: 21px; margin-bottom: 10px; }
b { font: 700 13px var(--font-mono); background: var(--tint); padding: 6px 8px; border-radius: 8px; }
@media (max-width: 820px) {
  .directory { padding: 23px 0 48px; }
  .popular, .chapters { grid-template-columns: 1fr; }
  .intro { padding: 24px; gap: 15px; flex-direction: column; align-items: start; margin: 0 0 32px; }
  .intro .button { margin: 0; }
  .mark { width: 50px; }
  header { margin-bottom: 30px; }
  kbd { display: none; }
}
</style>
