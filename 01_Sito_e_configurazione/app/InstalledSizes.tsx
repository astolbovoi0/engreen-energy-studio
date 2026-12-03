type D=Record<string,any>;
const names:D={pv:'Solar PV',battery:'BESS energy',power:'PCS',diesel:'Diesel generator',grid:'Grid import limit'};
const fmt=(v:any)=>Number(v||0).toLocaleString('en-GB',{maximumFractionDigits:3});
export default function InstalledSizes({result}:{result:D}){
 return <section className="card"><h2>Installed capacities in the studied project</h2><p>Dispatch uses the total installed capacities. New equipment CAPEX, grants and investment budgets use only new capacity. Fixed sizes represent final installed totals; optimized sizes are additions when reference retention is enabled.</p><div className="tablewrap"><table><thead><tr><th>Component</th><th>Reference retained</th><th>New capacity</th><th>Total installed</th></tr></thead><tbody>{Object.keys(names).map(key=><tr key={key}><th>{names[key]}<small>{key==='pv'?'kWp':key==='battery'?'kWh':'kW'}</small></th><td>{fmt(result.retained_sizes?.[key])}</td><td>{fmt(result.new_sizes?.[key]??result.sizes[key])}</td><td>{fmt(result.total_sizes?.[key]??result.sizes[key])}</td></tr>)}</tbody></table></div></section>;
}
