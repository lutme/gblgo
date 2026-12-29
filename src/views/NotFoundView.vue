<template>
  <section class="container">
    <h1>404</h1>
    <h2>{{ $t('notFound.desc') }}</h2>
    <RouterLink class="button primary" to="/">{{ $t('notFound.back') }}</RouterLink>
    <RouterLink class="button" to="/docs">{{ $t('nav.docs') }}</RouterLink>
  </section>
</template>

<style scoped>
section { text-align: center; padding-block: 12vh; }
h1 { font-size: 96px; color: var(--ocean); }
h2 { margin-bottom: 26px; }
a { margin: 5px; }
</style>
