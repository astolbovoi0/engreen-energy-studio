/** The optional procurement document has its own line IDs, units and price bases.
 * Keep them independent of the investment method used by the sizing model. */
export type BoqItem = {
  row: number;
  code: string;
  label: string;
  description: string;
  unit: string;
};
export type BoqDraft = {
  title: string;
  location: string;
  base: string;
  second: string;
  fx: number | null;
  spares: number | null;
  /** Optional opt-in sections. Missing in older drafts means all sections enabled. */
  enabledSections?: string[];
  lines: Record<number, {
    qty: number | null;
    rate: number | null;
    description: string;
    unit: string;
  }>;
};
type Section = {id: string; title: string; subtotal: number; items: BoqItem[]};
type Amounts = {qty: number; rate: number; total: number; converted: number};

function item(row: number, code: string, unit: string, label: string, description = label): BoqItem {
  return {row, code, unit, label, description};
}

// Keep the template's numbering, including its jump from A.4.3 to A.4.5.
export const boqSections: Section[] = [
  {id: 'A.1', title: 'Design', subtotal: 17, items: [
    item(15, 'A.1.1', 'ls', 'Feasibility studies and licensing'),
    item(16, 'A.1.2', 'ls', 'Detailed engineering'),
  ]},
  {id: 'A.2', title: 'Generation system', subtotal: 29, items: [
    item(21, 'A.2.1', 'kW', 'PV modules',
      'Photovoltaic modules as specified in the project design and drawings, secured with anti-theft screws'),
    item(22, 'A.2.2', 'kW', 'PV mounting structures',
      'Supply and installation of mounting structures for PV modules'),
    item(23, 'A.2.3', 'kW', 'PV inverters',
      'Supply and installation of PV inverters in accordance with the project design and technical specifications'),
    item(24, 'A.2.4', 'ls', 'Battery management system',
      'Supply and installation of the battery management system in accordance with the project specifications'),
    item(25, 'A.2.5', 'kWh', 'Lithium batteries and accessories',
      'Supply and installation of lithium batteries and accessories, including connection cables, as specified in the project'),
    item(26, 'A.2.6', 'kW', 'Distribution boards',
      'Supply and installation of distribution boards with switchgear, protection, insulation and air conditioning as specified in the project'),
    item(27, 'A.2.7', 'ls', 'Plant wiring and earthing',
      'Wiring, earthing and electrical connections between plant equipment using the specified cables'),
    item(28, 'A.2.8', 'kVA', 'Backup diesel generator',
      'Supply and assembly of a backup diesel generator set with all accessories required for operation'),
  ]},
  {id: 'A.3', title: 'Plant facilities', subtotal: 38, items: [
    item(33, 'A.3.1', 'ls', 'Land clearing and access road preparation'),
    item(34, 'A.3.2', 'm', 'Fencing and lighting',
      'Supply and installation of fencing and external lighting along the perimeter of the PV array as specified in the terms of reference'),
    item(35, 'A.3.3', 'ls', 'Office and sanitation',
      'Toilet and office building using local materials or a preassembled container'),
    item(36, 'A.3.4', 'ls', 'Fire protection, first aid and safety',
      'Provision of fire extinguishers, a first aid kit and safety equipment'),
    item(37, 'A.3.5', 'ls', 'Remote monitoring and control',
      'Supply and installation of remote monitoring, supervision and control equipment and applications meeting international standards, excluding CCTV'),
  ]},
  {id: 'A.4', title: 'PUE facilities', subtotal: 47, items: [
    item(42, 'A.4.1', 'ls', '250 W fridges', 'Supply and installation of 250 W fridges'),
    item(43, 'A.4.2', 'ls', '9 kW milling machine', 'Supply and installation of a 9 kW milling machine'),
    item(44, 'A.4.3', 'ls', 'TV, speaker and satellite decoder',
      'Supply and installation of a TV, speaker and satellite TV decoder'),
    item(45, 'A.4.5', 'ls', 'Construction of the productive hub'),
  ]},
  {id: 'B.1', title: 'Planning', subtotal: 56, items: [
    item(53, 'B.1.1', 'ls', 'Overhead line stakeout and user mapping'),
    item(54, 'B.1.2', 'ls', 'Drawings and plans'),
  ]},
  {id: 'B.2', title: 'Distribution network', subtotal: 70, items: [
    item(60, 'B.2.1', 'n', 'MV poles', 'Supply of wooden poles for medium-voltage lines'),
    item(61, 'B.2.2', 'n', 'LV poles', 'Supply of wooden poles for main and secondary low-voltage lines'),
    item(62, 'B.2.3', 'm', 'MV line cable', 'Supply of Ferret conductor for the medium-voltage line'),
    item(63, 'B.2.4', 'm', 'Main line cable', 'Supply of 3 × 70 mm² cable for the main line'),
    item(64, 'B.2.5', 'm', 'Secondary branch cable', 'Supply of 3 × 35 mm² cable for secondary branches'),
    item(65, 'B.2.6', 'n', 'Step-up transformers',
      'Supply and installation of 0.4/20 kV step-up transformers, including supporting structures and electrical boards'),
    item(66, 'B.2.7', 'n', 'Step-down transformers',
      'Supply and installation of 20/0.4 kV step-down transformers, including supporting structures and electrical boards'),
    item(67, 'B.2.8', 'n', 'MV accessories per pole',
      'Supply of MV accessories per pole, including stays, protection, rods and earthing'),
    item(68, 'B.2.9', 'n', 'LV accessories per pole',
      'Supply of LV accessories per pole, including stays, protection, rods and earthing'),
    item(69, 'B.2.10', 'm', 'Grid installation'),
  ]},
  {id: 'B.3', title: 'Energy hub wiring', subtotal: 80, items: [
    item(74, 'B.3.1', 'm²', 'Energy hub wiring',
      'Wiring of energy hub rooms, including earthing and safety equipment in accordance with the technical specifications'),
    item(75, 'B.3.2', 'n', 'Energy meters', 'Supply of energy meters'),
    item(76, 'B.3.3', 'ls', 'Meter communications', 'Meter base station and billing communication system'),
    item(77, 'B.3.4', 'n', 'Pole boxes and cables', 'Supply and installation of pole-top boxes and connection cables'),
    item(78, 'B.3.5', 'n', 'LED streetlights', 'Supply and installation of LED streetlights'),
    item(79, 'B.3.6', 'n', '50 W solar home systems', '50 W solar home systems for households outside the distribution network'),
  ]},
  {id: 'C.1', title: 'Spare parts', subtotal: 88, items: [
    item(85, 'C.1.1', 'kW', 'Spare PV modules', 'Spare photovoltaic modules'),
    item(86, 'C.1.2', 'n', 'After-sales service'),
    item(87, 'C.1.3', 'ls', 'Toolbox and ancillary spare parts'),
  ]},
  {id: 'C.2', title: 'Maintenance', subtotal: 93, items: [
    item(91, 'C.2.1', 'ls', 'O&M documentation', 'O&M log sheets, manuals and as-built drawings'),
    item(92, 'C.2.2', 'ls', 'Commissioning and training', 'Field commissioning, document preparation and training'),
  ]},
  {id: 'D', title: 'Logistics and taxes', subtotal: 103, items: [
    item(98, 'D.1.1', 'ls', 'Shipping of components'),
    item(99, 'D.1.2', '%', 'Logistics'),
    item(100, 'D.1.3', '%', 'Import duties'),
    item(101, 'D.1.4', '%', 'VAT'),
    item(102, 'D.1.5', '%', 'EPC mark-up'),
  ]},
];

export function newBoqDraft(): BoqDraft {
  const lines: BoqDraft['lines'] = {};
  for (const {items} of boqSections) {
    for (const {row, unit, description} of items) {
      lines[row] = {qty: unit === 'ls' ? 1 : 0, rate: 0, description, unit};
    }
  }
  return {title: '', location: '', base: '', second: '', fx: null, spares: 2, lines};
}

// The template applies logistics and EPC to a narrower list than the line 95
// subtotal, excluding productive use equipment. Import duties and VAT exclude
// after-sales service. EPC includes shipping, duties and VAT but not logistics.
const logisticsBase = [17, 29, 38, 56, 70, 80, 88, 93];
const dutyBase = [29, 36, 37, 75, 76, 77, 78, 85, 87];
const percentBases: Record<number, number[]> = {
  99: logisticsBase,
  100: dutyBase,
  101: [...dutyBase, 34, 35, 70],
  102: [...logisticsBase, 98, 100, 101],
};

// Use the very same eligible rows in the sizing model and the Excel document.
// Expand subtotals to item IDs, retaining references to earlier charges.
export function eligibleWorkbookRows(row:number):number[] {
  return (percentBases[row]??[]).flatMap(id=>
    boqSections.find(s=>s.subtotal===id)?.items.map(item=>item.row)??[id]);
}

/** Screen percentages use percentage points. In Excel, E6 and E99:E102
 * hold fractions. Formulas have no leading '=' and amounts retain precision.
 * Invalid fields contribute zero to the preview and must block the download. */
export function calculateBoq(d: BoqDraft) {
  const rows: Record<number, Amounts> = {};
  const formulas: Record<string, string> = {};
  const errors: string[] = [];
  function required(value: unknown, label: string) {
    if (typeof value !== 'string' || !value.trim()) errors.push('Enter ' + label + '.');
  }
  function value(n: unknown, label: string, positive = false): number {
    if (typeof n === 'number' && Number.isFinite(n) && (positive ? n > 0 : n >= 0)) return n;
    errors.push(label + (positive ? ' must be greater than 0.' : ' must be 0 or more.'));
    return 0;
  }
  required(d.title, 'a project title');
  required(d.location, 'a project location');
  const validCode = (code: unknown) => typeof code === 'string' && /^[A-Z]{3}$/.test(code);
  if (!validCode(d.base)) errors.push('Enter the reference currency as a three-letter code.');
  if (!validCode(d.second)) errors.push('Enter the second currency as a three-letter code.');
  else if (d.base === d.second) errors.push('Choose two different currencies.');
  const fx = value(d.fx, 'The exchange rate', true);
  const enabled=(id:string)=>!Array.isArray(d.enabledSections)||d.enabledSections.includes(id);
  if(Array.isArray(d.enabledSections)&&!d.enabledSections.some(id=>boqSections.some(section=>section.id===id)))
    errors.push('Select at least one BoQ section.');
  const spares=enabled('C.1')?value(d.spares, 'Spare PV modules (%)'):0;
  const sum = (ids: number[], field: 'total' | 'converted') => ids.reduce((n, id) => n + rows[id][field], 0);
  const sumFormula = (ids: number[], column: string) => 'SUM(' + ids.map(id => column + id).join(',') + ')';
  function subtotal(row: number, ids: number[], contiguous = false) {
    for (const col of ['G', 'H']) {
      formulas[col + row] = contiguous
        ? 'SUM(' + col + ids[0] + ':' + col + ids[ids.length - 1] + ')'
        : sumFormula(ids, col);
    }
    rows[row] = {
      qty: 0, rate: 0,
      total: value(sum(ids, 'total'), 'Subtotal in row ' + row),
      converted: value(sum(ids, 'converted'), 'Converted subtotal in row ' + row),
    };
  }
  for (const group of boqSections) {
    for (const {row, code} of group.items) {
      if(!enabled(group.id)){
        // Keep the Excel template row for traceability, but neither request
        // its data nor include its saved value in the displayed totals.
        rows[row]={qty:0,rate:0,total:0,converted:0};
        formulas['G'+row]='0';
        formulas['H'+row]='G'+row+'*$H$6';
        continue;
      }
      const input = d.lines?.[row];
      required(input?.description, 'a description for ' + code);
      required(input?.unit, 'a unit for ' + code);
      const basis = percentBases[row];
      let qty: number;
      let rate: number;
      if (row === 68) {
        qty = rows[61].qty;
        formulas.E68 = 'E61';
      } else if (row === 69) {
        qty = value(rows[62].qty + rows[63].qty + rows[64].qty, code + ' line length');
        formulas.E69 = 'SUM(E62:E64)';
      } else if (row === 85) {
        qty = value(rows[21].qty * (spares / 100), code + ' spare quantity');
        formulas.E85 = 'E21*$E$6';
      } else {
        qty = value(input?.qty, code + (basis ? ' percentage' : ' quantity'));
      }
      if (row === 85) {
        rate = rows[21].rate;
        formulas.F85 = 'F21';
      } else if (basis) {
        rate = value(sum(basis, 'total'), code + ' eligible amount');
        formulas['F' + row] = sumFormula(basis, 'G');
      } else {
        rate = value(input?.rate, code + ' unit price');
      }
      const total = value((basis ? qty / 100 : qty) * rate, code + ' total');
      rows[row] = {qty, rate, total, converted: value(total * fx, code + ' converted total')};
      formulas['G' + row] = 'E' + row + '*F' + row;
      formulas['H' + row] = 'G' + row + '*$H$6';
    }
    subtotal(group.subtotal, group.items.map(item => item.row), true);
  }
  subtotal(95, boqSections.filter(section => section.id !== 'D').map(section => section.subtotal));
  subtotal(105, [95, 103]);
  return {rows, formulas, errors};
}
