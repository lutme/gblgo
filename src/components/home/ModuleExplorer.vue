<script setup lang="ts">
import { computed, ref } from 'vue'
import { areas, getSection, type AreaId } from '@/content/docs'
import { useAppStore } from '@/stores/app'
import CodeBlock from '@/components/CodeBlock.vue'
import Icon from '@/components/Icon.vue'

const previews = {
  core: {
    doc: 'getting-started', lang: 'go', title: 'main.go',
    code: `package main

import "github.com/gblgo/gbl"

func main() { gbl.Run() }

// @Get("/ping")
func ping() string { return "pong" }`,
  },
  boot: {
    doc: 'boot-overview', lang: 'yaml', title: 'application.yaml',
    code: `gbl:
  application:
    name: shop
  server:
    port: 9821
    read-header-timeout: 5s
  shutdown:
    timeout: 10s`,
  },
  services: {
    doc: 'microservices', lang: 'go', title: 'client.go',
    code: `// @Client("user-service")
type UserClient interface {
    // @Get("/users/{id}")
    GetUser(id int64) (*User, error)
}

var users UserClient`,
  },
  plugins: {
    doc: 'redis', lang: 'yaml', title: 'application.yaml',
    code: `gbl:
  cache:
    redis:
      enabled: true
      addr: 127.0.0.1:6379
      db: 0
      pool-size: 16
      timeout: 3s`,
  },
} satisfies Record<AreaId, { doc: string; lang: string; title: string; code: string }>

const app = useAppStore()
const selected = ref(areas[0])
const preview = computed(() => previews[selected.value.id])
const guide = computed(() => getSection(preview.value.doc)!)
</script>

<template>
  <section id="features" class="container">
    <div id="docs-cta" class="section-header">
      <h2 class="section-title">{{ $t('hero.area') }}</h2>
      <RouterLink class="link" to="/docs">{{ $t('nav.all') }}<Icon name="right" :size="17" /></RouterLink>
    </div>
    <div class="explorer">
      <div class="modules">
        <button v-for="area in areas" :key="area.id" :data-area="area.id"
          :aria-pressed="selected.id === area.id" aria-controls="preview" @click="selected = area">
          <Icon :name="area.id" :size="23" />
          <span>{{ area.title[app.locale] }}<small>{{ area.description[app.locale] }}</small></span>
          <Icon name="right" :size="18" />
        </button>
      </div>
      <div id="preview" :data-area="selected.id">
        <div :key="selected.id" class="sample">
          <p>{{ selected.description[app.locale] }}</p>
          <CodeBlock :code="preview.code" :lang="preview.lang" :title="preview.title" />
          <div class="links">
            <RouterLink :to="guide.path"><Icon name="book" :size="17" />{{ guide.title[app.locale] }}</RouterLink>
            <RouterLink :to="'/docs/' + selected.id">{{ selected.title[app.locale] }}<Icon name="right" :size="17" /></RouterLink>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
#features { padding-block: clamp(44px, 6vw, 92px); }
.explorer { display: grid; grid-template-columns: 4fr 6fr; gap: 6%; align-items: center; }
.modules { display: grid; }
button { display: flex; gap: 19px; align-items: center; text-align: left; border-bottom: 1px solid var(--line); padding: 21px 0; font-size: 20px; font-weight: 600; transition: color var(--enter); }
button:first-child { border-top: 1px solid var(--line); }
small { display: block; font-weight: 400; font-size: 14px; color: var(--muted); margin-top: 3px; }
.icon { color: var(--accent); }
button .icon:last-child { margin-left: auto; opacity: 0; translate: -12px 0; transition: var(--enter); }
button:hover, button[aria-pressed=true] { color: var(--accent); }
button[aria-pressed=true] { border-bottom-color: currentColor; }
button[aria-pressed=true] .icon, button:hover .icon { opacity: 1; translate: 0 0; }
#preview { min-width: 0; background: var(--tint); padding: clamp(20px, 3vw, 48px); border-radius: 18px; transition: background-color .4s; }
.sample { animation: lift-in var(--enter); }
p { display: none; }
.code-shell { box-shadow: 0 12px 32px -12px #00152640; }
.code-shell :deep(pre) { line-height: 1.8; min-height: calc(14.4em + 36px); }
.links { display: flex; justify-content: space-between; align-items: center; gap: 14px; margin-top: 24px; font-size: 14px; font-weight: 500; }
.links a { display: flex; align-items: center; gap: 8px; }
.links a:last-child { color: var(--accent); white-space: nowrap; }
.links a:hover { text-decoration: underline; text-underline-offset: 4px; }
@media (max-width: 880px) {
  .explorer { grid-template-columns: minmax(0, 1fr); gap: 16px; }
  .modules { grid-template-columns: repeat(4, 1fr); }
  button { padding: 10px 3px; flex-direction: column; gap: 8px; font-size: 14px; text-align: center; }
  button:first-child { border-top: 0; }
  button .icon:last-child, small { display: none; }
  p { display: block; margin-bottom: 16px; font-size: 14px; }
  #preview { padding: 16px; }
  .links { font-size: 13px; margin-top: 16px; }
  .links a { gap: 4px; }
}
@media (max-width: 450px) {
  .modules:lang(en) { grid-template-columns: 1fr 1fr; }
  button:lang(en) { flex-direction: row; gap: 6px; }
  .links:lang(en) { flex-wrap: wrap; }
  .section-header { gap: 6px; }
  :lang(en) .section-title { font-size: 21px; }
}
</style>
