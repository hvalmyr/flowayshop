import { authenticate, defineMiddlewares } from '@medusajs/framework/http';
import { catalogGate, storeM1Boundary } from '../lib/catalog-gate';

import {nativeAuthGate} from '../lib/native-auth-gate';

import { staffBoundary, guardNativeMutation, denyRbac } from '../lib/staff-http';

export default defineMiddlewares({
  routes: [
    { matcher: '/floway/staff/catalog/bulk', method: ['POST'], bodyParser: {sizeLimit:'4mb'} },
    { matcher: '/floway/staff/catalog/bulk/upload', method: ['POST'], bodyParser: {sizeLimit:'28mb'} },
    { matcher: '/floway/staff/assets', method: ['POST'], bodyParser: {sizeLimit:'28mb'} },
    { matcher: '/admin', middlewares: [authenticate('user',['bearer'],{requireMfa:false}),staffBoundary] },
    { matcher: '/admin/products', method: ['POST'], middlewares: [guardNativeMutation] },
    { matcher: '/admin/products/:id', method: ['POST'], middlewares: [guardNativeMutation] },
    { matcher: '/admin/product-categories', method: ['POST'], middlewares: [guardNativeMutation] },
    { matcher: '/admin/product-categories/:id', method: ['POST'], middlewares: [guardNativeMutation] },
    { matcher: '/admin/sales-channels', method: ['POST'], middlewares: [guardNativeMutation] },
    { matcher: '/admin/regions', method: ['POST'], middlewares: [guardNativeMutation] },
    { matcher: '/admin/api-keys', method: ['POST'], middlewares: [guardNativeMutation] },
    { matcher: '/admin/api-keys/:id/sales-channels', method: ['POST'], middlewares: [guardNativeMutation] },
    { matcher: '/rbac', middlewares: [denyRbac] },
    { matcher: '/floway/staff', middlewares: [authenticate('user',['bearer'],{requireMfa:false}),staffBoundary] },
    { matcher: '/auth', middlewares: [nativeAuthGate] },
    { matcher: '/store', middlewares: [storeM1Boundary] },
    { matcher: '/store/products', method: ['GET'], middlewares: [catalogGate(true, false)] },
    { matcher: '/store/products/:id', method: ['GET'], middlewares: [catalogGate(true, true)] },
    { matcher: '/store/product-categories', method: ['GET'], middlewares: [catalogGate(false, false)] },
    { matcher: '/store/product-categories/:id', method: ['GET'], middlewares: [catalogGate(false, true)] }
  ]
});

