<script lang="ts">
  import { page } from '$app/state';
  let title=$derived(page.status===404?'Не найдено.':page.status===400?'Некорректный запрос.':'Временно недоступно.');
  let message=$derived(page.status===404?'Эта страница недоступна.':page.status===400?'Проверьте параметры запроса.':'Не удалось получить данные. Попробуйте ещё раз.');
</script>
<svelte:head><title>{title} — Фловей</title></svelte:head>
<div class="stack section"><h1>{title}</h1><p>{message}</p><div class="actions">{#if page.status>=500}<button class="action" onclick={()=>location.reload()}>Повторить запрос</button>{/if}<a class="action secondary" href="/catalog">В каталог</a></div></div>
<style>.actions{display:flex;flex-wrap:wrap;gap:12px}</style>
