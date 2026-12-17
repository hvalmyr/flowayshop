<script lang="ts">
  import type {PageData} from './$types';
  import Gallery from '../../../lib/Gallery.svelte';
  import {priceLabel,formatRub} from '../../../lib/catalog';
  import {productSeo} from '../../../lib/seo';
  let {data}:{data:PageData}=$props();
  let p=$derived(data.product);
  let seo=$derived(productSeo(p));
</script>
<svelte:head><title>{seo.title}</title><meta name="description" content={seo.description}/></svelte:head>
<div class="stack"><div><a href="/catalog" class="action secondary">← Каталог</a></div><div class="split section">
  {#key p.id}<Gallery images={p.images} title={p.title}/>{/key}
  <article class="stack"><p class="eyebrow">Фловей / Товар</p><h1>{p.title}</h1><p class="price">{priceLabel(p)} <span class="muted">/ {p.unit}</span></p>
  {#if p.oldPriceMinor!==null&&p.prices.length&&p.oldPriceMinor>Math.max(...p.prices)}<p class="muted"><s>{formatRub(p.oldPriceMinor)}</s></p>{/if}
  {#if p.description}<section class="stack"><h2>Описание</h2><p class="copy">{p.description}</p></section>{/if}
  <section class="stack"><h2>Состав</h2><p class="copy">{p.composition}</p><dl><div><dt>Единица продажи</dt><dd>{p.unit}</dd></div>{#if p.stemCount}<div><dt>Стеблей</dt><dd>{p.stemCount}</dd></div>{/if}{#if p.stemLengthCm}<div><dt>Длина стебля</dt><dd>{p.stemLengthCm} см</dd></div>{/if}{#if p.origin}<div><dt>Страна происхождения</dt><dd>{p.origin}</dd></div>{/if}</dl></section>
  <a href="/delivery-payment">Доставка и оплата →</a></article>
</div></div>
<style>.price{font-size:clamp(22px,3vw,36px)}.copy{white-space:pre-wrap}dl{margin:0}dl div{border-top:1px solid var(--rule);padding:10px 0;display:flex;gap:16px;justify-content:space-between;flex-wrap:wrap}dd{margin:0}h1{font-size:clamp(32px,5vw,64px)}</style>
