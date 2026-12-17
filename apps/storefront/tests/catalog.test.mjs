import test from 'node:test';
import assert from 'node:assert/strict';
import {minor,parseJson,product,formatRub,priceLabel,category} from '../src/lib/catalog.ts';
import {canonicalPath,safeEmail,safePhone,xmlEscape,productSeo} from '../src/lib/seo.ts';
import {siteConfig} from '../src/lib/server/seo.ts';
test('exact RUB decimals, original number token and overflow',()=>{
 assert.equal(minor('3999.99'),399999);assert.equal(minor('4000'),400000);
 assert.equal(minor('90071992547409.91'),Number.MAX_SAFE_INTEGER);
 for(const x of ['90071992547409.92','1.001','1e3','1\n','-1','NaN','00.1',3999.99,null])assert.equal(minor(x),null);
 assert.equal(parseJson('{"calculated_amount":3999.99000000000000001}').calculated_amount,'3999.99000000000000001');
 assert.equal(formatRub(399999),'3 999,99 ₽');assert.equal(formatRub(400000),'4 000 ₽');
});
const id='11111111-1111-4111-8111-111111111111';
const fixture={id:'prod_TEST',title:'Тест',description:'<script>unsafe</script>',details:{composition:'Ель',unit:'шт.'},images:[{id,rank:0,url:'/floway/images/'+id}],metadata:{secret:'do not expose'},variants:[{calculated_price:{currency_code:'rub',calculated_amount:'3999.99'}}]};
test('typed projection ignores private fields, rejects untrusted image URL, absent price not zero',()=>{
 const p=product(fixture);assert.equal(priceLabel(product(fixture,false)),'Цена уточняется');assert.deepEqual(p.images,[id]);assert.equal(priceLabel(p),'3 999,99 ₽');assert.ok(!('metadata' in p));
 assert.throws(()=>product({...fixture,images:[{id,rank:0,url:'https://example.invalid/x'}]}));
 assert.throws(()=>product({...fixture,images:[{id,rank:2,url:'/floway/images/'+id}]}));
 assert.equal(priceLabel(product({...fixture,variants:[{calculated_price:{currency_code:'usd',calculated_amount:'10'}}]})),'Цена уточняется');
 assert.equal(priceLabel(product({...fixture,variants:[...fixture.variants,{calculated_price:{currency_code:'rub',calculated_amount:'4000'}}]})),'3 999,99 ₽ — 4 000 ₽');
});
test('category parent and safe SEO links',()=>{
 assert.equal(category({id:'pcat_X',name:'Новый год',handle:'new-year',parent_category_id:null,rank:0}).parentId,null);
 assert.throws(()=>category({id:'pcat_X',name:'Test',handle:'test',parent_category_id:'https://example.invalid'}));
 assert.equal(canonicalPath(new URL('https://untrusted.invalid/catalog?category=pcat_X&q=test&page=2')),'/catalog?category=pcat_X');
 assert.equal(canonicalPath(new URL('https://untrusted.invalid/catalog?page=2')),'/catalog?page=2');
 assert.equal(canonicalPath(new URL('https://shop.example.invalid//untrusted.invalid')),'/');
 assert.equal(safeEmail('x@example.invalid'),'mailto:x@example.invalid');
 assert.equal(safeEmail('x@example.invalid?bcc=y@example.invalid'),null);
 assert.equal(safePhone('+7 (000) 000-00-00'),'tel:+70000000000');
 assert.equal(safePhone('javascript:alert(1)'),null);assert.equal(xmlEscape('<&>'), '&lt;&amp;&gt;');
 assert.deepEqual(siteConfig({FLOWAY_SITE_ORIGIN:'https://shop.example.invalid',NODE_ENV:'development',FLOWAY_INDEXABLE:'1'}),{siteOrigin:'https://shop.example.invalid',indexable:false});
 assert.equal(siteConfig({FLOWAY_SITE_ORIGIN:'https://shop.example.invalid',NODE_ENV:'production',FLOWAY_INDEXABLE:'1'}).indexable,true);
 assert.equal(siteConfig({FLOWAY_SITE_ORIGIN:'https://shop.example.invalid/path',NODE_ENV:'production',FLOWAY_INDEXABLE:'1'}).indexable,false);
});
test('approved palette meets contrast for ink on light surfaces',()=>{
 function lum(hex){return hex.match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0)}
 for(const c of ['FAF8F4','FFFDFB','E2C6D6','F3E7ED'])assert.ok((lum(c)+.05)/(lum('2A3125')+.05)>=4.5);
 assert.ok((lum('FAF8F4')+.05)/(lum('777B70')+.05)>=3);
 for(const c of ['FAF8F4','FFFDFB','F3E7ED'])assert.ok((lum(c)+.05)/(lum('555C50')+.05)>=4.5,'muted text');
 assert.ok((lum('FFFDFB')+.05)/(lum('2A3125')+.05)>=4.5,'primary action text');
 assert.ok((lum('E2C6D6')+.05)/(lum('2A3125')+.05)>=4.5,'hover action text');
 assert.ok((lum('FAF8F4')+.05)/(lum('C8281E')+.05)>=4.5,'red accent on canvas');
});

test('product SEO uses both public fields, preserves long distinguishing ends and ignores private identity',()=>{
 const base={title:'Зимняя композиция',description:'Праздничная композиция',composition:'Пихта и хлопок'};
 const both=(a,b,partA,partB)=>{
  const x=productSeo(a),y=productSeo(b);
  for(const key of ['title','description']){
   assert.notEqual(x[key],y[key]);assert.ok(x[key].includes(partA));assert.ok(y[key].includes(partB));
  }
 };
 both(base,{...base,title:'Зимний букет'},'Зимняя композиция','Зимний букет');
 both(base,{...base,description:'Настольная композиция'},'Праздничная композиция','Настольная композиция');
 both(base,{...base,composition:'Пихта и шишки'},'Пихта и хлопок','Пихта и шишки');
 both({...base,description:''},{...base,description:'',composition:'Пихта и шишки'},'Состав: Пихта и хлопок','Состав: Пихта и шишки');
 for(const field of ['title','description','composition']){
  const prefix='Общий префикс 🌲 '.repeat(24);
  both({...base,[field]:prefix+'Хлопок'},{...base,[field]:prefix+'Шишки'},'Хлопок','Шишки');
 }
 const x=productSeo(base);
 assert.deepEqual(productSeo({...base,id:'prod_PRIVATE_A',metadata:{secret:'PRIVATE'},handle:'private-a'}),x);
 assert.deepEqual(productSeo({...base,id:'prod_PRIVATE_B',sku:'PRIVATE_SKU'}),x);
 assert.deepEqual(productSeo({...base,title:'  Зимняя\t композиция\n'}),x);
 assert.equal(productSeo({...base,description:'Cafe\u0301  🌲'}).description,productSeo({...base,description:'Café 🌲'}).description);
 assert.ok(x.title.includes('Описание: Праздничная композиция')&&x.title.includes('Состав: Пихта и хлопок'));
 assert.ok(x.description.includes('Описание: Праздничная композиция')&&x.description.includes('Состав: Пихта и хлопок'));
});

// Explicit short public specifications, representative long middles and grapheme boundaries.
test('product SEO distinguishes stable public specifications and meaningful middle text',()=>{
 const base={title:'Букет роз',description:'Букет из красных роз',composition:'Красные розы',unit:'шт.',stemCount:7,stemLengthCm:40,origin:'Россия'};
 const both=(a,b,partA,partB)=>{
  const x=productSeo(a),y=productSeo(b);
  for(const key of ['title','description']){
   assert.notEqual(x[key],y[key]);assert.ok(x[key].includes(partA));assert.ok(y[key].includes(partB));
  }
 };
 both(base,{...base,stemCount:15},'Стеблей: 7','Стеблей: 15');
 both(base,{...base,stemLengthCm:60},'Длина стебля: 40 см','Длина стебля: 60 см');
 both(base,{...base,origin:'Эквадор'},'Страна происхождения: Россия','Страна происхождения: Эквадор');
 both(base,{...base,unit:'упак.'},'Единица продажи: шт.','Единица продажи: упак.');
 const absent={...base,stemCount:null,stemLengthCm:null,origin:''};
 const missing=productSeo(absent);
 for(const key of ['title','description']){
  assert.ok(!/Стеблей:|Длина стебля:|Страна происхождения:/.test(missing[key]));
  assert.ok(missing[key].includes('Единица продажи: шт.'));
 }
 assert.deepEqual(productSeo({...base,origin:'  Россия  ',unit:' шт. '}),productSeo(base));
 assert.deepEqual(productSeo({...base,id:'private',sku:'secret',prices:[100],oldPriceMinor:200,images:['internal-image']}),productSeo(base));
 const pre='Свежие цветы собраны вручную и аккуратно упакованы для подарка. Композиция подходит для любого праздника. '.repeat(2);
 const post=' Букет следует поставить в чистую вазу с прохладной водой, подрезать стебли и ежедневно менять воду.'.repeat(2);
 for(const field of ['description','composition']){
  both({...base,[field]:pre+'7 роз.'+post},{...base,[field]:pre+'15 роз.'+post},'7 роз.','15 роз.');
  both({...base,[field]:'Хлопок '+post},{...base,[field]:'Шишки '+post},'Хлопок','Шишки');
 }
 const grapheme='x\u0338';
 const text='А'.repeat(89)+grapheme+'Б'.repeat(148)+grapheme+'В'.repeat(88);
 const meta=productSeo({...base,description:text});
 for(const key of ['title','description']){
  assert.ok(!/…\p{Mark}/u.test(meta[key]));
  assert.ok(!meta[key].includes('x…'));
  assert.ok(meta[key].startsWith(base.title+' — '));
 }
});
