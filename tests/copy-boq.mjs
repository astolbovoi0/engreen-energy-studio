import assert from 'node:assert/strict';
import {copyWorkbookPrices,prepareWorkbookCosts} from '../app/boq-costs.ts';
import {newBoqDraft} from '../app/boq-document.ts';
const d=newBoqDraft();
d.base='EUR';d.spares=0;d.lines[16].rate=10000;d.lines[21].rate=500;d.lines[25].rate=250;
const p={settings:{base_currency:'EUR',study:'Simulate',capex_pv:700},components:{pv:{fixed:100},battery:{fixed:200},diesel:{fixed:0}},boq_document:d,capex_lines:[{id:'manual'}]};
const {project:q,error}=copyWorkbookPrices(p);
assert.equal(error,undefined);
assert.equal(q.settings.capex_pv,0);
assert.equal(p.settings.capex_pv,700);
assert.equal(q.boq_link,undefined);
assert.equal(q.capex_lines.length,4);
d.lines[21].rate=600;
assert.equal(q.capex_lines.find(r=>r.boq_row===21).rate,500);
const z=copyWorkbookPrices(q).project;
prepareWorkbookCosts(z);
assert.equal(z.capex_lines.length,4);
assert.equal(z.capex_lines[0].id,'manual');
assert.equal(z.capex_lines.find(r=>r.boq_row===21).rate,600);
for(const size of [100,150]){
 const amounts=z.capex_lines.slice(1).map(r=>r.rate*(r.basis==='fixed'?r.quantity:r.component==='pv'?size:size*2));
 assert.deepEqual(amounts,[10000,600*size,500*size]);
}
