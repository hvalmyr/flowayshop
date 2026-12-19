import type {BulkFields} from './bulk-draft';
import {parseProductDetails} from './product-details';
import {rubToMinor,minorToRub} from './rub';

// Server-side preflight for new products. Empty optional fields are legitimate
// for hidden drafts; publication requires every A-01 field.
export function prepareBulkFields(f:BulkFields){
  const title=f.title.trim(),description=f.description.trim(),category=f.category;
  if(!title)throw Error('Title required');
  let amount:number|null=null,minor:number|null=null;
  if(f.price.trim()){
    minor=rubToMinor(f.price.trim());amount=Number(minorToRub(minor));
    if(minor<=0||rubToMinor(String(amount))!==minor)throw Error('Invalid price');
  }
  const composition=f.composition.trim(),unit=f.unit.trim();
  const details=composition||unit?parseProductDetails({composition,unit}):null;
  if(f.visible&&(!description||!category||!details||amount===null))throw Error('Incomplete publication');
  return {title,description,category,amount,details,visible:f.visible};
}
