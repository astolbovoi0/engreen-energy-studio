import test from 'node:test';
import assert from 'node:assert/strict';
import {chargingInputs,editCharging,fullBauSolarProject} from '../app/dispatch-policy.ts';

function study(){
 return {
   settings:{system:'Grid connected',use_bau:true,grid_charge_enabled:true,grid_charge_target:'Custom SOC',
     grid_charge_soc:40,grid_charge_hours:[0,1],grid_charge_tou:true,diesel_charge_battery:true,
     diesel_charge_target:'Blackout reserve',reserve:3,dispatch_order:'battery,grid,diesel'},
   configuration:{components:{battery:true,pv:true,diesel:true},bau_components:{battery:true,pv:false,diesel:true}}
 };
}
test('legacy BAU starts with no grid charging and retains the old diesel target on project edits',()=>{
 const p=study(),before=structuredClone(p);
 assert.equal(chargingInputs(p.settings,true).grid_charge_enabled,false);
 const edited=editCharging(p,false,{diesel_charge_target:'Full battery',grid_charge_hours:[2]});
 assert.deepEqual(p,before);
 assert.equal(chargingInputs(edited.settings,true).diesel_charge_target,'Blackout reserve');
 assert.equal(edited.settings.diesel_charge_target,'Full battery');
 const updated=editCharging(edited,true,{grid_charge_enabled:true,grid_charge_hours:[5],grid_charge_target:'Full battery'});
 assert.deepEqual(updated.settings.grid_charge_hours,[2]);
 assert.deepEqual(chargingInputs(updated.settings,true).grid_charge_hours,[5]);
 assert.equal(updated.settings.grid_charge_target,'Custom SOC');
});
test('preset separates full BAU and solar plus reserve project without changing load dispatch',()=>{
 const p=study(),s=fullBauSolarProject(p).settings;
 const bau=chargingInputs(s,true);
 assert.equal(bau.pv_charge_enabled,false);
 assert.equal(bau.grid_charge_enabled,true);
 assert.equal(bau.grid_charge_target,'Full battery');
 assert.equal(bau.grid_charge_tou,false);
 assert.equal(bau.diesel_charge_target,'Full battery');
 assert.equal(bau.diesel_charge_battery,true);
 assert.equal(s.grid_charge_enabled,false);
 assert.equal(s.pv_charge_enabled,true);
 assert.equal(s.diesel_charge_battery,true);
 assert.equal(s.diesel_charge_target,'Blackout reserve');
 assert.equal(s.reserve,p.settings.reserve);
 assert.equal(s.dispatch_order,p.settings.dispatch_order);
 assert.deepEqual(fullBauSolarProject({...p,settings:s}).settings,s);
});
test('no BAU fields are added by editing a standalone project',()=>{
 const p=study();
 p.settings.use_bau=false;
 const s=editCharging(p,false,{grid_charge_enabled:false}).settings;
 assert.equal(Object.keys(s).some(k=>k.startsWith('bau_')),false);
});
