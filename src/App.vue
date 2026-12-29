<script setup lang="ts">
import { onKeyStroke, useWindowScroll } from '@vueuse/core'
import { defineAsyncComponent, watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import AppHeader from '@/components/layout/AppHeader.vue'
import AppFooter from '@/components/layout/AppFooter.vue'
import Icon from '@/components/Icon.vue'
import { useAppStore } from '@/stores/app'
import { areas, getSection } from '@/content/docs'

const DocSearch = defineAsyncComponent(() => import('@/components/docs/DocSearch.vue'))
const { y } = useWindowScroll()
const route = useRoute()
const app = useAppStore()
const { t } = useI18n()
onKeyStroke(event => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    app.searchOpen = !app.searchOpen
  }
})
watchEffect(() => {
  const section = getSection(String(route.params.section)) ?? areas.find(area => area.id === route.name)
  const title = section?.title[app.locale] ?? (route.name === 'directory' ? t('nav.docs') : '')
  document.title = title ? title + ' · GBL' : t('meta.title')
}, { flush: 'post' })
</script>

<template>
  <AppHeader :class="{ overlay: route.name === 'home' && y < 24 }" />
  <main>
    <RouterView v-slot="{ Component, route: current }">
      <!-- Keep the document layout mounted when only the article or its hash changes. -->
      <component :is="Component" :key="current.name" />
    </RouterView>
  </main>
  <AppFooter />
  <DocSearch v-if="app.searchOpen" />
  <button v-if="y > 620" class="icon-btn back" :aria-label="t('common.backTop')" @click="y = 0">
    <Icon name="up" />
  </button>
</template>

<style scoped>
main { min-height: calc(100vh - var(--header) - 110px); }
.back { animation: lift-in var(--enter); position: fixed; z-index: 5; bottom: 22px; right: 20px; background: var(--surface); border: 1px solid var(--line); box-shadow: var(--shadow); }
</style>
