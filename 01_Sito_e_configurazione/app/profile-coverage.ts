import {profileTimestamp} from './profile-time.ts';
type D=Record<string,any>;
export function profileCoverage(p:D){
 const step=Number(p.settings.step),stepValid=[.25,.5,1].includes(step);
 const groups=new Map<string,{count:number,first:number,last:number,missing:boolean,gaps:boolean}>();
 for(const r of p.profiles){
  const key=String(r.profile||'Unnamed'),stamp=profileTimestamp(r.timestamp),group=groups.get(key);
  if(!group)groups.set(key,{count:1,first:stamp,last:stamp,missing:!Number.isFinite(stamp),gaps:false});
  else{group.count++;group.missing ||= !Number.isFinite(stamp);group.gaps ||= stamp-group.last!==step*3600000;group.last=stamp;}
 }
 const patterns=new Map<string,D>();
 for(const pattern of p.profile_patterns||[])if(!patterns.has(pattern.profile))patterns.set(pattern.profile,pattern);
 return Array.from(groups,([profile,group])=>{
  const hours=stepValid?group.count*step:null,missing=group.missing,gaps=!missing&&group.gaps;
  const first=new Date(group.first),end=new Date(first);end.setUTCFullYear(end.getUTCFullYear()+1);
  const fullYear=stepValid&&!missing&&!gaps&&end.getUTCDate()===first.getUTCDate()&&end.getTime()===group.last+step*3600000;
  const leap=fullYear&&hours===8784;
  const saved=patterns.get(profile);
  return {profile,rows:group.count,hours,sourceHours:saved&&stepValid?saved.rows.length*step:null,missing,gaps,fullYear,leap,ok:fullYear&&(hours===8760||leap)};
 });
}
