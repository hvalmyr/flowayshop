<script lang="ts">
  import { page } from '$app/state';
</script>
<svelte:head><title>{page.status === 404 ? 'Страница не найдена' : 'Временно недоступно'} — Фловей</title></svelte:head>
<div class="stack section"><h1>{page.status === 404 ? 'Не найдено.' : 'Временно недоступно.'}</h1><p>{page.status === 404 ? 'Эта страница недоступна.' : 'Не удалось получить данные. Попробуйте ещё раз.'}</p><div><a class="action" href="/catalog">В каталог</a></div></div>
