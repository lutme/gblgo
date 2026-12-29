import { onMounted, onUpdated, type Ref } from 'vue'
import { useEventListener, useResizeObserver } from '@vueuse/core'

// Measure the selected link in the menu's own scroll space, including wrapped labels.
export function useNavMarker(container: Ref<HTMLElement | undefined>, selector: string) {
  function measure() {
    const nav = container.value
    if (!nav) return
    const link = nav.querySelector<HTMLElement>(selector)
    if (!link?.offsetWidth) {
      nav.removeAttribute('data-marked')
      return
    }
    const box = nav.getBoundingClientRect()
    const item = link.getBoundingClientRect()
    nav.style.setProperty('--marker-x', (item.left - box.left + nav.scrollLeft) + 'px')
    nav.style.setProperty('--marker-y', (item.top - box.top + nav.scrollTop) + 'px')
    nav.style.setProperty('--marker-width', item.width + 'px')
    nav.style.setProperty('--marker-height', item.height + 'px')
    nav.setAttribute('data-marked', '')
  }

  onMounted(measure)
  onUpdated(measure)
  useResizeObserver(container, measure)
  useEventListener(document.fonts, 'loadingdone', measure)
}
