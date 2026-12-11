import test from 'node:test';
import assert from 'node:assert/strict';
import {deleteSavedProjects,restoreSavedProjects} from '../app/saved-project-storage.ts';

const version=(id,date='2026-12-11T12:01:01Z')=>({
  id,date,saved_at:date,project:{settings:{name:'Same display name'}},result:{amount:23}
});

// Simulate the request queue and commit boundary of one IndexedDB transaction.
function database(rows,failDelete){
  const db={
    data:new Map(rows.map(row=>[row.id,row])),writes:0,
    transaction(name,mode){
      assert.equal(name,'projects');
      assert.equal(mode,'readwrite');
      db.writes++;
      const work=new Map(db.data),queue=[];
      function request(run){
        const r={};
        queue.push(()=>{r.result=run();r.onsuccess?.();});
        return r;
      }
      const store={
        get:id=>request(()=>structuredClone(work.get(id))),
        delete:id=>request(()=>{
          if(id===failDelete)throw new Error('Storage unavailable');
          work.delete(id);
        }),
        add:item=>{
          const copy=structuredClone(item);
          return request(()=>{
            if(work.has(copy.id))throw new DOMException('Key in use','ConstraintError');
            work.set(copy.id,copy);
          });
        }
      };
      let aborted=false;
      const tx={
        objectStore(key){assert.equal(key,name);return store;},
        abort(){aborted=true;}
      };
      queueMicrotask(()=>{
        try{
          while(queue.length&&!aborted)queue.shift()();
        }catch(error){tx.error=error;aborted=true;}
        if(aborted)tx.onabort();
        else{db.data=work;tx.oncomplete();}
      });
      return tx;
    }
  };
  return db;
}

test('deletes by ID, keeps namesakes and restores the full records in one batch',async()=>{
  const rows=[version('a'),version('b'),version('c'),version('__draft__')];
  const db=database(rows);
  const selected=[rows[0],rows[2]].map(({id,date,saved_at})=>({id,date,saved_at}));
  const removed=await deleteSavedProjects(db,selected,true);
  assert.deepEqual([...db.data.values()],[rows[1],rows[3]]);
  assert.equal(db.writes,1);
  assert.deepEqual(removed,[rows[0],rows[2]]);
  await restoreSavedProjects(db,removed);
  assert.equal(db.writes,2);
  assert.deepEqual(db.data,new Map(rows.map(r=>[r.id,r])));
});

test('invalid IDs, repeated IDs, empty lists and active drafts fail before any write',async()=>{
  const a=version('a'),draft=version('__draft__'),db=database([a,draft]);
  for(const rows of [[],[null],[{}],[{id:' '}],[a,a],[a,draft]]){
    await assert.rejects(deleteSavedProjects(db,rows,true));
  }
  assert.equal(db.writes,0);
  assert.deepEqual([...db.data.values()],[a,draft]);
});

test('a missing save or a draft updated after listing cancels the entire deletion',async()=>{
  const a=version('a'),draft=version('__draft__'),db=database([a,draft]);
  for(const stale of [version('gone'),{...draft,date:'older'},{...draft,saved_at:'older'}]){
    await assert.rejects(deleteSavedProjects(db,[a,stale],false),/Refresh/);
    assert.deepEqual([...db.data.values()],[a,draft]);
  }
});

test('a failed write rolls back earlier deletes and undo cannot overwrite a newer draft',async()=>{
  const a=version('a'),draft=version('__draft__'),db=database([a,draft],'__draft__');
  await assert.rejects(deleteSavedProjects(db,[a,draft],false),/No changes/);
  assert.deepEqual([...db.data.values()],[a,draft]);
  const ready=database([a,draft]);
  const removed=await deleteSavedProjects(ready,[a,draft],false);
  assert.equal(ready.data.size,0);
  const newer=version('__draft__','2026-12-12T01:02:03Z');
  ready.data.set(newer.id,newer);
  await assert.rejects(restoreSavedProjects(ready,removed),/Nothing was overwritten/);
  assert.deepEqual([...ready.data.values()],[newer]);
});

test('synchronous storage errors during undo also abort earlier writes',async()=>{
  const db=database([]);
  await assert.rejects(restoreSavedProjects(db,[version('a'),{id:'b',bad:()=>{}}]),/Could not restore/);
  assert.equal(db.data.size,0);
});
