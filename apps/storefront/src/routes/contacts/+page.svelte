<script lang="ts">
  import type {PageData} from './$types';
  import {safeEmail,safePhone} from '../../lib/seo';
  let {data}:{data:PageData}=$props();
  let email=$derived(safeEmail(data.content?.email??'')),phone=$derived(safePhone(data.content?.phone??''));
</script>
<svelte:head><title>Контакты — Фловей</title><meta name="description" content="Контактная информация магазина Фловей."/></svelte:head>
<div class="stack"><p class="eyebrow">Информация / 02</p><h1>Контакты.</h1><section class="section split">
  {#if data.content}<div class="stack">{#if data.content.name}<h2>{data.content.name}</h2>{/if}{#if data.content.address}<p>{data.content.address}</p>{/if}</div><div class="stack">{#if email}<a href={email}>{data.content.email}</a>{/if}{#if phone}<a href={phone}>{data.content.phone}</a>{/if}{#if !email&&!phone}<p class="muted">Контакты уточняются.</p>{/if}</div>{:else}<p class="notice">Контактная информация уточняется.</p>{/if}
</section></div>
<style>p{white-space:pre-wrap}a{display:inline-flex;align-items:center;min-height:44px}</style>
