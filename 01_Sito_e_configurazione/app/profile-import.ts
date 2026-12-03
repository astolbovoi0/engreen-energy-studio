import {inputCurrency} from './currency-inputs.ts';
type D = Record<string, any>;
export type ImportMode = 'add' | 'replace-matching' | 'replace-all' | 'update-values';
const names = (rows:D[]) => [...new Set<string>(rows.map(row => String(row.profile)))];

export function profileImportPlan(project:D, parsed:D, mode:ImportMode, step:number|null) {
  const existing:D[] = project.profiles || [], incoming:D[] = parsed.profiles || [];
  const incomingNames = names(incoming), existingNames = names(existing);
  const matchingNames = incomingNames.filter(name => existingNames.includes(name));
  const retained = mode === 'replace-all' ? [] : mode === 'replace-matching' ? existing.filter(row => !incomingNames.includes(String(row.profile))) : existing;
  const finalNames = names([...retained, ...incoming]);
  const removedNames = existingNames.filter(name => !finalNames.includes(name));
  const replacedNames = mode === 'replace-all' ? existingNames : mode === 'replace-matching' ? matchingNames : [];
  const missingYearProfiles = [...new Set<string>((project.years || []).map((year:D) => String(year.profile)).filter((name:string) => !finalNames.includes(name)))];
  const stepChanged = step !== project.settings.step;
  const mismatchedCurrencies = Object.entries(parsed.source?.price_currencies || {}).filter(([field,currency]) => currency !== inputCurrency(project,'profiles.'+field)).map(([field,currency])=>`${currency} for ${field} (expected ${inputCurrency(project,'profiles.'+field)||'a configured currency'})`);
  let error = '';
  if (!['add','replace-matching','replace-all'].includes(mode)) error = 'Choose how to add these profiles.';
  else if (!incoming.length) error = 'There are no supplied data rows to import.';
  else if (mode === 'add' && matchingNames.length) error = `Profiles already exist: ${matchingNames.join(', ')}. Choose Replace matching profiles, or give the incoming profile a different name.`;
  else if (step === null || ![.25,.5,1].includes(step)) error = 'Choose a 15, 30 or 60 minute time step.';
  else if (parsed.summary?.inferred_step != null && Math.abs(parsed.summary.inferred_step - step) > 1e-8) error = 'The selected time step does not match the source timestamps. Correct the source or select its detected step. Import does not resample data.';
  else if (stepChanged && retained.length) error = 'The time step applies to every profile. Existing profiles would keep a different resolution. Replace all profiles, or import a source with the current project time step.';
  else if (mismatchedCurrencies.length) error = `Source price headers specify ${mismatchedCurrencies.join(', ')}. Set the purchase or revenue input currency in Currencies and exchange rates before importing. Import preserves the supplied amounts; conversion happens when calculating.`;
  return {incomingNames, matchingNames, retained, removedNames, replacedNames, missingYearProfiles, stepChanged, removedRows:existing.length-retained.length, retainedRows:retained.length, resultingRows:retained.length+incoming.length, resultingProfiles:finalNames.length, error};
}

export function mergeImportedProfiles(project:D, parsed:D, mode:ImportMode, step:number, importedAt=new Date().toISOString()) {
  const plan = profileImportPlan(project, parsed, mode, step);
  if (plan.error) throw new Error(plan.error);
  const next:D = {...project, settings:{...project.settings, step, inputs_reviewed:false}, profiles:[...plan.retained,...parsed.profiles]};
  next.profile_patterns = (project.profile_patterns || []).filter((item:D) => !plan.replacedNames.includes(String(item.profile)));
  next.sources = (project.sources || []).filter((item:D) => !(item.kind === 'Profile repetition' && plan.replacedNames.includes(String(item.profile))));
  next.sources.push({kind:'Profile import', ...parsed.source, profiles:plan.incomingNames, rows:parsed.profiles.length, mode, confirmed_step_hours:step, imported_at:importedAt});
  return next;
}
