<script lang="ts">
  import type {PageData} from './$types';
  let {data}:{data:PageData}=$props();
</script>
<svelte:head><title>Доставка и оплата — Фловей</title><meta name="description" content="Информация о доставке и оплате в магазине Фловей."/></svelte:head>
<div class="stack"><p class="eyebrow">Информация / 01</p><h1>Доставка<br/>и оплата.</h1><section class="section stack">{#if data.content?.text}<p class="copy">{data.content.text}</p>{:else}<p class="notice">Условия доставки и оплаты уточняются.</p>{/if}<div><a href="/contacts" class="action secondary">Контакты →</a></div></section></div>
<style>.copy{white-space:pre-wrap;max-width:70ch}</style>
