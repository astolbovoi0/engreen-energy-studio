import argparse,json,sys,hashlib,copy
from pathlib import Path
from datetime import datetime
import openpyxl
from project_io import read_workbook,fetch_json,pvgis_url,apply_pvgis,fetch_fx
from model import run,validate
from reports import export_workbook,fill_inputs

def main():
    parser=argparse.ArgumentParser();parser.add_argument('workbook',nargs='?',default=str(Path(__file__).resolve().parent.parent/'Engreen_Master.xlsx'));parser.add_argument('--check',action='store_true');parser.add_argument('--pvgis',action='store_true');parser.add_argument('--fx',action='store_true');a=parser.parse_args();path=Path(a.workbook);p=read_workbook(path)
    if a.pvgis or a.fx:
        if a.pvgis:
            if not p['profiles']:raise ValueError('Paste load profiles and timestamps before requesting PVGIS.')
            url=pvgis_url(p['settings']);print('Requesting official PVGIS data...',flush=True);apply_pvgis(p,fetch_json(url),url)
        if a.fx:
            s=p['settings'];print('Requesting official ECB reference rate...',flush=True);fx=fetch_fx(s['base_currency'],s['display_currency']);s.update(fx_rate=fx['rate'],fx_date=fx['date'],fx_source=fx['source']);p['sources'].append({'kind':'ECB',**fx})
        w=openpyxl.load_workbook(path);fill_inputs(w,p);w['Methodology']['A42']='Retrieved sources';w['Methodology']['B42']=json.dumps(p['sources']);temp=path.with_name(path.stem+'_updated.xlsx');w.save(temp);temp.replace(path);print('Inputs updated. Source and date saved; no optimization run.');return
    validate(p)
    if a.check:print('Inputs valid. No simulation or optimization executed.');return
    p['sources'].append({'kind':'Workbook','name':path.name,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'engine_sha256':hashlib.sha256(Path(__file__).with_name('model.py').read_bytes()).hexdigest()})
    result=run(p);stamp=datetime.now().strftime('%Y%m%d_%H%M%S_%f');output=path.with_name('Results_'+stamp+'.xlsx');output.write_bytes(export_workbook(path,result));output.with_suffix('.json').write_text(json.dumps(result,default=str,allow_nan=False),encoding='utf-8');print('Saved '+str(output),flush=True)
if __name__=='__main__':
    try:main()
    except Exception as e:print('STOP: '+str(e),flush=True);sys.exit(1)
