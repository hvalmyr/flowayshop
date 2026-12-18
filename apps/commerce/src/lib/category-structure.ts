// Validate the proposed parent against an authoritative, complete snapshot.
// All callers must serialize category mutations using the existing catalog boundary.
export type CategoryLink=Readonly<{id:string;parent_category_id:string|null}>;
export function categoryParentAllowed(categories:readonly CategoryLink[],id:string|null,parent:unknown):boolean{
  const byId=new Map<string,CategoryLink>();
  for(const category of categories){
    if(byId.has(category.id))return false;
    byId.set(category.id,category);
  }
  if(id!==null&&!byId.has(id))return false;
  if(parent===null)return true;
  if(typeof parent!=='string'||!/^pcat_[A-Za-z0-9]+$/.test(parent)||parent===id)return false;
  const target=byId.get(parent);
  if(!target||target.parent_category_id!==null)return false;
  // A category with children cannot itself become a child. This also rejects
  // moving a root under its own descendants or creating a third level.
  return id===null||!categories.some(c=>c.parent_category_id===id);
}
