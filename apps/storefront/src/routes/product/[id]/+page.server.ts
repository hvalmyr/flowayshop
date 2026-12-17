import {error} from '@sveltejs/kit';
import {detail,noStore,unavailable} from '../../../lib/server/store';
import type {PageServerLoad} from './$types';
export const load:PageServerLoad=async({params,setHeaders})=>{noStore(setHeaders);let product;try{product=await detail(params.id)}catch{return unavailable()}if(!product)error(404,'Товар не найден');return {product}};
