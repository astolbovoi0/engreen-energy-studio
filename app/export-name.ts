type Row=Record<string,any>;
type FileType='xlsx'|'zip'|'json'|'csv'|'pdf';

// Preserve international names, remove path separators and other unsafe
// characters, and leave room for the extension even on UTF-8 filesystems.
function segment(value:unknown){
  const clean=String(value??'').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}-]+/gu,'_').replace(/^[-_]+|[-_]+$/g,'');
  let result='',bytes=0;
  for(const char of clean){
    const n=char.codePointAt(0)!;
    bytes+=n<128?1:n<2048?2:n<65536?3:4;
    if(bytes>54)break;
    result+=char;
  }
  return result.replace(/[-_]+$/g,'');
}
export function exportName(project:Row,kind:string,type:FileType,scenario?:string,date=new Date()){
  const pad=(n:number)=>String(n).padStart(2,'0');
  const stamp=date.getFullYear()+pad(date.getMonth()+1)+pad(date.getDate())+'_'+pad(date.getHours())+pad(date.getMinutes())+pad(date.getSeconds());
  const name=segment(project.settings?.name)||'Project';
  return ['Engreen',name,segment(scenario),segment(kind)||'Report',stamp].filter(Boolean).join('_')+'.'+type;
}

// Full run exports include every scenario, regardless of the one on screen.
export function runScope(run:Row):string{
  return run.results.length===1 ? run.results[0].name : 'All scenarios';
}
