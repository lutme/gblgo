<script setup lang="ts">
const paths = {
  search: 'M17 17l4 4 M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 1 1 15 0',
  language: 'M2 5h12M8 2v3m4 0C11 11 7 15 3 17m2-9c1 3 3 5 6 7m1 6 5-13 5 13m-8-4h6',
  moon: 'M21 13A9 9 0 0 1 11 3 9 9 0 1 0 21 13Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  menu: 'M3 5h18M3 12h18M3 19h18',
  close: 'M5 5l14 14M5 19 19 5',
  right: 'M4 12h16m-7-7 7 7-7 7',
  left: 'M20 12H4m7-7-7 7 7 7',
  up: 'M12 20V4m-7 7 7-7 7 7',
  out: 'M5 19 19 5M6 5h13v13',
  down: 'm6 9 6 6 6-6',
  chevron: 'm9 6 6 6-6 6',
  book: 'M12 6q-4-3-10-1v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  copy: 'M9 11q0-2 2-2h8q2 0 2 2v8q0 2-2 2h-8q-2 0-2-2ZM5 15q-2 0-2-2V5q0-2 2-2h8q2 0 2 2',
  check: 'm4 13 5 5L20 6',
  core: 'm12 2 10 5-10 5L2 7Zm-10 10 10 5 10-5M2 17l10 5 10-5',
  boot: 'M13.5 2 3 14h8l-1 8L21 10h-9Z',
  services: 'm12 2 4 2v5l-4 2-4-2V4Zm0 9v3m-6 2 6-2 6 2M2 16h7v6H2zm13 0h7v6h-7z',
  plugins: 'M3 5h6a3 3 0 1 1 6 0h4v5a3 3 0 1 1 0 6v5h-5a3 3 0 1 0-6 0H3v-6a3 3 0 1 0 0-6Z',
  enter: 'M20 5v10H4m5-5-5 5 5 5',
  play: 'M6 4v16l14-8Z',
  pause: 'M8 5v14M16 5v14',
  replay: 'M3 11a9 9 0 1 1 2.4 7M3 4v7h7',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  list: 'M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1',
  terminal: 'M4 6l6 6-6 6m9 0h7',
  github: 'M12 .6a11.7 11.7 0 0 0-3.7 22.8c.6.1.8-.3.8-.6v-2.2c-3.3.7-4-1.4-4-1.4-.5-1.4-1.3-1.7-1.3-1.7-1.1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1.1 1.8 2.8 1.3 3.4 1 .1-.8.4-1.3.8-1.6-2.6-.3-5.4-1.3-5.4-5.8 0-1.3.5-2.4 1.2-3.2-.1-.3-.5-1.5.1-3.1 0 0 1-.4 3.3 1.2a11.4 11.4 0 0 1 6 0c2.3-1.6 3.3-1.2 3.3-1.2.7 1.6.3 2.8.1 3.1.8.8 1.3 1.9 1.3 3.2 0 4.5-2.8 5.5-5.4 5.8.4.4.8 1.1.8 2.2v3.2c0 .3.2.7.8.6A11.7 11.7 0 0 0 12 .6Z',
}
withDefaults(defineProps<{ name: keyof typeof paths; size?: number }>(), { size: 20 })
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 24 24" aria-hidden="true" class="icon">
    <path :d="paths[name]" :fill="name === 'github' ? 'currentColor' : 'none'"
      :stroke="name === 'github' ? 'none' : 'currentColor'" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
</template>
