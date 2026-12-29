<script setup lang="ts">
import { useClipboard } from '@vueuse/core'
import WaterLight from './WaterLight.vue'
import Icon from '@/components/Icon.vue'

const command = 'go get github.com/gblgo/gbl'
const { copy, copied } = useClipboard({ source: command, legacy: true })
</script>

<template>
  <section class="hero">
    <div class="sea" aria-hidden="true">
      <img src="/sunlight.webp" alt="" fetchpriority="high" />
      <WaterLight />
    </div>
    <div class="container">
      <div class="copy">
        <span class="eyebrow">GO WEB FRAMEWORK</span>
        <h1>{{ $t('hero.first') }}<br /><strong>{{ $t('hero.second') }}</strong></h1>
        <p>{{ $t('hero.description') }}</p>
        <div class="buttons">
          <RouterLink to="/docs/getting-started" class="button primary">
            {{ $t('hero.start') }}<Icon name="right" :size="19" />
          </RouterLink>
          <RouterLink to="/docs" class="button">
            <Icon name="book" :size="18" />{{ $t('hero.browse') }}
          </RouterLink>
        </div>
        <button class="command" :title="copied ? $t('common.copied') : $t('common.copy')" @click="copy()">
          <span>$</span> {{ command }}
          <Icon :name="copied ? 'check' : 'copy'" :size="15" />
          <small v-if="copied" role="status">{{ $t('common.copied') }}</small>
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.hero { position: relative; isolation: isolate; color: white; background: #021330; overflow: hidden; }
.sea, .sea img { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.sea { z-index: -1; --shade: linear-gradient(90deg, #00112e80, transparent 64%); }
.sea img {
  object-fit: cover;
  object-position: 76% top;
  transition: filter 420ms var(--ease-out);
}
:root[data-theme='dark'] .sea img { filter: brightness(.55) saturate(.85) hue-rotate(9deg); }
.sea::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(#00142ed9, #00193480 var(--header), transparent calc(var(--header) * 2)), var(--shade);
}
.container {
  display: flex;
  align-items: center;
  min-height: 100vh;
  min-height: 100dvh;
  padding-block: calc(var(--header) + 32px) 48px;
}
.copy { width: 51%; }
.eyebrow { font: 700 13px/1.5 var(--font-mono); color: #7deaff; letter-spacing: .12em; }
h1 { font-size: clamp(54px, 5.25vw, 81px); margin: 17px 0 21px -.025em; line-height: 1.2; letter-spacing: -.024em; font-weight: 800; }
strong {
  font-weight: inherit;
  background: linear-gradient(110deg, #45b9ff, #64f6ff 30%, #e8ffff 45%, #67eaff 58%, #37b2ff 90%);
  background-size: 250% 100%;
  color: transparent;
  background-clip: text;
  animation: refract 8s ease-in-out infinite alternate;
}
@keyframes refract { to { background-position: 100% 50%; } }
:lang(en) h1 { font-size: clamp(43px, 4.6vw, 72px); line-height: 1.1; letter-spacing: -.045em; }
p { color: #d2e7fa; max-width: 28em; font-size: clamp(16px, 1.26vw, 18px); line-height: 1.85; text-wrap: balance; }
p:lang(zh) { word-break: keep-all; overflow-wrap: anywhere; }
.buttons { margin: 29px 0 20px; display: flex; gap: 15px; }
.button { min-height: 51px; padding-inline: 25px; color: white; background: #83cfff17; border-color: #a1dcff65; }
.button:hover { color: white; border-color: #90eaff; background: #4dcdff36; }
.button.primary { background: linear-gradient(115deg, #0075ed, #04a9df); border-color: #28bbf6; box-shadow: inset 0 1px #ffffff24, 0 6px 24px #0088ef40; }
.button.primary:hover { box-shadow: 0 4px 32px #0096ff85; }
.command { display: flex; align-items: center; gap: 10px; border-radius: 10px; color: #daedff; font: 500 13px/1.6 var(--font-mono); padding: 10px 14px; background: #01102fa3; border: 1px solid #90d9ff40; }
.command span, .command:hover, small { color: #57e2ff; }
.command svg { margin-left: 20px; color: #9ecded; }
@media (min-width: 1025px) and (max-height: 850px) {
  h1 { font-size: clamp(54px, 8.5vh, 5.35vw); margin-block: 14px 16px; }
  :lang(en) h1 { font-size: clamp(47px, 7.4vh, 4.7vw); }
  .buttons { margin: 24px 0 16px; }
}
@media (max-width: 1024px) {
  .copy { width: 56%; }
  p { max-width: 93%; }
  .button { padding-inline: 18px; }
}
@media (max-aspect-ratio: 6/5) {
  .sea { --shade: linear-gradient(90deg, #00112ecc, #00163777 42%, transparent 80%); }
}
@media (max-width: 800px) {
  .container { padding-block: calc(var(--header) + clamp(40px, 13vh, 140px)) 40px; }
  .copy { width: 100%; text-align: center; }
  .sea { --shade: linear-gradient(transparent 12%, #001934bd 35%, #001632de 66%, #00163280); }
  .sea img { left: -100%; width: 200%; }
  .buttons { justify-content: center; margin: 23px 0 16px; gap: 12px; }
  .button { min-height: 46px; }
  .command { margin-inline: auto; font-size: 12px; padding: 9px 12px; gap: 7px; }
  .command svg { margin-left: 8px; }
  .eyebrow { font-size: 11px; color: #a8f6ff; }
  h1 { font-size: clamp(43px, 11vw, 64px); line-height: 1.2; margin: 15px 0 17px; }
  :lang(en) h1 { font-size: clamp(35px, 10vw, 56px); }
  p { margin: auto; max-width: 28em; line-height: 1.8; font-size: 15px; }
}
@media (max-width: 390px) {
  .button { padding-inline: 13px; gap: 6px; font-size: 14px; }
  .command { font-size: 11px; }
  .command small { display: none; }
}
</style>
