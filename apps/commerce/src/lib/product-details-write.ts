import type { MedusaRequest, MedusaResponse, MedusaNextFunction } from '@medusajs/framework/http';
import { ContainerRegistrationKeys } from '@medusajs/framework/utils';
import { parseProductDetails, readProductDetails } from './product-details';

// Validate the native metadata envelope before the supported product workflow.
export async function validateProductDetailsWrite(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const body = (req.validatedBody ?? req.body) as Record<string, unknown> | undefined;
  if (!body || typeof body !== 'object' || Array.isArray(body)) { res.status(400).json({message:'Invalid product'}); return; }
  // A native default must not silently enable quantitative stock tracking.
  // Reject explicit tracking; set false for each supplied variant, including
  // omitted fields. Apply to both raw and already validated request envelopes.
  if(body.variants!==undefined){
    if(!Array.isArray(body.variants)||body.variants.some(v=>!v||typeof v!=='object'||Array.isArray(v)||(v.manage_inventory!==undefined&&v.manage_inventory!==false))){
      res.status(400).json({message:'Inventory tracking is disabled'});return;
    }
    const normalized=body.variants.map(v=>({...v,manage_inventory:false}));
    body.variants=normalized;
    if(req.body&&typeof req.body==='object'&&!Array.isArray(req.body)){
      const raw=req.body as Record<string,unknown>;
      if(Array.isArray(raw.variants))raw.variants=raw.variants.map(v=>({...v,manage_inventory:false}));
    }
  }
  const metadata = body.metadata;
  let supplied = false;
  if (metadata !== undefined && metadata !== null && typeof metadata === 'object' && !Array.isArray(metadata)) {
    const m = metadata as Record<string, unknown>;
    supplied = Object.hasOwn(m, 'floway_details');
    if (supplied) {
      try { parseProductDetails(m.floway_details); }
      catch { res.status(400).json({message:'Invalid product details'}); return; }
    }
  }
  if (body.status === 'published' && !supplied) {
    // Publishing an existing draft may reuse its already persisted details.
    if (!req.params.id) { res.status(400).json({message:'Product details required'}); return; }
    const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
    const result = await query.graph({entity:'product', fields:['id','metadata'], filters:{id:req.params.id}});
    const row = result.data[0] as { metadata?: unknown } | undefined;
    if (!row || !readProductDetails(row.metadata)) { res.status(400).json({message:'Product details required'}); return; }
  }
  next();
}
