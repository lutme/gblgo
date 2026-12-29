<template>
  <footer id="github">
    <div class="container">
      <RouterLink to="/" class="brand"><img src="/logo.png" alt="" />GBL</RouterLink>
      <span>© {{ new Date().getFullYear() }} GBL</span>
      <RouterLink to="/docs">{{ $t('nav.docs') }}</RouterLink>
      <a href="https://github.com/gblgo/gbl/issues">{{ $t('footer.issues') }}</a>
      <a href="https://github.com/gblgo/gbl/blob/main/LICENSE">MIT {{ $t('footer.license') }}</a>
      <a href="https://github.com/gblgo/gbl">GitHub</a>
    </div>
  </footer>
</template>

<style scoped>
footer { border-top: 1px solid var(--line); color: var(--muted); font-size: 13px; }
.container { display: flex; align-items: center; gap: 20px; flex-wrap: wrap; padding: 30px 0; }
span { margin-right: auto; }
.brand { color: var(--ink); font-size: 22px; gap: 5px; }
.brand img { width: 28px; height: 28px; }
a:hover { color: var(--ocean); }
@media (max-width: 670px) {
  .container { gap: 15px; }
  span { width: calc(100% - 100px); }
}
</style>
