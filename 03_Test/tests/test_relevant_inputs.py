import copy,json,sys,unittest
from datetime import datetime,timedelta
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'public'))
import model,system_config

def project():
    p=json.loads((ROOT/'public/defaults.json').read_text())
    p['settings'].update(life=1,step=1,period_mode='Annualize sample',inputs_reviewed=True,prices='Constant',buy_price=.2,grid_mode='Always available',unserved_cost=0)
    p['years']=p['years'][:1]
    p['configuration']={'version':1,'components':{'pv':False,'battery':False,'diesel':False},'bau_components':{'pv':False,'battery':False,'diesel':False},**{f['key']:False for f in system_config.RULES['features']}}
    p['components']['grid']['fixed']=100
    p['boq_rates']={k:None for k in p['boq_rates']}
    p['profiles']=[{'profile':'Base','timestamp':(datetime(2027,1,1)+timedelta(hours=i)).isoformat(sep=' '),'load_kW':10} for i in range(24)]
    return p

class RelevantInputsTests(unittest.TestCase):
    def test_always_available_matches_explicit_profile(self):
        p=project();a=model.run(p,log=lambda _:None)['results'][0]['result']
        q=copy.deepcopy(p);q['settings']['grid_mode']='Profile'
        for row in q['profiles']:row['grid_available']=1
        b=model.run(q,log=lambda _:None)['results'][0]['result']
        self.assertEqual(a['annual'],b['annual']);self.assertEqual(a['financial'],b['financial']);self.assertEqual(a['boq'],b['boq'])
        self.assertEqual(a['annual'][0]['blackout_h'],0)
        self.assertTrue(all(v is None for v in p['boq_rates'].values()),'run does not change the entered missing prices')
    def test_inactive_ga_cannot_block_simulation(self):
        p=project();p['settings'].update(population=2,seed=None,mutation=None)
        model.validate(copy.deepcopy(p))
        p['settings']['study']='Optimize'
        with self.assertRaisesRegex(ValueError,'seed'):model.validate(p)
    def test_outage_quota_is_checked_before_run(self):
        p=project();p['settings'].update(grid_mode='Random',outage_period='daily');p['scenarios'][0]['outage_hours']=25
        with self.assertRaisesRegex(ValueError,'25 h exceeds 24 available hours'):model.validate(p)
        p=project();p['settings'].update(grid_mode='Random',outage_period='weekly');p['scenarios'][0]['outage_hours']=25
        with self.assertRaisesRegex(ValueError,'Partial periods'):model.validate(p)
    def test_zero_quantities_can_omit_prices_but_positive_cannot(self):
        p=project();p['configuration']['components']['pv']=True;p['settings']['pv_mode']='No PV'
        model.run(p,log=lambda _:None)
        p['components']['pv']['fixed']=1;p['settings']['pv_mode']='AC factor'
        for row in p['profiles']:row['pv_capacity_factor']=.1
        with self.assertRaisesRegex(ValueError,'BoQ unit rate row 21'):model.validate(p)
    def test_relevance_uses_optimized_bounds_and_bau_fixed_size(self):
        p=project();p['configuration']['components']['pv']=True;p['components']['pv'].update(fixed=0,min=0,max=20)
        self.assertFalse(system_config.rate_required(p,21))
        p['settings']['study']='Optimize';self.assertTrue(system_config.rate_required(p,21))
        p['components']['pv']['max']=0;self.assertFalse(system_config.rate_required(p,21))
        p['settings'].update(study='Simulate',use_bau=True);p['configuration']['bau_components']['pv']=True;p['bau_components']['pv'].update(fixed=0,max=100)
        self.assertFalse(system_config.rate_required(p,21))
        p['bau_components']['pv']['fixed']=2;self.assertTrue(system_config.rate_required(p,21))
    def test_manual_size_cannot_make_missing_equipment_free(self):
        p=project();p['configuration']['components']['pv']=True;p['settings']['pv_mode']='AC factor'
        for row in p['profiles']:row['pv_capacity_factor']=.1
        result=model.run(p,log=lambda _:None)
        self.assertIsNone(result['project']['boq_rates']['21'])
        selected={'pv':2,'battery':0,'power':0,'diesel':0,'grid':100}
        with self.assertRaisesRegex(ValueError,'Selected design requires BoQ unit rate row 21'):model.run(result['project'],{'Base':selected},log=lambda _:None)
    def test_quantity_zero_preserves_supplied_nonzero_rate(self):
        p=project();p['configuration']['components']['pv']=True;p['settings']['pv_mode']='No PV';p['boq_rates']['21']=123
        model.validate(p);self.assertEqual(p['boq_rates']['21'],123)

if __name__=='__main__':unittest.main()
