type Row=Record<string,any>;
type Point={index:number;value:number};

/** Keep extrema in their original chronological order. This limits SVG size,
 * not the number of simulated/exported intervals or the visible time range. */
export function chartSeries(rows:Row[],series:Row[],pointLimit=1000){
  const limit=Math.max(4,Math.floor(pointLimit));
  let min=0,max=1;
  const data=series.map((item):Row&{points:Point[]}=>{
    const values=rows.map(row=>{const value=Number(row[item.key]);return Number.isFinite(value)?value:0;});
    for(const value of values){if(value<min)min=value;if(value>max)max=value;}
    const points:Point[]=[];
    if(values.length<=limit){for(let index=0;index<values.length;index++)points.push({index,value:values[index]});}
    else {
      points.push({index:0,value:values[0]});
      const buckets=Math.floor((limit-2)/2),width=(values.length-2)/buckets;
      for(let bucket=0;bucket<buckets;bucket++){
        const start=1+Math.floor(bucket*width),end=1+Math.floor((bucket+1)*width);
        let low=start,high=start;
        for(let index=start+1;index<end;index++){
          if(values[index]<values[low])low=index;
          if(values[index]>values[high])high=index;
        }
        for(const index of low===high?[low]:[low,high].sort((a,b)=>a-b))points.push({index,value:values[index]});
      }
      points.push({index:values.length-1,value:values.at(-1)!});
    }
    return {...item,points};
  });
  return {min,max,data,sampled:rows.length>limit,intervals:rows.length};
}

type Channel=[string,string,string,string,string?];
const channels:Channel[]=[
 ['load','End-user load','Demand','kW'],
 ['raw_load','Original load','Demand','kW'],
 ['bus_load','Bus load','Demand','kW'],
 ['served','Served load','Demand','kW'],
 ['unserved','Unserved load','Demand','kW'],
 ['priority','Priority load','Demand','kW','priority'],
 ['priority_unserved','Unserved priority load','Demand','kW','priority'],
 ['hh','Households','Demand','kW'],
 ['business','Businesses','Demand','kW'],
 ['anchor','Anchor loads','Demand','kW'],
 ['pv','PV production','Solar','kW','pv'],
 ['pv_to_load','PV → Load','Solar','kW','pv'],
 ['pv_charge','PV → Battery','Battery flows','kW','pv battery'],
 ['pv_clipping','PV inverter clipping','Solar','kW','pv'],
 ['curtail','Curtailed PV','Solar','kW','pv'],
 ['export','PV → Grid','Solar','kW','pv grid export'],
 ['grid_to_battery','Grid → Battery','Battery flows','kW','grid battery'],
 ['diesel_to_battery','Diesel → Battery','Battery flows','kW','diesel battery'],
 ['charge','Total battery charge','Battery flows','kW','battery'],
 ['discharge','Battery → Load','Battery flows','kW','battery'],
 ['soc_start','Stored energy at start','Battery state','kWh','battery'],
 ['soc_end','Stored energy at end','Battery state','kWh','battery'],
 ['grid','Grid imports','Grid','kW','grid'],
 ['grid_to_load','Grid → Load','Grid','kW','grid'],
 ['grid_available','Grid available','Grid','0/1','grid'],
 ['outage_step','Outage interval','Grid','interval','grid'],
 ['grid_price','Purchase price','Grid','price','grid'],
 ['export_price','Export price','Grid','price','grid export'],
 ['diesel','Diesel generation','Generator','kW','diesel'],
 ['diesel_to_load','Diesel → Load','Generator','kW','diesel'],
 ['diesel_ready','Diesel ready','Generator','0/1','diesel'],
 ['diesel_start_command','Start command','Generator','0/1','diesel'],
 ['diesel_startup_h','Startup duration','Generator','h','diesel'],
 ['diesel_running_h','Running duration','Generator','h','diesel'],
 ['diesel_islanded_h','Islanded duration','Generator','h','diesel'],
 ['diesel_delay_remaining_h','Startup delay left','Generator','h','diesel'],
 ['startup_priority_unserved_kWh','Priority gap at startup','Generator','kWh','diesel priority'],
 ['startup_nonpriority_unserved_kWh','Other gap at startup','Generator','kWh','diesel'],
 ['startup_battery_discharge_kWh','Battery at startup','Generator','kWh','diesel battery']
];
const defaults:Record<string,string>={load:'#193c53',pv:'#e7a72d',discharge:'#069a8e',grid:'#547db4',diesel:'#956da2',unserved:'#c64036',soc_end:'#069a8e'};
export function dispatchChannels(saved:Row[]=[]) {
 return channels.map(([key,label,group,unit,needs],i)=>{
   const previous=saved.find(item=>item.key===key);
   const color=previous?.color??defaults[key]??('#'+((0x185d99+i*0x3e8751)%0xbcbcbc).toString(16).padStart(6,'0'));
   return {key,label,group,unit,needs,color:String(color),on:Boolean(previous?.on??Object.hasOwn(defaults,key))};
 });
}
export type DispatchChannel=ReturnType<typeof dispatchChannels>[number];
export function availableChannels(options:DispatchChannel[],sample:Row,enabled:Record<string,boolean>){
 return options.filter(item=>typeof sample[item.key]==='number'&&(!item.needs||item.needs.split(' ').every(k=>enabled[k])));
}
