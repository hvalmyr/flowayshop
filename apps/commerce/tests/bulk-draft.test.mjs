import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {emptyBulkDraft,emptyBulkFields,parseBulkDraft,validBulkRevision,MAX_BULK_PHOTOS} from '../src/lib/bulk-draft.ts';
import {permitted} from '../src/lib/staff-policy.ts';
const group=(photos,fields={})=>({id:randomUUID(),photos,fields:{...emptyBulkFields(),...fields}});
test('bulk staging enforces exclusive groups, ordered main and 1–4 photos',()=>{
 const photos=Array.from({length:50},()=>randomUUID());
 const groups=Array.from({length:13},(_,i)=>group(photos.slice(i*4,i*4+4)));
 const draft={stage:2,photos,groups};
 assert.deepEqual(parseBulkDraft(draft),draft);
 assert.equal(MAX_BULK_PHOTOS,50);
 assert.equal(parseBulkDraft({...draft,photos:[...photos,randomUUID()]}),null);
 assert.equal(parseBulkDraft({...draft,groups:groups.slice(1)}),null);
 assert.equal(parseBulkDraft({...draft,groups:[group(photos.slice(0,5))]}),null);
 assert.equal(parseBulkDraft({...draft,stage:1,groups:[group([photos[0]]),group([photos[0]])]}),null);
 assert.equal(parseBulkDraft({...draft,stage:1,groups:[group([randomUUID()])]}),null);
 assert.equal(parseBulkDraft({...draft,stage:1,groups:[group([])]}),null);
 assert.equal(parseBulkDraft({...draft,stage:1,groups:[group([photos[0]]),{...group([photos[1]]),id:groups[0].id},{...group([photos[2]]),id:groups[0].id}]}),null);
});
test('draft accepts incomplete edits but rejects non-typed fields and injected mutations',()=>{
 const photo=randomUUID(),draft={stage:1,photos:[photo],groups:[group([photo])]};
 assert.deepEqual(parseBulkDraft(emptyBulkDraft()),emptyBulkDraft());
 assert.equal(draft.groups[0].fields.visible,false);
 assert.equal(parseBulkDraft({...draft,owner:'foreign'}),null);
 for(const fields of [{visible:'true'},{title:'x'.repeat(301)},{category:'../../'}, {metadata:{floway_visible:true}},{description:'\u0000'}]){
  assert.equal(parseBulkDraft({...draft,groups:[group([photo],fields)]}),null);
 }
 assert.equal(parseBulkDraft({...draft,stage:2,groups:[]}),null);
 assert.equal(parseBulkDraft({...draft,stage:3}),null);
 assert.equal(validBulkRevision('0'),true);assert.equal(validBulkRevision('12'),true);
 for(const v of [0,'01','-1','1.2','1000000000',null])assert.equal(validBulkRevision(v),false);
});
test('bulk draft is narrowly authorized; apply is explicit; no wildcard grant',()=>{
 for(const role of ['owner','catalog_reader','settings_manager']){
  for(const [method,path] of [['GET','/floway/staff/catalog/bulk'],['POST','/floway/staff/catalog/bulk'],['POST','/floway/staff/catalog/bulk/upload'],['POST','/floway/staff/catalog/bulk/apply']])assert.equal(permitted(role,method,path),role==='owner');
  for(const [method,path] of [['DELETE','/floway/staff/catalog/bulk'],['GET','/floway/staff/catalog/bulk/upload'],['GET','/floway/staff/catalog/bulk/apply'],['POST','/floway/staff/catalog/bulk/anything']])assert.equal(permitted(role,method,path),false);
 }
});

test('existing product target is unique and gallery union/replacement is exact',()=>{
 const old=randomUUID(),photo=randomUUID(),target={id:'prod_ABC',stamp:'a'.repeat(64),originalPhotos:[old],mode:'append',gallery:[photo,old]};
 const g={...group([photo]),target},draft={stage:2,photos:[photo],groups:[g]};
 assert.deepEqual(parseBulkDraft(draft),draft);
 assert.equal(parseBulkDraft({...draft,groups:[{...g,target:{...target,gallery:[photo]}}]}),null);
 assert.equal(parseBulkDraft({...draft,groups:[{...g,target:{...target,gallery:[photo,randomUUID()]}}]}),null);
 assert.deepEqual(parseBulkDraft({...draft,groups:[{...g,target:{...target,mode:'replace',gallery:[photo]}}]}).groups[0].target.gallery,[photo]);
 const keep={...group([]),target:{...target,mode:'keep',gallery:[old]}};
 assert.ok(parseBulkDraft({stage:2,photos:[],groups:[keep]}));
 assert.equal(parseBulkDraft({stage:2,photos:[],groups:[keep,{...keep,id:randomUUID()}]}),null);
 assert.equal(permitted('owner','GET','/floway/staff/catalog/bulk/products/prod_ABC'),true);
 assert.equal(permitted('catalog_reader','GET','/floway/staff/catalog/bulk/products/prod_ABC'),false);
 assert.equal(permitted('owner','POST','/floway/staff/catalog/bulk/products/prod_ABC'),false);
 const receipt='/floway/staff/catalog/bulk/receipt/'+randomUUID();
 assert.equal(permitted('owner','GET',receipt),true);
 assert.equal(permitted('catalog_reader','GET',receipt),false);
 assert.equal(permitted('owner','POST',receipt),false);
});
