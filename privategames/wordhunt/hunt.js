const el=id=>document.getElementById(id);
const read=key=>{try{return localStorage.getItem(key)}catch{return null}};
const write=(key,value)=>{try{localStorage.setItem(key,value)}catch{}};
let token=read('wordhunt.token');
if(!/^[a-f0-9]{64}$/.test(token||'')){token=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');write('wordhunt.token',token)}
el('name').value=read('wordhunt.name')||read('privategames.name')||'';
let day='',round=1,grid=[],path=[],busy=false,serial=0,clueCursor=0,clueRemaining=0,vote=null;
const notice=t=>{el('notice').textContent=t};
const adjacent=(a,b)=>a!==b&&Math.abs(a%4-b%4)<=1&&Math.abs(Math.floor(a/4)-Math.floor(b/4))<=1;
function renderPath(){
 const word=path.map(i=>grid[i]).join('');
 el('word').textContent=word||'Tap letters';
 document.querySelectorAll('.tile').forEach((b,i)=>{const position=path.indexOf(i);b.classList.toggle('selected',position>=0);b.setAttribute('aria-pressed',String(position>=0));b.querySelector('small').textContent=position>=0?position+1:''});
 el('submit').disabled=busy||word.length<3;el('back').disabled=busy||!path.length;el('clear').disabled=busy||!path.length;el('clue-button').disabled=busy||!day||!clueRemaining;el('vote-button').disabled=busy||!vote?.canVote;
}
function choose(i){
 if(busy)return;
 if(path.at(-1)===i){path.pop();renderPath();return;}
 if(path.includes(i)){notice('Each tile can be used once per word.');return;}
 if(path.length&&!adjacent(path.at(-1),i)){notice('Choose a neighboring tile.');return;}
 path.push(i);notice('');renderPath();
}
function renderTally(totals,words){
 if(!totals){return;}
 const found={};for(const word of new Set(words)){found[word.length]=(found[word.length]||0)+1;}
 const rows=Object.entries(totals).sort(([a],[b])=>Number(a)-Number(b));
 const total=rows.reduce((n,[,count])=>n+count,0);
 el('tally-summary').textContent=words.length+' / '+total+' found';
 clueRemaining=Math.max(0,total-words.length);
 const picker=el('clue-length'),chosen=picker.value;
 picker.replaceChildren(new Option('Any length','0'),...rows.filter(([length,count])=>count>(found[length]||0)).map(([length])=>new Option(length+' letters',length)));
 if([...picker.options].some(o=>o.value===chosen))picker.value=chosen;
 el('tally-rows').replaceChildren(...rows.map(([length,count])=>{
  const n=found[length]||0,remaining=Math.max(0,count-n);
  const row=document.createElement('div');row.className='tally-row'+(!remaining?' complete':'');
  const label=document.createElement('span');label.textContent=length+' letters';
  const bar=document.createElement('div');bar.className='tally-bar';bar.setAttribute('aria-hidden','true');
  const fill=document.createElement('i');fill.style.width=(100*Math.min(1,n/count))+'%';bar.append(fill);label.append(bar);
  const done=document.createElement('span');done.className='done';done.textContent=n;
  const left=document.createElement('span');left.textContent=remaining;
  row.append(label,done,left);return row;
 }));
}
function renderVote(data){
 vote=data.vote||null;
 const b=el('vote-button');
 b.textContent=vote?.voted?'Withdraw vote':'Vote for new game';
 b.classList.toggle('voted',!!vote?.voted);
 el('vote-count').textContent=!vote?.eligible?'Find a word to start voting.':vote.count+' of '+vote.eligible+' opted in · '+vote.required+' needed'+(!vote.canVote?' · Find a word to vote.':'');
 el('vote-bar').style.width=(vote?.required?Math.min(100,100*vote.count/vote.required):0)+'%';
 const last=el('last-round');last.hidden=!data.previous;
 if(data.previous){
  last.querySelector('summary').textContent='Round '+data.previous.round+' results';
  el('last-leaders').replaceChildren(...data.previous.leaderboard.map((p,i)=>{
    const li=document.createElement('li');li.textContent='#'+(i+1)+' · '+p.name+' · '+p.points+' pts ('+p.count+' words)';return li;
  }));
 }
}
function render(data){
 if(data.day!==day||data.round!==round||!grid.length){
  const newRound=day===data.day&&data.round!==round;
  day=data.day;round=data.round||1;grid=data.grid;path=[];clueCursor=0;el('clue-result').hidden=true;el('day').textContent='DAILY CHALLENGE · '+new Date(day+'T12:00:00Z').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})+' · ROUND '+round;
  if(newRound)notice('The group voted for a new game!');
  el('grid').replaceChildren(...grid.map((letter,i)=>{const b=document.createElement('button');b.className='tile';b.type='button';b.append(letter,document.createElement('small'));b.setAttribute('aria-label','Tile '+(i+1)+': '+letter);b.addEventListener('click',()=>choose(i));return b}));
 }
 const me=data.me||{points:0,words:[]};el('score').textContent=me.points;el('count').textContent=me.words.length+' words';renderTally(data.wordTotals,me.words);
 el('finds').replaceChildren(...me.words.slice().reverse().map(w=>{const s=document.createElement('span');s.className='chip';s.textContent=w.toUpperCase();return s}));
 if(!me.words.length){const p=document.createElement('span');p.className='empty';p.textContent='Your discoveries will appear here.';el('finds').append(p)}
 el('leaders').replaceChildren(...data.leaderboard.map((p,i)=>{const li=document.createElement('li');if(p.me)li.className='me';for(const [cls,t] of [['rank','#'+(i+1)],['player',p.name+(p.me?' (you)':'')+' · '+p.count+' words'],['points',p.points+' pts']]){let s=document.createElement('span');s.className=cls;s.textContent=t;li.append(s)}return li}));
 if(!data.leaderboard.length){const li=document.createElement('li');li.textContent='Be the first to find a word!';el('leaders').append(li)}
 renderVote(data);renderPath();
}
async function call(action,extra={}){
 const request=++serial;
 const name=el('name').value.trim()||'Guest';
 const response=await fetch('/privategames/wordhunt/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,token,name,day,round,...extra}),cache:'no-store'});
 const data=await response.json();
 if(request!==serial)return null;
 if(!response.ok){if(data.code==='new-day'||data.code==='new-round'){await refresh(true);throw Error('New daily board! Try a new word.')}throw Error(data.error||'Could not contact the game.')}
 render(data);return data;
}
async function refresh(manual=false){if(busy&&!manual)return;try{const data=await call('state');if(data&&manual)notice('Leaderboard updated.')}catch(e){notice(e.message||'Connection lost. Tap Refresh.');}}
el('name').addEventListener('change',()=>{write('wordhunt.name',el('name').value.trim());});
el('back').addEventListener('click',()=>{path.pop();renderPath()});
el('clear').addEventListener('click',()=>{path=[];renderPath();notice('')});
el('refresh').addEventListener('click',()=>{if(!busy)refresh(true)});
el('submit').addEventListener('click',async()=>{
 if(busy)return;busy=true;renderPath();
 try{const data=await call('submit',{path:[...path]});if(data){notice(data.word.toUpperCase()+' · +'+data.earned+' points!');path=[];el('clue-result').hidden=true;}}
 catch(e){notice(e.message);}
 finally{busy=false;renderPath();}
});
el('clue-length').addEventListener('change',()=>{clueCursor=0;el('clue-result').hidden=true;});
el('clue-button').addEventListener('click',async()=>{
 if(busy||!clueRemaining)return;busy=true;renderPath();
 try{
  const result=await call('clue',{length:Number(el('clue-length').value),cursor:clueCursor});
  if(result?.clue){const c=result.clue;const p=el('clue-result');p.textContent=c.letter+' · '+c.length+' letters — '+c.definition;p.hidden=false;clueCursor++;}
 }catch(e){notice(e.message);}finally{busy=false;renderPath();}
});
el('vote-button').addEventListener('click',async()=>{
 if(busy||!vote?.canVote)return;busy=true;renderPath();
 try{const result=await call(vote.voted?'withdraw':'vote');
  if(result?.advanced)notice('New game approved! Fresh board ready.');
  else if(result)notice(result.vote.voted?'Vote recorded.':'Vote withdrawn.');
 }catch(e){notice(e.message);}finally{busy=false;renderPath();}
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
setInterval(()=>{if(!document.hidden)refresh()},20000);
refresh(true);
