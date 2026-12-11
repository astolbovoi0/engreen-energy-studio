import {strFromU8,strToU8,unzipSync,zipSync} from 'fflate';
import {boqSections,calculateBoq,type BoqDraft} from './boq-document.ts';

// User input is always inline text, never a formula or a shared-string index.
function xmlText(value:string) {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'')
    .replace(/_(?=x[0-9a-f]{4}_)/gi,'_x005F_')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
function height(text:string,width:number,lineHeight:number,min:number) {
  const count=text.split(/\r\n|\r|\n/).reduce((n,line)=>n+Math.max(1,Math.ceil(line.length/width)),0);
  return Math.min(409,Math.max(min,count*lineHeight+5));
}

/** Fill the bundled, anonymous single-sheet layout. Use the same model for
 * Excel formulas, cached values and the on-screen preview. */
export function boqExcel(d:BoqDraft,template:Uint8Array):Uint8Array {
  const {rows,formulas,errors}=calculateBoq(d);
  if(errors.length)throw new Error(errors.join(' '));
  const files=unzipSync(template);
  const path='xl/worksheets/sheet1.xml';
  if(!files[path])throw new Error('The BoQ template is unavailable.');
  const values:Record<string,string|number>={
    B3:d.title,D4:d.location,E6:d.spares!/100,G6:d.second+' / '+d.base,H6:d.fx!,
    F8:'Rate ('+d.base+')',G8:'Total ('+d.base+')',H8:'Total ('+d.second+')',
  };
  const heights:Record<string,number>={3:height(d.title,86,21,29),4:height(d.location,67,17,22)};
  for(const section of boqSections)for(const {row} of section.items){
    const {description,unit}=d.lines[row];
    heights[row]=Math.max(height(description,55,15,20),height(unit,8,15,20));
    values['C'+row]=description;
    values['D'+row]=unit;
    values['E'+row]=rows[row].qty/(row>=99?100:1);
    values['F'+row]=rows[row].rate;
  }
  for(const [row,amounts] of Object.entries(rows)){
    values['G'+row]=amounts.total;
    values['H'+row]=amounts.converted;
  }
  // Only populated cells of our versioned layout have the r, s and t attributes.
  // A template change that drops a required field must fail visibly.
  const sheet=strFromU8(files[path])
    .replace(/<x:row r="(\d+)" ht="[^"]+"/g,(match,row:string)=>
      heights[row]?'<x:row r="'+row+'" ht="'+heights[row]+'"':match)
    .replace(/<x:c r="([A-H]\d+)" s="(\d+)" t="[^"]+">[\s\S]*?<\/x:c>/g,
      (match,ref:string,style:string)=>{
        if(!Object.hasOwn(values,ref))return match;
        const v=values[ref];
        delete values[ref];
        const start='<x:c r="'+ref+'" s="'+style+'" t="';
        if(typeof v==='string')return start+'inlineStr"><x:is><x:t xml:space="preserve">'+xmlText(v)+'</x:t></x:is></x:c>';
        const f=formulas[ref];
        return start+'n">'+(f?'<x:f>'+f+'</x:f>':'')+'<x:v>'+v+'</x:v></x:c>';
      });
  if(Object.keys(values).length)throw new Error('Unexpected BoQ layout at '+Object.keys(values)[0]);
  files[path]=strToU8(sheet);
  return zipSync(files,{level:6});
}
