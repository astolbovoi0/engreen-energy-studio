"""Exercise real browser-state adoption between two real Python model runs.

Node (the same supported runtime used by the app tests) loads the production
TypeScript helpers. No substitute promotion or currency implementation is used.
"""
import copy
import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'public'))
import model
import project_io
from test_relevant_inputs import project
from test_currency_inputs import project as currency_project


def reopen_and_adopt(run, name):
    script = """
import fs from 'node:fs';
import {bindRunResult,makeSnapshot,restoreSnapshot,resultFreshness,promoteSelectedScenario} from './app/project-state.ts';
import {MODEL_REVISION} from './app/project-updates.ts';
import {reportingEntry} from './app/currency-inputs.ts';
const {run,name}=JSON.parse(fs.readFileSync(0,'utf8'));
run.project.model_revision=MODEL_REVISION;
const bound=bindRunResult(run,run.project);
const saved=makeSnapshot(run.project,bound);
const restored=restoreSnapshot(JSON.parse(JSON.stringify(saved)));
if(!resultFreshness(restored.project,restored.result,restored.selected).fresh)throw new Error('Reopened currency run is unexpectedly stale.');
const entry=restored.result.results.find(item=>item.name===name),display=reportingEntry(entry);
const project=promoteSelectedScenario(restored.result,name);
project.settings.inputs_reviewed=true;
process.stdout.write(JSON.stringify({project,display:{currency:display.inputs.settings.base_currency,npv:display.result.npv,irr:display.result.irr,energy:display.result.load,grid_cost:display.result.annual[0].grid_cost}}));
"""
    result = subprocess.run(['node', '--input-type=module', '-e', script],
        input=json.dumps(dict(run=run, name=name)), cwd=ROOT, text=True,
        capture_output=True, timeout=30, check=True)
    return json.loads(result.stdout)


class CurrencyAdoptionTests(unittest.TestCase):
    def test_reopened_promoted_profile_tariffs_and_saved_patterns_keep_source_units(self):
        p = project()
        p['settings'].update(base_currency='EUR', display_currency='USD', fx_rate=2,
            fx_date='2027-01-01', fx_source='Fixed test assumption', prices='Profile')
        p['currency_inputs'] = {'groups': {'grid_purchase': 'ZAR'}, 'rates': {'ZAR': {
            'rate': .05, 'base': 'EUR', 'date': '2027-01-01', 'source': 'Fixed test assumption'}}}
        for row in p['profiles']:
            row.update(grid_price=2, export_price=0)
        p = project_io.repeat_profile(p, 'Base', 'Custom days', days=2, columns='All columns', annualize=True)['project']
        p['settings']['inputs_reviewed'] = True
        run = model.run(p, log=lambda _: None)
        entry = run['results'][0]
        adopted = reopen_and_adopt(run, entry['name'])
        q = adopted['project']
        self.assertEqual(q['currency_inputs'], p['currency_inputs'])
        self.assertEqual(q['profiles'][0]['grid_price'], 2)
        self.assertEqual(q['profile_patterns'][0]['rows'][0]['grid_price'], 2)
        rerun = model.run(q, log=lambda _: None)['results'][0]
        self.assertEqual(rerun['result']['annual'], entry['result']['annual'])
        self.assertEqual(rerun['result']['financial'], entry['result']['financial'])
        self.assertEqual(adopted['display']['grid_cost'], 2 * entry['result']['annual'][0]['grid_cost'])
        self.assertEqual(adopted['display']['energy'], entry['result']['load'])
        restored = project_io.restore_pattern(q, 'Base')
        restored['settings']['inputs_reviewed'] = True
        restored_run = model.run(restored, log=lambda _: None)['results'][0]
        self.assertEqual(restored_run['result']['annual'][0]['grid_cost'], entry['result']['annual'][0]['grid_cost'])

    def test_paired_budget_and_scenario_override_adoption_convert_once_after_reopen(self):
        p = currency_project()
        p['settings'].update(study='Optimize', objective='Max NPV', search_method='Complete search', pv_size_step=1)
        p['components']['pv'].update(fixed=0, min=0, max=3, optimize=True)
        for component in p['components'].values():
            component.update(om=0, grant=0, replacement_pct=0, residual=0)
        p['scenarios'][0].update(name='Higher supplier quote', run_without_budget=True, budget_mode='Shared', total_budget=250,
            changes=[{'target': 'settings.capex_pv', 'value': 150}, {'target': 'years.*.capacity_revenue', 'value': 7500}])
        run = model.run(p, log=lambda _: None)
        self.assertEqual(len(run['results']), 2)
        for entry in run['results']:
            with self.subTest(variant=entry['budget_variant']):
                adopted = reopen_and_adopt(run, entry['name'])
                q = adopted['project']
                self.assertEqual(q['settings']['capex_pv'], 150, 'The applied scenario quote is still in source EUR.')
                self.assertEqual(q['years'][0]['capacity_revenue'], 7500, 'Annual source revenue is still in ZAR.')
                self.assertEqual(q['currency_inputs'], p['currency_inputs'])
                self.assertEqual(q['scenarios'][0]['changes'], [])
                self.assertEqual(q['scenarios'][0]['total_budget'], 250, 'Raw EUR budget must not be stored as converted USD.')
                self.assertEqual(q['scenarios'][0]['budget_mode'], 'None' if entry['budget_variant'] == 'without' else 'Shared')
                rerun = model.run(q, log=lambda _: None)['results'][0]
                self.assertEqual(rerun['inputs']['settings']['capex_pv'], 300)
                self.assertEqual(rerun['case']['total_budget'], 500)
                self.assertEqual(rerun['result']['annual'], entry['result']['annual'])
                self.assertEqual(rerun['result']['financial'], entry['result']['financial'])
                self.assertAlmostEqual(rerun['result']['npv'], entry['result']['npv'])
                self.assertEqual(rerun['result']['within_budget'], entry['result']['within_budget'])
                self.assertEqual(adopted['display']['currency'], 'GBP')
                self.assertAlmostEqual(adopted['display']['npv'], .8 * entry['result']['npv'])
                self.assertEqual(adopted['display']['irr'], entry['result']['irr'])
                self.assertEqual(adopted['display']['energy'], entry['result']['load'])


if __name__ == '__main__':
    unittest.main()
