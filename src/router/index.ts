import { createRouter, createWebHistory } from 'vue-router'
import { installPageTransition } from '@/lib/navigation'
import { areas, getSection, standalone } from '@/content/docs'

const directory = () => import('@/views/DirectoryView.vue')
const article = () => import('@/views/DocsView.vue')

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'home', component: () => import('@/views/HomeView.vue') },
    { path: '/docs', name: 'directory', component: directory },
    ...areas.map(area => ({
      path: '/docs/' + area.id,
      name: area.id,
      component: directory,
      props: { area },
    })),
    ...standalone.map(page => ({ path: '/docs/' + page.slug, redirect: '/' + page.slug })),
    {
      path: '/:section(' + standalone.map(page => page.slug).join('|') + ')',
      name: 'standalone',
      component: article,
      props: true,
    },
    { path: '/docs/:section', name: 'docs', component: article, props: true },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: () => import('@/views/NotFoundView.vue'),
    },
  ],
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition
    if (!to.hash) return { top: 0 }
    // A Markdown article may still be highlighting when navigation completes.
    return new Promise(resolve => {
      const scroll = (tries: number) => {
        if (router.currentRoute.value !== to) return resolve(false)
        const el = document.getElementById(to.hash.slice(1))
        if (el) {
          const height = document.querySelector('.header')?.getBoundingClientRect().height ?? 0
          if (to.name === 'home' && from.name === 'home' && el.closest('.tabs')) {
            const bounds = el.getBoundingClientRect()
            if (bounds.top >= height && bounds.bottom <= window.innerHeight) return resolve(false)
          }
          const withinArticle = to.path === from.path && (to.name === 'docs' || to.name === 'standalone')
          const smooth = (withinArticle || (to.name === 'home' && to.hash === '#features')) && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
          const gap = to.hash === '#features' ? 0 : 16
          return resolve({ el, top: height + gap, behavior: smooth ? 'smooth' : 'instant' })
        }
        if (tries > 0) setTimeout(() => scroll(tries - 1), 50)
        else resolve({ top: 0 })
      }
      scroll(60)
    })
  },
})

router.beforeEach(to => {
  if (to.name === 'docs' && !getSection(String(to.params.section))) {
    return { name: 'not-found', params: { pathMatch: to.path.slice(1).split('/') }, replace: true }
  }
})

if (import.meta.env.PROD) {
  // An open tab can still reference route chunks removed by a newer deployment.
  const failedImports = new WeakSet<Error>()
  window.addEventListener('vite:preloadError', event => failedImports.add(event.payload))
  router.onError((error, to, from) => {
    // Only retry an in-app navigation. A failed initial load must never reload itself.
    if (from.name && failedImports.has(error) && navigator.onLine) {
      window.location.assign(window.location.origin + router.resolve(to.fullPath).href)
      return
    }
    console.error(error)
  })
}

installPageTransition(router)

export default router
