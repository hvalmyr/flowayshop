import type {ICustomerModuleService,MedusaContainer} from '@medusajs/framework/types';
import {Modules} from '@medusajs/framework/utils';
import {flowayDb,rows} from './floway-db';
type Account={id:string;email:string;name:string;phone:string};
// Only a verified Floway account can call this server-side function. Recover an
// interrupted native create by its server-owned marker; never adopt by email alone.
export async function ensureCustomer(scope:MedusaContainer,account:Account):Promise<string>{
  const db=flowayDb(scope),customers=scope.resolve<ICustomerModuleService>(Modules.CUSTOMER);
  return db.transaction(async trx=>{
    await trx.raw('select pg_advisory_xact_lock(hashtext(?),5)',[account.id]);
    const [linked]=await rows<{customer_id:string}>(trx,'select customer_id from floway_core.customer_link where account_id=?',[account.id]);
    if(linked){
      const customer=await customers.retrieveCustomer(linked.customer_id);
      if(customer.metadata?.floway_account_id!==account.id||customer.email!==account.email||!customer.has_account)throw new Error('Customer association mismatch');
      return customer.id;
    }
    const matches=await customers.listCustomers({email:account.email,has_account:true},{take:2});
    if(matches.length>1||matches.some(c=>c.metadata?.floway_account_id!==account.id))throw new Error('Customer association requires reconciliation');
    const customer=matches[0]??await customers.createCustomers({email:account.email,first_name:account.name,phone:account.phone,has_account:true,metadata:{floway_account_id:account.id}});
    await trx.raw('insert into floway_core.customer_link(account_id,customer_id) values(?,?)',[account.id,customer.id]);
    return customer.id;
  });
}
