import type { ExecArgs } from '@medusajs/framework/types';
import { ContainerRegistrationKeys } from '@medusajs/framework/utils';
import { createProductCategoriesWorkflow } from '@medusajs/medusa/core-flows';
import { initialCategories } from '../lib/availability';

// Explicit local bootstrap, not a startup hook. Never reset an existing category.
// Run serially on an isolated database; the native unique handle index prevents duplicates.
export default async function seedCategories({container}: ExecArgs) {
  if (process.env.PAYMENT_MODE !== 'disabled' || process.env.NODE_ENV === 'production') {
    throw new Error('Local-only category bootstrap');
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const {data: existing} = await query.graph({
    entity:'product_category', fields:['id','handle'],
    filters:{handle:initialCategories.map(category=>category.handle)}
  });
  const handles = new Set(existing.map(category=>category.handle));
  const missing = initialCategories.flatMap((category,rank)=>handles.has(category.handle) ? [] : [{
    name:category.name, handle:category.handle, is_active:category.enabled, is_internal:false, rank
  }]);
  if (missing.length) {
    await createProductCategoriesWorkflow(container).run({input:{product_categories:missing}});
  }
  console.log('Initial category bootstrap: created '+missing.length);
}
