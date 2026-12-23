// Build-time inspection only: follow runtime aliases to the original registered
// closure capability, not to all same-named properties declared by a union.
export function retiredChartDelegation(ts,checker,agenda,hooks,sites){
 const byName=new Map(hooks.map(h=>[h.name,h])),write=new Map(),fields=new Map();
 const line=n=>n.getSourceFile().getLineAndCharacterOfPosition(n.getStart()).line+1;
 const symNode=n=>checker.getSymbolAtLocation(n)?.valueDeclaration;
 const unwrap=n=>{while(n&&(ts.isAsExpression(n)||ts.isNonNullExpression(n)||ts.isParenthesizedExpression(n)))n=n.expression;return n;};
 function walk(n){
  if(ts.isBinaryExpression(n)&&n.operatorToken.kind===ts.SyntaxKind.EqualsToken&&ts.isIdentifier(n.left)){
   const d=symNode(n.left);if(d){const xs=write.get(d)??[];xs.push(n);write.set(d,xs);}
  }
  if(ts.isPropertyAssignment(n))fields.set(line(n)+":"+n.name.getText(),n.initializer);
  ts.forEachChild(n,walk);
 }
 walk(agenda);
 function hasPath(type,p){
  if(!p.length)return true;if(type.isUnion())return type.types.some(t=>hasPath(t,p));
  const v=type.getProperty(p[0]);if(!v)return false;
  return hasPath(checker.getTypeOfSymbolAtLocation(v,v.valueDeclaration??agenda),p.slice(1));
 }
 return sites.filter(x=>x.unresolved.length&&x.producer.endsWith("#runChartAgenda")).map(site=>{
  const expr=fields.get(site.line+":"+site.operation),sources=new Map(),unknown=new Set(),trace=new Set();
  function emit(n,ps,route){
   n=unwrap(n);if(!n)return;
   if(ts.isConditionalExpression(n)){emit(n.whenTrue,ps,route);emit(n.whenFalse,ps,route);return;}
   if(ts.isBinaryExpression(n)&&[ts.SyntaxKind.AmpersandAmpersandToken,ts.SyntaxKind.BarBarToken,ts.SyntaxKind.QuestionQuestionToken].includes(n.operatorToken.kind)){
    if(n.operatorToken.kind!==ts.SyntaxKind.AmpersandAmpersandToken)emit(n.left,ps,route);emit(n.right,ps,route);return;
   }
   if(ts.isCallExpression(n)){
    const v=unwrap(n.expression);if(ts.isPropertyAccessExpression(v)&&unwrap(v.expression).getText()==="lexicalClosure"&&byName.has(v.name.text)){
     {const declaredField=hasPath(checker.getTypeAtLocation(n),ps),h=byName.get(v.name.text),k=h.name+"."+ps.join("."),record=sources.get(k)??{hook:h.name,field:ps.join("."),binding:h.sourceBinding,declaredField,sites:[],via:[]};
      if(!record.sites.includes(line(n)))record.sites.push(line(n));const r=route.join("→");if(!record.via.includes(r))record.via.push(r);sources.set(k,record);}
     return;
    }
    unknown.add("untraced call "+line(n)+":"+n.expression.getText());return;
   }
   if(ts.isPropertyAccessExpression(n)){emit(n.expression,[n.name.text,...ps],route);return;}
   if(ts.isIdentifier(n)){
    if(n.text==="undefined")return;
    const d=symNode(n);if(!d||!ts.isVariableDeclaration(d)){unknown.add("untraced instance "+line(n)+":"+n.text);return;}
    const key=n.pos+":"+ps.join(".");if(trace.has(key))return;trace.add(key);
    const r=[...route,n.text],writes=(write.get(d)??[]).filter(w=>w.getStart()<n.getStart());
    // A simple assignment inside the same straight-line block dominates
    // this reference; conditional alternatives still retain prior values.
    let enclosing;for(let z=n;z;z=z.parent){if(ts.isBlock(z)){enclosing=z;break;}}
    for(let j=writes.length-1;j>=0;j--){const w=writes[j];emit(w.right,ps,r);
     let z=w;while(z.parent&&!ts.isStatement(z))z=z.parent;
     if(z.parent===enclosing&&!ts.isIfStatement(z)){trace.delete(key);return;}
    }
    if(d.initializer)emit(d.initializer,ps,r);
    if(!writes.length&&!d.initializer)unknown.add("unassigned "+n.text);trace.delete(key);return;
   }
   unknown.add("untraced value "+line(n)+":"+n.getText().slice(0,70));
  }
  if(!expr)unknown.add("no physical property");else{
   function receivers(n){if(ts.isPropertyAccessExpression(n)&&n.name.text===site.operation)emit(n.expression,[site.operation],[]);ts.forEachChild(n,receivers);}
   receivers(expr);
  }
  return {line:site.line,operation:site.operation,candidateRegisteredFields:[...sources.values()],unknown:[...unknown]};
 });
}
