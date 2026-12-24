import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyGrid,puzzleDay,adjacent,pathWord,wordPoints,isWord,WordHuntRoom,rankPlayers,countReachableByLength,personalClue,requiredVotes,roundGrid} from '../src/privategames/wordhunt.mjs';
import {getWordPool} from '../src/privategames/dictionary.mjs';
import worker from '../src/route-handler.mjs';
const day='2026-12-24', origin='https://catalystmediapartners.com';
const token='a'.repeat(64), token2='b'.repeat(64);
const grid=dailyGrid(day);
function findPath(word,g=grid){
 function dfs(path,remaining){
   if(!remaining)return path;
   for(let i=0;i<16;i++)if(!path.includes(i)&&(!path.length||adjacent(path.at(-1),i))&&remaining.startsWith(g[i].toLowerCase())){
      const hit=dfs([...path,i],remaining.slice(g[i].length));if(hit)return hit;
   }
   return null;
 }
 return dfs([],word);
}
const paths=getWordPool({vocabulary:'easy',minLength:3,maxLength:6}).map(({word})=>findPath(word)).filter(Boolean);
const path=paths[0],path2=paths[1];
function storage(){
 const values=new Map();
 const store={get:async k=>structuredClone(values.get(k)),put:async(k,v)=>{values.set(k,structuredClone(v))},list:async({prefix,limit=Infinity})=>new Map([...values].filter(([key])=>key.startsWith(prefix)).slice(0,limit).map(([k,v])=>[k,structuredClone(v)]))};
 let queue=Promise.resolve();
 store.transaction=fn=>{const run=queue.then(()=>fn(store));queue=run.catch(()=>{});return run;};
 return store;
}
function request(body,options={}){
 return new Request(origin+'/privategames/wordhunt/api',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Wordhunt-Day':day,...options},body:JSON.stringify(body)});
}
test('Pacific date changes at midnight and grid is deterministic, 16 tiles',()=>{
 assert.equal(puzzleDay(new Date('2026-12-24T07:59:59Z')),'2026-12-23');
 assert.equal(puzzleDay(new Date('2026-12-24T08:00:00Z')),day);
 assert.deepEqual(grid,dailyGrid(day));assert.notDeepEqual(grid,dailyGrid('2026-12-25'));
 assert.equal(grid.length,16);assert.ok(grid.every(t=>/^(QU|[A-PR-Z])$/.test(t)));assert.ok(paths.length>=3);
});
test('adjacency, QU, duplicates, invalid paths and scoring',()=>{
 const mock=['QU','I','T','S','A','R','E','O','C','A','T','E','D','O','G','S'];
 assert.equal(pathWord(mock,[0,1,2]),'quit');assert.equal(pathWord(mock,[0,1]),'qui');
 assert.equal(pathWord(mock,[0,1,0]),null);assert.equal(pathWord(mock,[0,15,14]),null);
 assert.equal(pathWord(mock,[0,4.1,5]),null);assert.equal(pathWord(mock,[1,2]),null);
 assert.equal(pathWord(mock,[8,9,10]),'cat');assert.equal(isWord('cat'),true);assert.equal(isWord('zzzzz'),false);
 assert.equal(wordPoints('cat'),1);assert.equal(wordPoints('stone'),2);assert.equal(wordPoints('diamonds'),11);
});
test('players submit at any time, duplicates do not score, no leaked tokens or other words',async()=>{
 const room=new WordHuntRoom({storage:storage()});
 const submit=(t,p,n='Player')=>room.fetch(request({action:'submit',token:t,name:n,day,path:p}));
 const both=await Promise.all([submit(token,path,'One'),submit(token,path,'One')]);
 assert.deepEqual(both.map(r=>r.status).sort(),[200,409]);
 assert.equal((await submit(token2,path2,'Two')).status,200);
 const one=await room.fetch(request({action:'state',token,name:'One'}));
 const state=await one.json();assert.equal(state.me.words.length,1);assert.equal(state.leaderboard.length,2);
 assert.ok(state.leaderboard.every(p=>!('words' in p)&&!('token' in p)));assert.equal(state.leaderboard.filter(p=>p.me).length,1);
 assert.equal(state.me.points,wordPoints(pathWord(grid,path)));
 const otherDay=await room.fetch(request({action:'submit',token,day:'2026-12-23',path}));
 assert.equal(otherDay.status,409);
});
test('rejects cross-origin and invalid actions',async()=>{
 const room=new WordHuntRoom({storage:storage()});
 assert.equal((await room.fetch(request({action:'state',token},{Origin:'https://evil.example'}))).status,403);
 assert.equal((await room.fetch(request({action:'submit',token:'fake',day,path}))).status,400);
 assert.equal((await room.fetch(request({action:'submit',token,day,path:[0,15,14]}))).status,400);
});
test('separate day room routing does not touch Hangman',async()=>{
 let seen;
 const env={WORDHUNT_ROOMS:{idFromName:n=>n,get:id=>({fetch:async req=>{seen={id,day:req.headers.get('X-Wordhunt-Day')};return Response.json({ok:true})}})},HANGMAN_ROOMS:{idFromName(){throw Error('wrong room')}}};
 const response=await worker.fetch(new Request(origin+'/privategames/wordhunt/api'),env);
 assert.equal(response.status,200);assert.equal(seen.id,'wordhunt-v1:'+seen.day);
});

test('numeric counts equal exhaustive dictionary paths with no duplicate path inflation',()=>{
 const totals=countReachableByLength(grid),expected={};
 for(const {word} of getWordPool({vocabulary:'dictionary',minLength:3,maxLength:15})){
  if(findPath(word)){expected[word.length]=(expected[word.length]||0)+1;}
 }
 assert.deepEqual(totals,expected);assert.ok(Object.values(totals).every(Number.isInteger));
 // The result is an aggregate, never a solution list.
 assert.ok(Object.keys(totals).every(k=>Number(k)>=3&&Number(k)<=15));
});
test('personal state returns numeric board totals before and after submission',async()=>{
 const room=new WordHuntRoom({storage:storage()});
 const before=await (await room.fetch(request({action:'state',token}))).json();
 const after=await (await room.fetch(request({action:'submit',token,day,path}))).json();
 assert.deepEqual(before.wordTotals,after.wordTotals);
 assert.equal(before.me.words.length,0);assert.equal(after.me.words.length,1);
 assert.ok(after.wordTotals[after.word.length]>=1);
 assert.deepEqual(before.grid,after.grid);
});

test('clues are for reachable, unfound words and never include the answer or path',()=>{
 const pool=getWordPool({vocabulary:'dictionary',minLength:3,maxLength:15}).filter(e=>findPath(e.word));
 const target=pool.find(e=>e.clue&&e.word.length>=4);
 const found=pool.filter(e=>e.word!==target.word).map(e=>e.word);
 const clue=personalClue(grid,found,target.word.length,0);
 assert.deepEqual(Object.keys(clue).sort(),['definition','length','letter']);
 assert.equal(clue.letter,target.word[0].toUpperCase());assert.equal(clue.length,target.word.length);
 assert.ok(clue.definition.length<=126);assert.ok(!clue.definition.toLowerCase().includes(target.word));
 assert.equal(personalClue(grid,[...found,target.word],0,0),null);
});
test('personal clue endpoint is read-only, validates requested length, excludes previous finds',async()=>{
 const room=new WordHuntRoom({storage:storage()});
 const submit=await (await room.fetch(request({action:'submit',token,day,path}))).json();
 const r=await room.fetch(request({action:'clue',token,day,length:0,cursor:0}));
 const d=await r.json();assert.equal(r.status,200);assert.deepEqual(d.me,submit.me);assert.deepEqual(d.leaderboard,submit.leaderboard);
 assert.ok(d.clue.letter&&d.clue.definition);assert.equal('answer' in d.clue,false);
 assert.equal((await room.fetch(request({action:'clue',token,day,length:2}))).status,400);
});

test('reset requires at least 60 percent, with one vote per player and opt-out',async()=>{
 assert.deepEqual([1,2,3,4,5,6,7,8,9,10].map(requiredVotes),[1,2,2,3,3,4,5,5,6,6]);
 const room=new WordHuntRoom({storage:storage()});
 const tokens=['a','b','c','d','e'].map(t=>t.repeat(64));
 const send=async(action,token,round=1)=>room.fetch(request({action,token,day,round,name:token[0],path}));
 const outsider='f'.repeat(64);
 assert.equal((await send('vote',outsider)).status,403);
 for(const t of tokens)assert.equal((await send('submit',t)).status,200);
 let state=await (await send('state',tokens[0])).json();
 assert.equal(state.vote.eligible,5);assert.equal(state.vote.required,3);
 state=await (await send('vote',tokens[0])).json();assert.equal(state.vote.count,1);assert.equal(state.round,1);
 state=await (await send('vote',tokens[0])).json();assert.equal(state.vote.count,1);
 state=await (await send('vote',tokens[1])).json();assert.equal(state.vote.count,2);assert.equal(state.round,1);
 state=await (await send('withdraw',tokens[0])).json();assert.equal(state.vote.count,1);assert.equal(state.vote.voted,false);
 state=await (await send('vote',tokens[2])).json();assert.equal(state.vote.count,2);assert.deepEqual(state.grid,grid);
 state=await (await send('vote',tokens[3])).json();assert.equal(state.advanced,true);assert.equal(state.round,2);assert.notDeepEqual(state.grid,grid);
 assert.equal(state.leaderboard.length,0);assert.equal(state.me.points,0);assert.equal(state.previous.leaderboard.length,5);assert.ok(state.previous.leaderboard.every(p=>p.points===wordPoints(pathWord(grid,path))));
 assert.equal(state.vote.eligible,5);assert.equal(state.vote.count,0);
 const stale=await send('submit',tokens[4]);assert.equal(stale.status,409);assert.equal((await stale.json()).code,'new-round');
 state=await (await send('state',tokens[0])).json();assert.equal(state.round,2);assert.equal(state.vote.canVote,true);assert.deepEqual(state.grid,roundGrid(day,2));
});
test('four-player round keeps existing game until third affirmative vote; simultaneous votes cannot reset twice',async()=>{
 const room=new WordHuntRoom({storage:storage()});
 const tokens=['a','b','c','d'].map(t=>t.repeat(64));
 const send=(action,token)=>room.fetch(request({action,token,day,round:1,name:token[0],path}));
 for(const t of tokens)await send('submit',t);
 await send('vote',tokens[0]);let s=await (await send('vote',tokens[1])).json();
 assert.equal(s.round,1);assert.equal(s.vote.required,3);assert.equal(s.leaderboard.length,4);
 const r=await Promise.all([send('vote',tokens[2]),send('vote',tokens[3])]);
 assert.deepEqual(r.map(x=>x.status).sort(),[200,409]);
 s=await (await send('state',tokens[0])).json();assert.equal(s.round,2);assert.equal(s.previous.leaderboard.length,4);
});
