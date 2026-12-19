// Bound all address jobs equally. Defer execution to the next event-loop turn,
// never await eligibility/delivery from the HTTP request. No unbounded queue,
// public admission result, or retained request-scoped container.
export function boundedStaffDispatch(concurrency:number,capacity:number,onError:()=>void){
  const queue:{run:()=>Promise<void>;until:number}[]=[];
  let active=0,scheduled=false;
  function drain(){
    scheduled=false;
    while(active<concurrency&&queue.length){
      const job=queue.shift()!;
      if(job.until<=Date.now())continue;
      active++;
      void Promise.resolve().then(job.run).catch(onError).finally(()=>{active--;schedule()});
    }
  }
  function schedule(){if(!scheduled){scheduled=true;setImmediate(drain)}}
  return (run:()=>Promise<void>):void=>{
    if(queue.length+active>=capacity)return;
    queue.push({run,until:Date.now()+60_000});schedule();
  };
}
