import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
test('progress events never settle or delete an in-flight engine request',async()=>{
 const source=fs.readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8'),ast=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const home=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='Home');const engine=home.body.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='engine');
 const context={worker:{current:null},tasks:{current:{}},seq:{current:0},logs:[],progress:undefined};
 context.Logs=update=>context.logs=update(context.logs);context.CalculationState=value=>context.progress=value;
 context.Worker=class{postMessage(data){this.request=data;}terminate(){}};
 vm.createContext(context);vm.runInContext(ts.transpileModule(engine.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,context);
 let settled=false;const pending=context.engine('run',{}).then(value=>{settled=true;return value;});const worker=context.worker.current,id=worker.request.id;
 worker.onmessage({data:{id,type:'progress',progress:{message:'Testing PV 20 kWp',evaluations:3}}});await Promise.resolve();assert.equal(settled,false);assert.ok(context.tasks.current[id]);assert.equal(context.progress.evaluations,3);
 worker.onmessage({data:{id,type:'done',result:{version:2}}});assert.equal((await pending).version,2);assert.equal(context.tasks.current[id],undefined);
 worker.onmessage({data:{id,type:'progress',progress:{message:'Late old event'}}});assert.equal(context.progress.message,'Testing PV 20 kWp');
});
