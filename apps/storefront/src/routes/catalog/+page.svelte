<script lang="ts">
  import type {PageData} from './$types';
  import CategoryNav from '../../lib/CategoryNav.svelte';
  import ProductCard from '../../lib/ProductCard.svelte';
  import {catalogSeo} from '../../lib/seo';
  let {data}:{data:PageData}=$props();
  let title=$derived(data.categories.find(c=>c.id===data.selected)?.name??'Каталог');
  let seo=$derived(catalogSeo(data.categories,data.selected,data.page));
  function href(page:number){const p=new URLSearchParams();if(data.selected)p.set('category',data.selected);if(data.q)p.set('q',data.q);if(page>1)p.set('page',String(page));return '/catalog'+(p.size?'?'+p:'')}
</script>
<svelte:head><title>{seo.title}</title><meta name="description" content={seo.description}/></svelte:head>
<div class="stack">
  <p class="eyebrow">Каталог / Фловей</p><h1>{title}.</h1>
  <form id="search" data-sveltekit-reload method="GET" action="/catalog" class="search">
    <label for="q">Поиск по каталогу</label>
    {#if data.selected}<input type="hidden" name="category" value={data.selected}/>{/if}
    <div><input id="q" name="q" type="search" maxlength="120" value={data.q} placeholder="Название товара"/><button class="action" type="submit">Найти</button></div>
  </form>
  <CategoryNav categories={data.categories} selected={data.selected} query={data.q}/>
  <p class="muted">{#if data.q}По запросу «{data.q}»: {/if}{data.count} товаров</p>
  {#if data.products.length}<div class="product-grid">{#each data.products as product (product.id)}<ProductCard {product}/>{/each}</div>{:else}<div class="notice"><h2>{data.q?'Ничего не найдено.':'Нет товаров.'}</h2><p>{data.q?'Попробуйте другой запрос.':'Посмотрите другие категории.'}</p><a class="action secondary" href="/catalog">Все товары</a></div>{/if}
  {#if data.count>data.pageSize||data.page>1}<nav class="pages" aria-label="Страницы каталога">{#if data.page>1}<a class="action secondary" href={href(data.page-1)}>← Назад</a>{/if}<span>Страница {data.page}</span>{#if data.page*data.pageSize<data.count}<a class="action secondary" href={href(data.page+1)}>Далее →</a>{/if}</nav>{/if}
</div>
<style>.search{display:grid;gap:8px;max-width:640px}.search>div{display:flex;gap:8px;flex-wrap:wrap}.search input[type=search]{flex:1;min-width:120px}.search label{font-size:14px}.pages{display:flex;align-items:center;gap:16px;flex-wrap:wrap;padding-block:16px}</style>
