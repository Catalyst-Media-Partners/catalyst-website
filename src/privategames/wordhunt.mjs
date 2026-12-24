import { getWordPool } from './dictionary.mjs';

// One immutable grid per Pacific calendar day. Standard 4x4 letter dice,
// with Q represented as QU. Each day's leaderboard is a separate durable room.
const DICE = ['AAEEGN','ABBJOO','ACHOPS','AFFKPS','AOOTTW','CIMOTU','DEILRX','DELRVY','DISTTY','EEGHNW','EEINSU','EHRTVW','EIOSST','ELRTTY','HIMNQU','HLNNRZ'];
const dayFormat = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'});
export function puzzleDay(now = new Date()) {
  const p = Object.fromEntries(dayFormat.formatToParts(now).map(({type,value})=>[type,value]));
  return p.year+'-'+p.month+'-'+p.day;
}
const gridCache = new Map();
let commonTrie;
function countCommon(grid) {
  if(!commonTrie){
    commonTrie={};
    for(const {word} of getWordPool({vocabulary:'easy',minLength:3,maxLength:8})){
      let n=commonTrie;
      for(const c of word)n=n[c]??={};
      n.word=word;
    }
  }
  const seen=new Set();
  function walk(i,node,used){
    for(const c of grid[i].toLowerCase()){node=node[c];if(!node)return;}
    if(node.word)seen.add(node.word);
    used|=1<<i;
    for(let j=0;j<16;j++)if(!(used&(1<<j))&&adjacent(i,j))walk(j,node,used);
  }
  for(let i=0;i<16;i++)walk(i,commonTrie,0);
  return seen.size;
}
export function dailyGrid(day) {
  if(gridCache.has(day))return [...gridCache.get(day)];
  let seed = 2166136261;
  for (const ch of 'wordhunt-v1:'+day) seed = Math.imul(seed ^ ch.charCodeAt(0),16777619)>>>0;
  function random(n) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed>>>0)%n; }
  let best=[],bestCount=-1;
  // Avoid an unlucky grid with very few familiar words. Candidates are
  // deterministic, so the same puzzle is served by every instance.
  for(let attempt=0;attempt<16;attempt++){
    const tiles = DICE.map(die=>die[random(die.length)]).map(c=>c==='Q'?'QU':c);
    for(let i=tiles.length-1;i>0;i--){const j=random(i+1);[tiles[i],tiles[j]]=[tiles[j],tiles[i]];}
    const count=countCommon(tiles);
    if(count>bestCount){best=tiles;bestCount=count;}
    if(bestCount>=35)break;
  }
  if(gridCache.size>=3)gridCache.delete(gridCache.keys().next().value);
  gridCache.set(day,best);
  return [...best];
}
export function adjacent(a,b) {
  return a!==b && Math.abs(a%4-b%4)<=1 && Math.abs(Math.floor(a/4)-Math.floor(b/4))<=1;
}
export function pathWord(grid,path) {
  if (!Array.isArray(path)||path.length<2||path.length>16||path.some(n=>!Number.isInteger(n)||n<0||n>15)||new Set(path).size!==path.length) return null;
  if(path.some((n,i)=>i>0&&!adjacent(path[i-1],n))) return null;
  const word=path.map(n=>grid[n]).join('').toLowerCase();
  return word.length>=3&&word.length<=15?word:null;
}
export function wordPoints(word) { return word.length>=8?11:({3:1,4:1,5:2,6:3,7:5}[word.length]||0); }
let lexicon;
export function isWord(word) {
  lexicon ??= new Set(getWordPool({vocabulary:'dictionary',minLength:3,maxLength:15}).map(x=>x.word));
  return lexicon.has(word);
}
// Count every distinct dictionary word reachable under the same exact tile
// rules used to score submissions. Only numeric totals and explicitly requested
// personal clues leave the server; the answer catalog is never returned.
let fullTrie;
const totalCache=new Map();
function reachableCatalog(grid) {
  const key=grid.join(',');
  if(totalCache.has(key))return totalCache.get(key);
  if(!fullTrie){
    fullTrie={};
    for(const entry of getWordPool({vocabulary:'dictionary',minLength:3,maxLength:15})){
      let n=fullTrie;
      for(const c of entry.word)n=n[c]??={};
      n.entry=entry;
    }
  }
  const seen=new Set(),counts={},entries=[];
  function walk(index,node,used){
    for(const c of grid[index].toLowerCase()){node=node[c];if(!node)return;}
    if(node.entry&&!seen.has(node.entry.word)){
      seen.add(node.entry.word);entries.push(node.entry);
      const length=node.entry.word.length;
      counts[length]=(counts[length]||0)+1;
    }
    used|=1<<index;
    for(let j=0;j<16;j++)if(!(used&(1<<j))&&adjacent(index,j))walk(j,node,used);
  }
  for(let i=0;i<16;i++)walk(i,fullTrie,0);
  if(totalCache.size>=3)totalCache.delete(totalCache.keys().next().value);
  const catalog={counts,entries};
  totalCache.set(key,catalog);
  return catalog;
}
export function countReachableByLength(grid){return {...reachableCatalog(grid).counts};}
export function personalClue(grid,foundWords,length=0,cursor=0){
  const found=new Set(foundWords);
  const remaining=reachableCatalog(grid).entries.filter(e=>!found.has(e.word)&&(!length||e.word.length===length)&&typeof e.clue==='string'&&e.clue.trim());
  if(!remaining.length)return null;
  const entry=remaining[cursor%remaining.length];
  // Redact again even though the existing dictionary already masks headwords.
  let definition=entry.clue.replace(new RegExp(entry.word,'gi'),'____').replace(/\s+/g,' ').trim();
  if(definition.length>126){const cut=definition.slice(0,123);definition=cut.slice(0,Math.max(cut.lastIndexOf(' '),80))+'…';}
  return {letter:entry.word[0].toUpperCase(),length:entry.word.length,definition};
}
const TOKEN=/^[a-f0-9]{64}$/;
const KEY='player:';
const MAX_PLAYERS=64;
const safeName=name=>typeof name==='string'?name.trim().replace(/[\x00-\x1f\x7f]/g,'').slice(0,32):'';
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'}});
async function playerKey(token) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
  return KEY+Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}
export function rankPlayers(rows,me) {
  return [...rows].filter(([,p])=>p.words.length>0).map(([key,p])=>({name:p.name,points:p.points,count:p.words.length,me:key===me})).sort((a,b)=>b.points-a.points||b.count-a.count||a.name.localeCompare(b.name));
}
// No Hangman storage is read or mutated. A day's individual submissions are
// transactional so double clicks/retries cannot award the same word twice.
export class WordHuntRoom {
  constructor(ctx){this.storage=ctx.storage;}
  async fetch(request) {
    const url=new URL(request.url), day=request.headers.get('X-Wordhunt-Day')||puzzleDay(), grid=dailyGrid(day), wordTotals=countReachableByLength(grid);
    if (request.method==='GET') return json({day,grid,wordTotals,leaderboard:rankPlayers(await this.storage.list({prefix:KEY}))});
    if(request.method!=='POST')return json({error:'Use GET or POST.'},405);
    if(request.headers.get('Origin')!==url.origin)return json({error:'Open Word Hunt on this site.'},403);
    if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'Invalid request.'},415);
    let data;
    try {
      const reader=request.body?.getReader(); if(!reader)throw Error();
      const chunks=[];let size=0;
      for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048){await reader.cancel();return json({error:'Request too large.'},413);}chunks.push(value);}
      const bytes=new Uint8Array(size);let pos=0;for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.byteLength;}
      data=JSON.parse(new TextDecoder().decode(bytes));
    }catch{return json({error:'Invalid request.'},400);}
    if(!data||!TOKEN.test(data.token||'')||!['state','submit','clue'].includes(data.action))return json({error:'Invalid player or action.'},400);
    const key=await playerKey(data.token);
    const name=safeName(data.name)||'Guest';
    if(data.action==='state'){
      const old=await this.storage.get(key);
      return json({day,grid,wordTotals,me:old?{name:old.name,points:old.points,words:old.words}:{name,points:0,words:[]},leaderboard:rankPlayers(await this.storage.list({prefix:KEY}),key)});
    }
    if(data.day!==day)return json({error:'A new daily grid is ready. Refresh to play.',code:'new-day'},409);
    if(data.action==='clue'){
      const length=data.length??0,cursor=data.cursor??0;
      if(!Number.isInteger(length)||(length!==0&&(length<3||length>15))||!Number.isSafeInteger(cursor)||cursor<0||cursor>100000)return json({error:'Choose a valid word length.'},400);
      const p=await this.storage.get(key);
      const clue=personalClue(grid,p?.words||[],length,cursor);
      if(!clue)return json({error:'No unfound words with clues at that length.'},404);
      return json({day,grid,wordTotals,clue,me:p?{name:p.name,points:p.points,words:p.words}:{name,points:0,words:[]},leaderboard:rankPlayers(await this.storage.list({prefix:KEY}),key)});
    }
    const word=pathWord(grid,data.path);
    if(!word)return json({error:'Connect neighboring tiles to form a word of at least 3 letters.'},400);
    if(!isWord(word))return json({error:'That word is not in our dictionary.'},422);
    const result=await this.storage.transaction(async txn=>{
      let p=await txn.get(key);
      if(!p){
        if((await txn.list({prefix:KEY,limit:MAX_PLAYERS})).size>=MAX_PLAYERS)return {error:'Today’s room is full.',status:429};
        p={name,points:0,words:[]};
      }
      if(p.words.includes(word))return {error:'You already found that word!',status:409};
      const points=wordPoints(word);
      p.name=name;p.points+=points;p.words.push(word);
      await txn.put(key,p);
      return {p,points};
    });
    if(result.error)return json({error:result.error},result.status);
    return json({day,grid,wordTotals,word,earned:result.points,me:{name:result.p.name,points:result.p.points,words:result.p.words},leaderboard:rankPlayers(await this.storage.list({prefix:KEY}),key)});
  }
}
