// Public product-specific metadata. Never expose the entire native metadata object.
export type ProductDetails = Readonly<{ composition:string; unit:string; stemCount?:number; stemLengthCm?:number; oldPriceMinor?:number }>;
function textField(value:unknown,max:number):string {
  if(typeof value !== 'string' || !value.trim() || value.length>max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value)) throw new Error('Invalid product details');
  return value.trim();
}
function positive(value:unknown,max:number):number {
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<1||value>max) throw new Error('Invalid product details');
  return value;
}
export function parseProductDetails(value:unknown):ProductDetails {
  if(!value||typeof value!=='object'||Array.isArray(value)) throw new Error('Invalid product details');
  const v=value as Record<string,unknown>;
  if(Object.keys(v).some(k=>!['composition','unit','stemCount','stemLengthCm','oldPriceMinor'].includes(k))) throw new Error('Invalid product details');
  return Object.freeze({composition:textField(v.composition,10000),unit:textField(v.unit,80),
    ...(v.stemCount===undefined?{}:{stemCount:positive(v.stemCount,10000)}),
    ...(v.stemLengthCm===undefined?{}:{stemLengthCm:positive(v.stemLengthCm,1000)}),
    ...(v.oldPriceMinor===undefined?{}:{oldPriceMinor:positive(v.oldPriceMinor,Number.MAX_SAFE_INTEGER)})});
}

// Native Medusa product metadata is private except for this validated projection.
export function readProductDetails(metadata: unknown): ProductDetails | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  try { return parseProductDetails((metadata as Record<string,unknown>).floway_details); }
  catch { return null; }
}
