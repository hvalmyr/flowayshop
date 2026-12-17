<script lang="ts">
  import {categoryOrder,type Category} from './catalog';
  let { categories, selected='', query='' }: {categories:Category[];selected?:string;query?:string}=$props();
  let roots=$derived(categoryOrder(categories.filter(c=>!c.parentId)));
  function href(id:string){const p=new URLSearchParams();if(id)p.set('category',id);if(query)p.set('q',query);return '/catalog'+(p.size?'?'+p:'')}
</script>
<nav aria-label="Категории товаров" class="categories">
  <a href={href('')} aria-current={!selected?'page':undefined}>Все товары</a>
  {#each roots as root (root.id)}
    <div class="group"><a href={href(root.id)} aria-current={selected===root.id?'page':undefined}>{root.name}</a>
    {#each categoryOrder(categories.filter(c=>c.parentId===root.id)) as child (child.id)}<a class="child" href={href(child.id)} aria-current={selected===child.id?'page':undefined}>{child.name}</a>{/each}</div>
  {/each}
</nav>
<style>.categories{display:flex;gap:8px 20px;align-items:flex-start;flex-wrap:wrap;border-block:1px solid var(--rule);padding:8px 0}.group{display:grid;gap:0}a{min-height:44px;display:flex;align-items:center;font-size:14px}a[aria-current]{font-weight:bold;text-decoration-thickness:2px}.child{padding-left:12px;font-size:13px}</style>
