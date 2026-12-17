import {error} from '@sveltejs/kit';
import {categories,products,noStore,unavailable,pageSize} from '../../lib/server/store';
import {categoryId} from '../../lib/catalog';
import type {PageServerLoad} from './$types';
export const load:PageServerLoad=async({url,setHeaders})=>{
  noStore(setHeaders);
  const selected=url.searchParams.get('category')??'',raw=url.searchParams.get('page')??'1';
  if(selected&&!categoryId(selected))error(404,'Категория не найдена');
  if(!/^[1-9][0-9]{0,2}$/.test(raw)||Number(raw)>417)error(404,'Страница не найдена');
  const q=(url.searchParams.get('q')??'').trim();
  if(q.length>120||/[\u0000-\u001f\u007f]/u.test(q))error(400,'Некорректный запрос');
  const page=Number(raw);const fence={};let tree;try{tree=await categories(fence)}catch{return unavailable()}
  if(selected&&!tree.some(c=>c.id===selected))error(404,'Категория не найдена');
  try{const result=await products({offset:(page-1)*pageSize,category:selected?[selected,...tree.filter(c=>c.parentId===selected).map(c=>c.id)]:undefined,q},fence);return {categories:tree,selected,products:result.items,count:result.count,page,pageSize,q}}catch{return unavailable()}
};
