import {deliveryPayment} from '../../lib/server/content';
import {noStore,unavailable} from '../../lib/server/store';
import type {PageServerLoad} from './$types';
export const load:PageServerLoad=async({setHeaders})=>{noStore(setHeaders);try{return {content:await deliveryPayment()}}catch{return unavailable()}};
