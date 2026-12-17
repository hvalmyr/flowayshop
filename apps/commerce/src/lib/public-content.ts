import type {MedusaRequest,MedusaResponse} from '@medusajs/framework/http';
import {flowayDb} from './floway-db';
import {readSetting,type ContactsSettings} from './core-settings';
// These two keys are the explicitly public presentation settings. No generic
// settings reader, version/audit/staff fields, delivery quotes or write route.
export async function publicContacts(req:MedusaRequest,res:MedusaResponse){
  res.setHeader('Cache-Control','no-store');
  try{const setting=await readSetting(flowayDb(req.scope),'contacts');const v=setting?.value as ContactsSettings|undefined;
    res.json({content:v?{name:v.name,email:v.email,phone:v.phone,address:v.address}:null});
  }catch{res.status(503).json({message:'Content unavailable'})}
}
export async function publicDeliveryPayment(req:MedusaRequest,res:MedusaResponse){
  res.setHeader('Cache-Control','no-store');
  try{const setting=await readSetting(flowayDb(req.scope),'delivery_payment_page');const v=setting?.value as {text:string}|undefined;res.json({content:v?{text:v.text}:null});}
  catch{res.status(503).json({message:'Content unavailable'})}
}
