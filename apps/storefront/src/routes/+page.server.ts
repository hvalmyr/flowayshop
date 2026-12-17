import {categories,products,noStore,unavailable} from '$lib/server/store';
import type {PageServerLoad} from './$types';
export const load:PageServerLoad=async({setHeaders})=>{noStore(setHeaders);try{const [tree,listing]=await Promise.all([categories(),products({limit:8})]);return {categories:tree,products:listing.items};}catch{return unavailable()}};
