import {criticalReserveRequirement,operatingValue} from './operating-assumptions';
import {hasProjectReserveComponents} from './system-options';
import InfoPopover from './InfoPopover';
import './reserve-requirement.css';
type D=Record<string,any>;
const number=(value:any)=>value!==null&&value!==undefined&&String(value).trim()!==''&&typeof value!=='boolean'&&Number.isFinite(Number(value))?Number(value).toLocaleString('en-GB',{maximumFractionDigits:3}):'Not set';

export default function ReserveRequirement({project}:{project:D}){
  if(!hasProjectReserveComponents(project)||operatingValue(project.settings,'reserve_design_enforced')!==true)return null;
  const required=criticalReserveRequirement(project);
  return <section className="card"><div className="heading-with-info"><h2>Critical-load reserve requirement</h2><InfoPopover title="How the conservative reserve is calculated"><p>For a positive startup delay, required BESS output power = the selected critical-load percentile at the system bus + the extra power margin. Required stored energy = required power × diesel startup hours ÷ discharge efficiency. With no startup delay, both requirements are zero. PV contributes zero to this sizing check.</p><p>The reserve sits above the technical minimum SOC. Each candidate must also have this energy available at the beginning of every blackout. Actual dispatch and critical energy not served are checked separately.</p></InfoPopover></div>{required?<><p>For a startup delay of <b>{number(required.minutes)} minutes</b>, the entered critical profile and margin require:</p><dl className="reserve-requirement-values"><div><dt>Minimum stored reserve</dt><dd>{number(required.reserve)} kWh</dd></div><div><dt>Minimum BESS output power</dt><dd>{number(required.power)} kW</dd></div></dl><p>Selected reserve: <b>{number(project.settings.reserve)} kWh</b>. The capacity and available-reserve checks are applied to every simulated design.</p></>:<p>Complete the priority-load profile, startup delay and battery efficiency to calculate the requirement.</p>}</section>;
}
