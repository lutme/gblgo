<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { onClickOutside, onKeyStroke, useMediaQuery } from '@vueuse/core'
import { useRoute } from 'vue-router'
import { useAppStore } from '@/stores/app'
import { areas, getSection, standalone } from '@/content/docs'
import DocsSidebar from '@/components/docs/DocsSidebar.vue'
import { useNavMarker } from '@/lib/useNavMarker'
import Icon from '@/components/Icon.vue'

const app = useAppStore()
const route = useRoute()
const header = ref<HTMLElement>()
const compact = useMediaQuery('(max-width: 820px)')
type Panel = 'docs' | 'site' | 'chapters'
const panel = ref<Panel>()
const article = computed(() => getSection(String(route.params.section)))
const section = computed(() => article.value?.area?.id ?? route.name)
const docLinks = ref<HTMLElement>()
const navigation = ref<HTMLElement>()
useNavMarker(navigation, 'a.active')

// A page transition can fire pointerenter under a stationary cursor after a click.
function hoverDocs(event: PointerEvent) {
  if (!compact.value && event.pointerType === 'mouse') panel.value = 'docs'
}

function leaveDocs() {
  if (panel.value === 'docs') close()
}

async function focusDocs() {
  panel.value = 'docs'
  await nextTick()
  docLinks.value?.querySelector('a')?.focus()
}

function toggle(name: Panel) {
  panel.value = panel.value === name ? undefined : name
}

function onFocusOut(event: FocusEvent) {
  const next = event.relatedTarget
  if (!(next instanceof Node)) return
  if (!header.value?.contains(next)) close()
  else if (!header.value.querySelector('.documents')?.contains(next)) leaveDocs()
}

function close() {
  panel.value = undefined
}

onClickOutside(header, close)
onKeyStroke('Escape', () => {
  if (!panel.value) return
  header.value?.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus()
  close()
})
watch([() => route.fullPath, () => app.searchOpen, compact], close)
</script>

<template>
  <header ref="header" class="header" @focusout="onFocusOut">
    <div class="container bar">
      <RouterLink to="/" class="brand" :aria-label="'GBL · ' + $t('nav.home')" @click="close">
        <img src="/logo.png" alt="" />gbl
      </RouterLink>
      <div class="tools">
        <button class="search icon-btn" :aria-label="$t('nav.search')" @click="app.searchOpen = true">
          <Icon name="search" :size="18" /><span>{{ $t('nav.search') }}</span><kbd>{{ app.shortcut }}</kbd>
        </button>
        <template v-if="compact">
          <button v-if="article?.area" class="chapters" aria-controls="chapters" :aria-expanded="panel === 'chapters'" @click="toggle('chapters')">
            <Icon name="list" :size="17" />{{ $t('directory.chapter') }}
          </button>
          <button class="icon-btn" aria-controls="site-menu" :aria-label="$t('nav.menu')"
            :aria-expanded="panel === 'site'" @click="toggle('site')">
            <Icon :name="panel === 'site' ? 'close' : 'menu'" />
          </button>
        </template>
      </div>
      <div v-show="!compact || panel === 'site'" id="site-menu" class="site">
        <nav ref="navigation" :aria-label="$t('nav.menu')">
          <RouterLink to="/" exact-active-class="active" @click="close">{{ $t('nav.home') }}</RouterLink>
          <div class="documents" @pointermove="hoverDocs" @pointerleave="leaveDocs">
            <RouterLink v-if="!compact" to="/docs" class="trigger" :class="{ active: route.path.startsWith('/docs') }"
              aria-controls="doc-links" :aria-expanded="panel === 'docs'" @click="close" @keydown.down.prevent="focusDocs">
              {{ $t('nav.docs') }}<Icon name="down" :size="14" />
            </RouterLink>
            <Transition name="flyout">
              <div v-show="compact || panel === 'docs'" id="doc-links" ref="docLinks" class="dropdown">
                <RouterLink v-if="compact" class="overview" to="/docs" @click="close">
                  {{ $t('nav.docs') }}<Icon name="right" :size="16" />
                </RouterLink>
                <RouterLink v-for="area in areas" :key="area.id" :to="'/docs/' + area.id" :data-area="area.id"
                  :class="{ current: area.id === section }" @click="close">
                  <Icon :name="area.id" :size="19" />
                  <span>{{ area.title[app.locale] }}<small>{{ area.description[app.locale] }}</small></span>
                  <Icon name="chevron" :size="15" />
                </RouterLink>
              </div>
            </Transition>
          </div>
          <RouterLink v-for="link in standalone" :key="link.slug" :to="'/' + link.slug"
            exact-active-class="active" @click="close">{{ link.title[app.locale] }}</RouterLink>
        </nav>
        <div class="preferences">
          <button class="icon-btn" :title="app.locale === 'zh-CN' ? 'English' : '简体中文'"
            @click="app.locale = app.locale === 'zh-CN' ? 'en-US' : 'zh-CN'">
            <Icon name="language" :size="19" />
            <span v-if="compact">{{ app.locale === 'zh-CN' ? 'English' : '简体中文' }}</span>
          </button>
          <button class="icon-btn" :title="$t('nav.theme')" :aria-pressed="app.dark" @click="app.dark = !app.dark">
            <Icon :name="app.dark ? 'sun' : 'moon'" :size="19" />
          </button>
          <a class="icon-btn" href="https://github.com/gblgo/gbl" target="_blank" rel="noopener noreferrer" aria-label="GitHub">
            <Icon name="github" :size="21" />
          </a>
        </div>
      </div>
      <div v-if="article?.area && panel === 'chapters'" id="chapters" :data-area="article.area.id">
        <RouterLink class="overview" :to="'/docs/' + article.area.id" @click="close">
          {{ article.area.title[app.locale] }}<Icon name="right" :size="16" />
        </RouterLink>
        <DocsSidebar :area="article.area" :active="article.slug" @navigate="close" />
      </div>
    </div>
  </header>
</template>

<style scoped>
.header {
  position: sticky;
  top: 0;
  z-index: 12;
  border-bottom: 1px solid var(--line);
  background: color-mix(in srgb, var(--page) 92%, transparent);
  backdrop-filter: blur(20px);
  transition: background-color .2s, border-color .2s;
}
.header.overlay { background: transparent; border-color: transparent; backdrop-filter: none; }
.overlay .brand, .overlay .tools .icon-btn { color: #f2fbff; }
.overlay .tools .icon-btn:hover { background: #ffffff24; }
.bar, nav, .tools, .preferences, .trigger, .dropdown a, .overview, .chapters { display: flex; align-items: center; }
.bar { height: calc(var(--header) - 1px); width: min(1456px, 100% - 9vw); }
.dropdown small { display: block; white-space: normal; color: var(--muted); font-weight: 400; font-size: 12px; margin-top: 2px; line-height: 1.6; }
.dropdown a > :last-child { margin-left: auto; }
.overlay .bar { box-shadow: 0 1px #d6faff26; }
.brand { padding-bottom: 4px; }
.brand img { margin-top: 5px; }
.site { display: contents; }
nav { order: 1; gap: clamp(24px, 2.5vw, 38px); margin-left: clamp(38px, 5.5vw, 90px); color: var(--body); font-size: 15px; font-weight: 500; }
.documents { position: relative; }
@media (min-width: 821px) {
  .overlay nav, .overlay .preferences .icon-btn { color: #f2fbff; }
  .overlay nav > a:is(.active, :hover), .overlay .trigger:is(.active, :hover, [aria-expanded=true]) { color: var(--sky); }
  .overlay nav[data-marked]::before { background: var(--sky); }
  .overlay .dropdown { color: var(--body); }
  .overlay .preferences .icon-btn:hover { background: #ffffff24; }
  .overlay .search, .overlay kbd { background: #03193240; border-color: #e1f8ff47; color: #f2fbff; }
  nav { position: relative; height: 100%; white-space: nowrap; }
  nav > a, .documents, .trigger { display: flex; align-items: center; height: 100%; }
  nav > a, .trigger { position: relative; }
  nav[data-marked]::before {
    content: '';
    position: absolute;
    inset: auto auto -1px 0;
    width: var(--marker-width);
    height: 2px;
    border-radius: 2px;
    background: var(--ocean);
    transform: translateX(var(--marker-x));
    transition: transform var(--slide), width var(--slide);
    pointer-events: none;
  }
  .flyout-enter-active { transition: opacity 150ms ease-out, transform 190ms var(--ease-out); }
  .flyout-leave-active { transition: opacity 110ms ease-in, transform 110ms ease-in; pointer-events: none; }
  .flyout-enter-from, .flyout-leave-to { opacity: 0; transform: translateY(-6px) scale(.985); }
}
.trigger { gap: 5px; padding: 10px 0; }
.trigger svg { transition: transform 190ms var(--ease-out); }
.brand, nav a, .icon-btn { transition: color 150ms, background-color 150ms; }
.trigger[aria-expanded=true] svg { transform: rotate(180deg); }
nav .active, nav a:hover, .trigger:hover, .trigger[aria-expanded=true], .overview:hover { color: var(--ocean); }
.dropdown {
  transform-origin: top center;
  position: absolute;
  top: calc(100% - 6px);
  max-height: calc(100dvh - var(--header));
  overflow-y: auto;
  left: -18px;
  width: 380px;
  padding: 8px;
  background: var(--surface);
  box-shadow: var(--shadow);
  border: 1px solid var(--line);
  border-radius: 14px;
}
.dropdown a, .overview { gap: 15px; padding: 12px 14px; border-radius: 8px; font-size: 14px; }
.overview { justify-content: space-between; color: var(--ink); font-weight: 600; }
.dropdown .icon { color: var(--accent, var(--muted)); }
.dropdown a:hover, .dropdown .current { background: var(--tint, var(--soft)); color: var(--accent, var(--ocean)); }
.tools { order: 2; margin-left: auto; gap: 5px; }
.preferences { order: 3; gap: 4px; margin-left: 16px; }
.search { display: flex; align-items: center; width: 206px; gap: 8px; padding: 0 11px 0 15px; height: 38px; border-radius: 24px; background: var(--soft); border: 1px solid var(--line); font-size: 13px; color: var(--muted); }
.search kbd { margin-left: auto; }
@media (min-width: 821px) and (max-width: 1130px) {
  nav { gap: 2.2vw; margin-left: 3.2vw; }
  .search { width: 36px; padding: 0; justify-content: center; border: 0; background: none; }
  kbd, .search span { display: none; }
  .preferences { gap: 2px; margin-left: 3px; }
}
@media (max-width: 820px) {
  .dropdown small, .dropdown a[data-area] > :last-child { display: none; }
  .brand { gap: 5px; font-size: 25px; }
  .brand img { width: 32px; height: 32px; }
  .search { padding: 0; width: 36px; justify-content: center; background: none; border: 0; color: var(--body); }
  .search span, kbd { display: none; }
  .chapters { gap: 6px; font-weight: 500; padding: 7px 8px; font-size: 14px; color: var(--body); }
  [aria-expanded=true] { color: var(--ocean); }
  .site, #chapters {
    animation: panel-in 190ms var(--ease-out);
    transform-origin: top center;
    position: absolute;
    inset: 100% 0 auto;
    display: flex;
    flex-direction: column;
    padding: 10px var(--gutter) 16px;
    max-height: calc(100dvh - var(--header));
    overflow: auto;
    overscroll-behavior: contain;
    background: var(--page);
    border-block: 1px solid var(--line);
    box-shadow: var(--shadow);
  }
  nav { display: grid; margin: 0; gap: 0; }
  nav > a { padding: 10px 12px; }
  .dropdown { position: static; max-height: none; background: transparent; width: 100%; padding: 0; box-shadow: none; border: none; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .overview { grid-column: 1 / -1; font-size: 15px; }
  .dropdown a { font-size: 13px; gap: 7px; padding-inline: 10px; }
  .dropdown .overview { font-size: 15px; }
  .preferences { gap: 10px; border-top: 1px solid var(--line); margin: 10px 0 0; padding: 12px 4px 0; }
  .preferences button:first-child { width: auto; margin-right: auto; display: flex; gap: 8px; padding-inline: 8px; font-size: 14px; }
  #chapters { overflow: hidden; }
  #chapters .overview { margin-bottom: 10px; color: var(--accent); border-bottom: 1px solid var(--line); border-radius: 0; }
  #chapters nav { display: block; position: relative; padding: 0 0 10px; overscroll-behavior: contain; }
}
</style>
