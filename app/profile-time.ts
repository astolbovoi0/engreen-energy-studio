/** Parse local interval timestamps without allowing Date's calendar normalization. */
export function profileTimestamp(value:unknown):number {
  const text=String(value),parts=text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?$/);
  if(!parts||Number(parts[1])<1)return NaN;
  const time=Date.parse(text.replace(' ','T')+'Z');if(!Number.isFinite(time))return NaN;
  const date=new Date(time),actual=[date.getUTCFullYear(),date.getUTCMonth()+1,date.getUTCDate(),date.getUTCHours(),date.getUTCMinutes(),date.getUTCSeconds()];
  const expected=parts.slice(1,7).map(part=>Number(part||0));
  return actual.every((part,index)=>part===expected[index])?time:NaN;
}
