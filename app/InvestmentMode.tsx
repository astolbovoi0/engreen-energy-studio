'use client';
import {preliminary} from './investment';
type D=Record<string,any>;
export default function InvestmentMode({project,change,busy=false}:{project:D;change:(p:D)=>void;busy?:boolean}){
  const simple=preliminary(project);
  const choose=(isSimple:boolean)=>{
    if(busy||isSimple===simple)return;
    change({...project,settings:{...project.settings,investment_mode:isSimple?'Preliminary component costs':'Detailed BoQ',inputs_reviewed:false}});
  };
  return <section className="card investment-method">
    <h2>How detailed is your investment estimate?</h2>
    <p>The selected method sets the initial investment (CAPEX) used for the budget check and financial results.</p>
    <div className="studychoices" role="group" aria-label="Investment estimate">
      <button type="button" aria-pressed={simple} disabled={busy} onClick={()=>choose(true)}>
        <b>Preliminary component costs</b>
        <span>Enter installed unit prices for each component and add any extra project costs.</span>
      </button>
      <button type="button" aria-pressed={!simple} disabled={busy} onClick={()=>choose(false)}>
        <b>Detailed BoQ</b>
        <span>Enter quantities, unit rates and applicable taxes for individual items in the bill of quantities.</span>
      </button>
    </div>
    <p>You can switch methods and keep your inputs. Review the selected costs before recalculating.</p>
  </section>;
}
