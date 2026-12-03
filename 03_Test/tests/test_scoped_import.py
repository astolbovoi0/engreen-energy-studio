import base64,io,json,sys,tempfile,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import project_io,bridge,openpyxl
from unittest.mock import patch

class ScopedImportsTests(unittest.TestCase):
    def parse(self,text,scope,mapping):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'data.csv';path.write_text(text,encoding='utf-8')
            return project_io.parse_import(path,'data.csv',dict(header_row=1,mapping=mapping,profile_name='Base',scope=scope,intent='profiles'))

    def test_grid_import_needs_no_demand_and_preserves_explicit_zero(self):
        result=self.parse('timestamp,grid_available,load_kW\n2027-01-01 00:00,0,99\n2027-01-01 01:00,1,88','grid',dict(timestamp=0,grid_available=1,load_kW=2))
        self.assertEqual([r['grid_available'] for r in result['profiles']],[0,1])
        self.assertTrue(all('load_kW' not in r for r in result['profiles']))
        self.assertFalse(any('demand' in warning for warning in result['summary']['warnings']))

    def test_prices_import_needs_no_demand(self):
        result=self.parse('timestamp,grid_price_USD\n2027-01-01 00:00,0\n2027-01-01 01:00,0.4','prices',dict(timestamp=0,grid_price=1))
        self.assertEqual(result['source']['price_currencies'],{'grid_price':'USD'})
        self.assertEqual(result['profiles'][0]['grid_price'],0)

    def test_load_import_ignores_solar_grid_and_prices(self):
        result=self.parse('timestamp,load_kW,pv_capacity_factor,grid_available,grid_price\n2027-01-01 00:00,5,0.8,0,99','load',dict(timestamp=0,load_kW=1,pv_capacity_factor=2,grid_available=3,grid_price=4))
        self.assertEqual(set(result['profiles'][0]),{'profile','timestamp','load_kW'})
        with self.assertRaisesRegex(ValueError,'Map either average load'):
            self.parse('timestamp,grid_price\n2027-01-01 00:00,0.2','load',dict(timestamp=0,grid_price=1))

    def test_downloaded_load_template_contains_only_demand_fields(self):
        template=openpyxl.load_workbook(Path(__file__).resolve().parents[1]/'public/Engreen_Master.xlsx')
        with patch('bridge.openpyxl.load_workbook',return_value=template):
            result=json.loads(bridge.handle('template',json.dumps(dict(start='2027-01-01T00:00',rows=2,step=1))))
        workbook=openpyxl.load_workbook(io.BytesIO(base64.b64decode(result['xlsx'])))
        self.assertEqual(workbook.sheetnames,['Profiles'])
        self.assertEqual([workbook['Profiles'].cell(6,c).value for c in range(1,6)],['profile','timestamp','load_kW','load_kWh','priority_load_kW'])
        self.assertIsNone(workbook['Profiles']['C7'].value)
        self.assertIsNone(workbook['Profiles']['E7'].value)

if __name__=='__main__':unittest.main()
