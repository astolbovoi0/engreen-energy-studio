"""Independent Excel checks for cash flows exported by Engreen Energy Studio.

Cash flow, NPV and PV+BESS LCOE are reconstructed from component,
annual operating and tariff inputs using native Excel formulas. Saved model
figures enter only comparison rows, never the reconstructed formulas.
"""
from openpyxl.utils import get_column_letter as col
from cash_flow_report import Schedule, MONEY, PRICE, RATE, FACTOR


def add_cash_flow_validation(workbook, run, main, inputs, detail, *, index=1):
    settings=run['inputs']['settings']
    life=len(run['inputs']['years'])
    currency=settings['base_currency']
    suffix='' if index==1 else f' {index}'
    v=Schedule(workbook.create_sheet('CF Validation'+suffix),life,main,
               'CF validation | '+currency)
    v.note('Independent Excel formulas rebuild annual cash flow, NPV and LCOE '
           'from energy, price, CAPEX and lifecycle inputs. Figures from '
           'the engine are shown in separate comparison rows.')
    v.note('Differences should be zero. All numerical values are black; '
           'ENS is an economic penalty and not a cash payment.')
    def source(side,key,n=0):
        return '='+detail.link((side,key),n)
    def row(key,label,unit=currency,values=None,**options):
        return v.row(key,label,unit,values,**options)
    def ref(key,n=0):
        return v.ref(key,n)

    def side_block(side,label):
        v.band(label+' | reconstructed economic cash flows')
        row((side,'gross'),'Gross initial CAPEX',zero=source(side,'gross'))
        row((side,'grant'),'Upfront grants',zero=source(side,'grant'))
        row((side,'contribution'),'Community contribution',
            zero=source(side,'contribution'))
        row((side,'revenue'),'Total annual revenue',
            values=lambda n:source(side,'revenue',n))
        for key,caption in [('grid_cost','Grid purchases'),('diesel_cost','Diesel fuel'),
                            ('om','Operations and maintenance'),
                            ('ens','ENS valuation (economic only)'),
                            ('replacement','Replacements'),('residual','Residual value')]:
            row((side,key),caption,values=lambda n,k=key:source(side,k,n))
        row((side,'rebuilt'),'Economic cash flow reconstructed',total=True,
            zero=f'=-{ref((side,"gross"))}+{ref((side,"grant"))}+{ref((side,"contribution"))}',
            values=lambda n:
                f'={ref((side,"revenue"),n)}-SUM({ref((side,"grid_cost"),n)}:{ref((side,"replacement"),n)})+{ref((side,"residual"),n)}')
        financial=run[side]['financial']
        row((side,'model'),'Economic cash flow from engine',
            zero=-financial['net_capex'],
            values=lambda n:financial['years'][n-1]['cash'],source=True)
        row((side,'difference'),'Excel minus engine | yearly check',total=True,
            zero=f'={ref((side,"rebuilt"))}-{ref((side,"model"))}',
            values=lambda n:f'={ref((side,"rebuilt"),n)}-{ref((side,"model"),n)}')

    side_block('result','Project')
    if run.get('bau'):
        side_block('bau','Business as usual')
    v.band('NPV | annual discount factors reconstructed from WACC')
    row('discount','Discount factor','x',zero=1,fmt=FACTOR,
        values=lambda n:f'={ref("discount",n-1)}/(1+{inputs.link("discount",n)})')
    row('project_pv','Discounted project economic cash flow',
        zero='='+ref(('result','rebuilt')),
        values=lambda n:f'={ref(("result","rebuilt"),n)}*{ref("discount",n)}')
    row('project_npv_excel','Project absolute NPV | Excel',total=True,
        zero=f'=SUM({ref("project_pv")}:{ref("project_pv",life)})')
    row('project_npv_model','Project absolute NPV | engine',
        zero=run['result']['financial']['npv'],source=True)
    row('project_npv_delta','Project NPV difference | should be zero',total=True,
        zero=f'={ref("project_npv_excel")}-{ref("project_npv_model")}')
    if run.get('bau'):
        row('incremental','Incremental economic CF | project less BAU',total=True,
            zero=f'={ref(("result","rebuilt"))}-{ref(("bau","rebuilt"))}',
            values=lambda n:f'={ref(("result","rebuilt"),n)}-{ref(("bau","rebuilt"),n)}')
        row('incremental_pv','Discounted incremental cash flow',
            zero='='+ref('incremental'),
            values=lambda n:f'={ref("incremental",n)}*{ref("discount",n)}')
        row('npv_excel','NPV versus BAU | Excel formula',total=True,
            zero=f'=SUM({ref("incremental_pv")}:{ref("incremental_pv",life)})')
        row('npv_model','NPV versus BAU | engine',
            zero=run['result']['npv'],source=True)
        row('npv_delta','NPV difference | should be zero',total=True,
            zero=f'={ref("npv_excel")}-{ref("npv_model")}')
    else:
        v.note('No BAU reference: only the absolute project NPV can be verified.')

    v.band('LCOE | only new solar PV and battery storage')
    row('solar_capex','Initial PV + BESS investment',
        zero=source('result','solar_capex'),values=lambda n:0)
    for key,label in [('solar_om','PV + BESS O&M'),
                      ('solar_renew','PV + BESS replacements'),
                      ('solar_credit','PV + BESS residual credit')]:
        row(key,label,values=lambda n,k=key:source('result',k,n))
    row('solar_energy','Useful PV generation after curtailment','kWh',
        values=lambda n:source('result','solar_kwh',n))
    row('solar_cost_pv','Discounted PV + BESS cost',
        zero='='+ref('solar_capex'),
        values=lambda n:
            f'=({ref("solar_om",n)}+{ref("solar_renew",n)}-{ref("solar_credit",n)})*{ref("discount",n)}')
    row('solar_energy_pv','Discounted useful PV generation','kWh',
        values=lambda n:f'={ref("solar_energy",n)}*{ref("discount",n)}')
    denom=f'SUM({ref("solar_energy_pv",1)}:{ref("solar_energy_pv",life)})'
    numer=f'SUM({ref("solar_cost_pv")}:{ref("solar_cost_pv",life)})'
    row('lcoe_excel','PV + BESS LCOE | Excel',currency+'/kWh',
        zero=f'=IF({denom}=0,"n.a.",{numer}/{denom})',fmt=PRICE,total=True)
    reported=run['result']['financial'].get('lcoe_gross')
    row('lcoe_model','PV + BESS LCOE | engine',currency+'/kWh',
        zero=reported if reported is not None else 'n.a.',fmt=PRICE,source=True)
    row('lcoe_delta','LCOE difference | should be zero',currency+'/kWh',
        zero=(f'=IF({ref("lcoe_excel")}="n.a.","n.a.",{ref("lcoe_excel")}-{ref("lcoe_model")})'
              if reported is not None else 'n.a.'),fmt=PRICE,total=True)
    if run.get('bau'):
        status=run['result'].get('irr_status')
        rate=run['result'].get('irr') if status=='OK_UNIQUE' else None
        row('irr_model','IRR versus BAU | verified engine root','%',
            zero=rate if rate is not None else 'n.a.',fmt=RATE,source=True)
        v.note('IRR is shown only when the engine certifies a unique root. '
               'Rerun the energy model after changing cash-flow inputs.')
    v.note('Excel formulas update when linked prices, annual assumptions or '
           'CAPEX inputs change. Any change to equipment or dispatch requires '
           'a new Engreen simulation before comparing with the saved engine.')
    v.finish()
    return v.ws
