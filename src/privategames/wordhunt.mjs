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
// A round never deletes prior score records. Round 1 keeps the original
// storage keys and existing board. All later rounds use separate key prefixes.
const META='game:round';
const initialMeta=()=>({round:1,roster:[],votes:[]});
const prefixFor=round=>round===1?KEY:'round:'+round+':player:';
const recordKey=(round,key)=>prefixFor(round)+key.slice(KEY.length);
const stableKey=(round,key)=>KEY+key.slice(prefixFor(round).length);
export const requiredVotes=count=>Math.ceil(count*3/5);
export const roundGrid=(day,round)=>dailyGrid(round===1?day:day+':round:'+round);
function voterList(meta,rows){
  return [...new Set([...meta.roster,...[...rows].filter(([,p])=>p.words.length>0).map(([key])=>stableKey(meta.round,key))])];
}
function voteView(meta,roster,me){
  const eligible=roster.length;
  return {eligible,required:requiredVotes(eligible),count:meta.votes.filter(k=>roster.includes(k)).length,canVote:roster.includes(me),voted:meta.votes.includes(me)};
}
async function loadRound(tx,day,key,meta,rows,extra={}){
  const grid=roundGrid(day,meta.round), player=rows.get(recordKey(meta.round,key||KEY));
  const roster=voterList(meta,rows);
  const previous=meta.round>1?await tx.list({prefix:prefixFor(meta.round-1)}):null;
  return {day,round:meta.round,grid,wordTotals:countReachableByLength(grid),me:player?{name:player.name,points:player.points,words:player.words}:null,
    leaderboard:rankPlayers(rows,key?recordKey(meta.round,key):undefined),vote:voteView(meta,roster,key),
    previous:previous?{round:meta.round-1,leaderboard:rankPlayers(previous,key?recordKey(meta.round-1,key):undefined)}:null,...extra};
}
// All votes and submissions are serialized with their round identity inside
// storage transactions, preventing stale submissions or duplicate resets.
export class WordHuntRoom {
  constructor(ctx){this.storage=ctx.storage;}
  async fetch(request) {
    const url=new URL(request.url), day=request.headers.get('X-Wordhunt-Day')||puzzleDay();
    if(!['GET','POST'].includes(request.method))return json({error:'Use GET or POST.'},405);
    let data={action:'state'},key=null,name='Guest';
    if(request.method==='POST'){
      if(request.headers.get('Origin')!==url.origin)return json({error:'Open Word Hunt on this site.'},403);
      if(!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'Invalid request.'},415);
      try {
        const reader=request.body?.getReader();if(!reader)throw Error();
        const chunks=[];let size=0;
        for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048){await reader.cancel();return json({error:'Request too large.'},413);}chunks.push(value);}
        const bytes=new Uint8Array(size);let pos=0;for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.byteLength;}
        data=JSON.parse(new TextDecoder().decode(bytes));
      }catch{return json({error:'Invalid request.'},400);}
      if(!data||!TOKEN.test(data.token||'')||!['state','submit','clue','vote','withdraw'].includes(data.action))return json({error:'Invalid player or action.'},400);
      key=await playerKey(data.token);name=safeName(data.name)||'Guest';
    }
    const result=await this.storage.transaction(async tx=>{
      let meta=await tx.get(META)||initialMeta();
      let rows=await tx.list({prefix:prefixFor(meta.round)});
      const rkey=key?recordKey(meta.round,key):null;
      const old=rkey?rows.get(rkey):null;
      const roster=voterList(meta,rows);
      const personalized=state=>({...state,me:state.me||(key?{name,points:0,words:[]}:null)});
      if(data.action==='state')return {value:personalized(await loadRound(tx,day,key,meta,rows))};
      if(data.day!==day)return {error:'A new daily grid is ready. Refresh to play.',code:'new-day',status:409};
      if((data.round??1)!==meta.round)return {error:'A new round has started. Refresh to play.',code:'new-round',status:409};
      if(data.action==='vote'||data.action==='withdraw'){
        if(!roster.includes(key))return {error:'Find a word to join the voting group.',status:403};
        let votes=meta.votes.filter(k=>roster.includes(k)&&k!==key);
        if(data.action==='vote')votes.push(key);
        let advanced=false;
        if(data.action==='vote'&&votes.length>=requiredVotes(roster.length)){
          meta={round:meta.round+1,roster,votes:[]};rows=new Map();advanced=true;
        }else meta={...meta,roster,votes};
        await tx.put(META,meta);
        return {value:personalized(await loadRound(tx,day,key,meta,rows,{advanced}))};
      }
      const grid=roundGrid(day,meta.round);
      if(data.action==='clue'){
        const length=data.length??0,cursor=data.cursor??0;
        if(!Number.isInteger(length)||(length!==0&&(length<3||length>15))||!Number.isSafeInteger(cursor)||cursor<0||cursor>100000)return {error:'Choose a valid word length.',status:400};
        const clue=personalClue(grid,old?.words||[],length,cursor);
        if(!clue)return {error:'No unfound words with clues at that length.',status:404};
        return {value:personalized(await loadRound(tx,day,key,meta,rows,{clue}))};
      }
      const word=pathWord(grid,data.path);
      if(!word)return {error:'Connect neighboring tiles to form a word of at least 3 letters.',status:400};
      if(!isWord(word))return {error:'That word is not in our dictionary.',status:422};
      let p=old;
      if(!p){
        if(!roster.includes(key)&&roster.length>=MAX_PLAYERS)return {error:'Today’s room is full.',status:429};
        p={name,points:0,words:[]};
      }
      if(p.words.includes(word))return {error:'You already found that word!',status:409};
      const points=wordPoints(word);p.name=name;p.points+=points;p.words.push(word);
      await tx.put(rkey,p);rows.set(rkey,p);
      return {value:personalized(await loadRound(tx,day,key,meta,rows,{word,earned:points}))};
    });
    if(result.error)return json({error:result.error,...(result.code?{code:result.code}:{})},result.status);
    return json(result.value);
  }
}
