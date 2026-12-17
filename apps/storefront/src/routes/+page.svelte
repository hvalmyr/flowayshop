<script lang="ts">
  import type {PageData} from './$types';
  import ProductCard from '../lib/ProductCard.svelte';
  import CategoryNav from '../lib/CategoryNav.svelte';
  let {data}:{data:PageData}=$props();
  let failed=$state<Record<string,boolean>>({});
  let hero=$derived(data.products[0]);
  let asset=$derived(hero?.images[0]);
  function fail(id:string|undefined){if(id)failed={...failed,[id]:true}}
  function watchImage(node:HTMLImageElement){if(node.complete&&node.naturalWidth===0)fail(node.getAttribute('data-asset')??undefined)}
</script>
<svelte:head><title>Фловей — цветы и флористика</title><meta name="description" content="Каталог цветов и композиций Фловей."/></svelte:head>
<section class="split hero">
  <div class="stack"><p class="eyebrow">01 / Фловей</p><h1>Цветы<br/>для жизни.</h1><p>Цветы, букеты и композиции.</p><div><a class="action" href="/catalog">Смотреть каталог →</a></div></div>
  {#if hero&&asset}<a href={'/product/'+hero.id} class="hero-image" class:placeholder={!!failed[asset]} aria-label={hero.title}>{#if !failed[asset]}{#key asset}<img data-asset={asset} src={'/media/'+asset} use:watchImage alt={hero.title} onerror={e=>fail(e.currentTarget.getAttribute('data-asset')??undefined)}/>{/key}{:else}<span role="status">Фото недоступно</span>{/if}</a>{:else}<div class="hero-image placeholder"><span>Фловей / Каталог</span></div>{/if}
</section>
<section class="section stack"><p class="eyebrow">02 / Каталог</p><h2>Выберите цветы.</h2><CategoryNav categories={data.categories}/>{#if data.products.length}<div class="product-grid">{#each data.products as product (product.id)}<ProductCard {product}/>{/each}</div>{:else}<p class="notice">Пока нет доступных товаров.</p>{/if}<div><a class="action secondary" href="/catalog">Все товары →</a></div></section>
<style>.hero{padding-block:24px 48px;align-items:center}.hero-image{aspect-ratio:4/5;background:var(--accent);display:grid;place-items:center;overflow:hidden}.hero-image img{width:100%;height:100%;object-fit:contain}.placeholder{background:var(--pink);color:var(--ink);font-size:14px}@media(max-width:700px){.hero-image{aspect-ratio:4/3}}</style>
