import { loadEnv, defineConfig } from '@medusajs/framework/utils';

loadEnv(process.env.NODE_ENV || 'development', process.cwd());

function required(name: string): string {
  const value = process.env[name];
  if (!value || !value.trim()) throw new Error('Missing required configuration: ' + name);
  return value;
}

function secret(name: string): string {
  const value = required(name);
  if (value.length < 32) throw new Error('Secret too short: ' + name);
  return value;
}

// M1 local/CI only. Do not enable a production environment.
if (process.env.PAYMENT_MODE !== 'disabled') throw new Error('Payments are disabled in M1');
if (process.env.NODE_ENV === 'production' && process.env.FLOWAY_FOUNDATION_BUILD !== '1') {
  throw new Error('Production runtime not authorized in M1');
}

module.exports = defineConfig({
  modules: [
    { resolve:'@medusajs/medusa/caching',options:{in_memory:{enable:false},providers:[{resolve:'@medusajs/medusa/caching-redis',id:'caching-redis',is_default:true,options:{redisUrl:required('REDIS_URL'),prefix:'floway-cache:'}}]} },
    { resolve: '@medusajs/medusa/auth', options: { providers:[{resolve:'@medusajs/medusa/auth-emailpass',id:'emailpass'}], mfa:{encryption_key:secret('MFA_ENCRYPTION_KEY'),disable_policy:'challenge'} } },
    { resolve: '@medusajs/medusa/locking', options: { providers: [
      { resolve: '@medusajs/medusa/locking-redis', id: 'locking-redis', is_default: true, options: { redisUrl: required('REDIS_URL') } }
    ] } },
    { resolve: '@medusajs/medusa/payment', options: { providers: [
      { resolve: './src/modules/payment-disabled', id: 'disabled', options: {} },
      ...(process.env.CI==='true'&&process.env.NODE_ENV!=='production'&&process.env.FLOWAY_CI_TOCHKA_ADAPTER==='1'?[{resolve:'./src/modules/tochka-feasibility',id:'fixture',options:{}}]:[])
    ] } }
  ],
  projectConfig: {
    redisUrl: required('REDIS_URL'),
    databaseUrl: required('DATABASE_URL'),
    http: {
      storeCors: required('STORE_CORS'),
      adminCors: required('ADMIN_CORS'),
      authCors: required('AUTH_CORS'),
      jwtSecret: secret('JWT_SECRET'),
      jwtExpiresIn: '15m',
      cookieSecret: secret('COOKIE_SECRET')
    }
  }
});
