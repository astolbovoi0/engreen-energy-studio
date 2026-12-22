/** Finance settings live on the saved project. Only annual multipliers affect dispatch inputs. */
type RecordData=Record<string,any>;

const factorPattern=/^(?:(?:grid|export|unserved)_factor|revenue_multiplier|(?:om|replacement)_factor(?:_(?:pv|battery|power|diesel|grid))?)$/;
export function isFinanceMultiplier(key:string){return factorPattern.test(key);}
export function multiplierTarget(target:string){
  const parts=target.split('.');
  return parts[0]==='years'&&isFinanceMultiplier(parts[2]);
}

export function customFactors(p:RecordData){
  return (p.years||[]).some((row:RecordData)=>Object.entries(row)
    .some(([key,value])=>isFinanceMultiplier(key)&&value!==1&&value!==undefined)) ||
    (p.annual_custom_fields||[]).some(isFinanceMultiplier) ||
    (p.scenarios||[]).some((c:RecordData)=>(c.changes||[]).some((v:RecordData)=>multiplierTarget(String(v.target))));
}

export function advancedFinance(p:RecordData):boolean{
  const mode=p.financial_analysis?.mode;
  // Do not silence a multiplier from a project created before the selector existed.
  return mode==='advanced'||(mode!=='basic'&&customFactors(p));
}

export function pickFinanceMode(p:RecordData,mode:'basic'|'advanced'){
  return {...p,financial_analysis:{...p.financial_analysis,mode}};
}

/** Prepare a calculation copy. Never replace the schedules saved in the project editor. */
export function activeFinanceInputs(p:RecordData):RecordData{
  if(p.financial_analysis?.mode!=='basic'||!customFactors(p))return p;
  const years=p.years.map((row:RecordData)=>{
    const y={...row};
    for(const k of Object.keys(row)){
      if(!isFinanceMultiplier(k))continue;
      if(/^(om|replacement)_factor_/.test(k))delete y[k];
      else y[k]=1;
    }
    return y;
  });
  const clean=(list:RecordData[])=>list.filter(c=>!multiplierTarget(String(c.target)));
  return {...p,years,
    annual_custom_fields:(p.annual_custom_fields||[]).filter((k:string)=>!isFinanceMultiplier(k)),
    scenarios:p.scenarios.map((c:RecordData)=>({...c,changes:clean(c.changes||[]),
      ...(c.entered_changes?{entered_changes:clean(c.entered_changes)}:{})}))};
}
