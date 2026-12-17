<script lang="ts">
  let { images, title, preview = false }: {images:string[];title:string;preview?:boolean} = $props();
  let active=$state(0),start=$state<number|null>(null),failed=$state<Record<string,boolean>>({});
  let dialog=$state<HTMLDialogElement>();
  let opener=$state<HTMLButtonElement>();
  let image=$derived(images[active]??images[0]);
  function move(delta:number){if(images.length>1)active=(active+delta+images.length)%images.length}
  function hover(e:PointerEvent){if(preview&&e.pointerType==='mouse'&&images.length>1){const rect=e.currentTarget as HTMLElement;const bounds=rect.getBoundingClientRect();active=Math.max(0,Math.min(images.length-1,Math.floor((e.clientX-bounds.left)/bounds.width*images.length)))}}
  function end(e:TouchEvent){const x=e.changedTouches[0]?.clientX;if(start!==null&&x!==undefined&&Math.abs(x-start)>35)move(x<start?1:-1);start=null}
  function key(e:KeyboardEvent){if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();move(e.key==='ArrowRight'?1:-1)}}
</script>
<div class="gallery">
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="frame" onpointermove={hover} onpointerleave={()=>{if(preview)active=0}} ontouchstart={e=>{start=e.touches[0]?.clientX??null}} ontouchend={end} ontouchcancel={()=>{start=null}}>
    {#if image&&!failed[image]}<img src={'/media/'+image} alt={title} loading={preview?'lazy':'eager'} decoding="async" onerror={()=>{failed={...failed,[image]:true}}}/>{:else}<span class="placeholder">Фото недоступно</span>{/if}
  </div>
  {#if images.length>1}
    <div class="controls" role="group" aria-label="Фотографии товара"><button type="button" aria-label="Предыдущая фотография" onkeydown={key} onclick={()=>move(-1)}>←</button><span aria-live="polite">{active+1} / {images.length}</span><button type="button" aria-label="Следующая фотография" onkeydown={key} onclick={()=>move(1)}>→</button></div>
  {/if}
  {#if !preview&&image&&!failed[image]}
    <button class="action secondary" bind:this={opener} onclick={()=>{opener?.focus();dialog?.showModal()}}>Увеличить фото</button>
    <dialog bind:this={dialog} onclose={()=>opener?.focus()} aria-label={'Фото: '+title}>
      <div class="controls"><span>{active+1} / {images.length}</span><button aria-label="Закрыть фото" onclick={()=>dialog?.close()}>Закрыть ×</button></div>
      {#if image&&!failed[image]}<img src={'/media/'+image} alt={title}/>{/if}
      {#if images.length>1}<div class="controls" role="group" aria-label="Переключение фото"><button aria-label="Предыдущее фото" onkeydown={key} onclick={()=>move(-1)}>←</button><button aria-label="Следующее фото" onkeydown={key} onclick={()=>move(1)}>→</button></div>{/if}
    </dialog>
  {/if}
</div>
<style>
  .gallery{display:grid;gap:8px}.frame{aspect-ratio:2/3;background:var(--accent);display:grid;place-items:center;overflow:hidden;touch-action:pan-y}.frame img{width:100%;height:100%;object-fit:contain;min-height:0}.placeholder{color:var(--muted);font-size:12px;padding:8px;text-align:center}.controls{display:flex;align-items:center;justify-content:space-between;font-size:12px;gap:8px}.controls button{min-width:44px;min-height:44px;background:transparent;border:1px solid var(--rule);padding:4px 8px}dialog{border:1px solid var(--ink);background:var(--surface);color:var(--ink);width:min(90vw,800px);max-height:90vh;padding:16px}dialog::backdrop{background:#2a3125b0}dialog img{max-height:70vh;width:100%;object-fit:contain}
</style>
