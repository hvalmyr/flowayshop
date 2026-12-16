import { env } from '$env/dynamic/private';

// Fixed, server-configured Store API target; never proxy arbitrary user URLs or auth headers.
export async function GET() {
  const headers = { 'cache-control': 'no-store' };
  try {
    const origin = new URL(env.MEDUSA_BACKEND_URL ?? '');
    if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password ||
        origin.pathname !== '/' || origin.search || origin.hash ||
        !env.MEDUSA_PUBLISHABLE_KEY) throw new Error('Invalid configuration');
    const result = await fetch(new URL('/store/products?limit=1&fields=id', origin), {
      headers: { 'x-publishable-api-key': env.MEDUSA_PUBLISHABLE_KEY },
      redirect: 'error', signal: AbortSignal.timeout(5000), cache: 'no-store'
    });
    if (!result.ok) throw new Error('Unavailable');
    const body = await result.json();
    if (!Array.isArray(body.products)) throw new Error('Invalid response');
    return new Response('ok', { headers });
  } catch {
    return new Response('unavailable', { status: 503, headers });
  }
}
