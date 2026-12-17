<script lang="ts">
  import '../app.css';
  import {onMount} from 'svelte';
  onMount(()=>{const refresh=(event:PageTransitionEvent)=>{if(event.persisted)location.reload()};window.addEventListener('pageshow',refresh);return()=>window.removeEventListener('pageshow',refresh)});
  import { page } from '$app/state';
  import type { LayoutData } from './$types';
  import { canonicalPath } from '../lib/seo';
  let { children, data }: {children:import('svelte').Snippet;data:LayoutData} = $props();
  let canonical=$derived(data.siteOrigin&&page.status===200?new URL(canonicalPath(page.url),data.siteOrigin).href:null);
  let indexable=$derived(data.indexable&&page.status===200&&!page.url.searchParams.has('q'));
</script>
<svelte:head>
  <meta name="robots" content={indexable?'index,follow':'noindex,nofollow'}/>
  {#if canonical}<link rel="canonical" href={canonical}/>{/if}
</svelte:head>
<a class="skip action" href="#content">Перейти к содержанию</a>
<header class="shell">
  <a class="brand" href="/" aria-label="Фловей — главная">ФЛОВЕЙ<span>.</span></a>
  <nav aria-label="Основная навигация">
    <a href="/catalog">Каталог</a><a href="/catalog#search">Поиск</a><a href="/delivery-payment">Доставка и оплата</a><a href="/contacts">Контакты</a>
  </nav>
</header>
<main id="content" class="shell" tabindex="-1">{@render children()}</main>
<footer class="shell">
  <div class="stack"><a class="brand" href="/">ФЛОВЕЙ<span>.</span></a><p class="muted">Цветы · флористика</p></div>
  <nav aria-label="Информация"><a href="/delivery-payment">Доставка и оплата</a><a href="/contacts">Контакты</a><a href="https://kursfloristiki.ru/">Школа флористики</a></nav>
</footer>
<style>
  header,footer{display:flex;justify-content:space-between;align-items:center;gap:24px;padding-block:20px;border-bottom:1px solid var(--ink);flex-wrap:wrap}
  footer{align-items:flex-start;border-top:1px solid var(--ink);border-bottom:0;padding-block:32px;margin-top:48px}
  .brand{font-size:clamp(28px,4vw,48px);font-weight:700;letter-spacing:-.08em;text-decoration:none;line-height:1;display:inline-flex;align-items:center;min-height:44px}
  .brand span{color:var(--red)}nav{display:flex;gap:4px 20px;flex-wrap:wrap}nav a{display:inline-flex;align-items:center;min-height:44px;font-size:14px}
  main{min-height:50vh;padding-top:32px} @media(max-width:700px){header{gap:4px;padding-block:12px}nav{gap:0 12px}footer{gap:16px}}
</style>
