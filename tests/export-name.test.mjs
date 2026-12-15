import test from 'node:test';
import assert from 'node:assert/strict';
import {exportName,runScope} from '../app/export-name.ts';
import {dispatchArchive} from '../app/report-download.ts';
import {unzipSync} from 'fflate';

const date=new Date(2026,11,15,9,5,8),project={settings:{name:'Cape Town'}};
test('exports retain project, scope, kind and local timestamp',()=>{
  assert.equal(exportName(project,'Results','xlsx','Max NPV',date),'Engreen_Cape_Town_Max_NPV_Results_20261215_090508.xlsx');
  assert.equal(exportName(project,'Project','json',undefined,date),'Engreen_Cape_Town_Project_20261215_090508.json');
  assert.equal(runScope({results:[{name:'PV'}]}),'PV');
  assert.equal(runScope({results:[{name:'PV'},{name:'PV + storage'}]}),'All scenarios');
});
test('filenames are safe for filesystems and ZIP entries, including very long international project names',()=>{
  const name=exportName({settings:{name:'../../Data: Côte d’Ivoire/../Résumé'}},'Dispatch EUR','csv','\\/ ../A:*?<>|\n',date);
  assert.equal(name,'Engreen_Data_Côte_d_Ivoire_Résumé_A_Dispatch_EUR_20261215_090508.csv');
  const long='☀️ São João 中文'.repeat(100);
  const clipped=exportName({settings:{name:long}},long,'zip',long,date);
  assert.ok(Buffer.byteLength(clipped)<240);
  assert.equal(exportName({settings:{name:'???'}},'Run','json',undefined,date),'Engreen_Project_Run_20261215_090508.json');
});
test('the archive uses the same scenario and time on each extracted workbook',async()=>{
  const zip=await dispatchArchive([{year:1},{year:2,estimated:true},{year:10}],new Uint8Array([0]),async y=>new Uint8Array([y]),{date,project,scenario:'PV'});
  const names=Object.keys(unzipSync(new Uint8Array(await zip.arrayBuffer())));
  assert.deepEqual(names,['Engreen_Cape_Town_PV_Annual_results_20261215_090508.xlsx','Engreen_Cape_Town_PV_Dispatch_year_01_20261215_090508.xlsx','Engreen_Cape_Town_PV_Dispatch_year_10_20261215_090508.xlsx']);
});
