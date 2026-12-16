import {boqSections,calculateBoq,eligibleWorkbookRows,type BoqDraft} from './boq-document.ts';
import {selectCostSource,investmentFields,linkedBoq,preliminaryRequired,distributionCostIncluded} from './investment.ts';

type D=Record<string,any>;
const equipment:Record<number,string>={21:'pv',22:'pv',23:'pv',24:'battery',25:'battery',28:'diesel'};
const valid=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const network=(id:number)=>id>=53&&id<=79;

// For mixed pricing, replace whole groups of equipment by the installed
// component price exactly once. Manual additions are outside template formulas.
function chargeBasis(row:number,full:boolean) {
  const ids:(number|string)[]=eligibleWorkbookRows(row);
  if(full)return ids;
  const parts=new Set<number|string>();
  for(const id of ids as number[]){
    if(equipment[id]){
      parts.add(equipment[id]);
      if(equipment[id]==='battery')parts.add('power');
    }else if(network(id)){
      // We cannot apportion the installation quote between network rows.
      // Include it only when the whole distribution subtotal is eligible.
      if(id===60)parts.add('grid');
    }else parts.add(id);
  }
  return [...parts];
}

export function manualItems(p:D):D[]{
  return Array.isArray(p.capex_lines)?p.capex_lines.filter((line:D)=>!line.boq_generated&&
    !(linkedBoq(p)&&p.boq_snapshot&&line.boq_row!=null)):[];
}

export function workbookCosts(p:D){
  const rows:D[]=[],issues:string[]=[];
  if(!linkedBoq(p))return {rows,issues};
  const d:BoqDraft=p.boq_document;
  if(!d?.lines||!boqSections.some(s=>!Array.isArray(d.enabledSections)||d.enabledSections.includes(s.id))){
    return {rows,issues:['Open the BoQ workbook and select the sections to use for CAPEX.']};
  }
  const full=p.boq_link==='full',currency=p.settings.base_currency;
  const fx=currency&&d.base===currency?1:currency&&d.second===currency&&valid(d.fx)&&d.fx>0?d.fx:null;
  if(!fx||!/^[A-Z]{3}$/.test(d.base))issues.push('Use the calculation currency as the workbook reference, or as the second currency with a valid exchange rate.');
  const active=(id:string)=>!Array.isArray(d.enabledSections)||d.enabledSections.includes(id);
  const computed=calculateBoq(d).rows;
  for(const section of boqSections){
    if(!active(section.id))continue;
    for(const item of section.items){
      const {row,code}=item,source=d.lines[row],core=equipment[row];
      if(!full&&(core||network(row)))continue;
      if(network(row)&&!distributionCostIncluded(p))continue;
      if(!source){issues.push('Complete the missing workbook item '+code+'.');continue;}
      const component=core||(row===85?'pv':network(row)?'grid':'other');
      const enabled=p.boq_choices?.[row]?.enabled!==false;
      const percent=row>=99,unit=!!core&&row!==24||row===85;
      const raw=percent?source.qty:row===85?(active('A.2')&&valid(d.spares)&&valid(d.lines[21]?.rate)?d.lines[21].rate!*d.spares/100:0):source.rate;
      if(raw===0)continue;
      let rate=valid(raw)?percent?raw:fx?raw*fx:null:null;
      if(row===28&&rate!=null){
        const pf=p.settings.diesel_pf;
        if(!valid(pf)||pf<=0||pf>1){
          if(enabled)issues.push('Enter the generator power factor in Project setup to convert the kVA price to kW.');
          rate=null;
        }else rate/=pf;
      }
      if(enabled&&unit&&source.unit!==item.unit&&!(component==='pv'&&source.unit==='kWp'))
        issues.push(code+' requires a unit price per '+item.unit+' in the workbook. Restore the unit or turn off Use.');
      if(enabled&&!valid(raw))issues.push('Enter a non-negative '+(percent?'percentage':'price')+' for '+code+' in the workbook.');
      if(enabled&&!percent&&!unit&&!valid(source.qty)&&![68,69].includes(row))issues.push('Enter a valid quantity for '+code+'.');
      if(enabled&&[68,69].includes(row)&&!(row===68?[61]:[62,63,64]).every(i=>valid(d.lines[i]?.qty)))issues.push('Complete the network quantities used by '+code+'.');
      if(enabled&&!source.description?.trim())issues.push('Enter a description for '+code+'.');
      const name=source.description===item.description?item.label:source.description||item.label;
      rows.push({id:'workbook-'+row,boq_row:row,boq_generated:true,label:code+' · '+name,component,
        basis:percent?'percent':unit?'unit':'fixed',quantity:unit||percent?1:computed[row].qty,rate,
        enabled,include_in_budget:p.boq_choices?.[row]?.include_in_budget!==false,
        ...(percent?{boq_basis:chargeBasis(row,full)}:{})});
    }
  }
  if(active('C.1')&&active('A.2')&&!valid(d.spares))issues.push('Enter a valid spare module percentage in C.1.');
  if(full){
    for(const [key,name] of [['pv','PV (A.2.1–3)'],['battery','BESS (A.2.5)'],['diesel','generator (A.2.8)']]){
      if(preliminaryRequired(p,'capex_'+key)&&!rows.some(r=>r.enabled&&r.component===key&&r.basis==='unit'&&r.boq_row!==85&&r.rate>0))
        issues.push('Enter a unit price for '+name+' in the Generation system section and enable it in CAPEX breakdown.');
    }
  }
  return {rows,issues};
}

/** Rebuild the calculation copy from source prices. Never append a second
 * copy when a saved run is reopened or a selected design is promoted. */
export function prepareWorkbookCosts(p:D) {
  if(!linkedBoq(p)){
    delete p.boq_document;
    delete p.boq_choices;
    if(p.capex_lines?.some((l:D)=>l.boq_generated))p.capex_lines=manualItems(p);
    return;
  }
  const {rows}=workbookCosts(p);
  p.capex_lines=[...manualItems(p),...rows];
  if(p.boq_link==='full')for(const field of investmentFields)p.settings[field.key]=0;
}

// Copy editable lines, including percentage bases, without a live workbook link.
export function copyWorkbookPrices(p:D):{project?:D;error?:string}{
  const source=selectCostSource(p,'full');
  const {rows,issues}=workbookCosts(source);
  if(issues.length)return {error:issues.join(' ')};
  if(!rows.length)return {error:'Enter prices in the BoQ workbook first.'};
  const next=selectCostSource(p,'standalone');
  const manual=manualItems(next).filter(line=>line.boq_row==null);
  const copies=rows.map(row=>{
    const copy={...row};
    delete copy.boq_generated;
    return copy;
  });
  for(const field of investmentFields){
    if(p.boq_link==='full'||(field.component!=='other'&&copies.some(row=>row.component===field.component&&row.enabled&&row.boq_row!==85))||next.settings[field.key]==null)
      next.settings[field.key]=0;
  }
  next.capex_lines=[...manual,...copies];
  next.boq_snapshot='full';
  next.boq_requested=true;
  delete next.boq_link;
  return {project:next};
}
