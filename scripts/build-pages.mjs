// Build the client-only Pages site separately from the Sites worker.
// Run at the checkout root with ENGREEN_API_ORIGIN set to the live Sites origin.
import {execFileSync} from 'node:child_process';
import {copyFile, lstat, readFile, writeFile} from 'node:fs/promises';
import {dirname, join, relative, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import react from '@vitejs/plugin-react';
import {build} from 'vite';
import {checkedOrigin} from './pages/api.mjs';

const origin = checkedOrigin(process.env.ENGREEN_API_ORIGIN);
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const out = join(root, 'work/gh-pages');
const source = join(root, 'public');

// Fail on source drift instead of silently publishing broken deep paths.
function rewrite(input, filename, rules) {
  for (const [from, to, count = 1] of rules) {
    if (input.split(from).length !== count + 1) throw new Error('Review Pages path in ' + filename + ' for ' + from);
    input = input.replaceAll(from, to);
  }
  return input;
}

const changes = new Map([
  ['app/page.tsx', [
    ["'use client';", "'use client';\nimport {pagesData} from '../scripts/pages/api.mjs';"],
    ["fetch('/defaults.json')", "fetch('./defaults.json')", 2],
    ["fetch('/schema.json')", "fetch('./schema.json')"],
    ["new Worker('/compute-worker.js", "new Worker('./compute-worker.js"],
    ["fetch('/api/pvgis?'+query)", "pagesData('pvgis',query)"],
    ["fetch('/api/fx?'+query)", "pagesData('fx',query)"],
    ["fetch('/' + name)", "fetch('./' + name)"],
    ["href={'/' + codeFile}", "href={'./' + codeFile}"],
    ['src="/engreen-reference.png"', 'src="./engreen-reference.png"'],
  ]],
  ['app/BoqWorkspace.tsx', [["fetch('/BoQ_template.xlsx')", "fetch('./BoQ_template.xlsx')"]]],
  ['app/ProjectGuide.tsx', [['src="/favicon.svg"', 'src="./favicon.svg"']]],
]);
const adaptPaths = {
  name:'engreen-pages-paths',
  enforce:'pre',
  transform(code,id) {
    const path = relative(root,id).split(sep).join('/');
    const rules = changes.get(path);
    if (rules) return rewrite(code, path, rules);
  },
};

// Vite must never bulk copy local files, generated reports or Python caches.
// Only tracked engine dependencies and explicitly required assets are shipped.
const tracked = new Set(execFileSync('git',['ls-files','-z','--','public'],{cwd:root,encoding:'utf8'}).split('\0'));
const worker = await readFile(join(source,'compute-worker.js'),'utf8');
const declaration = worker.match(/const files=\[((?:'[-.\w]+',?)+)\];/)?.[1];
if (!declaration) throw new Error('Review the list of assets in compute-worker.js.');
const assets = new Set(['defaults.json','favicon.svg','engreen-reference.png','BoQ_template.xlsx',
  'README_EN.md','README_IT.md','run.py','compute-worker.js',
  ...Array.from(declaration.matchAll(/'([-.\w]+)'/g), m=>m[1])]);
for (const name of assets) {
  if (!tracked.has('public/'+name) || !(await lstat(join(source,name))).isFile()) {
    throw new Error('Missing or untracked public asset: '+name);
  }
}
const pagesWorker = rewrite(worker, 'compute-worker.js', [["fetch('/'+name,", "fetch('./'+name,"]]);

await build({
  configFile:false, root:join(root,'scripts/pages'), base:'./',
  publicDir:false, envDir:false, plugins:[adaptPaths,react()],
  css:{postcss:{plugins:[]}},
  build:{outDir:out, emptyOutDir:true, copyPublicDir:false},
});
for (const name of assets) {
  if (name==='compute-worker.js') await writeFile(join(out,name),pagesWorker);
  else await copyFile(join(source,name),join(out,name));
}
await writeFile(join(out,'api-origin.json'),JSON.stringify({origin})+'\n');
await writeFile(join(out,'.nojekyll'),'');
console.log('Pages client and '+assets.size+' verified public files ready in work/gh-pages.');
