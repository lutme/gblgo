<script setup lang="ts">
import HeroSection from '@/components/home/HeroSection.vue'
import ModuleExplorer from '@/components/home/ModuleExplorer.vue'
import ShowcaseSection from '@/components/home/ShowcaseSection.vue'
</script>

<template>
  <div class="home">
    <HeroSection />
    <ModuleExplorer />
    <ShowcaseSection />
  </div>
</template>

<style scoped>
.home { margin-top: calc(-1 * var(--header)); overflow: clip; }
</style>
