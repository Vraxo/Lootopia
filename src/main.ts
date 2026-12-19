import './style.css';
import { IslandGame, type Playlist, type NetworkPeer } from './game';

const $=<T extends HTMLElement>(selector:string)=>document.querySelector<T>(selector)!;
const world=$<HTMLCanvasElement>('#world');
const game=new IslandGame(world);
let playlist:Playlist='solo';
let buildMode=false;
let online=false;
let running=false;
let socket:WebSocket|null=null;
let socketReady=false;
let networkSelfId='';
let toastTimer=0;

const lobby=$<HTMLElement>('#lobby');
const hud=$<HTMLElement>('#game-hud');
const result=$<HTMLElement>('#result-screen');
const modal=$<HTMLElement>('#mode-modal');
const toast=$<HTMLElement>('#toast');
const showToast=(text:string,error=false)=>{toast.textContent=text;toast.classList.toggle('error',error);toast.classList.remove('hidden');window.clearTimeout(toastTimer);toastTimer=window.setTimeout(()=>toast.classList.add('hidden'),3100);};
const setOnlineStatus=(label:string,ready:boolean)=>{const el=$<HTMLElement>('#connection-label');el.textContent=label;el.parentElement?.classList.toggle('offline',!ready);};
const onlineLabel=(count:number)=>count<=1?'ONLINE · WAITING FOR PLAYERS':`ONLINE · ${count} PLAYERS`;
const serverInput=$<HTMLInputElement>('#server-url');
if(!location.hostname.includes('github.io'))serverInput.value=`${location.protocol==='https:'?'wss':'ws'}://${location.host}/play`;

function connectOnline(config:{playlist:Playlist;build:boolean}):Promise<void>{
  return new Promise((resolve,reject)=>{
    const raw=serverInput.value.trim();
    if(!raw){reject(new Error('Add a WebSocket game server address first. GitHub Pages hosts the game files, not live multiplayer.'));return;}
    let url=raw;try{const parsed=new URL(raw);if(!['ws:','wss:'].includes(parsed.protocol))throw new Error();url=parsed.toString();}catch{reject(new Error('That game server address does not look like a valid ws:// or wss:// URL.'));return;}
    setOnlineStatus('CONNECTING…',false);const ws=new WebSocket(url);socket=ws;
    let settled=false;const timer=window.setTimeout(()=>{if(!settled){settled=true;ws.close();reject(new Error('Could not reach the game server. Check the address and try again.'));}},7000);
    ws.addEventListener('open',()=>ws.send(JSON.stringify({type:'join',name:'RANGER',playlist:config.playlist,build:config.build})),{once:true});
    ws.addEventListener('message',event=>{let data:any;try{data=JSON.parse(event.data);}catch{return;}
      if(data.type==='welcome'){
        socketReady=true;networkSelfId=String(data.id);game.setNetworkSelfId(networkSelfId);game.setRemotePeers((data.peers??[]) as NetworkPeer[]);setOnlineStatus(onlineLabel((data.peers?.length??0)+1),true);
        if(!settled){settled=true;clearTimeout(timer);resolve();}
      }else if(data.type==='players'){game.setRemotePeers((data.peers??[]) as NetworkPeer[]);setOnlineStatus(onlineLabel(data.peers?.length??0),true);}
      else if(data.type==='player-shot'){game.playRemoteShot(Number(data.x),Number(data.z),Number(data.yaw));}
      else if(data.type==='damage'&&data.target===data.self){game.applyRemoteDamage(data.amount,data.health,data.shield,data.eliminated);if(data.eliminated)showToast('YOU WERE ELIMINATED');}
      else if(data.type==='elimination'&&data.killer===data.self){game.recordNetworkElimination();showToast(`${data.name} ELIMINATED`);}
      else if(data.type==='victory'&&data.self===networkSelfId){game.endOnlineMatch(true);}
      else if(data.type==='notice')showToast(String(data.message));
    });
    ws.addEventListener('error',()=>{if(!settled){settled=true;clearTimeout(timer);reject(new Error('The game server did not accept the connection.'));}},{once:true});
    ws.addEventListener('close',()=>{socketReady=false;setOnlineStatus('OFFLINE READY',false);if(running&&online){showToast('Connection lost · this match is now offline',true);game.setNetworkSender(null);}});
  });
}

game.setCallbacks(value=>{
  const health=$<HTMLElement>('#health-fill'),shield=$<HTMLElement>('#shield-fill');health.style.width=`${Math.max(0,value.health)}%`;shield.style.width=`${Math.max(0,value.shield)}%`;
  $<HTMLElement>('#health-value').textContent=String(Math.ceil(value.health));$<HTMLElement>('#shield-value').textContent=String(Math.ceil(value.shield));$<HTMLElement>('#ammo-count').textContent=String(value.ammo);$<HTMLElement>('#reserve-count').textContent=value.weapon===2?'—':String(value.reserve);
  $<HTMLElement>('#remaining-count').textContent=String(value.remaining);$<HTMLElement>('#elim-count').textContent=String(value.elims);$<HTMLElement>('#wood-count').textContent=String(value.materials);
  $<HTMLElement>('#match-timer').textContent=`${String(Math.floor(value.time/60)).padStart(2,'0')}:${String(Math.floor(value.time%60)).padStart(2,'0')}`;
  $<HTMLElement>('#storm-clock').textContent=`${String(Math.floor(Math.max(0,value.storm)/60)).padStart(2,'0')}:${String(Math.floor(Math.max(0,value.storm)%60)).padStart(2,'0')}`;
  $<HTMLElement>('#storm-warning').classList.toggle('hidden',value.time<65);
},(kind,message)=>{
  const feed=$<HTMLElement>('#feed');if(message){feed.innerHTML=`<span>${kind==='elim'?'ELIMINATION':'ISLAND STATUS'}</span><b>${message}</b>`;}
  if(kind==='hit'){$<HTMLElement>('#hit-marker').classList.remove('hidden');window.setTimeout(()=>$('#hit-marker').classList.add('hidden'),120);}
  if(kind==='reload'||kind==='storm')showToast(message);
  if(kind==='damage'&&message)showToast(message,true);
},won=>{
  running=false;hud.classList.add('hidden');result.classList.remove('hidden');$<HTMLElement>('#result-kicker').textContent=won?'VICTORY ROYALE':'MATCH COMPLETE';$<HTMLElement>('#result-title').innerHTML=won?'VICTORY<br /><em>ROYALE.</em>':'BACK TO<br /><em>LOBBY.</em>';$<HTMLElement>('#result-copy').textContent=won?'The island belongs to you. Queue up and do it again.':'Every drop is a fresh start. Ready for another?';$<HTMLElement>('#result-elims').textContent=$<HTMLElement>('#elim-count').textContent;$<HTMLElement>('#result-time').textContent=$<HTMLElement>('#match-timer').textContent;$<HTMLElement>('#result-xp').textContent=`+${450+Number($<HTMLElement>('#elim-count').textContent)*125}`;
});

game.setNetworkSender(message=>{if(socket&&socket.readyState===WebSocket.OPEN)socket.send(JSON.stringify(message));});

function updateModeCard(){const labels:Record<Playlist,string>={solo:'SOLO',duos:'DUOS',squads:'SQUADS'};$<HTMLElement>('#mode-name').textContent=buildMode?'BATTLE ROYALE':'BATTLE ROYALE';$<HTMLElement>('#mode-detail').innerHTML=`${labels[playlist]} <i>·</i> ${buildMode?'BUILD':'ZERO BUILD'}`;}
function openModes(){modal.classList.remove('hidden');}
function closeModes(){modal.classList.add('hidden');updateModeCard();}
$('#mode-card').addEventListener('click',openModes);
$('.close-modal').addEventListener('click',closeModes);
$('.modal-backdrop').addEventListener('click',closeModes);
document.querySelectorAll<HTMLButtonElement>('.mode-option').forEach(button=>button.addEventListener('click',()=>{playlist=button.dataset.mode as Playlist;document.querySelectorAll('.mode-option').forEach(option=>option.classList.toggle('selected',option===button));}));
const buildToggle=$<HTMLButtonElement>('#build-toggle'),onlineToggle=$<HTMLButtonElement>('#online-toggle');
buildToggle.addEventListener('click',()=>{buildMode=!buildMode;buildToggle.setAttribute('aria-pressed',String(buildMode));});
onlineToggle.addEventListener('click',()=>{online=!online;onlineToggle.setAttribute('aria-pressed',String(online));$('#server-row').classList.toggle('hidden',!online);$('#online-description').textContent=online?'Join a live room with other real players':'Find real players when a game server is configured';});
$('#confirm-mode').addEventListener('click',()=>{closeModes();updateModeCard();showToast('Match settings saved');});
$('#invite-button').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(location.href);showToast('LOOTOPIA LINK COPIED · SEND IT TO YOUR SQUAD');}catch{showToast('ONLINE PLAY IS OPT-IN · SHARE THE GAME LINK WITH YOUR SQUAD');}});
document.querySelectorAll<HTMLButtonElement>('.nav-item').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('.nav-item').forEach(item=>item.classList.toggle('active',item===button));const tab=button.dataset.tab;if(tab==='quests')showToast('DAILY QUEST · LAND AT THE WILDS · +500 XP');else if(tab==='locker')showToast('LOCKER · YOUR RANGER LOADOUT IS READY');else if(tab==='shop')showToast('SHOP · COSMETICS COMING SOON');}));
$('.currency').addEventListener('click',()=>showToast('LOOTOPIA TOKENS · EARN XP BY PLAYING'));
$('.profile').addEventListener('click',()=>showToast('RANGER · LEVEL 12 · ISLAND EXPLORER'));

async function startMatch(){if(running)return;const play=$<HTMLButtonElement>('#play-button');play.disabled=true;play.querySelector('span')!.textContent=online?'CONNECTING…':'DROP IN';try{
  if(online){await connectOnline({playlist,build:buildMode});}
  const config={playlist,build:buildMode,online,serverUrl:serverInput.value};game.start(config);running=true;lobby.classList.add('hidden');result.classList.add('hidden');hud.classList.remove('hidden');$('#match-mode').textContent=game.getMode();$('#build-hint').classList.toggle('hidden',!buildMode);$('#storm-warning').classList.add('hidden');
  if(online&&socketReady){game.setNetworkSender(message=>{if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify(message));});socket?.send(JSON.stringify({type:'ready'}));showToast('LIVE MATCH · PLAYERS WILL DROP IN AS THEY JOIN');}
  else {game.setNetworkSender(null);setOnlineStatus('OFFLINE READY',false);}
  if(!online)showToast('DROP IN · LOOT UP · BE THE LAST ONE STANDING');
}catch(error){online=false;onlineToggle.setAttribute('aria-pressed','false');$('#server-row').classList.add('hidden');socket?.close();socket=null;showToast(error instanceof Error?error.message:'Could not connect to online play',true);setOnlineStatus('OFFLINE READY',false);}
finally{play.disabled=false;play.querySelector('span')!.textContent='PLAY';}}
$('#play-button').addEventListener('click',()=>void startMatch());
$('#return-lobby').addEventListener('click',()=>{game.stop();socket?.close();socket=null;socketReady=false;game.setNetworkSender(null);hud.classList.add('hidden');result.classList.add('hidden');lobby.classList.remove('hidden');setOnlineStatus('OFFLINE READY',false);running=false;});
$('#leave-game').addEventListener('click',()=>{game.stop();socket?.close();socket=null;socketReady=false;game.setNetworkSender(null);hud.classList.add('hidden');lobby.classList.remove('hidden');running=false;showToast('YOU LEFT THE MATCH');});
$('#server-url').addEventListener('change',()=>localStorage.setItem('lootopia-server',serverInput.value));
const savedServer=localStorage.getItem('lootopia-server');if(savedServer)serverInput.value=savedServer;

document.querySelectorAll<HTMLButtonElement>('.weapon-slot').forEach(btn=>btn.addEventListener('click',()=>{document.dispatchEvent(new KeyboardEvent('keydown',{code:`Digit${Number(btn.dataset.slot)+1}`}));}));
window.addEventListener('keydown',event=>{if(event.key==='Escape'&&!modal.classList.contains('hidden'))closeModes();if(event.key==='Escape'&&running&&document.pointerLockElement)document.exitPointerLock();});

if('serviceWorker'in navigator&&location.protocol.startsWith('http')){window.addEventListener('load',()=>navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(error=>console.info('Offline cache is unavailable in this browser session.',error)));}
