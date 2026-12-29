<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { useDocumentVisibility, useElementVisibility, usePreferredReducedMotion } from '@vueuse/core'

const canvas = ref<HTMLCanvasElement>()
const inView = useElementVisibility(canvas)
const visibility = useDocumentVisibility()
const motion = usePreferredReducedMotion()

watchEffect(onCleanup => {
  const surface = canvas.value
  if (!surface || !inView.value || visibility.value !== 'visible' || motion.value === 'reduce') return
  const context = surface.getContext('2d')
  const hero = surface.closest('section')
  if (!context || !hero) return

  let width = 0
  let height = 0
  let frame = 0
  let time = 0
  let previous = 0
  let deflection = 0
  let desired = 0
  const ripples: { x: number; y: number; start: number }[] = []
  const resize = new ResizeObserver(() => {
    width = surface.clientWidth
    height = surface.clientHeight
    const ratio = Math.min(devicePixelRatio, 1.5)
    surface.width = width * ratio
    surface.height = height * ratio
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
  })
  resize.observe(surface)

  function reset() { desired = 0 }
  const point = (event: PointerEvent) => {
    const bounds = surface.getBoundingClientRect()
    const x = event.clientX - bounds.left
    const y = event.clientY - bounds.top
    desired = (x / bounds.width - .5) * .17
    if (event.type !== 'pointerdown' || y > height || y < 0) return
    if (event.target instanceof Element && event.target.closest('a,button')) return
    ripples.push({ x, y, start: time })
  }
  hero.addEventListener('pointermove', point)
  hero.addEventListener('pointerdown', point)
  hero.addEventListener('pointerleave', reset)
  hero.addEventListener('pointercancel', reset)

  // Reuse the soft profile of one shaft of light. The surface texture itself stays still.
  const ray = context.createRadialGradient(0, 0, 0, 0, 0, 1)
  ray.addColorStop(0, 'rgba(166,249,255,.21)')
  ray.addColorStop(.35, 'rgba(89,232,255,.11)')
  ray.addColorStop(1, 'rgba(58,196,255,0)')
  const draw = (now: number) => {
    frame = requestAnimationFrame(draw)
    if (now - previous < 32 || !width || !height) return
    const dt = Math.min((now - previous) / 1000, .05)
    previous = now
    time += dt
    deflection += (desired - deflection) * dt * 3
    context.clearRect(0, 0, width, height)
    context.globalCompositeOperation = 'lighter'
    const source = width * (width <= 800 ? .52 : .76)
    for (let i = 0; i < 11; i++) {
      const phase = time * .63 + i * 1.93
      const tilt = (6 - i) * .15 + Math.sin(phase) * .10 + deflection
      context.save()
      context.translate(source + width * .009 * (i - 6), height * .115)
      context.rotate(tilt)
      context.scale(height * (.074 + .036 * Math.sin(phase * .73)), height * 1.08)
      context.globalAlpha = .7 + .27 * Math.sin(phase * 1.4)
      context.fillStyle = ray
      context.fillRect(-1, -.12, 2, 1.12)
      context.restore()
    }

    while (ripples.length && time - ripples[0].start > 1.15) ripples.shift()
    for (const ripple of ripples) {
      const progress = (time - ripple.start) / 1.15
      context.globalAlpha = .55 * (1 - progress) ** 2
      context.strokeStyle = '#c3fbff'
      context.lineWidth = 1.4
      for (const scale of [.78, 1]) {
        context.beginPath()
        context.arc(ripple.x, ripple.y, Math.sqrt(progress) * 152 * scale, 0, Math.PI * 2)
        context.stroke()
      }
    }
    context.globalAlpha = 1
  }

  frame = requestAnimationFrame(draw)
  onCleanup(() => {
    cancelAnimationFrame(frame)
    resize.disconnect()
    hero.removeEventListener('pointermove', point)
    hero.removeEventListener('pointerdown', point)
    hero.removeEventListener('pointerleave', reset)
    hero.removeEventListener('pointercancel', reset)
    context.clearRect(0, 0, width, height)
  })
})
</script>

<template><canvas ref="canvas" aria-hidden="true"></canvas></template>

<style scoped>
canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  mask-image: linear-gradient(transparent 8%, black 23%);
}
</style>
