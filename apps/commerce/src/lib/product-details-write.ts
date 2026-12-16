import type { MedusaRequest, MedusaResponse, MedusaNextFunction } from '@medusajs/framework/http';
import { ContainerRegistrationKeys } from '@medusajs/framework/utils';
import { parseProductDetails, readProductDetails } from './product-details';

// Validate the native metadata envelope before the supported product workflow.
export async function validateProductDetailsWrite(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const body = (req.validatedBody ?? req.body) as Record<string, unknown> | undefined;
  if (!body || typeof body !== 'object' || Array.isArray(body)) { res.status(400).json({message:'Invalid product'}); return; }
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
