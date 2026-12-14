import { initGeom, exampleDoc, rebuild, solidStats, solidToSTL, sliceAtPlane, basePlane, planeFromNormal, evalParams, profilePolys, uid, newDoc, buildTool } from '../src/geom.js';
import { evalExpr } from '../src/expr.js';
const ok = (c, m) => { console.log((c ? 'OK   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
await initGeom();
// expr
ok(evalExpr('2*(3+4)') === 14, 'expr basic');
ok(Math.abs(evalExpr('2,5*2') - 5) < 1e-9, 'expr virgule');
ok(evalExpr('a/2 + max(1;3)', { a: 10 }) === 8, 'expr params/fn');
let threw = false; try { evalExpr('zzz+1'); } catch (e) { threw = true; } ok(threw, 'expr unknown param throws');
// example
const d = exampleDoc();
const r = rebuild(d);
const st = solidStats(r.solid);
console.log('example size', st.size.map(x=>x.toFixed(2)), 'vol', st.vol.toFixed(1), JSON.stringify(r.status));
ok(Math.abs(st.size[0] - 60) < 0.01 && Math.abs(st.size[1] - 40) < 0.01 && Math.abs(st.size[2] - 5) < 0.01, 'example bbox 60x40x5');
// expected volume: rounded rect area - 4 holes - slot
const rrArea = 60*40 - (4-Math.PI)*25;
const holes = 4*Math.PI*2.1*2.1;
const slot = (16*8) + Math.PI*16; // len 24 w 8: rect (24-8)*8 + circle r4
console.log('expected approx vol', ((rrArea-holes-slot)*5).toFixed(1));
ok(Math.abs(st.vol - (rrArea-holes-slot)*5) < 15, 'example volume approx');
// parameter change
d.params[0].value = '80';
const st2 = solidStats(rebuild(d).solid);
ok(Math.abs(st2.size[0] - 80) < 0.01, 'param change width 80');
// stl
const buf = solidToSTL(rebuild(d).solid);
const nt = new DataView(buf).getUint32(80, true);
ok(buf.byteLength === 84 + 50*nt && nt > 100, 'stl size ok tris='+nt);
// cut on top face + hole
const d2 = exampleDoc();
const rs = rebuild(d2);
const pl = planeFromNormal([0,0,1],[20,10,5]);
const sk2 = { id: uid('s'), type:'sketch', name:'E2', plane: pl, shapes:[{id:uid('h'),t:'circle',cx:0,cy:0,d:6}] };
d2.features.push(sk2, {id:uid('e'),type:'extrude',kind:'extrude',sketch:sk2.id,mode:'cut',dist:3,rev:true});
const rs2 = rebuild(d2);
ok(rs2.solid && Math.abs(rs.solid.volume() - rs2.solid.volume() - Math.PI*9*3) < 1, 'cut hole depth 3 vol delta='+(rs.solid.volume()-rs2.solid.volume()).toFixed(2));
// slice reference
const loops = sliceAtPlane(rs.solid, pl);
ok(loops.length > 0, 'slice loops '+loops.length);
// revolve: vase profile on XZ plane
const d3 = newDoc();
const skr = { id: uid('s'), type:'sketch', name:'R', plane: basePlane('xz'), shapes:[{id:uid('h'),t:'rect',cx:15,cy:10,w:10,h:20,r:0,rot:0}] };
d3.features.push(skr, {id:uid('e'),type:'extrude',kind:'revolve',sketch:skr.id,mode:'join',angle:360});
const s3 = solidStats(rebuild(d3).solid);
console.log('revolve size', s3.size.map(x=>x.toFixed(2)), s3.bb.min.map(x=>x.toFixed(1)), s3.bb.max.map(x=>x.toFixed(1)));
ok(Math.abs(s3.size[0]-40)<0.2 && Math.abs(s3.size[1]-40)<0.2 && Math.abs(s3.size[2]-20)<0.01, 'revolve ring 40x40x20 on Z axis');
ok(Math.abs(s3.vol - Math.PI*(400-100)*20) < 30, 'revolve volume');
// taper + symmetric + through
const d4 = newDoc();
const sk4 = { id: uid('s'), type:'sketch', name:'T', plane: basePlane('xy'), shapes:[{id:uid('h'),t:'rect',cx:20,cy:10,w:20,h:10,r:0,rot:0}] };
d4.features.push(sk4, {id:uid('e'),type:'extrude',kind:'extrude',sketch:sk4.id,mode:'join',dist:10,scale:50,sym:true});
const s4 = solidStats(rebuild(d4).solid);
console.log('taper bb', s4.bb.min.map(x=>x.toFixed(1)), s4.bb.max.map(x=>x.toFixed(1)));
ok(Math.abs(s4.bb.min[2]+5)<0.01 && Math.abs(s4.bb.max[2]-5)<0.01, 'symmetric extrude');
// path shape + offset
const d5 = newDoc();
const sk5 = { id: uid('s'), type:'sketch', name:'P', plane: basePlane('xy'), shapes:[{id:uid('h'),t:'path',pts:[[0,0],[20,0],[20,10],[0,10]],dx:0,dy:0,rot:0,sc:100,off:1}] };
d5.features.push(sk5, {id:uid('e'),type:'extrude',kind:'extrude',sketch:sk5.id,mode:'join',dist:2});
const s5 = solidStats(rebuild(d5).solid);
ok(Math.abs(s5.size[0]-22)<0.05 && Math.abs(s5.size[1]-12)<0.05, 'path offset +1 => 22x12');
// error handling: cut with nothing
const d6 = newDoc();
d6.features.push(sk4, {id:'ee',type:'extrude',kind:'extrude',sketch:sk4.id,mode:'cut',dist:10});
const r6 = rebuild(d6);
ok(r6.solid === null && r6.status.ee && !r6.status.ee.ok, 'cut on empty => status error: '+(r6.status.ee&&r6.status.ee.msg));
// stopBefore
const d7 = exampleDoc();
const r7 = rebuild(d7, {stopBefore: d7.features[0].id});
ok(r7.solid === null, 'stopBefore first feature => empty');
// perf
let t0 = performance.now(); for (let i=0;i<20;i++){ const x = rebuild(exampleDoc()); x.solid.delete(); } console.log('rebuild avg ms', ((performance.now()-t0)/20).toFixed(1));

// paramètres : références vers l'avant et circulaires
{
  const { evalParams } = await import('../src/geom.js');
  const r = evalParams([{ name: 'a', value: 'b*2' }, { name: 'b', value: 'c+1' }, { name: 'c', value: '4' }]);
  console.log(r.scope.a === 10 && r.scope.b === 5 && !Object.keys(r.errors).length ? 'OK   forward refs' : 'FAIL forward refs ' + JSON.stringify(r));
  const r2 = evalParams([{ name: 'a', value: 'b' }, { name: 'b', value: 'a' }]);
  console.log(Object.keys(r2.errors).length === 2 ? 'OK   circular refs' : 'FAIL circular ' + JSON.stringify(r2));
  const r3 = evalParams([{ name: 'a', value: 'zz+1' }, { name: 'b', value: '2' }]);
  console.log(r3.errors.a && r3.scope.b === 2 ? 'OK   unknown ref isolated' : 'FAIL unknown ' + JSON.stringify(r3));
}
