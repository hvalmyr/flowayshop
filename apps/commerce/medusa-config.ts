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

// M0 local/CI only. Do not enable a production environment.
if (process.env.PAYMENT_MODE !== 'disabled') throw new Error('Payments are disabled in M0');
if (process.env.NODE_ENV === 'production' && process.env.FLOWAY_FOUNDATION_BUILD !== '1') {
  throw new Error('Production runtime not authorized in M0');
}

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: required('DATABASE_URL'),
    http: {
      storeCors: required('STORE_CORS'),
      adminCors: required('ADMIN_CORS'),
      authCors: required('AUTH_CORS'),
      jwtSecret: secret('JWT_SECRET'),
      cookieSecret: secret('COOKIE_SECRET')
    }
  }
});
