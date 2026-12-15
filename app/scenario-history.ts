type Row=Record<string,any>;
type Scope={row?:Row};
type Checkpoint={label:string,id:string,date:string};

// One version when editing starts in a scenario, even when a controlled
// input emits a change for each keystroke. A structural edit is a new action.
export function scenarioCheckpoint(scope:Scope,previous:Row,next:Row):Checkpoint|undefined{
  if(!previous.analysis_workspace?.enabled||!next.analysis_workspace?.enabled){
    scope.row=undefined;
    return;
  }
  const before=previous.scenarios,after=next.scenarios;
  const title=previous.settings.name||'Unnamed project';
  let action:string;
  if(previous.settings.study!==next.settings.study)action='switching study mode';
  else if(before.length!==after.length)action=after.length<before.length?'removing a scenario':'adding scenarios';
  else{
    if(before===after)return;
    const index=before.findIndex((row:Row,i:number)=>row!==after[i]&&JSON.stringify(row)!==JSON.stringify(after[i]));
    if(index<0)return;
    const continuing=scope.row===before[index];
    scope.row=after[index];
    if(continuing)return;
    action='editing '+(before[index].name||'scenario '+(index+1));
    return {id:crypto.randomUUID(),date:new Date().toISOString(),label:'Before '+action+' · '+title};
  }
  scope.row=undefined;
  return {id:crypto.randomUUID(),date:new Date().toISOString(),label:'Before '+action+' · '+title};
}
