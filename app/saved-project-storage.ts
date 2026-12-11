type SavedProject=Record<string,any>;

function checkSelection(items:SavedProject[],projectActive:boolean){
  if(!Array.isArray(items)||!items.length)throw new Error('Select a saved project first.');
  const ids=new Set<string>();
  for(const item of items){
    const id=item?.id;
    if(typeof id!=='string'||!id.trim()||ids.has(id))
      throw new Error('The selection is invalid. Refresh the list and try again.');
    if(projectActive&&id==='__draft__')
      throw new Error('Return Home before deleting your working draft.');
    ids.add(id);
  }
}

// A single transaction covers the whole selection. Only resolve after the
// transaction commits, including when an earlier write succeeded individually.
function updateSaved(db:IDBDatabase,operation:'delete'|'restore',items:SavedProject[]):Promise<SavedProject[]>{
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('projects','readwrite');
    const store=tx.objectStore('projects');
    const removed:SavedProject[]=[];
    const failure=operation==='delete'
      ?'Could not delete the selected projects. No changes were made.'
      :'Could not restore the projects. Check browser storage and try again.';
    let reason='';
    tx.oncomplete=()=>resolve(removed);
    tx.onabort=()=>{
      if(operation==='restore'&&tx.error?.name==='ConstraintError')
        reason='A newer save already exists. Nothing was overwritten. Refresh the list to see it.';
      reject(new Error(reason||failure));
    };
    try{
      for(const item of items){
        if(operation==='restore'){
          // add() aborts this batch if an ID, particularly the draft, is in use.
          store.add(item);
          continue;
        }
        const {id,date,saved_at}=item;
        const read=store.get(id);
        read.onsuccess=()=>{
          const current=read.result;
          // Named versions have unique IDs. The draft ID is reused for each save.
          if(!current||current.id!==id||current.date!==date||current.saved_at!==saved_at||
              (id==='__draft__'&&!date&&!saved_at)){
            reason='A selected project changed or is no longer available. Refresh the list and try again.';
            tx.abort();
            return;
          }
          try{
            removed.push(current);
            store.delete(id);
          }catch{
            tx.abort();
          }
        };
      }
    }catch{
      // Synchronous errors (e.g. cloning an invalid snapshot) must also roll back.
      tx.abort();
    }
  });
}

export async function deleteSavedProjects(db:IDBDatabase,items:SavedProject[],projectActive:boolean):Promise<SavedProject[]>{
  checkSelection(items,projectActive);
  return updateSaved(db,'delete',items);
}

export async function restoreSavedProjects(db:IDBDatabase,items:SavedProject[]):Promise<void>{
  checkSelection(items,false);
  await updateSaved(db,'restore',items);
}
