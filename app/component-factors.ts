import {componentSelected,featureEnabled} from './system-options.ts';

type D=Record<string,any>;
export const factorKinds=['om_factor','replacement_factor'] as const;
export type FactorKind=typeof factorKinds[number];
export const factorLabels={om_factor:'O&M factor',replacement_factor:'Replacement factor'};
export const factorComponents=[
  {id:'pv',label:'Solar PV'},
  {id:'battery',label:'Battery energy'},
  {id:'power',label:'Battery power / PCS'},
  {id:'diesel',label:'Diesel generator'},
  {id:'grid',label:'Grid & distribution'},
] as const;

export function factorKey(kind:FactorKind,component:string){
  return component?kind+'_'+component:kind;
}
export const factorNames=new Map(factorComponents.flatMap(({id,label})=>
  factorKinds.map(kind=>[factorKey(kind,id),label+' · '+factorLabels[kind]] as const)
));

/** Keep previously entered factors accessible after switching equipment off.
 * A factor can affect both retained assets and the reference case. */
export function factorRows(p:D){
  return factorComponents.filter(({id})=>componentSelected(p,id)||componentSelected(p,id,'bau_components')||
    id==='grid'&&featureEnabled(p,'distribution')||
    p.years.some((y:D)=>factorKinds.some(kind=>Object.hasOwn(y,factorKey(kind,id)))));
}
export function factorVaries(years:D[],key:string){
  return years.some(y=>y[key]!==years[0]?.[key]);
}
export function effectiveFactor(y:D,kind:FactorKind,id:string){
  const key=factorKey(kind,id);
  return Object.hasOwn(y,key)?y[key]:y[kind];
}

/** Missing overrides inherit that year's default. A stored zero is intentional.
 * Base multipliers remain mandatory. The UI validates incomplete values. */
export function updateFactor(p:D,kind:FactorKind,id:string,value:number|string|null,index?:number):D{
  const key=factorKey(kind,id);
  const years=p.years.map((y:D,i:number)=>{
    if(index!==undefined&&index!==i)return y;
    const next={...y};
    if(id&&value===null)delete next[key];
    else next[key]=value;
    return next;
  });
  const next={...p,years};
  if(index===undefined&&p.annual_custom_fields?.includes(key))
    return {...next,annual_custom_fields:p.annual_custom_fields.filter((k:string)=>k!==key)};
  return next;
}
