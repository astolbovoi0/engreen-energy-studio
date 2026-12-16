import copy,io,itertools,json,sys,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'public'))
import model,sizing_search,project_io,reports,openpyxl
from test_diesel_phases import fixture,ExcelValues

def project():
    p=fixture();p['settings'].update(study='Optimize',system='Grid connected',grid_mode='Profile',power_mode='C-rate',c_rate=.5,initial_soc=100,investment_mode='Preliminary component costs',capex_pv=100,capex_battery=20,capex_power=30,capex_diesel=0,capex_grid=0,capex_other=0,community_contribution=0,grant_other=0,search_method='Complete search',pv_size_step=2,battery_size_step=2,limit_unserved=False,limit_priority_unserved=False,use_bau=True)
    p['configuration']['components'].update(pv=True,battery=True,diesel=False)
    p['configuration']['bau_components'].update(pv=False,battery=False,diesel=False)
    for k in model.KEYS:
        p['components'][k].update(optimize=False,fixed=0,om=0,grant=0)
        p['bau_components'][k].update(optimize=False,fixed=0,om=0,grant=0)
    p['components']['grid']['fixed']=100;p['bau_components']['grid']['fixed']=100
    p['components']['pv'].update(optimize=True,min=0,max=5)
    p['components']['battery'].update(optimize=True,min=0,max=5)
    for i,r in enumerate(p['profiles']):r.update(grid_available=int(i%2==0),pv_capacity_factor=.8 if i in [1,2] else 0)
    p['scenarios'][0].update(budget_mode='Separate',pv_budget=250,bess_budget=70,run_without_budget=True)
    return p

def run(p,overrides=None):return model.run(p,overrides,log=lambda _:None)

class SizingSearchTests(unittest.TestCase):
    def test_inactive_search_controls_do_not_change_designs_scores_or_history(self):
        common=['population','generations','elite','tournament','mutation','seed']
        genetic=['ga_max_evaluations','ga_stall_generations']
        for method,hidden in [('Complete search',common+genetic+['fast_evaluations']),
                              ('Fast search',genetic),('Genetic algorithm',['fast_evaluations'])]:
            with self.subTest(method=method):
                p=project();p['settings']['search_method']=method
                expected=run(p)['results']
                p['settings'].update(dict.fromkeys(hidden,None))
                actual=run(p)['results']
                for before,after in zip(expected,actual,strict=True):
                    for key in ['result','search','history']:
                        self.assertEqual(before[key],after[key])
                self.assertTrue(all(p['settings'][key] is None for key in hidden))

    def test_active_search_controls_are_still_required(self):
        for method,keys in [('Genetic algorithm',['ga_max_evaluations','ga_stall_generations']),
                            ('Fast search',['fast_evaluations'])]:
            for key in keys+['population','generations','elite','tournament','mutation','seed']:
                with self.subTest(method=method,key=key):
                    p=project();p['settings'].update(search_method=method)
                    p['settings'][key]=None
                    with self.assertRaisesRegex(ValueError,'Fast search evaluations' if key=='fast_evaluations' else key.capitalize() if key=='mutation' else key):
                        run(p)

    def test_genetic_search_reproducible_and_respects_hard_cap_and_steps(self):
        p=project();p['settings'].update(search_method='Genetic algorithm',ga_max_evaluations=12,ga_stall_generations=2,population=6,generations=10,mutation=.45)
        p['components']['pv']['max']=100;p['components']['battery']['max']=100
        a=run(p)['results'];b=run(p)['results']
        for x,y in zip(a,b):
            self.assertEqual(x['result']['sizes'],y['result']['sizes']);self.assertEqual(x['history'],y['history']);self.assertLessEqual(x['search']['evaluations'],12)
            self.assertEqual(x['result']['sizes']['pv']%2,0);self.assertEqual(x['result']['sizes']['battery']%2,0)
            self.assertTrue(x['search']['stop_reason']);self.assertEqual(x['search']['method'],'Genetic algorithm')
        self.assertTrue(a[0]['result']['within_budget'])
    def test_genetic_stopping_tracks_rank_without_improvement(self):
        import sizing_search
        p=project();p['settings'].update(search_method='Genetic algorithm',ga_max_evaluations=100,ga_stall_generations=1,population=6,generations=10,mutation=.9)
        p['components']['pv']['max']=100;p['components']['battery']['max']=100
        case={**p['scenarios'][0],'budget_mode':'None'}
        def evaluate(z):return dict(sizes=z,feasible=True,violation=0,npv=1,unserved=0,financial={'npc':1})
        _,history,info=sizing_search.search(p,case,model.KEYS,model.sizes(p),lambda z:model.boq(p,z),model.budget_ok,evaluate,log=lambda _:None)
        self.assertEqual(info['generations_completed'],1);self.assertIn('without improvement',info['stop_reason']);self.assertLess(info['evaluations'],100)
    def test_discrete_grid_budget_pruning_and_paired_result(self):
        p=project();old=copy.deepcopy(p);r=run(p);a,b=r['results']
        self.assertEqual(p,old);self.assertEqual(a['name'],'Base');self.assertEqual(b['source_scenario'],'Base');self.assertEqual(b['budget_variant'],'without');self.assertEqual(b['case']['budget_mode'],'None')
        self.assertTrue(a['result']['within_budget']);self.assertTrue(a['search']['complete']);self.assertEqual(a['search']['technical_combinations'],9);self.assertEqual(a['search']['combinations'],4)
        axes={a['key']:a for a in a['search']['axes']};self.assertEqual(axes['pv']['effective_max'],2);self.assertEqual(axes['battery']['effective_max'],2)
        for entry in r['results']:
            for k in ['pv','battery']:self.assertIn(entry['result']['sizes'][k],[0,2,4])
            self.assertEqual(entry['result']['sizes']['power'],entry['result']['sizes']['battery']*.5)
        self.assertEqual(b['bau_ref'],'Base');self.assertNotIn('dispatch',b['bau']);self.assertEqual(a['bau']['annual'],b['bau']['annual'])
        self.assertEqual([d['grid_available'] for d in a['result']['dispatch']],[d['grid_available'] for d in b['result']['dispatch']])
        self.assertGreaterEqual(b['result']['npv']+1e-8,a['result']['npv'])

    def test_complete_search_matches_independent_exhaustive_oracle(self):
        p=project();r=run(p);q=model.scenario_project(copy.deepcopy(p),p['scenarios'][0]);grouped,_=model.validate(q);case=p['scenarios'][0]
        cal={y['year']:model.availability(grouped[y['profile']],q['settings'],case,y['year']) for y in q['years']};values=[]
        for pv,battery in itertools.product([0,2,4],repeat=2):
            z=dict(pv=pv,battery=battery,power=battery*.5,diesel=0,grid=100)
            if model.budget_ok(model.boq(q,z),case):values.append(model.evaluate(q,z,grouped,cal,r['results'][0]['bau']))
        expected=max(values,key=lambda a:a['npv']);self.assertEqual(r['results'][0]['result']['sizes'],expected['sizes'])

    def test_nonzero_minimum_is_grid_origin_and_maximum_is_never_rounded_up(self):
        p=project();p['components']['pv'].update(min=1.5,max=5);p['settings']['pv_size_step']=2;p['scenarios'][0]['budget_mode']='None'
        r=run(p)['results'][0];self.assertEqual(r['search']['axes'][0]['values'],2);self.assertIn(r['result']['sizes']['pv'],[1.5,3.5])

    def test_shared_budget_and_fixed_costs_are_used_before_sampling(self):
        p=project();p['settings'].update(capex_other=100,search_method='Fast search',fast_evaluations=12);p['scenarios'][0].update(budget_mode='Shared',total_budget=300)
        r=run(p)['results'][0];self.assertLessEqual(r['result']['boq']['gross'],300+1e-7);self.assertLessEqual(r['search']['evaluations'],12)

    def test_huge_ranges_still_sample_affordable_boundary(self):
        p=project();p['components']['pv']['max']=100000;p['components']['battery']['max']=100000;p['settings'].update(search_method='Fast search',fast_evaluations=24,generations=5)
        p['scenarios'][0].update(pv_budget=400,bess_budget=140)
        a,b=run(p)['results'];self.assertTrue(a['result']['within_budget']);self.assertEqual(a['search']['combinations'],9)
        self.assertEqual({x['key']:x['effective_max'] for x in a['search']['axes']},{'pv':4,'battery':4})
        self.assertLessEqual(a['search']['evaluations'],24);self.assertLessEqual(b['search']['evaluations'],24)
        self.assertLessEqual(sizing_search.ranking({**p,'settings':{**p['settings'],**sizing_search.DEFAULTS,'search_method':'Fast search'}},b['result'],b['case']),sizing_search.ranking({**p,'settings':{**sizing_search.DEFAULTS,**p['settings']}},a['result'],b['case']))

    def test_budget_infeasible_minima_do_not_hide_without_budget_solution(self):
        p=project();p['components']['pv']['min']=4;r=run(p);a,b=r['results'];self.assertFalse(a['result']['within_budget']);self.assertEqual(a['search']['status'],'No design within budget');self.assertIn('minimum',a['search']['error']);self.assertTrue(b['result']['within_budget'])

    def test_fast_refinement_finds_small_feasible_sizes_inside_huge_technical_ranges(self):
        p=project();p['settings'].update(search_method='Fast search',fast_evaluations=60,pv_size_step=1,battery_size_step=1)
        p['components']['pv']['max']=100000;p['components']['battery']['max']=100000
        model.validate(p);case={**p['scenarios'][0],'budget_mode':'None'}
        def cost(z):return dict(gross=z['pv']+z['battery'],equity=z['pv']+z['battery'],assets=dict(pv=z['pv'],battery=z['battery'],power=0))
        def evaluate(z):
            violation=max(0,17-z['pv'])+max(0,27-z['battery'])
            return dict(sizes=z,feasible=violation==0,violation=violation,npv=-cost(z)['gross'],unserved=violation,boq=cost(z),financial={'npc':cost(z)['gross']})
        z,_,info=sizing_search.search(p,case,model.KEYS,model.sizes(p),cost,model.budget_ok,evaluate,lambda _:None)
        self.assertTrue(evaluate(z)['feasible']);self.assertLessEqual(z['pv'],35);self.assertLessEqual(z['battery'],55);self.assertLessEqual(info['evaluations'],60)

    def test_budget_policy_spends_only_after_service_and_reserve_constraints(self):
        p={'settings':{'objective':'Max NPV','budget_policy':'Best objective'}};case=dict(budget_mode='Shared',total_budget=100)
        a=dict(feasible=True,violation=0,npv=20,boq={'gross':20});b=dict(feasible=True,violation=0,npv=10,boq={'gross':100})
        self.assertLess(sizing_search.ranking(p,a,case),sizing_search.ranking(p,b,case));p['settings']['budget_policy']='Use available budget';self.assertLess(sizing_search.ranking(p,b,case),sizing_search.ranking(p,a,case))
        b['feasible']=False;b['violation']=.1;self.assertLess(sizing_search.ranking(p,a,case),sizing_search.ranking(p,b,case))

    def test_complete_search_never_silently_becomes_partial(self):
        p=project();p['components']['pv']['max']=1e6
        with self.assertRaisesRegex(ValueError,'Complete search has'):run(p)

    def test_no_budget_or_fixed_size_does_not_create_duplicate_optimization(self):
        p=project();p['scenarios'][0]['budget_mode']='None';self.assertEqual(len(run(p)['results']),1)
        p=project();p['settings']['study']='Simulate';self.assertEqual(len(run(p)['results']),1)

    def test_steps_are_validated_only_for_independent_optimized_components(self):
        p=project();p['settings']['pv_size_step']=0
        with self.assertRaisesRegex(ValueError,'pv size step'):run(p)
        p['components']['pv']['optimize']=False;p['settings']['power_size_step']=None;run(p)

    def test_both_selected_solutions_recalculate_and_keep_pair_identity(self):
        p=project();r=run(p);overrides={a['name']:a['result']['sizes'] for a in r['results']};q=run(p,overrides)
        self.assertTrue(all(a['manual_override'] for a in q['results']));self.assertEqual([a['budget_variant'] for a in q['results']],['within','without']);self.assertEqual([a['result']['financial'] for a in r['results']],[a['result']['financial'] for a in q['results']])

    def test_optional_budget_comparison_does_no_extra_work_by_default(self):
        for mode in ('Shared','Separate'):
            p=project()
            c=p['scenarios'][0]
            c.update(budget_mode=mode,total_budget=300)
            c.pop('run_without_budget')
            single=model.run(p,log=lambda _:None,dispatch_limit=1)
            self.assertEqual(len(single['results']),1)
            entry=single['results'][0]
            self.assertEqual(entry['budget_variant'],'within')
            self.assertTrue(entry['result']['within_budget'])
            self.assertEqual(single['dispatch_window']['total_rows'],2*len(p['profiles']))
            c['run_without_budget']=True
            both=model.run(p,log=lambda _:None,dispatch_limit=1)
            self.assertEqual([x['budget_variant'] for x in both['results']],['within','without'])
            self.assertEqual(entry['result']['npv'],both['results'][0]['result']['npv'])
            self.assertEqual(entry['result']['sizes'],both['results'][0]['result']['sizes'])
            c['budget_mode']='None'
            self.assertEqual(len(run(p)['results']),1)

    def test_mixed_scenarios_only_repeat_requested_case(self):
        p=project()
        p['scenarios'].append({**p['scenarios'][0],'name':'Other','run_without_budget':False})
        entries=run(p)['results']
        self.assertEqual([e['source_scenario'] for e in entries],['Base','Base','Other'])

    def test_single_excel_keeps_budget_and_omits_comparison(self):
        p=project()
        p['scenarios'][0]['run_without_budget']=False
        raw=reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',run(p))
        self.assertNotIn('Budget comparison',openpyxl.load_workbook(io.BytesIO(raw)).sheetnames)
        restored=project_io.read_workbook(io.BytesIO(raw))
        self.assertEqual(len(run(restored)['results']),1)

    def test_paired_excel_has_linked_comparison_and_single_bau_dispatch(self):
        p=project();r=run(p);raw=reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',r);w=openpyxl.load_workbook(io.BytesIO(raw));calc=ExcelValues(w)
        self.assertIn('Budget comparison',w.sheetnames);self.assertIn('Sizing search',w.sheetnames)
        ws=w['Budget comparison'];rows={ws.cell(n,1).value:n for n in range(1,ws.max_row+1)}
        for col,entry in [('B',r['results'][0]),('C',r['results'][1])]:
            for label,value in [('PV kWp',entry['result']['sizes']['pv']),('Gross investment',entry['result']['boq']['gross']),('Net initial investment',entry['result']['boq']['equity']),('NPV - Versus BAU',entry['result']['npv']),('LCOE · PV + BESS',entry['result']['financial']['lcoe_gross'])]:
                if value is None:
                    self.assertEqual(calc.value('Budget comparison',col+str(rows[label])),'n.a.')
                    continue
                self.assertAlmostEqual(calc.value('Budget comparison',col+str(rows[label])),value,places=6,msg=label)
        maps=json.loads(w['Methodology']['B40'].value);self.assertEqual(len(maps),2);self.assertEqual(sum(len(m['dispatch_ranges']) for m in maps),2)
        restored=project_io.read_workbook(io.BytesIO(raw));self.assertEqual(restored['settings']['pv_size_step'],2);self.assertEqual(restored['settings']['search_method'],'Complete search');self.assertEqual(len(restored['scenarios']),1)
        self.assertTrue(restored['scenarios'][0]['run_without_budget'])
        self.assertEqual(len(run(restored)['results']),2)

if __name__=='__main__':unittest.main()
