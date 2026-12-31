<script setup lang="ts">
import { useClipboard } from '@vueuse/core'
import Icon from '@/components/Icon.vue'

const command = 'go get github.com/gblgo/gbl'
const { copy, copied } = useClipboard({ source: command, legacy: true })
</script>

<template>
  <section class="hero">
    <img class="backdrop" src="/sunlight.webp" alt="" fetchpriority="high" />
    <div class="container stage">
      <div class="copy">
        <div class="eyebrow">HTTP FRAMEWORK FOR GO</div>
        <h1>{{ $t('hero.first') }}<br /><strong>{{ $t('hero.second') }}</strong></h1>
        <p>{{ $t('hero.description') }}</p>
        <div class="buttons">
          <RouterLink to="/docs/getting-started" class="button primary">
            {{ $t('hero.start') }}<Icon name="right" :size="20" />
          </RouterLink>
          <RouterLink to="/docs" class="button">
            <Icon name="book" :size="18" />{{ $t('hero.browse') }}
          </RouterLink>
        </div>
        <button class="command" :title="copied ? $t('common.copied') : $t('common.copy')" @click="copy()">
          <span>$</span>{{ command }}<Icon :name="copied ? 'check' : 'copy'" :size="16" />
          <small role="status">{{ copied ? $t('common.copied') : '' }}</small>
        </button>
      </div>
      <RouterLink to="/#features" class="scroll"><Icon name="up" :size="17" />{{ $t('hero.scroll') }}</RouterLink>
    </div>
  </section>
</template>

<style scoped>
/* Only the eight Chinese headline characters use the local serif subset. */
@font-face {
  font-family: 'Noto Serif SC';
  font-style: normal;
  font-weight: 600;
  font-display: swap;
  src: url('/fonts/noto-serif-sc-hero-600.woff2') format('woff2');
  unicode-range: U+51FD, U+52A8, U+5411, U+5BFC, U+6570, U+6CE8, U+89E3, U+9A71;
}
.hero { position: relative; isolation: isolate; color: white; background: #031731; overflow: hidden; }
.backdrop {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 76% top;
  z-index: -2;
  pointer-events: none;
}
.hero::before {
  content: '';
  position: absolute;
  z-index: -1;
  inset: 0;
  background:
    linear-gradient(#001127c9, #00112763 var(--header), transparent calc(var(--header) + 54px)),
    linear-gradient(100deg, #01173557 30%, transparent 61%);
  pointer-events: none;
}
.stage {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  min-height: 100vh;
  min-height: 100dvh;
  padding: calc(var(--header) + 38px) 0 98px;
}
.copy { width: 53%; padding-left: 1.3%; container-type: inline-size; }
.eyebrow {
  display: flex;
  align-items: center;
  gap: 14px;
  color: #c2e3ff;
  font: 600 13px/1.5 var(--font);
  letter-spacing: .16em;
}
.eyebrow::before { content: ''; width: 32px; height: 2px; background: var(--sky); }
h1 {
  margin: 22px 0 24px -.035em;
  color: #f8fbff;
  font: 600 clamp(62px, 6.25vw, 99px)/1.23 'Noto Serif SC', 'Songti SC', 'Noto Serif CJK SC', var(--font);
  letter-spacing: .045em;
}
h1:lang(en) {
  font-family: var(--font);
  font-size: min(11.6cqi, 76px);
  line-height: 1.12;
  letter-spacing: -.048em;
}
strong { font-weight: inherit; color: var(--sky); }
@supports (background-clip: text) {
  @media (forced-colors: none) {
    strong {
      background: linear-gradient(105deg, #d5f1ff, #97d7ff 48%, #6bb6ff);
      background-clip: text;
      color: transparent;
    }
    strong::selection { color: white; }
  }
}
p {
  color: #dfebfb;
  max-width: 26em;
  font-size: clamp(16px, 1.25vw, 19px);
  line-height: 1.85;
  text-shadow: 0 1px 5px #011931;
  text-wrap: balance;
}
p:lang(zh) { letter-spacing: .025em; }
@container (min-width: 28em) {
  p:lang(zh) { white-space: pre-line; max-width: 28em; }
}
.buttons, .command, .scroll { display: flex; align-items: center; }
.buttons { gap: 16px; margin: 32px 0 17px; }
.button { color: #fff; background: #0c2946; border-color: #668098; min-height: 52px; padding: 0 26px; border-radius: 10px; }
.button.primary { background: #1169ce; color: white; border-color: #659fe9; }
.button:hover { color: white; border-color: #fff; background: #214862; }
.button.primary:hover { background: #0957b5; border-color: var(--sky); box-shadow: 0 8px 24px #2989ff40; }
.button .icon { transition: translate var(--slide); }
.primary:hover .icon { translate: 3px 0; }
.command { position: relative; gap: 10px; color: #d5e7f4; font: 400 14px/1.5 var(--font-mono); padding: 8px 2px; }
.command span, .command:hover { color: var(--sky); }
.command .icon { margin-left: 5px; }
.command small { position: absolute; left: 100%; white-space: nowrap; padding-left: 6px; color: var(--sky); }
.scroll { position: absolute; left: 1.3%; bottom: clamp(22px, 4vh, 45px); gap: 10px; letter-spacing: .12em; font-size: 13px; color: #d1e4ef; }
.scroll .icon { transform: rotate(180deg); }
.scroll::after { content: ''; width: 52px; height: 1px; background: #d1e4ef88; transition: width var(--slide); }
.scroll:hover::after { width: 76px; }
.scroll:hover { color: var(--sky); }
@media (max-width: 980px) {
  .copy { width: 60%; padding: 0; }
  .scroll { left: 0; }
}
@media (min-width: 741px) and (max-height: 735px) {
  .stage { padding-block: calc(var(--header) + 22px) 82px; }
  h1 { font-size: clamp(45px, min(6vw, 10.3vh), 74px); margin-block: 14px 18px; }
  h1:lang(en) { font-size: min(11.6cqi, 10.3vh); }
  p { font-size: 16px; line-height: 1.7; }
  .buttons { margin-block: 22px 10px; }
  .scroll { bottom: 18px; }
}
@media (max-width: 740px), (max-aspect-ratio: 4/5) {
  .backdrop { object-position: 79% top; }
  .hero::before {
    background: linear-gradient(#01152bd9, #01152b70 var(--header), transparent 18%, #0217369c 37%, #021736ad 64%, transparent 98%);
  }
  .stage { align-items: center; padding: calc(var(--header) + 14svh) 0 100px; }
  .copy { width: 100%; text-align: center; padding: 0; }
  .eyebrow { font-size: 11px; justify-content: center; }
  .eyebrow::before { display: none; }
  h1 { font-size: clamp(45px, min(13vw, 7vh), 77px); margin: 16px auto 17px; }
  h1:lang(en) { font-size: min(11.6cqi, 6.8vh, 70px); }
  p { font-size: clamp(14px, 3.65vw, 17px); margin-inline: auto; line-height: 1.75; max-width: 25em; }
  .buttons { justify-content: center; margin: 22px 0 9px; gap: 12px; }
  .button { min-height: 46px; padding: 0 18px; font-size: 15px; }
  .command { margin-inline: auto; font-size: 12px; }
  .command small { top: 100%; left: 0; width: 100%; }
  .scroll { bottom: 19px; left: 0; }
  .scroll::after { display: none; }
}
@media (max-width: 740px) and (max-height: 785px) {
  .stage { padding-top: calc(var(--header) + 8svh); }
  h1 { margin-block: 10px 11px; }
  p { line-height: 1.65; }
  .buttons { margin-block: 15px 7px; }
  .scroll { bottom: 14px; }
}
@media (max-width: 370px) {
  .button { padding-inline: 12px; gap: 6px; font-size: 14px; }
  .command { font-size: 11px; }
}
</style>
