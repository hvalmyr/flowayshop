<script lang="ts">
  let { title, message = '', retry = false }: {title:string;message?:string;retry?:boolean} = $props();
</script>
<section class="notice" role="status"><h2>{title}</h2>{#if message}<p>{message}</p>{/if}{#if retry}<button class="action secondary" onclick={() => location.reload()}>Повторить запрос</button>{/if}</section>
