import { defineMiddlewares } from '@medusajs/framework/http';
import { catalogGate, storeM1Boundary } from '../lib/catalog-gate';
import { validateProductDetailsWrite } from '../lib/product-details-write';

import { nativeCustomerBoundary } from '../lib/customer-auth-boundary';

export default defineMiddlewares({
  routes: [
    { matcher: '/auth/customer', middlewares: [nativeCustomerBoundary] },
    { matcher: '/admin/products', method: ['POST'], middlewares: [validateProductDetailsWrite] },
    { matcher: '/admin/products/:id', method: ['POST'], middlewares: [validateProductDetailsWrite] },
    { matcher: '/store', middlewares: [storeM1Boundary] },
    { matcher: '/store/products', method: ['GET'], middlewares: [catalogGate(true, false)] },
    { matcher: '/store/products/:id', method: ['GET'], middlewares: [catalogGate(true, true)] },
    { matcher: '/store/product-categories', method: ['GET'], middlewares: [catalogGate(false, false)] },
    { matcher: '/store/product-categories/:id', method: ['GET'], middlewares: [catalogGate(false, true)] }
  ]
});
