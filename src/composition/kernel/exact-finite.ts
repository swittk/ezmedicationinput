/* Internal exact comparison arithmetic for finite native numeric witnesses.
 * Decimal limbs keep this ES6-compatible (no BigInt runtime requirement).
 * A JS number contributes at most 325 decimal fractional places. */
type Int={sign:number; d:number[]};
export type Rational=readonly [Int,Int];
const B=1e7,one={sign:1,d:[1]},zero={sign:0,d:[]};
function normal(sign:number,d:number[]):Int{while(d.length&&!d[d.length-1])d.pop();return d.length?{sign,d}:zero;}
function absOrder(a:Int,b:Int){if(a.d.length!==b.d.length)return a.d.length-b.d.length;
 for(let i=a.d.length-1;i>=0;i--)if(a.d[i]!==b.d[i])return a.d[i]-b.d[i];return 0;}
function order(a:Int,b:Int){if(a.sign!==b.sign)return a.sign-b.sign;const c=absOrder(a,b);return c?a.sign*c:0;}
function times(a:Int,b:Int):Int{
 if(!a.sign||!b.sign)return zero;
 const d:number[]=new Array(a.d.length+b.d.length).fill(0);
 for(let i=0;i<a.d.length;i++){let carry=0;for(let j=0;j<b.d.length;j++){
  const k=i+j,n=a.d[i]*b.d[j]+d[k]+carry;d[k]=n%B;carry=Math.floor(n/B);}
  d[i+b.d.length]=carry;}
 return normal(a.sign*b.sign,d);
}
function plus(a:Int,b:Int):Int{
 if(!a.sign)return b;if(!b.sign)return a;
 if(a.sign!==b.sign&&absOrder(a,b)<0)return plus(b,a);
 const minus=a.sign!==b.sign,len=Math.max(a.d.length,b.d.length),d:number[]=[],m=minus?-1:1;
 let carry=0;for(let i=0;i<len;i++){let n=(a.d[i]??0)+m*(b.d[i]??0)+carry;carry=n<0?-1:n>=B?1:0;d.push(n-carry*B);}
 if(carry>0)d.push(carry);return normal(a.sign,d);
}
function dec(s:string,sign=1){const d:number[]=[];for(let i=s.length;i>0;i-=7)d.push(Number(s.slice(Math.max(0,i-7),i)));return normal(sign,d);}
export function finiteRational(x:number):Rational|undefined{
 if(!Number.isFinite(x))return;
 const [m,es]=Math.abs(x).toString().split("e"),[a,b=""]=m.split("."),power=Number(es??0)-b.length;
 return power<0?[dec(a+b,x<0?-1:1),dec("1"+"0".repeat(-power))]:[dec(a+b+"0".repeat(power),x<0?-1:1),one];
}
export function combineRational(op:"add"|"multiply"|"divide",l:Rational,r:Rational):Rational|undefined{
 if(op==="add")return [plus(times(l[0],r[1]),times(r[0],l[1])),times(l[1],r[1])];
 if(op==="multiply")return [times(l[0],r[0]),times(l[1],r[1])];
 if(!r[0].sign)return;const n=times(l[0],r[1]),d=times(l[1],r[0]);
 return d.sign<0?[{sign:-n.sign,d:n.d},{sign:1,d:d.d}]:[n,d];
}
export function rationalOrder(l:Rational,r:Rational){return order(times(l[0],r[1]),times(l[1],r[0]));}
