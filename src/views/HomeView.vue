<script setup lang="ts">
import HeroSection from '@/components/home/HeroSection.vue'
import AreaCards from '@/components/docs/AreaCards.vue'
import Icon from '@/components/Icon.vue'
import ShowcaseSection from '@/components/home/ShowcaseSection.vue'
</script>

<template>
  <div class="home">
    <HeroSection />
    <section id="features" class="container">
      <div id="docs-cta" class="section-header">
        <h2 class="section-title">{{ $t('hero.area') }}</h2>
        <RouterLink class="link" to="/docs">{{ $t('nav.all') }}<Icon name="right" :size="17" /></RouterLink>
      </div>
      <AreaCards />
    </section>
    <ShowcaseSection />
  </div>
</template>

<style scoped>
.home { margin-top: calc(-1 * var(--header)); overflow: clip; }
#features { padding-block: clamp(28px, 3vw, 46px) clamp(56px, 6.5vw, 95px); }
</style>
