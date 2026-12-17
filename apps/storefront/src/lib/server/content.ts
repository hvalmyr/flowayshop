import {json} from './store';
import {record} from '../catalog';
function text(v:unknown,max:number):string{if(typeof v!=='string'||v.length>max)throw new Error('Invalid content');return v}
export async function contacts(){const data=await json('/floway/content/contacts');if(data?.content===null)return null;const c=record(data?.content);return {name:text(c.name,200),email:text(c.email,254),phone:text(c.phone,40),address:text(c.address,1000)}}
export async function deliveryPayment(){const data=await json('/floway/content/delivery-payment');if(data?.content===null)return null;return {text:text(record(data?.content).text,20000)}}
