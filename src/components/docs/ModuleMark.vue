<script setup lang="ts">
import { useId } from 'vue'
import type { AreaId } from '@/content/docs'

defineProps<{ area: AreaId }>()
const id = useId()
const fill = 'url(#' + id + ')'
</script>

<template>
  <svg aria-hidden="true" viewBox="0 0 64 64" class="mark" :class="area">
    <defs>
      <linearGradient :id="id" x1="0" x2=".65" y1=".05" y2=".97">
        <stop stop-color="var(--bright)"/><stop offset="1" stop-color="var(--deep)"/>
      </linearGradient>
    </defs>
    <g v-if="area === 'core'" :fill="fill" stroke-linejoin="round" stroke-width="3">
      <path v-for="n in [2, 1, 0]" :key="n" d="M5 18 32 4 59 18 32 32Z" :transform="'translate(0 ' + n*13 + ')'" :stroke="n === 0 ? fill : 'var(--surface)'"/>
      <path d="M5 18 32 32 59 18 32 25Z" fill="white" opacity=".25"/>
    </g>
    <g v-if="area === 'boot'" stroke-linejoin="round" stroke-width="3">
      <path d="M32 5 9 36h18L22 59 55 24H35L43 5Z" :fill="fill" :stroke="fill"/>
      <path d="M32 5 9 36 34 24 43 5Z" fill="white" opacity=".34"/>
    </g>
    <g v-if="area === 'services'">
      <path d="M32 19v13l-17 9m17-9 17 9" stroke="var(--deep)" stroke-width="3" fill="none"/>
      <g v-for="offset in ['32 15','15 45','49 45']" :key="offset" :transform="'translate('+offset+')'">
        <path d="M-13-6 0-13 13-6V8L0 15-13 8Z" :fill="fill"/>
        <path d="M-13-6 0 1 13-6 0-13Z" fill="#fff" opacity=".32"/>
        <path d="M0 1 13-6V8L0 15Z" fill="var(--deep)" opacity=".48"/>
      </g>
    </g>
    <g v-if="area === 'plugins'">
      <path d="M10 17q0-3 3-3h11a8 8 0 1 1 15 0h9q3 0 3 3v11a8 8 0 1 1 0 15v10q0 3-3 3H38a8 8 0 1 0-15 0H13q-3 0-3-3V42a8 8 0 1 0 0-15Z" :fill="fill"/>
      <path d="M10 17q0-3 3-3h11a8 8 0 1 1 15 0h9q3 0 3 3L20 36q1-10-10-9Z" fill="white" opacity=".21"/>
    </g>
  </svg>
</template>

<style scoped>
.mark { width: 52px; filter: drop-shadow(0 5px 6px color-mix(in srgb, var(--deep) 18%, transparent)); }
.core { --bright: #64ecff; --deep: #005ee5; }
.boot { --bright: #ffcd79; --deep: #ff6844; }
.services { --bright: #59e0ed; --deep: #007eb9; }
.plugins { --bright: #62e7ce; --deep: #00a47b; }
</style>
