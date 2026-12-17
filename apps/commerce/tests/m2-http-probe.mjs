import assert from 'node:assert/strict';
export async function checkStorefront({a,b,request,admin,staff,key,region,root,child,other,product,hidden,draft,unavailable,multi,searchTitle,ordered}){
 assert.equal(process.env.CI,'true');assert.equal(process.env.PAYMENT_MODE,'disabled');
 const origin='http://127.0.0.1:5173';
 async function page(path,status=200,opts={}){
  const r=await fetch(origin+path,{redirect:'error',signal:AbortSignal.timeout(30000),...opts});
  assert.equal(r.status,status,path);assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(r.headers.get('x-robots-tag'),'noindex, nofollow');
  return {r,html:await r.text()};
 }
 const term=encodeURIComponent(searchTitle.toLowerCase()),cat=encodeURIComponent(child.id),q='/catalog?q='+term;
 const home=await page('/');assert.match(home.html,/Цветы/);assert.match(home.html,/ФЛОВЕЙ/);assert.ok(home.html.includes('https://shop.example.invalid/'));
 const result=await page(q);assert.ok(result.html.includes(product.id)&&result.html.includes(multi.id));for(const bad of [hidden,draft,unavailable])assert.ok(!result.html.includes(bad.id));
 assert.ok(result.html.includes('3 999,99 ₽'));assert.ok(!result.html.includes(key));
 const childPage=await page('/catalog?category='+cat+'&q='+term);assert.ok(childPage.html.includes(product.id)&&childPage.html.includes(multi.id));
 const parentPage=await page('/catalog?category='+root.id+'&q='+term);assert.ok(parentPage.html.includes(product.id)&&parentPage.html.includes(multi.id));
 await page('/catalog?category='+other.id,404);
 const miss=await page('/catalog?q='+encodeURIComponent('Несуществующий '+searchTitle));assert.ok(miss.html.includes('Ничего не найдено'));
 await page('/catalog?q='+encodeURIComponent('a'.repeat(121)),400);
 const special=await page('/catalog?q='+encodeURIComponent('<script>alert(1)</script>'));assert.ok(!special.html.includes('<script>alert(1)</script>'));assert.ok(!special.html.includes(hidden.id));
 // Literal public-title semantics, including LIKE metacharacters and private SKU exclusion.
 for(const punctuation of ['%','_','\\','—']){
  const literal=await page('/catalog?category='+cat+'&q='+encodeURIComponent(searchTitle+' несколько категорий'+(punctuation==='%'?' %':punctuation==='_'?' % _':punctuation==='\\'?' % _ \\':' % _ \\ —')));
  assert.ok(literal.html.includes(multi.id)&&!literal.html.includes(product.id));
  const alone=await page('/catalog?q='+encodeURIComponent(punctuation));assert.ok(alone.html.includes(multi.id)&&!alone.html.includes(product.id)&&!alone.html.includes(hidden.id));
 }
 const privateSku=await page('/catalog?q='+encodeURIComponent('private-sku-'+searchTitle.split(' ').at(-1)));assert.ok(privateSku.html.includes('Ничего не найдено')&&!privateSku.html.includes(multi.id));
 const literalMiss=await page('/catalog?q='+encodeURIComponent('%_\\'));assert.ok(literalMiss.html.includes('Ничего не найдено'));
 const one=(await request(a,'/store/products?region_id='+region.id+'&q='+term+'&fields=id&limit=1&order=id',{key})).data;
 const two=(await request(a,'/store/products?region_id='+region.id+'&q='+term+'&fields=id&limit=1&offset=1&order=id',{key})).data;
 assert.equal(one.count,2);assert.equal(two.count,2);assert.notEqual(one.products[0].id,two.products[0].id);
 const detail=await page('/product/'+product.id);assert.ok(detail.html.includes('Состав')&&detail.html.includes('Хвоя'));assert.ok(detail.html.includes('3 999,99 ₽'));assert.ok(!detail.html.includes('<script>window.__flowayXss=1</script>'));assert.match(detail.html,/&lt;script(?:&gt;|>)/);
 assert.ok(!detail.html.includes('private_fixture')&&!detail.html.includes('example.invalid/fixture-native'));
 assert.ok(detail.html.includes('https://shop.example.invalid/product/'+product.id));
 await page('/product/'+hidden.id,404);
 const media=await fetch(origin+'/media/'+ordered[0]);assert.equal(media.status,200);assert.equal(media.headers.get('content-type'),'image/webp');assert.equal(media.headers.get('cache-control'),'no-store');assert.ok((await media.arrayBuffer()).byteLength>12);
 await page('/media/not-an-id',404);
 const sitemap=await page('/sitemap.xml');assert.ok(sitemap.html.includes('/product/'+product.id)&&sitemap.html.includes('/product/'+multi.id));assert.ok(!sitemap.html.includes(hidden.id)&&!sitemap.html.includes(other.id));assert.ok(!sitemap.html.includes('127.0.0.1'));
 assert.ok((await page('/robots.txt')).html.includes('Disallow: /'));
 // Warm list, category and sitemap then change visibility on second worker.
 await request(b,'/admin/product-categories/'+root.id,{method:'POST',token:staff,body:{is_active:false}});
 const changed=await page(q);assert.ok(!changed.html.includes(product.id));assert.ok(changed.html.includes(multi.id));
 await page('/catalog?category='+child.id,404);await page('/product/'+product.id,404);await page('/media/'+ordered[0],404);
 const changedMap=await page('/sitemap.xml');assert.ok(!changedMap.html.includes(product.id)&&!changedMap.html.includes(child.id));assert.ok(changedMap.html.includes(multi.id));
 await admin('/admin/product-categories/'+root.id,{is_active:true});
 assert.ok((await page(q)).html.includes(product.id));
 // Explicit public read projection and independent authorized content edits.
 const contacts=(await request(a,'/floway/content/contacts')).data;assert.deepEqual(Object.keys(contacts),['content']);assert.deepEqual(Object.keys(contacts.content).sort(),['address','email','name','phone']);
 const delivery=(await request(a,'/floway/content/delivery-payment')).data;assert.deepEqual(Object.keys(delivery.content),['text']);
 await request(a,'/floway/content/season',{expected:[404]});
 await request(a,'/floway/content/contacts',{method:'POST',body:{},expected:[404,405]});
 await request(a,'/floway/staff/settings/contacts',{expected:[401,403]});
 const settings=async(name,value)=>{const path='/floway/staff/settings/'+name;const old=(await request(a,path,{token:staff})).data.setting;await request(b,path,{method:'POST',token:staff,body:{value,expectedVersion:old.version}})};
 await settings('delivery_payment_page',{text:'Синтетическая доставка <script>window.__flowayXss=2</script>'});
 await settings('contacts',{name:'Синтетические контакты',email:'x@example.invalid?bcc=secret@example.invalid',phone:'javascript:alert(1)',address:'Синтетический адрес'});
 const d=await page('/delivery-payment'),c=await page('/contacts');
 assert.ok(d.html.includes('Синтетическая доставка')&&/&lt;script(?:&gt;|>)/.test(d.html));assert.ok(!d.html.includes('<script>window.__flowayXss=2</script>'));
 assert.ok(c.html.includes('Синтетические контакты')&&!c.html.includes('href="javascript:')&&!c.html.includes('href="mailto:x@example.invalid?'));assert.ok(!c.html.includes('Синтетическая доставка'));
 assert.ok(!d.html.includes('Синтетические контакты'));
 await settings('contacts',{name:'Синтетические контакты',email:'fixture@example.invalid',phone:'+70000000000',address:'Синтетический адрес'});
 const safe=await page('/contacts');assert.ok(safe.html.includes('href="mailto:fixture@example.invalid"')&&safe.html.includes('href="tel:+70000000000"'));
 console.log('PASS M2 real SSR, visible-only Cyrillic search/category/pagination, warm hide and sitemap, derivative, price, read-only info and safe SEO');
}
