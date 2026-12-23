// Dev-only: follow symbol-resolved source references against frozen Git objects; never load the old parser.
import ts from "typescript";
import {retiredChartDelegation} from "./retired-chart-delegation.mjs";
import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";
const SHA="96516d7aadc814c2f303e5edddf2d40185f9ea83",dir=path.resolve(process.argv[2]??"."), out=process.argv[3],root="/ezmed-frozen-ref/";
const git=(args,opts={})=>execFileSync("git",["-C",dir,...args],{maxBuffer:96<<20,...opts});
const objects=git(["ls-tree","-r",SHA,"src"],{encoding:"utf8"}).trim().split("\n").map(line=>{const [info,file]=line.split("\t");return [info.split(" ")[2],file];}).filter(([,file])=>/\.(ts|json)$/.test(file));
const batch=git(["cat-file","--batch"],{input:objects.map(([id])=>id).join("\n")+"\n"}),files=new Map();
let at=0;for(const [,file] of objects){const nl=batch.indexOf(10,at),len=Number(batch.toString("utf8",at,nl).split(" ")[2]);files.set(root+file,batch.toString("utf8",nl+1,nl+1+len));at=nl+len+2;}
const config={target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,moduleResolution:ts.ModuleResolutionKind.NodeJs,resolveJsonModule:true,noLib:true,types:[],skipLibCheck:true};
const host=ts.createCompilerHost(config,true),dirs=new Set();for(const name of files.keys()){let p=path.dirname(name);while(!dirs.has(p)){dirs.add(p);if(p==="/")break;p=path.dirname(p);}}
Object.assign(host,{readFile:n=>files.get(n),fileExists:n=>files.has(n),directoryExists:n=>dirs.has(n),realpath:x=>x,
  getSourceFile:(n,t)=>files.has(n)?ts.createSourceFile(n,files.get(n),t,true,n.endsWith(".json")?ts.ScriptKind.JSON:ts.ScriptKind.TS):undefined});
const program=ts.createProgram([...files.keys()].filter(n=>n.endsWith(".ts")),config,host),checker=program.getTypeChecker(),anchors=new Map(),bindings=new Map(),owners=new Map(),byShort=new Map();
function anchor(n,scope){
  if(ts.isArrowFunction(n)&&!n.name){
    // Object.assign(callback,{native}) carries two callable slots. Keep
    // the actual ordinary callback as well as its optimized counterpart.
    const wrapper=n.parent;
    if(ts.isCallExpression(wrapper)&&wrapper.expression.getText()==="Object.assign"&&wrapper.arguments[0]===n){
      let property=wrapper.parent;
      while(property&&(ts.isConditionalExpression(property)||ts.isParenthesizedExpression(property)))property=property.parent;
      if(property&&ts.isPropertyAssignment(property)&&["admitsDaughters","admitsMother","owns"].includes(property.name.getText()))
        return [property.name.getText()+"@"+(n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line+1),"callable"];
    }
    const assign=n.parent;
    if(ts.isBinaryExpression(assign)&&assign.right===n&&assign.operatorToken.kind===ts.SyntaxKind.EqualsToken&&ts.isPropertyAccessExpression(assign.left)&&["completeProduct","coversArguments","admitsMother","admitsDaughters","owns","compareRoots","refinesLocalRoot"].includes(assign.left.name.text))
       return [assign.left.name.text+"@"+(n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line+1),"callable"];
    let q=n.parent; // Anonymous conditional installation is a real callable.
    while(q&&(ts.isConditionalExpression(q)||ts.isParenthesizedExpression(q)||ts.isBinaryExpression(q)))q=q.parent;
    if(q&&ts.isPropertyAssignment(q)&&q.initializer!==n&&["completeProduct","coversArguments","admitsMother","admitsDaughters","owns","compareRoots","refinesLocalRoot"].includes(q.name.getText()))
      return [q.name.getText()+"@"+(n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line+1),"callable"];
  }
  if(ts.isArrowFunction(n)&&ts.isCallExpression(n.parent)){
    const call=n.parent,i=call.arguments.indexOf(n),param=i>=0&&checker.getResolvedSignature(call)?.declaration?.parameters[i];
    if(param?.name?.getText()==="owns")return ["ownsArgument@"+(n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line+1),"callable"];
  }
  if(!n.name)return;
  const name=n.name.getText();
  if(ts.isFunctionDeclaration(n)&&n.body || ts.isMethodDeclaration(n)&&n.body || ts.isGetAccessor(n)&&n.body || ts.isSetAccessor(n)&&n.body)
    return [name,"callable"];
  if(ts.isVariableDeclaration(n)&&n.initializer){
    if(ts.isArrowFunction(n.initializer)||ts.isFunctionExpression(n.initializer)) return [name,"callable"];
    if(!scope || ts.isObjectLiteralExpression(n.initializer)||ts.isArrayLiteralExpression(n.initializer))return [name,"data"];
  }
  if(ts.isPropertyAssignment(n)&&(ts.isArrowFunction(n.initializer)||ts.isFunctionExpression(n.initializer)))return [name,"callable"];
  if(ts.isClassDeclaration(n))return [name,"class"];
}
function enlist(sf,n,scope){
  if(ts.isTypeNode(n)||ts.isInterfaceDeclaration(n)||ts.isTypeAliasDeclaration(n)||ts.isImportDeclaration(n))return;
  const pair=anchor(n,scope);let owner=scope;
  if(pair){
    const [name,kind]=pair,file=sf.fileName.slice(root.length),parent=scope?scope.split("#")[1]+".":"";
    let id=file+"#"+parent+name;const line=sf.getLineAndCharacterOfPosition(n.getStart(sf)).line+1;
    if(anchors.has(id))id+="@"+line;
    const a={id,file,name,line,kind,children:[],edges:new Set(),uncertain:new Set()};anchors.set(id,a);owners.set(n,id);
    if(n.name)bindings.set(n,id);if(n.initializer)bindings.set(n.initializer,id);
    if(scope)anchors.get(scope).children.push(id);
    const short=file+"#"+name;if(!byShort.has(short))byShort.set(short,[]);byShort.get(short).push(id);owner=id;
  }
  ts.forEachChild(n,c=>enlist(sf,c,owner));
}
for(const sf of program.getSourceFiles())if(sf.fileName.endsWith(".ts"))enlist(sf,sf,undefined);
function declId(n){if(bindings.has(n))return bindings.get(n);if(n.parent&&bindings.has(n.parent))return bindings.get(n.parent);}
function referenced(n){
  let sym=checker.getSymbolAtLocation(n);if(!sym)return [];
  if(sym.flags&ts.SymbolFlags.Alias)sym=checker.getAliasedSymbol(sym);
  return (sym.declarations??[]).map(declId).filter(Boolean);
}
function scan(n,scope){
  if(ts.isTypeNode(n)||ts.isInterfaceDeclaration(n)||ts.isTypeAliasDeclaration(n)||ts.isImportDeclaration(n))return;
  const nested=owners.get(n);const parent=scope?anchors.get(scope):undefined;
  if(nested){ // Registered object methods and callbacks are eligible, not necessarily called.
    if(parent && (!ts.isFunctionDeclaration(n)&&!ts.isVariableDeclaration(n)||ts.isClassDeclaration(n)))parent.edges.add(nested);
    scope=nested;
  }
  const a=anchors.get(scope);
  if(a&&ts.isIdentifier(n)&&!(n.parent?.name===n&&!ts.isPropertyAccessExpression(n.parent))){
    for(const id of referenced(n))if(a.id!==id)a.edges.add(id);
  }
  if(a&&ts.isCallExpression(n)){
    const fn=n.expression,key=ts.isPropertyAccessExpression(fn)?fn.name:fn;
    if(ts.isElementAccessExpression(fn)||(!referenced(key).length&&ts.isPropertyAccessExpression(fn)&&
      /(?:apply|combine|match|prepare|register|provide|select|nominate|admit|classify|project|operate|construct|native|realize|compile|deduce|publish)/i.test(key.getText())))
      a.uncertain.add(fn.getText().slice(0,135));
  }
  ts.forEachChild(n,c=>scan(c,scope));
}
for(const sf of program.getSourceFiles())if(sf.fileName.endsWith(".ts"))scan(sf,undefined);
const seed=["src/hpsg/clause-parser.ts#parseHpsgClause","src/hpsg/chart.ts#parseHpsgChart","src/hpsg/clause-parser.ts#lexicalClosure",
  "src/hpsg/clause-parser.ts#UNIFY_ADJACENT","src/hpsg/clause-parser.ts#UTTERANCE_RULE","src/hpsg/clause-parser.ts#LEXICAL_RULES","src/hpsg/clause-parser.ts#PHRASE_RULES",
  "src/hpsg/constructions.ts#CONSTRUCTION_SCHEMAS","src/hpsg/unification.ts#combineSigns","src/hpsg/rules/phrase-registry.ts#installedClausePhrases"];
const roots=seed.flatMap(v=>byShort.get(v)??[]),seen=new Map(roots.map(v=>[v,null])),queue=[...roots];
for(let i=0;i<queue.length;i++){const id=queue[i];for(const to of anchors.get(id).edges)if(!seen.has(to)){seen.set(to,id);queue.push(to);}}
// Source-table rows are semantic declarations in their own right, not implementation function names.
const sfFor=p=>program.getSourceFile(root+p);
const namedVar=(sf,name)=>{let result;function visit(n){if(ts.isVariableDeclaration(n)&&n.name.getText()===name)result=n;else ts.forEachChild(n,visit);}visit(sf);return result;};
const schemasFile="src/hpsg/constructions.ts",oldParser="src/hpsg/clause-parser.ts",phraseReg="src/hpsg/rules/phrase-registry.ts";
const orig=n=>n.getText().replace(/\s+/g," ").trim();
function staticRow(parent,suffix,n,knowledge){
  const id=parent+suffix,line=n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line+1,file=parent.split("#")[0];
  anchors.set(id,{id,file,name:suffix,line,kind:"registered-source-row",children:[],edges:new Set(),uncertain:new Set(),knowledge});
  if(seen.has(parent)&&!seen.has(id)){seen.set(id,parent);queue.push(id);}
}
// Stable IDs refer to the FROZEN declaration table, not to ordinals in the replacement engine.
for(const [i,n] of namedVar(sfFor(schemasFile),"CONSTRUCTION_SCHEMAS").initializer.elements.entries()){
  const row=Object.fromEntries(n.properties.map(p=>[p.name.getText(),orig(p.initializer)]));
  const table=schemasFile+"#CONSTRUCTION_SCHEMAS",id=table+"["+i+"]";
  staticRow(table,"["+i+"]",n,row);
  // The former schema has semantic names as well as immutable ordinal paths.
  // Several mothers share a type; ambiguous aliases intentionally stay unresolved.
  for(const name of new Set([row.operation&&JSON.parse(row.operation),JSON.parse(row.motherType),
    [JSON.parse(row.left).join(","),JSON.parse(row.right).join(",")].join("+")].filter(Boolean))){
    const alias=table+"["+name+"]",refs=byShort.get(alias)??[];refs.push(id);byShort.set(alias,refs);
  }
}
const lexDecl=namedVar(sfFor(oldParser),"LEXICAL_RULES");
for(const n of lexDecl.initializer.elements)staticRow(oldParser+"#LEXICAL_RULES","["+orig(n).split("(")[0]+"]",n,{provider:orig(n)});
const pnode=sfFor(phraseReg),ret=[];function collectReturns(n){if(ts.isReturnStatement(n)&&n.expression&&ts.isArrayLiteralExpression(n.expression))ret.push(...n.expression.elements);else ts.forEachChild(n,collectReturns);}collectReturns(pnode);
for(const n of ret)staticRow(phraseReg+"#installedClausePhrases","["+orig(n).replace(/^core\./,"").split("(")[0]+"]",n,{provider:orig(n)});
const extraOriginal={baseCondition:"CONDITION_RULE",procedureDurationExtension:"PROCEDURE_DURATION_RULE",optionalMealDash:"MEAL_PATTERN_RULE",optionalCalendarExclusion:"CALENDAR_EXCLUSION_RULE",optionalWeekdayComplement:"BOUND_WEEKDAY_COMPLEMENT_RULE"};
// Dynamically installed declarations: cite their original registration/bindings, not the generated candidates.
for(const [role,name] of Object.entries(extraOriginal)){const a=namedVar(sfFor(oldParser),name);
  const file=a?oldParser:"src/hpsg/rules/instruction-rules.ts",n=a??namedVar(sfFor(file),name);
  if(n)staticRow(oldParser+"#buildGrammar","["+name+"]",n,{declaredIn:file,registrationRole:role});}
// This hook is a direct reference to a production, not an anonymous callback.
const closureRule=namedVar(sfFor(oldParser),"lexicalClosure").initializer.properties.find(p=>p.name?.getText()==="rule");
if(closureRule?.initializer)staticRow(oldParser+"#lexicalClosure",".rule",closureRule,{originalProduction:referenced(closureRule.initializer)});
// Type-only source commitments are verified against actual declarations but never counted as runtime-reachable.
const typeAnchors=new Map();for(const sf of program.getSourceFiles())if(sf.fileName.endsWith(".ts")){
  function walk(n,context=""){if(ts.isInterfaceDeclaration(n)||ts.isTypeAliasDeclaration(n)||ts.isEnumDeclaration(n)){
    const id=sf.fileName.slice(root.length)+"#"+(context?context+".":"")+n.name.text;
    typeAnchors.set(id,sf.getLineAndCharacterOfPosition(n.getStart()).line+1);return;}
    const owner=owners.get(n);ts.forEachChild(n,c=>walk(c,owner?owner.split("#")[1]:context));}walk(sf);
}
const entries=new Map(),invalid=[],duplicate=[];
const ledger=process.argv[4]?path.resolve(process.argv[4]):path.join(dir,"docs/composition-migration");
for(const file of fs.existsSync(ledger)?fs.readdirSync(ledger).filter(n=>n.endsWith(".jsonl")).sort():[]){
  for(const [i,line] of fs.readFileSync(path.join(ledger,file),"utf8").split("\n").entries()){
    if(!line.trim())continue;
    let e;try{e=JSON.parse(line);}catch{invalid.push([file,i+1,"invalid JSON"]);continue;}
    if(entries.has(e.id))duplicate.push(e.id);
    if(!e.id||!Array.isArray(e.source)||!["covered","partial","discarded","unmigrated"].includes(e.status)||!e.constraint||!e.owner||
      (e.status==="covered"&&(!e.target?.length||!e.witness?.length))||((e.status==="partial"||e.status==="unmigrated"||e.status==="discarded")&&!e.pending))invalid.push([file,i+1,"missing classification/evidence"]);
    entries.set(e.id,e);
  }
}
const map=new Map(),inventory=new Map(),unresolved=[],unknownTargetPaths=[],dataOnly=[];
function exactDataReference(ref){
  const split=ref.indexOf("#"),file=ref.slice(0,split),ptr=ref.slice(split+1);
  if(split<0||!file.endsWith(".json")||!files.has(root+file))return false;
  const json=JSON.parse(files.get(root+file)),[id,...keys]=ptr.split(".");
  // Strict source row identity, not the presence of a string somewhere in this file.
  const candidates=(Array.isArray(json)?json:Object.values(json).filter(Array.isArray).flat()).filter(o=>o?.code===id);
  if(candidates.length!==1||!keys.length)return false;
  let value=candidates[0];for(const k of keys){if(!value||!Object.hasOwn(value,k))return false;value=value[k];}
  return true;
}
for(const e of entries.values())for(const ref of [...e.target??[],...e.witness??[]]){const file=ref.split("#")[0];if(file.includes("/")&&!fs.existsSync(path.join(dir,file)))unknownTargetPaths.push([e.id,ref]);}
for(const e of entries.values())for(const v of e.source??[]){
  const links=e.inventoryOnly?inventory:map;
  const hits=anchors.has(v)?[v]:(byShort.get(v)??[]);
  if(!hits.length){if(exactDataReference(v)){dataOnly.push({ref:v,sourceClass:e.id,inventoryOnly:!!e.inventoryOnly});continue;}if(typeAnchors.has(v)){if(!links.has(v))links.set(v,[]);links.get(v).push(e.id);continue;}unresolved.push([e.id,v]);continue;} // a file/whole directory or substring never covers every child
  if(hits.length>1){unresolved.push([e.id,v,"ambiguous short anchor"]);continue;}
  if(!links.has(hits[0]))links.set(hits[0],[]);links.get(hits[0]).push(e.id);
}
const retired=n=>n.startsWith("src/hpsg/");
const unchanged=new Set();for(const [p,contents] of files){const rel=p.slice(root.length),current=path.join(dir,rel);if(fs.existsSync(current)&&fs.readFileSync(current,"utf8")===contents)unchanged.add(rel);}
const retainedLexicalFiles=new Set(["src/hpsg/quantity-lexicon.ts","src/hpsg/method-lexicon.ts","src/hpsg/lexical-classes.ts","src/hpsg/lexical-classes.json","src/hpsg/timing-lexicon.ts","src/hpsg/event-lexicon.ts","src/hpsg/symptom-onset-lexicon.ts"]);
// Independently read whole units limited to positional indexes/transport. Do not give them grammar credit.
const infrastructure=new Map([["src/hpsg/source-ranges.ts","Index exact authored token/range positions; the caller supplies clinical predicates."],
  ["src/hpsg/evidence-history.ts","Store/project exact source and typed evidence histories; does not decide which grammar relation owns an amount, date or site."]]);
const classify=a=>a.kind==="registered-source-row"?"registered-knowledge-row":infrastructure.has(a.file)?"generic-evidence-transport":
  unchanged.has(a.file)&&retainedLexicalFiles.has(a.file)?"unchanged-lexical-provider-source (not proof of active use)":
  a.file.includes("/rules/")||["src/hpsg/constructions.ts","src/hpsg/unification.ts","src/hpsg/utterance.ts","src/hpsg/clause-parser.ts"].includes(a.file)?"composition-orchestrator-or-domain-source":"other-reachable-source";
const details=queue.filter(id=>retired(anchors.get(id).file)).sort().map(id=>{const a=anchors.get(id);
  return {id,line:a.line,kind:a.kind,disposition:classify(a),...(a.knowledge?{declaration:a.knowledge}:{}),parentInWalk:seen.get(id),reviewedBy:map.get(id)??[],inventoryOnly:inventory.get(id)??[],unresolvedDispatch:[...a.uncertain]};});
const counts={};for(const r of details){const file=r.id.split("#")[0],s=counts[file]??={reachable:0,linked:0};s.reachable++;if(r.reviewedBy.length)s.linked++;}
const physical={};for(const a of details){const c=physical[a.disposition]??={reachable:0,unlinked:0};c.reachable++;if(!a.reviewedBy.length)c.unlinked++;}
const unreachable=Array.from(anchors.values()).filter(a=>retired(a.file)&&!seen.has(a.id));
const typeOnlyReviewed=[...map].filter(([id])=>typeAnchors.has(id)&&!anchors.has(id)).map(([id,classes])=>({id,classes,line:typeAnchors.get(id)}));
const status={},inventoryRecords=[];
for(const e of entries.values())if(e.inventoryOnly)inventoryRecords.push(e.id);else status[e.status]=(status[e.status]??0)+1;
const installedTaxonomy={},prototypeTaxonomy={};
for(const e of entries.values())for(const [field,table] of [["installedOps",installedTaxonomy],["prototypeOps",prototypeTaxonomy]]){
  const ids=e[field]??[];
  if(ids.length&&(e.inventoryOnly||!["transport","primitive","compound"].includes(e.relationKind)||e.relationKind==="compound"&&!e.pending))
    invalid.push([e.id,field,"operation without reviewed relation or explicit compound disposition"]);
  for(const id of ids)(table[id]??=[]).push({sourceClass:e.id,kind:e.relationKind,status:e.status});
}
// Count concrete inputs to former whole-program winner/offer dispatchers.
// Follow the value that can actually be returned/offered rather than treating
// every conditional, helper, datum or TypeScript symbol in these methods as a rule.
const dispatchKeys=["independentMembers","directiveDomains","stagedDirectiveDomains"];
const dispatcherSource=sfFor(oldParser),closure=namedVar(dispatcherSource,"lexicalClosure");
const returnSites=[],dispatchCandidates=new Map(),dispatchUnresolved=[];
for(const method of closure.initializer.properties.filter(p=>dispatchKeys.includes(p.name?.getText()))){
 const methodName=method.name.getText(),bindingSeen=new Set();
 const line=n=>dispatcherSource.getLineAndCharacterOfPosition(n.getStart()).line+1;
 function selected(n,at,visited=new Set()){
  if(!n||visited.has(n))return;visited.add(n);
  if(ts.isParenthesizedExpression(n)||ts.isAsExpression(n)||ts.isNonNullExpression(n)||ts.isSatisfiesExpression(n)){selected(n.expression,at,visited);return;}
  if(ts.isConditionalExpression(n)){selected(n.whenTrue,at,visited);selected(n.whenFalse,at,visited);return;}
  if(ts.isBinaryExpression(n)){
   if([ts.SyntaxKind.QuestionQuestionToken,ts.SyntaxKind.BarBarToken].includes(n.operatorToken.kind))selected(n.left,at,visited);
   if([ts.SyntaxKind.QuestionQuestionToken,ts.SyntaxKind.BarBarToken,ts.SyntaxKind.AmpersandAmpersandToken].includes(n.operatorToken.kind))selected(n.right,at,visited);
   return;
  }
  if(ts.isCallExpression(n)){
   const key=ts.isPropertyAccessExpression(n.expression)?n.expression.name:n.expression;
   const ids=referenced(key).filter(id=>anchors.get(id)?.kind==="callable");
   if(!ids.length)dispatchUnresolved.push({method:methodName,line:line(at),expression:n.expression.getText().slice(0,110)});
   for(const id of ids){const places=dispatchCandidates.get(id)??[];places.push({method:methodName,line:line(at)});dispatchCandidates.set(id,places);}
   if(ts.isPropertyAccessExpression(n.expression)&&ts.isCallExpression(n.expression.expression))selected(n.expression.expression,at,visited);
   return;
  }
  if(ts.isIdentifier(n)){
   const decl=checker.getSymbolAtLocation(n)?.valueDeclaration;
   if(decl?.initializer&&decl.getSourceFile()===dispatcherSource&&decl.pos>=method.pos&&decl.end<=method.end)selected(decl.initializer,at,visited);
  }
  if(ts.isPropertyAccessExpression(n)||ts.isElementAccessExpression(n))dispatchUnresolved.push({method:methodName,line:line(at),expression:n.getText().slice(0,110)});
 }
 function visit(n){
  if(n!==method&&ts.isFunctionLike(n))return;
  if(ts.isReturnStatement(n)&&n.expression){returnSites.push([methodName,line(n),"return"]);selected(n.expression,n);}
  if(ts.isCallExpression(n)&&n.expression.getText()==="offer"&&n.arguments.length){returnSites.push([methodName,line(n),"offer"]);selected(n.arguments[0],n);}
  ts.forEachChild(n,visit);
 }visit(method);
}
const provedDispatch=[...dispatchCandidates].map(([id,sites])=>({id,sites,knowledgeClasses:map.get(id)??[],inventoryOnly:inventory.get(id)??[]}));
// A property access is a wrapper, not an additional production. Resolve it
// only when a reviewed row names this exact original expression AND concrete,
// symbol-resolved source bindings. Counting assignments in the queue is not enough.
const keyOfResult=x=>JSON.stringify([x.method,x.line,x.expression]);
const originalResults=new Set(dispatchUnresolved.map(keyOfResult)),resultLinks=new Map();
for(const row of entries.values())for(const x of row.retiredResults??[]){
 const key=keyOfResult(x);
 if(row.inventoryOnly||!originalResults.has(key)||!x.bindings?.length||x.bindings.some(b=>!anchors.has(b)||!map.get(b)?.includes(row.id))){
   invalid.push([row.id,key,"retired result without exact original expression and reviewed source binding"]);continue;
 }
 const links=resultLinks.get(key)??[];links.push({sourceClass:row.id,bindings:x.bindings});resultLinks.set(key,links);
}
const dynamicResultDispositions=dispatchUnresolved.map(x=>({...x,bindings:resultLinks.get(keyOfResult(x))??[]}));
// All original hooks, not just the three explicit winner methods. Flatten
// object spreads through the original checker and respect JS overrides.
const declaredHooks=new Map(),closureWrapperSources=[];
function registeredHooks(object){
 for(const p of object.properties){
   if(ts.isSpreadAssignment(p)){
    let sym=checker.getSymbolAtLocation(p.expression);
    if(sym&&(sym.flags&ts.SymbolFlags.Alias))sym=checker.getAliasedSymbol(sym);
    const target=sym?.valueDeclaration?.initializer;
    if(target&&ts.isObjectLiteralExpression(target)){
     closureWrapperSources.push({binding:referenced(p.expression),sourceLine:object.getSourceFile().getLineAndCharacterOfPosition(p.getStart()).line+1});
     registeredHooks(target);
    }else closureWrapperSources.push({unresolved:p.expression.getText()});
    continue;
   }
   const n=p.name.getText(),sf=p.getSourceFile(),id=owners.get(p)??(ts.isPropertyAssignment(p)?referenced(p.initializer).at(0):undefined);
   declaredHooks.set(n,{name:n,line:sf.getLineAndCharacterOfPosition(p.getStart()).line+1,sourceBinding:id??null,
    dispatchFrontier:dispatchKeys.includes(n),sourceClasses:id?map.get(id)??[]:[]});
 }
}
registeredHooks(closure.initializer);const closureHooks=[...declaredHooks.values()];
const dispatcherSummary={methods:dispatchKeys,scope:"Concrete original return/offer value producers in these exact methods, resolving local declaration initializers. Missing dynamic object/cache/assignments remain open; this frontier is not every old grammar or a count of implemented operations.",returnOfferSites:returnSites.length,directRegisteredOrNamedProducers:provedDispatch.length,reviewed:provedDispatch.filter(x=>x.knowledgeClasses.length).length,unlinked:provedDispatch.filter(x=>!x.knowledgeClasses.length).length,observedPropertyExpressions:dynamicResultDispositions,unresolvedObservedExpressions:dynamicResultDispositions.filter(x=>!x.bindings.length),producers:provedDispatch};

// Only the concrete named producer's own returned evidence callbacks are in
// this frontier. Delegated helpers and anonymous property factories remain
// separate: a reviewed outer producer never credits any nested body.
const publicationNames=new Set(["completeProduct","coversArguments"]);
const publicationCallbacks=[];
for(const a of anchors.values()){
 if(a.kind!=="callable"||!publicationNames.has(a.name))continue;
 let owner=a.id.slice(0,a.id.lastIndexOf("."));
 while(owner.includes("#")){
  if(dispatchCandidates.has(owner)){publicationCallbacks.push({producer:owner,source:a.id,line:a.line,operation:a.name,sourceClasses:map.get(a.id)??[]});break;}
  const i=owner.lastIndexOf(".");if(i<owner.indexOf("#"))break;owner=owner.slice(0,i);
 }
}
// Interfaces in the retired chart took either a named daughter predicate or
// an independently installed native callback on that function. Resolve the
// physical object binding (including conditional installation); do not give
// a whole producer credit because a property happens to share its name.
// Trace installations outside nominal dispatcher return objects too. They
// include general orchestrator wrappers, separately evaluated old rules and
// cache-only rank closures. A nested dispatch producer remains its own scope.
const admissionSites=[],ownershipSites=[],otherInstalledHooks=[];const byOriginal=new Map([...owners].map(([n,id])=>[id,n]));
const auditedProducers=new Set(provedDispatch.map(d=>d.id));
const topLevelHpsg=[...anchors.values()].filter(x=>x.file.startsWith("src/hpsg/")&&
 !x.id.split("#")[1].includes(".")&&["callable","data","class"].includes(x.kind)&&!auditedProducers.has(x.id));
for(const candidate of [...provedDispatch,...topLevelHpsg]){
 const outside=!auditedProducers.has(candidate.id);
 const producer=byOriginal.get(candidate.id);if(!producer)continue;
 const followed=new Set();
 // Trace the producer of an installed .owns capability: TS's contextual
 // union property often reports just one declaration for A() ?? B() and
 // a forwarded parameter belongs to the caller, not the factory's name.
 function originalProperty(value,name,ids,gaps,stack=new Set(),args=new Map()){
  if(!value||stack.has(value))return;const next=new Set(stack);next.add(value);
  const descend=(x,env=args)=>originalProperty(x,name,ids,gaps,next,env);
  if(ts.isParenthesizedExpression(value)||ts.isAsExpression(value)||ts.isNonNullExpression(value)){descend(value.expression);return;}
  if(ts.isBinaryExpression(value)&&[ts.SyntaxKind.QuestionQuestionToken,ts.SyntaxKind.BarBarToken].includes(value.operatorToken.kind)){
    descend(value.left);descend(value.right);return;
  }
  if(ts.isConditionalExpression(value)){descend(value.whenTrue);descend(value.whenFalse);return;}
  if(ts.isObjectLiteralExpression(value)){
    const p=value.properties.find(p=>p.name?.getText()===name);if(!p){gaps.add("unresolved original property "+name);return;}
    const symbol=ts.isShorthandPropertyAssignment(p)?checker.getShorthandAssignmentValueSymbol(p):undefined;
    const d=symbol?.valueDeclaration;
    if(d&&args.has(d)){follow(args.get(d),ids,gaps);return;}
    follow(p.initializer??(ts.isMethodDeclaration(p)?p:p.name),ids,gaps);return;
  }
  if(ts.isCallExpression(value)){
    const fn=checker.getResolvedSignature(value)?.declaration;
    if(!fn?.body){gaps.add("unresolved source factory "+orig(value.expression));return;}
    const local=new Map(args);for(let i=0;i<fn.parameters.length;i++)local.set(fn.parameters[i],value.arguments[i]);
    function returns(n){if(ts.isReturnStatement(n)){if(n.expression)descend(n.expression,local);return;}
      if(n!==fn.body&&ts.isFunctionLike(n))return;ts.forEachChild(n,returns);}
    returns(fn.body);return;
  }
  if(ts.isIdentifier(value)){
    if(value.text==="undefined")return; const d=checker.getSymbolAtLocation(value)?.valueDeclaration;
    if(d&&args.has(d)){descend(args.get(d));return;}
    if(d&&ts.isVariableDeclaration(d)){
      if(d.initializer){descend(d.initializer);return;}
      let found=false;function writes(n){if(ts.isBinaryExpression(n)&&n.operatorToken.kind===ts.SyntaxKind.EqualsToken&&ts.isIdentifier(n.left)&&checker.getSymbolAtLocation(n.left)?.valueDeclaration===d){found=true;descend(n.right);}ts.forEachChild(n,writes);}
      let frame=d.parent;while(frame.parent&&!ts.isFunctionLike(frame))frame=frame.parent;writes(frame);if(found)return;
    }
  }
  gaps.add("unresolved original property source: "+orig(value).slice(0,120));
 }
 function follow(n,ids,gaps){
  if(!n||followed.has(n))return;followed.add(n);
  if(ts.isParenthesizedExpression(n)||ts.isAsExpression(n)||ts.isNonNullExpression(n)){follow(n.expression,ids,gaps);return;}
  if(ts.isConditionalExpression(n)){follow(n.whenTrue,ids,gaps);follow(n.whenFalse,ids,gaps);return;}
  if(ts.isBinaryExpression(n)&&[ts.SyntaxKind.AmpersandAmpersandToken,ts.SyntaxKind.BarBarToken,ts.SyntaxKind.QuestionQuestionToken].includes(n.operatorToken.kind)){
   if(n.operatorToken.kind!==ts.SyntaxKind.AmpersandAmpersandToken)follow(n.left,ids,gaps);follow(n.right,ids,gaps);return;
  }
  if(ts.isCallExpression(n)&&n.expression.getText()==="Object.assign"){follow(n.arguments[0],ids,gaps);for(const opts of n.arguments.slice(1)){
   if(ts.isObjectLiteralExpression(opts))for(const p of opts.properties)if(p.name?.getText()==="native")follow(p.initializer??p.name,ids,gaps);
   else if(ts.isSpreadAssignment(p))gaps.add(p.expression.getText());}return;}
  if(ts.isIdentifier(n)&&n.text==="undefined")return;
  if(ts.isPropertyAccessExpression(n)&&n.name.text==="owns"&&ts.isIdentifier(n.expression)){
    originalProperty(n.expression,"owns",ids,gaps);return;
  }
  let links=owners.has(n)?[owners.get(n)]:referenced(ts.isPropertyAccessExpression(n)?n.name:n);
  if(ts.isIdentifier(n)&&ts.isShorthandPropertyAssignment(n.parent)){
   const symbol=checker.getShorthandAssignmentValueSymbol(n.parent);
   links=(symbol?.declarations??[]).map(declId).filter(Boolean);
  }
  links=links.filter(s=>anchors.get(s)?.kind==="callable");if(links.length){for(const id of links)ids.add(id);return;}
  if(ts.isArrowFunction(n)&&owners.has(n.parent)){ids.add(owners.get(n.parent));return;}
  if(ts.isIdentifier(n)){
    const d=checker.getSymbolAtLocation(n)?.valueDeclaration;
    if(d&&ts.isVariableDeclaration(d)&&d.initializer){follow(d.initializer,ids,gaps);return;}
  }
  if(ts.isPropertyAccessExpression(n)){
   const prop=checker.getSymbolAtLocation(n.name)??checker.getTypeAtLocation(n.expression).getProperty(n.name.text);
   const defs=(prop?.declarations??[]).filter(v=>(v.initializer||ts.isShorthandPropertyAssignment(v)||ts.isMethodDeclaration(v)&&v.body)&&v!==n.parent&&v.getSourceFile().fileName.startsWith(root));
   if(defs.length){for(const d of defs)follow(d.initializer??(ts.isShorthandPropertyAssignment(d)?d.name:d),ids,gaps);return;}
  }
  gaps.add(orig(n).slice(0,140));
 }
 function visit(n){
  // A separately dispatched nested producer is independently auditable.
  if(n!==producer&&dispatchCandidates.has(owners.get(n)))return;
  const operations=["admitsMother","admitsDaughters","completeProduct","coversArguments","owns","compareRoots","refinesLocalRoot"];
  const field=n.parent&&ts.isObjectLiteralExpression(n.parent)&&n.name?n.name.getText():undefined,
    lhs=ts.isBinaryExpression(n)&&n.operatorToken.kind===ts.SyntaxKind.EqualsToken&&ts.isPropertyAccessExpression(n.left)?n.left.name.text:undefined,
    key=field??lhs;
  if(key&&operations.includes(key)){
   const value=lhs?n.right:ts.isMethodDeclaration(n)?n:n.initializer??n.name;
   const ids=new Set(),gaps=new Set();followed.clear();follow(value,ids,gaps);
   const destination=outside?otherInstalledHooks:["owns","compareRoots","refinesLocalRoot"].includes(key)?ownershipSites:admissionSites;
   destination.push({producer:candidate.id,operation:key,installation:lhs?"write":"property",line:n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line+1,
    expression:value===n?undefined:orig(value).slice(0,170),bindings:[...ids].map(id=>({id,sourceClasses:map.get(id)??[]})),unresolved:[...gaps]});
  }
  ts.forEachChild(n,visit);
 }visit(producer);
}
const sitesByKey=new Map([...admissionSites,...ownershipSites,...otherInstalledHooks].map(x=>[x.producer+":"+x.line+":"+x.operation,x]));
for(const row of entries.values())for(const use of row.retiredHookUses??[]){
 const site=sitesByKey.get(use.producer+":"+use.line+":"+use.operation),ids=site?.bindings.map(x=>x.id).sort();
 if(!site||site.installation!==use.installation||site.unresolved.length||!use.constraint||
     JSON.stringify(ids)!==JSON.stringify([...use.bindings].sort())||
     (ids.length?!ids.every(id=>row.source.includes(id)):(!/^undefined(?:$| as )/.test(site.expression??"")||row.status!=="discarded"))){
   invalid.push([row.id,use.line,"unverified frozen callback use"]);continue;
 }
 (site.useReviewedBy??=[]).push(row.id);
}
const chartDelegation=retiredChartDelegation(ts,checker,byOriginal.get("src/hpsg/chart.ts#runChartAgenda"),closureHooks,otherInstalledHooks);
for(const row of entries.values())for(const use of row.chartDelivery??[]){
 const d=chartDelegation.find(s=>s.line===use.line&&s.operation===use.operation);
 const named=d?.candidateRegisteredFields.map(f=>f.hook+"."+f.field).sort();
 if(!d||d.unknown.length||!use.disposition||!row.source.includes("src/hpsg/chart.ts#runChartAgenda")||
    JSON.stringify(named)!==JSON.stringify([...use.fields].sort()))invalid.push([row.id,use.line,"unverified original chart delivery"]);
 else (d.deliveryReviewedBy??=[]).push(row.id);
}
const report={chartDelegation,otherInstalledHooks,ownershipCandidateSites:ownershipSites,originalHookInstallations:admissionSites,publicationCallbacks,dispatcherSummary,closureHooks,closureWrapperSources,reference:SHA,method:"Conservative symbol/registered-method reachability from the frozen public clause + construction pipeline, not dynamic observation and not a semantic completion metric. Includes infrastructure/data; unlinked requires triage, not presumed missing grammar. Dynamic dispatch gaps remain explicit.",
  rootCount:roots.length,unresolvedRoots:seed.filter(v=>!byShort.has(v)),allLocalDeclarations:anchors.size,reachableAcrossSource:queue.length,hpsgReachable:details.length,
  hpsgReachableUnlinked:details.filter(x=>!x.reviewedBy.length).length,reachableHpsgWithUnresolvedDispatch:details.filter(x=>x.unresolvedDispatch.length).length,
  physical,inventoryRecords,inventoryOnlyLinkedRuntimeAnchors:details.filter(a=>!a.reviewedBy.length&&a.inventoryOnly.length).length,reviewedSemanticRows:entries.size-inventoryRecords.length,installedTaxonomy,prototypeTaxonomy,structuralInfrastructureReasons:Object.fromEntries(infrastructure),unreachedHpsgByStaticWalk:unreachable.map(a=>a.id).sort(),unknownTargetPaths,typeOnlyReviewed,dataOnly,ledgerReportedKnowledgeClasses:status,ledgerClasses:entries.size,invalid,duplicate,unresolvedLedgerAnchors:unresolved,byFile:counts,anchors:details};
if(out)fs.writeFileSync(out,JSON.stringify(report,null,2));else console.log(JSON.stringify(report,null,2));
if(invalid.length||duplicate.length||report.unresolvedRoots.length)process.exitCode=1;
