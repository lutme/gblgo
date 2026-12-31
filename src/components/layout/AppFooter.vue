<template>
  <footer id="github">
    <div class="container">
      <RouterLink to="/" class="brand"><img src="/logo.png" alt="" />gbl</RouterLink>
      <span>© {{ new Date().getFullYear() }} gbl</span>
      <RouterLink to="/docs">{{ $t('nav.docs') }}</RouterLink>
      <a href="https://github.com/gblgo/gbl/issues">{{ $t('footer.issues') }}</a>
      <a href="https://github.com/gblgo/gbl/blob/main/LICENSE">MIT {{ $t('footer.license') }}</a>
      <a href="https://github.com/gblgo/gbl">GitHub</a>
    </div>
  </footer>
</template>

<style scoped>
footer { background: #051b29; color: #acc6cf; font-size: 13px; }
.container { display: flex; align-items: center; gap: 20px; flex-wrap: wrap; padding: 40px 0; }
span { margin-right: auto; }
.brand { color: #fff; font-size: 27px; gap: 5px; }
.brand img { width: 28px; height: 28px; }
a:hover { color: var(--sky); }
@media (max-width: 670px) {
  .container { gap: 15px; }
  span { width: calc(100% - 100px); }
}
</style>
