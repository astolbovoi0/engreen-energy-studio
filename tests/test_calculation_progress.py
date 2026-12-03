import json,sys,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'public'))
import model
from progress import PREFIX,Progress
from test_sizing_search import project

class CalculationProgressTests(unittest.TestCase):
    def test_live_reporting_does_not_change_saved_results_or_inputs(self):
        p=project();before=json.dumps(p,sort_keys=True);lines=[]
        reported=model.run(p,log=lines.append);silent=model.run(p,log=lambda _:None)
        self.assertEqual(reported,silent);self.assertEqual(json.dumps(p,sort_keys=True),before)
        events=[json.loads(line[len(PREFIX):]) for line in lines if line.startswith(PREFIX)]
        self.assertEqual(events[0]['kind'],'run_start');self.assertEqual(events[-1]['kind'],'run_complete')
        self.assertEqual([e['sequence'] for e in events],list(range(1,len(events)+1)))
        starts=[e for e in events if e['kind']=='solution'];self.assertEqual([e['variant_label'] for e in starts],['Within budget','Without budget']);self.assertEqual([e['solution_index'] for e in starts],[1,2])
        self.assertTrue(any(e['kind']=='year' and e['year']==1 for e in events))
        self.assertTrue(any(e['kind']=='candidate' and e['candidate_sizes'] for e in events))
        ends=[e for e in events if e['kind']=='search_complete']
        for event,run in zip(ends,reported['results']):
            self.assertEqual(event['evaluations'],run['search']['evaluations']);self.assertEqual(event['scanned'],run['search']['combinations']);self.assertEqual(event['best']['npv'],run['result']['npv']);self.assertEqual(event['best']['sizes'],run['result']['sizes'])

    def test_phase_transitions_clear_stale_candidate_and_scenario_context(self):
        lines=[];p=Progress(lines.append);p.emit('run_start','Start',solutions_total=4);p.emit('solution','First',solution_index=1,variant_label='Within budget');p.emit('candidate','Testing',candidate_sizes={'pv':1},candidate_number=1);p.emit('year','Year 1',year=1,year_total=20)
        p.emit('stage','Final dispatch',phase='Final dispatch');state=json.loads(lines[-1][len(PREFIX):]);self.assertNotIn('candidate_sizes',state);self.assertNotIn('year',state)
        p.emit('scenario','Next scenario',scenario='Second');state=json.loads(lines[-1][len(PREFIX):]);self.assertNotIn('solution_index',state);self.assertNotIn('variant_label',state);self.assertEqual(state['solutions_total'],4)

if __name__=='__main__':unittest.main()
