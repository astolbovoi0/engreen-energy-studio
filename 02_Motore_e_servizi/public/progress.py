"""Live, read-only calculation telemetry. Never part of the sizing objective."""
import json
PREFIX='__ENGREEN_PROGRESS__'

class Progress:
    def __init__(self,log):self.log=log;self.state={};self.sequence=0
    def emit(self,kind,message,**values):
        if kind=='run_start':self.state={}
        if kind=='scenario':
            for key in ['solution_index','solution_name','variant_label']:self.state.pop(key,None)
        if kind in ['scenario','solution']:
            for key in ['candidate_sizes','candidate_number','candidate_cost','best','evaluations','evaluation_limit','combinations','scanned','rejected','year','year_total','method','search_stage','generation','generation_total','stalled_generations','stop_reason']:self.state.pop(key,None)
        if kind in ['stage','search_complete','solution_complete','run_complete']:
            for key in ['candidate_sizes','candidate_number','candidate_cost','year','year_total']:self.state.pop(key,None)
        self.sequence+=1;self.state.update(values,kind=kind,message=message,sequence=self.sequence)
        self.log(PREFIX+json.dumps(self.state,allow_nan=False,separators=(',',':')))

def sizes_text(z):
    return ' · '.join(f'{label} {z[k]:,.3f} {unit}' for k,label,unit in [('pv','PV','kWp'),('battery','BESS','kWh'),('power','PCS','kW'),('diesel','Diesel','kW'),('grid','Grid','kW')])
