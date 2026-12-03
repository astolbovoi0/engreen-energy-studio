import {componentSelected} from './system-options';
import {keepReference,referenceSizes,optimizedAddition,sizingBreakdown} from './existing-assets';
import './system-overview.css';

type D=Record<string,any>;
type Size={value:string;mode:string;detail:string;path:string};
const units:D={pv:'kWp',battery:'kWh',power:'kW',diesel:'kW',grid:'kW'};
const quantity=(value:any):number|null=>value===null||value===undefined||typeof value==='boolean'||String(value).trim()===''||!Number.isFinite(Number(value))||Number(value)<0?null:Number(value);
const number=(value:number)=>value.toLocaleString('en-GB',{maximumFractionDigits:3});

function size(project:D,key:string):Size {
  const component=project.components?.[key]||{},unit=units[key],retention=keepReference(project),reference=retention?referenceSizes(project)[key]:0;
  if(optimizedAddition(project,key)){
    const min=quantity(component.min),max=quantity(component.max);
    return {value:min===null||max===null||min>max?'To define':`${number(min)}–${number(max)} ${unit}`,mode:'To optimize',detail:retention&&reference>0?`${number(reference)} ${unit} retained; range is new capacity`:'Optimization range',path:`components.${key}.min`};
  }
  const fixed=quantity(component.fixed),retained=fixed===null?0:sizingBreakdown(project).retained[key];
  return {value:fixed===null?'To define':`${number(fixed)} ${unit}`,mode:'Fixed size',detail:retained>0?`Final total, including ${number(retained)} ${unit} retained`:'Final installed total',path:`components.${key}.fixed`};
}

function pcs(project:D):string {
  if(project.settings.power_mode!=='C-rate'){
    const configured=size(project,'power');
    return `PCS: ${configured.value} · ${configured.mode.toLowerCase()}${optimizedAddition(project,'power')&&keepReference(project)?' (new capacity)':''}`;
  }
  const rate=quantity(project.settings.c_rate),battery=project.components?.battery||{};
  if(rate===null)return 'PCS: To define the C-rate';
  if(optimizedAddition(project,'battery')){
    const min=quantity(battery.min),max=quantity(battery.max),reference=keepReference(project)?referenceSizes(project).battery:0;
    return min===null||max===null||min>max?'PCS: Derived from battery size and C-rate':`PCS: ${number((reference+min)*rate)}–${number((reference+max)*rate)} kW total · ${number(rate)}C`;
  }
  const fixed=quantity(battery.fixed);
  return fixed===null?'PCS: Derived from battery size and C-rate':`PCS: ${number(fixed*rate)} kW · ${number(rate)}C`;
}

export default function SystemOverview({project,onOpen}:{project:D;onOpen:(page:string,path?:string)=>void}){
  const equipment=[{key:'pv',label:'Solar PV',symbol:'PV'},{key:'battery',label:'Battery storage',symbol:'BESS'},{key:'diesel',label:'Diesel generator',symbol:'DG'},{key:'grid',label:'Grid connection',symbol:'GRID'}].filter(item=>componentSelected(project,item.key));
  const profiles=new Set((project.profiles||[]).map((row:D)=>String(row.profile||'').trim()).filter(Boolean)).size;
  return <section className="card system-overview" aria-labelledby="system-overview-heading">
    <h2 id="system-overview-heading">Your energy system</h2>
    <p>Select a component to review its inputs.</p>
    <div className="system-overview-diagram">
      {equipment.length>0?<div className="system-overview-equipment" data-count={equipment.length}>{equipment.map(item=>{
        const configured=size(project,item.key);
        return <button type="button" className="system-overview-node" data-component={item.key} key={item.key} onClick={()=>onOpen('Components',configured.path)} aria-label={`Review ${item.label} inputs`}>
          <span className="system-overview-node-top"><span className="system-overview-symbol" aria-hidden="true">{item.symbol}</span><span className="system-overview-mode">{configured.mode}</span></span>
          <span className="system-overview-label">{item.label}</span>
          <strong className="system-overview-value">{configured.value}</strong>
          <span className="system-overview-detail">{configured.detail}</span>
          {item.key==='battery'&&<span className="system-overview-pcs">{pcs(project)}</span>}
          {item.key==='grid'&&<span className="system-overview-detail">Import capacity</span>}
        </button>;
      })}</div>:<div className="system-overview-empty"><p>Choose the equipment that will supply your loads.</p><button type="button" onClick={()=>onOpen('Project','configuration.components')}>Choose components</button></div>}
      <div className="system-overview-bus"><span>Electricity bus</span></div>
      <div className="system-overview-demand"><button type="button" className="system-overview-load" onClick={()=>onOpen('Load profiles')} aria-label="Review load profiles">
        <span className="system-overview-label">Electricity demand</span>
        <strong className="system-overview-value">{profiles?`${profiles} load ${profiles===1?'profile':'profiles'}`:'To define'}</strong>
        <span className="system-overview-detail">Consumption and its time profile</span>
      </button></div>
    </div>
    <div className="system-overview-actions"><button type="button" onClick={()=>onOpen('Project','configuration.components')}>Edit included components</button><button type="button" onClick={()=>onOpen('Supply')}>Review operating rules</button></div>
  </section>;
}
