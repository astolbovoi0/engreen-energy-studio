// Reviewed origins only. Updating the selected host in api-origin.json does
// not require a new bundle when Sites finishes the username migration.
export function checkedOrigin(origin) {
  if (origin !== 'https://engreen-energy-studio.miniebony16.chatgpt.site' &&
      origin !== 'https://engreen-energy-studio.andrea-stolbovoi.chatgpt.site') {
    throw new Error('Unrecognized Engreen API host. Check ENGREEN_API_ORIGIN.');
  }
  return origin;
}

function publicParameters(service, params) {
  const keys = service === 'fx' ? ['base','target'] :
    service === 'pvgis' ? ['lat','lon','angle','aspect','loss','startyear','raddatabase'] : [];
  if (!keys.length || !(params instanceof URLSearchParams) || params.size !== keys.length) {
    throw new Error('Unsupported request. Only exchange rates and PVGIS are available.');
  }
  // Rebuild a scalar-only query. Never forward a project, file or load profile.
  const allowed = new URLSearchParams();
  for (const key of keys) {
    const value = params.get(key);
    if (!value || (service === 'fx' ? !/^[a-z]{3}$/i.test(value) :
        key === 'raddatabase' ? !['PVGIS-SARAH3','PVGIS-ERA5','PVGIS-NSRDB'].includes(value) :
        !value.trim() || !Number.isFinite(Number(value)))) {
      throw new Error('Check the value of ' + key + ' before requesting data.');
    }
    allowed.set(key, value);
  }
  return allowed;
}

export async function pagesData(service, params, fetcher = fetch) {
  const query = publicParameters(service, params);
  const options = {cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer', redirect:'error'};
  const config = await fetcher('./api-origin.json', options);
  if (!config.ok) throw new Error('Could not load the Engreen API configuration.');
  const origin = checkedOrigin((await config.json()).origin);
  return fetcher(origin + '/api/' + service + '?' + query, options);
}
