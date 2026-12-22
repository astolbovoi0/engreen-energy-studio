import assert from 'node:assert/strict';
import test from 'node:test';
import {pastedSolarRows,readPVGIS,solarTemplate} from '../app/solar-manual.ts';

const factor='pv_capacity_factor';
const fixture=()=>({
  settings:{step:.5},
  profiles:['East','West'].flatMap(profile=>['01:00','00:30','00:00'].map(time=>({
    profile,timestamp:'2027-01-01 '+time,load_kW:55,grid_price:.2
  })))
});

test('one Excel column follows the shared chronological calendar without changing project inputs',()=>{
  const project=fixture(),before=structuredClone(project);
  const rows=pastedSolarRows(project,'0\r\n0,4\r\n.75\r\n',factor);
  assert.deepEqual(rows,[
    {profile:'East',timestamp:'2027-01-01 00:00',pv_capacity_factor:0},
    {profile:'East',timestamp:'2027-01-01 00:30',pv_capacity_factor:.4},
    {profile:'East',timestamp:'2027-01-01 01:00',pv_capacity_factor:.75}
  ]);
  assert.deepEqual(project,before);
  assert.equal(pastedSolarRows(project,'0\n1.1\n2e1','pv_power_kW')[2].pv_power_kW,20);
  assert.equal(pastedSolarRows(project,'0\n345\n890','irradiance_W_m2')[1].irradiance_W_m2,345);
});

test('blank rows, extra columns, invalid numbers and out-of-range AC factors never shift a curve',()=>{
  for(const text of ['0\n1','0\n1\n0\n0','0\n1\n0\n\n','\n0\n1','0\n\n1','0\n \n1',
    '0\n0\t1\n1','0\n1\t\n1','0\n=0\n1','0\nNaN\n1','0\nInfinity\n1','0\n0x1\n1',
    '0\n-0.01\n1','0\n1.2\n1','0\n1e999\n1','0\nabc\n1']){
    assert.throws(()=>pastedSolarRows(fixture(),text,factor),/values|Row/);
  }
});

test('one column requires identical calendars with valid unique timestamps and a matching interval',()=>{
  for(const edit of [
    p=>p.profiles.pop(),
    p=>p.profiles[0].timestamp=p.profiles[1].timestamp,
    p=>p.profiles[0].timestamp='2027-02-29 01:00',
    p=>p.profiles.slice(3).forEach(r=>r.timestamp=r.timestamp.replace('2027','2028')),
    p=>p.settings.step=1,
    p=>p.profiles=[]
  ]){
    const project=fixture();edit(project);
    assert.throws(()=>pastedSolarRows(project,'0\n1\n0',factor),/calendar/);
  }
});

test('the CSV template includes every actual timestamp, escapes names and rejects unsafe cells',()=>{
  const project=fixture();
  for(const r of project.profiles.slice(3))r.profile='South, "Lab"';
  const lines=solarTemplate(project,'pv_power_kW').trimEnd().split('\r\n');
  assert.equal(lines.length,7);
  assert.equal(lines[0],'profile,timestamp,pv_power_kW');
  assert.equal(lines[1],'East,2027-01-01 00:00,');
  assert.equal(lines[6],'"South, ""Lab""",2027-01-01 01:00,');
  for(const profile of ['=1+1','  @SUM(A1)','+1','-2','A\tB','C\nD']){
    for(const r of project.profiles.slice(3))r.profile=profile;
    assert.throws(()=>solarTemplate(project,factor),/Rename/);
  }
  assert.throws(()=>solarTemplate(fixture(),'load_kW'),/solar/);
});

test('PVGIS maintenance, old proxy errors and incomplete payloads give the two offline options',async()=>{
  const html='<!DOCTYPE html><html>Maintenance</html>';
  for(const response of [
    new Response(html),new Response(html,{status:503}),new Response('{'),
    Response.json({error:'SyntaxError: Unexpected token <, "<!DOCTYPE ... is not valid JSON.'},{status:502}),
    Response.json({error:'<h1>Proxy failed</h1>'},{status:400}),Response.json(null),
    Response.json({data:{outputs:{hourly:[]}},source:'PVGIS'}),
    Response.json({data:{outputs:{hourly:[{P:1}]}}})
  ]){
    await assert.rejects(readPVGIS(response),e=>{
      assert.match(e.message,/Import or paste.*Reuse a project/);
      assert.doesNotMatch(e.message,/SyntaxError|DOCTYPE|<h1>/);
      return true;
    });
  }
});

test('valid hourly payloads and parameter validation errors remain intact',async()=>{
  const result={data:{outputs:{hourly:[{P:0,time:'20230101:0010'}]}},source:'https://re.jrc.ec.europa.eu/api/v5_3/seriescalc'};
  assert.deepEqual(await readPVGIS(Response.json(result)),result);
  for(const error of ['Invalid PVGIS parameter: startyear','Select a PVGIS database.']){
    await assert.rejects(readPVGIS(Response.json({error},{status:400})),{message:error});
  }
});
