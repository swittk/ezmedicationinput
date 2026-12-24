// Checks executable dependencies, not textual hits in type imports or old files that remain on disk.
// Usage: node build/check-composition-boundary.mjs [checkout]; exit 1 = cutover is not complete.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { transformSync } from 'esbuild';

const generic='src/composition/kernel.ts', facade='src/composition/parse.ts', entry='src/index.ts';
const retired=new Set(['src/hpsg/clause-parser.ts','src/hpsg/utterance.ts','src/hpsg/chart.ts','src/hpsg/unification.ts','src/hpsg/rule-context.ts','src/instruction-action-parser.ts','src/hpsg/constructions.ts','src/hpsg/event-lexicon.ts']);
const genericModule=p=>p===generic||p==='src/utils/character-classes.ts'||p==='src/utils/lexical-window.ts'||p==='src/composition/lexical-incidence.ts'||p==='src/composition/lexical-reading.ts'||p==='src/composition/vocabulary.ts'||p==='src/composition/shape.ts'||p==='src/composition/lexical-equations.ts'||p==='src/composition/lexical-spelling.ts'||p==='src/composition/cardinality.ts'||p==='src/composition/region.ts'||p==='src/composition/bounded.ts'||p.startsWith('src/composition/kernel/');
const literal=n=>n&&(ts.isStringLiteral(n)||ts.isNoSubstitutionTemplateLiteral(n));
function imports(filename,source) {
  const loader=filename.endsWith('.ts')?'ts':'js';
  // Value imports used only in type positions disappear here, including old
  // (non-import-type) source syntax. Inspect original ESM before bundler pruning.
  const js=transformSync(source,{loader,format:'esm',target:'es2020',sourcefile:filename}).code;
  const ast=ts.createSourceFile(filename+'.mjs',js,ts.ScriptTarget.ES2020,true,ts.ScriptKind.JS);
  const specs=[],dynamic=[],dispatch=[];
  const idField=n=>n && (ts.isPropertyAccessExpression(n)&&n.name.text==='id' ||
    ts.isElementAccessExpression(n)&&literal(n.argumentExpression)&&n.argumentExpression.text==='id');
  const walk=n=>{
    if((ts.isImportDeclaration(n)||ts.isExportDeclaration(n))&&literal(n.moduleSpecifier))specs.push(n.moduleSpecifier.text);
    if(ts.isCallExpression(n)&&(n.expression.kind===ts.SyntaxKind.ImportKeyword ||
        ts.isIdentifier(n.expression)&&n.expression.text==='require')){
      if(literal(n.arguments[0]))specs.push(n.arguments[0].text);else dynamic.push(n.getText(ast));
    }
    if(genericModule(filename)){
      if(ts.isSwitchStatement(n)&&idField(n.expression) ||
          ts.isBinaryExpression(n)&&(idField(n.left)&&literal(n.right)||idField(n.right)&&literal(n.left))&&
          ['===','==','!==','!='].includes(n.operatorToken.getText(ast)))dispatch.push(n.getText(ast).slice(0,120));
    }
    ts.forEachChild(n,walk);
  };
  walk(ast);return {specs,dynamic,dispatch};
}
export function auditCompositionBoundary(cwd) {
  const edges=new Map(),missing=new Set(),violations=[];
  const pkgFile=path.join(cwd,"package.json");
  const localImports=fs.existsSync(pkgFile)?JSON.parse(fs.readFileSync(pkgFile,"utf8")).imports??{}:{};
  function resolve(from,spec){
    if(spec.startsWith("#")){
      const entry=localImports[spec],target=typeof entry==="string"?entry:entry?.default;
      if(!target?.startsWith("./")){missing.add(from+" -> "+spec);return;}
      return resolve("package.json",target);
    }
    if(!spec.startsWith('.'))return;
    const base=path.normalize(path.join(path.dirname(from),spec));
    for(const f of [base,base+'.ts',base+'.js',base+'.json',path.join(base,'index.ts'),base.replace(/\.js$/,'.ts')])
      if(fs.statSync(path.join(cwd,f),{throwIfNoEntry:false})?.isFile())return f;
    missing.add(from+' -> '+spec);
  }
  function graph(root){
    if(!fs.existsSync(path.join(cwd,root)))return new Map();
    const previous=new Map([[root,null]]),queue=[root];
    for(let i=0;i<queue.length;i++){
      const file=queue[i];if(file.endsWith('.json'))continue;
      let dependencies=edges.get(file);
      if(!dependencies){
        dependencies=[];edges.set(file,dependencies);
        const {specs,dynamic,dispatch}=imports(file,fs.readFileSync(path.join(cwd,file),'utf8'));
        for(const expression of dynamic)violations.push({file,reason:'unresolved runtime import',expression});
        for(const expression of dispatch)violations.push({file,reason:'generic control flow inspects a literal family/port id',expression});
        for(const spec of specs){
          const dep=resolve(file,spec);
          if(genericModule(file)&&(!dep||!genericModule(dep)))violations.push({file,reason:'generic kernel depends outside its grammar-neutral boundary',dependency:dep??spec});
          if(dep)dependencies.push(dep);
        }
      }
      for(const dep of dependencies)if(!previous.has(dep)){previous.set(dep,file);queue.push(dep);}
    }
    return previous;
  }
  function witness(parents,node){if(!parents.has(node))return null;const a=[];
    for(let k=node;k!==null;k=parents.get(k))a.push(k);return a.reverse();}
  const publicGraph=graph(entry),faceGraph=graph(facade),coreGraph=graph(generic);
  const paths={publicFacade:witness(publicGraph,facade),facadeKernel:witness(faceGraph,generic)};
  if(!paths.publicFacade)violations.push({reason:'package public graph does not reach reconstruction facade'});
  if(!paths.facadeKernel)violations.push({reason:'reconstruction facade does not reach generic kernel'});
  const authoringOnly=witness(publicGraph,'src/composition/registry.ts');
  if(authoringOnly)violations.push({reason:'clinical entry imports the authoring registry',chain:authoringOnly});
  for(const old of retired){const chain=witness(publicGraph,old);if(chain)violations.push({reason:'public graph still reaches retired composition',chain});}
  for(const ref of missing)violations.push({reason:'unresolved local runtime dependency',ref});
  return {publicModules:publicGraph.size,kernelModules:coreGraph.size,paths,violations};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const r=auditCompositionBoundary(path.resolve(process.argv[2]??path.join(path.dirname(fileURLToPath(import.meta.url)),'..')));
  console.log(JSON.stringify(r,null,2));if(r.violations.length)process.exitCode=1;
}
