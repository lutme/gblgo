import type { Router } from 'vue-router'

export function installPageTransition(router: Router) {
  if (!document.startViewTransition) return

  const root = document.documentElement
  root.classList.add('page-transitions')
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  let active: ViewTransition | undefined

  const removeGuard = router.beforeResolve((to, from) => {
    active?.skipTransition()
    if (!from.name || to.path === from.path || reduced.matches || document.hidden) return

    root.classList.toggle('keep-sidebar', from.name === 'docs' && to.name === 'docs')
    // The snapshots straddle one navigation. The old page is never mounted twice.
    return new Promise<void>(proceed => {
      let settle!: () => void
      const painted = new Promise<void>(resolve => { settle = resolve })
      // Never hold the renderer if another navigation interrupts this one.
      const deadline = window.setTimeout(settle, 450)
      const stop = router.afterEach((destination, _, failure) => {
        if (destination !== to) return
        // Let Vue, the Markdown renderer and scroll restoration finish their microtasks.
        if (failure) return settle()
        window.setTimeout(() => {
          const image = document.querySelector<HTMLImageElement>('.sea img')
          if (image && !image.complete) image.decode().then(settle, settle)
          else settle()
        }, 0)
      })
      const handle = document.startViewTransition(() => {
        proceed()
        return painted
      })
      active = handle
      const release = () => {
        window.clearTimeout(deadline)
        stop()
        if (active === handle) {
          root.classList.remove('keep-sidebar')
          active = undefined
        }
      }
      handle.finished.then(release, release)
      handle.ready.catch(() => { /* A following click can cancel the previous snapshot. */ })
    })
  })

  if (import.meta.hot) import.meta.hot.dispose(() => {
    active?.skipTransition()
    root.classList.remove('page-transitions', 'keep-sidebar')
    removeGuard()
  })
}
