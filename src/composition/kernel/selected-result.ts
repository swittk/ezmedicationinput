/** A rule declares which selected daughter payloads its result reads. Extent
 * and port of an ignored daughter remain available; its hidden result does not.
 * A support is never run by admission or ranking. A selected arm evaluates its
 * declared dependency DAG iteratively, once per node, not its alternative arms. */
export type SelectedInputs="left"|"right"|"both"|"none";
export interface ResultNode<T> {done:boolean;value:T;run?():T;left?:ResultNode<unknown>;right?:ResultNode<unknown>}
export function readResult<T>(root:ResultNode<T>):T{
 if(root.done)return root.value;
 const todo:ResultNode<unknown>[]=[root];
 while(todo.length){
  const node=todo[todo.length-1];
  if(node.left&&!node.left.done){todo.push(node.left);continue;}
  if(node.right&&!node.right.done){todo.push(node.right);continue;}
  node.value=node.run!();node.done=true;node.run=undefined;node.left=undefined;node.right=undefined;todo.pop();
 }
 return root.value;
}
