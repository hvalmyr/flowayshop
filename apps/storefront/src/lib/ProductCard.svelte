<script lang="ts">
  import Gallery from './Gallery.svelte';
  import {priceLabel,formatRub,type Product} from './catalog';
  let { product }: {product:Product} = $props();
</script>
<article class="card">
  {#key product.id}<Gallery images={product.images} title={product.title} preview={true}/>{/key}
  <h3><a href={'/product/'+product.id}>{product.title}</a></h3>
  <p>{priceLabel(product)} <span class="muted">/ {product.unit}</span></p>
  {#if product.oldPriceMinor!==null&&product.prices.length&&product.oldPriceMinor>Math.max(...product.prices)}<p class="muted"><s>{formatRub(product.oldPriceMinor)}</s></p>{/if}
</article>
<style>.card{min-width:0;display:grid;gap:8px;border-top:1px solid var(--ink);padding-top:8px;align-content:start}h3 a{display:inline-flex;align-items:center;min-height:44px}p{font-size:14px}</style>
