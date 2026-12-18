// An opaque decimal PostgreSQL bigint epoch, never converted through Number.
export function validCatalogVersion(value:unknown):value is string{
  return typeof value==='string'&&/^(0|[1-9][0-9]{0,18})$(?![\s\S])/.test(value)&&BigInt(value)<=9223372036854775807n;
}
