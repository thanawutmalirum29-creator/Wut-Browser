import test from 'node:test'
import assert from 'node:assert/strict'
import {matchedBoardGeometry} from '../src/wp-board-match.ts'
const board={frameId:'now',capturedMs:1000,source:'ANDROID_GAME_CAPTURE',stationary:true,complete:true,aimDeg:359.95,cueAngle:359.95,power:.5,powerPct:50,spin:null,tablePx:[5,5,805,405],pockets:[[0,0],[2,1]],balls:[{number:0,displayNumber:0,x:.5,y:.5,radius:.025},{number:2,displayNumber:2,x:1,y:.3,radius:.025}]}
const next=()=>({...structuredClone(board),frameId:'other',capturedMs:1200})
test('same real capture ID',()=>{assert.ok(matchedBoardGeometry(board,structuredClone(board)));assert.equal(matchedBoardGeometry(board,{...board,powerPct:75}),false)})
test('matching newer frame incl reordered balls',()=>{
 const b=next();b.balls.reverse();b.balls[0].x+=.001;b.aimDeg=.04;assert.ok(matchedBoardGeometry(board,b))
})
test('motion, incomplete and synthetic never overlay',()=>{
 for(const b of [{...board,stationary:false},{...board,complete:false},{...board,source:'JPEG'}])assert.equal(matchedBoardGeometry(b,board),false)
})
test('rotation, power, spin, geometry and stale time invalidate',()=>{
 for(const b of [{...next(),aimDeg:3},{...next(),power:.6},{...next(),powerPct:75},{...next(),spin:[.3,0]},{...next(),tablePx:[20,5,805,405]},{...next(),capturedMs:9000},{...next(),balls:[{...board.balls[0],x:.51},board.balls[1]]}])assert.equal(matchedBoardGeometry(board,b),false)
})
test('legacy board without spin cannot fallback across frames',()=>{
 const b=next();delete b.spin;assert.equal(matchedBoardGeometry(board,b),false)
})
