export type StaffRole='owner'|'catalog_reader'|'settings_manager';
// Narrow M1 allowlist. No implicit access to future native or custom routes.
const product=/^\/admin\/products(?:\/prod_[A-Za-z0-9]+)?$/;
const category=/^\/admin\/product-categories(?:\/pcat_[A-Za-z0-9]+)?$/;
const setup=/^\/admin\/(?:sales-channels|regions|api-keys)$/;
const channels=/^\/admin\/api-keys\/[A-Za-z0-9_-]+\/sales-channels$/;
const settings=/^\/floway\/staff\/settings\/(?:season|contacts|delivery_payment_page|delivery|pickup|promotions|banners|collections)$/;
export function permitted(role:StaffRole,method:string,path:string):boolean{
  if(/^\/floway\/staff\/assets\/[a-f0-9-]{36}\/retry$/.test(path))return role==='owner'&&method==='POST';
  if(path==='/floway/staff/catalog/bulk')return role==='owner'&&(method==='GET'||method==='POST');
  if(/^\/floway\/staff\/catalog\/bulk\/products\/prod_[A-Za-z0-9]+$/.test(path))return role==='owner'&&method==='GET';
  if(/^\/floway\/staff\/catalog\/bulk\/receipt\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(path))return role==='owner'&&method==='GET';
  if(path==='/floway/staff/catalog/bulk/upload'||path==='/floway/staff/catalog/bulk/apply')return role==='owner'&&method==='POST';
  if(path==='/floway/staff/catalog/receipt')return role==='owner'&&method==='POST';
  if(path==='/floway/staff/catalog/version'||path==='/floway/staff/catalog/session')return method==='GET'&&(role==='owner'||role==='catalog_reader');
  if(/^\/floway\/staff\/catalog\/products\/prod_[A-Za-z0-9]+\/duplicate$/.test(path))return role==='owner'&&method==='POST';
  if(/^\/floway\/staff\/catalog\/categories\/pcat_[A-Za-z0-9]+\/remove$/.test(path))return role==='owner'&&method==='POST';
  if(path==='/floway/staff/probes/availability-intent')return role==='owner'&&method==='POST';
  if(path==='/floway/staff/probes/audit')return role==='owner'&&method==='GET';
  if(path==='/floway/staff/assets')return role==='owner'&&method==='POST';
  if(/^\/floway\/staff\/assets\/[a-f0-9-]{36}$/.test(path))return role==='owner'&&method==='GET';
  // Explicit read-only previews. Never grant a wildcard or original-object access.
  if(/^\/floway\/staff\/assets\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/preview$/.test(path))return role==='owner'&&method==='GET';
  if(/^\/floway\/staff\/assets\/product\/prod_[A-Za-z0-9]+\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/preview$/.test(path))return (role==='owner'||role==='catalog_reader')&&method==='GET';
  if(/^\/floway\/staff\/assets\/product\/prod_[A-Za-z0-9]+$/.test(path))return method==='GET'?(role==='owner'||role==='catalog_reader'):role==='owner'&&method==='POST';
  if(settings.test(path))return (role==='owner'||role==='settings_manager')&&(method==='GET'||method==='POST');
  if(product.test(path)||category.test(path)){
    if(method==='GET')return role==='owner'||role==='catalog_reader';
    return method==='POST'&&role==='owner';
  }
  return role==='owner'&&(method==='GET'||method==='POST')&&(setup.test(path)||channels.test(path));
}
