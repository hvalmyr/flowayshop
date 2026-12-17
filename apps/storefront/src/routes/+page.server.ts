import {categories,products,noStore,unavailable} from '../lib/server/store';
import type {PageServerLoad} from './$types';
export const load:PageServerLoad=async({setHeaders})=>{noStore(setHeaders);try{const fence={};const tree=await categories(fence),listing=await products({limit:8},fence);return {categories:tree,products:listing.items};}catch{return unavailable()}};
