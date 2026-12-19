import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

export type Playlist = 'solo' | 'duos' | 'squads';
export type GameConfig = { playlist: Playlist; build: boolean; online: boolean; serverUrl: string };
export type NetworkPeer = { id: string; name: string; x: number; z: number; yaw: number; health: number; alive: boolean };
type Pickup={mesh:THREE.Group;kind:'ammo'|'shield';available:boolean;phase:number};
type Actor = { id:string; root:THREE.Group; mixer:THREE.AnimationMixer|null; health:number; maxHealth:number; alive:boolean; bot:boolean; remote:boolean; cooldown:number; walk: boolean; name:string; color: string; targetX:number; targetZ:number; targetYaw:number; idleAction:THREE.AnimationAction|null; walkAction:THREE.AnimationAction|null; activeAction:THREE.AnimationAction|null };

const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
const distance=(a:THREE.Vector3,b:THREE.Vector3)=>Math.hypot(a.x-b.x,a.z-b.z);

export class IslandGame {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(58, innerWidth/innerHeight, .1, 500);
  readonly renderer: THREE.WebGLRenderer;
  private readonly loader = new GLTFLoader();
  private readonly clock = new THREE.Clock();
  private readonly actors: Actor[] = [];
  private readonly obstacles: THREE.Object3D[] = [];
  private readonly temporaryObjects: THREE.Object3D[] = [];
  private readonly pickups:Pickup[]=[];
  private readonly keys = new Set<string>();
  private readonly aim = new THREE.Vector3(0,0,1);
  private model: THREE.Group|null = null;
  private clips: THREE.AnimationClip[] = [];
  private player: Actor|null = null;
  private active = false;
  private lobby = true;
  private disposed = false;
  private fireHeld = false;
  private yaw = 0;
  private jumpVelocity = 0;
  private elapsed = 0;
  private nextStorm = 65;
  private stormRadius = 56;
  private stormDamageTimer = 0;
  private lastShot = 0;
  private ammo = 30;
  private reserve = 90;
  private shotgunAmmo=8;
  private shotgunReserve=24;
  private potions=1;
  private weapon = 0;
  private mats = 0;
  private elims = 0;
  private lastNetwork = 0;
  private peerActors = new Map<string,Actor>();
  private onHUD: (value:{health:number;shield:number;ammo:number;reserve:number;weapon:number;remaining:number;elims:number;materials:number;time:number;storm:number})=>void = ()=>{};
  private onEvent: (kind:'hit'|'elim'|'damage'|'reload'|'storm',message:string)=>void = ()=>{};
  private onFinish: (won:boolean)=>void = ()=>{};
  private networkSend: ((message:Record<string,unknown>)=>void)|null = null;
  private shield=50;
  private health=100;
  private matchMode='SOLO · ZERO BUILD';
  private buildMode=false;
  private onlineMode=false;
  private networkId='local';

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.8));
    this.renderer.setSize(innerWidth,innerHeight,false);
    this.renderer.shadowMap.enabled=true;
    this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace=THREE.SRGBColorSpace;
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure=1.17;
    this.scene.background=new THREE.Color(0x9bbdb0);
    this.scene.fog=new THREE.FogExp2(0x9bbdb0,.0065);
    this.buildIsland();
    const lobbyHero=this.createActor('RANGER',false,false);lobbyHero.id='lobby';lobbyHero.root.position.set(0,0,0);this.actors.push(lobbyHero);
    this.camera.position.set(0,6.5,-13);
    this.camera.lookAt(0,1,0);
    this.loadHero();
    this.bindEvents();
    addEventListener('resize',this.onResize);
    this.animate();
  }
  setCallbacks(onHUD:typeof this.onHUD,onEvent:typeof this.onEvent,onFinish:typeof this.onFinish){this.onHUD=onHUD;this.onEvent=onEvent;this.onFinish=onFinish;}
  setNetworkSender(send:((message:Record<string,unknown>)=>void)|null){this.networkSend=send;}
  setNetworkSelfId(id:string){this.networkId=id;if(this.player)this.player.id=id;}
  recordNetworkElimination(){this.elims++;this.mats+=35;this.updateElimUI();this.syncHUD();}
  endOnlineMatch(won:boolean){this.finish(won);}
  playRemoteShot(x:number,z:number,yaw:number){const dir=new THREE.Vector3(Math.sin(yaw),0,Math.cos(yaw));this.makeMuzzle(new THREE.Vector3(x,0,z),dir);}
  applyRemoteDamage(damage:number,health:number,shield:number,eliminated:boolean){this.health=health;this.shield=shield;if(eliminated)this.finish(false);this.onEvent('damage',`HIT BY A PLAYER · ${damage}`);this.syncHUD();}
  setRemotePeers(peers:NetworkPeer[]){
    const found=new Set<string>();
    for(const peer of peers){if(this.player?.id===peer.id)continue;found.add(peer.id);let actor=this.peerActors.get(peer.id);if(!actor){actor=this.createActor(peer.name,false,true);actor.id=peer.id;this.peerActors.set(peer.id,actor);this.actors.push(actor);} actor.targetX=peer.x;actor.targetZ=peer.z;actor.targetYaw=peer.yaw;actor.health=peer.health;actor.alive=peer.alive;actor.root.visible=peer.alive;}
    for(const [id,actor] of this.peerActors){if(!found.has(id)){actor.root.visible=false;actor.alive=false;}}
  }
  start(config:GameConfig){
    this.clearTemporaryObjects();this.pickups.forEach(p=>{p.available=true;p.mesh.visible=true;});this.lobby=false;this.active=true;this.buildMode=config.build;this.onlineMode=config.online;this.elapsed=0;this.nextStorm=65;this.stormRadius=56;this.stormDamageTimer=0;this.health=100;this.shield=50;this.ammo=30;this.reserve=90;this.shotgunAmmo=8;this.shotgunReserve=24;this.potions=1;this.elims=0;this.mats=config.build?50:0;this.weapon=0;this.actors.forEach(actor=>this.removeActor(actor));this.actors.length=0;this.peerActors.clear();
    this.player=this.createActor('RANGER',false,false);this.player.id=this.networkId;this.player.health=100;this.player.alive=true;this.player.root.position.set(0,0,0);this.yaw=0;this.player.root.rotation.y=this.yaw;this.actors.push(this.player);
    const count=config.online?0:(config.playlist==='solo'?10:config.playlist==='duos'?12:15);
    for(let i=0;i<count;i++){
      const bot=this.createActor(['MOSS','NOVA','DRIFT','EMBER','KODA','LUNA','ONYX','SAGE','VEX','FINN','RUNE','ECHO','ASH','JUNO','KITE'][i],true,false);bot.root.position.set((Math.random()-.5)*76,0,(Math.random()-.5)*76);if(distance(bot.root.position,this.player.root.position)<17)bot.root.position.x+=20;this.actors.push(bot);
    }
    this.matchMode=`${config.playlist.toUpperCase()} · ${config.build?'BUILD':'ZERO BUILD'}`;this.selectWeapon(0);
    this.scene.fog=new THREE.FogExp2(0x91a99b,.007);
    const camPos=this.camera.position;camPos.set(0,7.2,-9.4);this.camera.lookAt(0,1,0);
    this.syncHUD();
  }
  getMode(){return this.matchMode;}
  stop(){this.active=false;this.fireHeld=false;document.exitPointerLock?.();this.showLobby();}
  dispose(){this.disposed=true;removeEventListener('resize',this.onResize);this.renderer.dispose();}
  private removeActor(actor:Actor){this.scene.remove(actor.root);actor.mixer?.stopAllAction();actor.root.traverse(child=>{if(child instanceof THREE.Mesh&&!child.userData.sharedAsset){child.geometry.dispose();if(Array.isArray(child.material))child.material.forEach(material=>material.dispose());else child.material.dispose();}});}
  private clearTemporaryObjects(){for(const object of this.temporaryObjects){this.scene.remove(object);object.traverse(child=>{if(child instanceof THREE.Mesh){child.geometry.dispose();if(Array.isArray(child.material))child.material.forEach(m=>m.dispose());else child.material.dispose();}});}const temporary=new Set(this.temporaryObjects);for(let i=this.obstacles.length-1;i>=0;i--)if(temporary.has(this.obstacles[i]))this.obstacles.splice(i,1);this.temporaryObjects.length=0;}
  private showLobby(){this.clearTemporaryObjects();this.pickups.forEach(p=>{p.available=true;p.mesh.visible=true;});this.actors.forEach(actor=>this.removeActor(actor));this.actors.length=0;this.peerActors.clear();this.player=null;this.lobby=true;this.onlineMode=false;this.elapsed=0;this.health=100;this.shield=50;this.mats=0;this.scene.fog=new THREE.FogExp2(0x9bbdb0,.0065);const hero=this.createActor('RANGER',false,false);hero.id='lobby';hero.root.position.set(0,0,0);this.actors.push(hero);this.camera.position.set(0,6.5,-13);this.camera.lookAt(0,1,0);const ring=this.scene.getObjectByName('stormRing') as THREE.Mesh|null;if(ring){(ring.geometry as THREE.TorusGeometry).dispose();ring.geometry=new THREE.TorusGeometry(58,.22,8,160);}}
  private buildIsland(){
    this.scene.add(new THREE.HemisphereLight(0xe4f7f0,0x415747,2.1));
    const sun=new THREE.DirectionalLight(0xffe8b2,3.4);sun.position.set(-32,52,25);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.camera.left=-85;sun.shadow.camera.right=85;sun.shadow.camera.top=85;sun.shadow.camera.bottom=-85;sun.shadow.bias=-.00025;this.scene.add(sun);
    const ground=new THREE.Mesh(new THREE.PlaneGeometry(240,240),new THREE.MeshStandardMaterial({color:0x718c62,roughness:1}));ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;ground.name='terrain';this.scene.add(ground);
    const patchColors=[0x8b9a63,0x667f59,0x9e996d,0x809369];
    for(let i=0;i<64;i++){const x=(Math.random()-.5)*190,z=(Math.random()-.5)*190;if(Math.hypot(x,z)<42)continue;const radius=3+Math.random()*9;const m=new THREE.Mesh(new THREE.CircleGeometry(radius,9),new THREE.MeshStandardMaterial({color:patchColors[i%4],roughness:1}));m.rotation.x=-Math.PI/2;m.position.set(x,.012+i*.00001,z);m.receiveShadow=true;this.scene.add(m);}
    // Softly faceted rocky ridges define the playable island perimeter.
    for(let i=0;i<24;i++){const a=i/24*Math.PI*2,r=80+Math.random()*8,h=9+Math.random()*18;const rock=new THREE.Mesh(new THREE.DodecahedronGeometry(10,1),new THREE.MeshStandardMaterial({color:i%3===0?0x627365:0x596c5f,roughness:.98}));rock.scale.set(.8+Math.random()*.7,h/10,.9+Math.random());rock.position.set(Math.cos(a)*r,h*.45,Math.sin(a)*r);rock.castShadow=true;rock.receiveShadow=true;this.scene.add(rock);}
    // A small, hand-built island with recognizable POIs, paths, pines, and boulders.
    this.makePOI(-31,-19,'THE WILDS',0x7c9069);this.makePOI(31,20,'OLD FORT',0x948666);this.makePOI(4,-39,'PINEWATCH',0x66846d);this.makePOI(-34,34,'SUNSET CAMP',0x8a815e);
    for(let i=0;i<130;i++){const x=(Math.random()-.5)*145,z=(Math.random()-.5)*145;if(Math.hypot(x,z)<11)continue;const scale=.6+Math.random()*1.15;this.makePine(x,z,scale);}
    for(let i=0;i<35;i++){const x=(Math.random()-.5)*140,z=(Math.random()-.5)*140;if(Math.hypot(x,z)<12)continue;const rock=new THREE.Mesh(new THREE.DodecahedronGeometry(.7+Math.random()*1.5,0),new THREE.MeshStandardMaterial({color:0x828573,roughness:1}));rock.position.set(x,.45,z);rock.scale.y=.6;rock.castShadow=true;this.scene.add(rock);}
    this.makeLootChest(-2,4);this.makeLootChest(27,18);this.makeLootChest(-32,-21);this.makePickup(0,6,'ammo');this.makePickup(29,18,'shield');this.makePickup(-30,-20,'ammo');
    // A distant sea plane and a low skyline keep the island visually grounded.
    const sea=new THREE.Mesh(new THREE.PlaneGeometry(800,800),new THREE.MeshStandardMaterial({color:0x638f94,roughness:.38,metalness:.08}));sea.rotation.x=-Math.PI/2;sea.position.y=-10;this.scene.add(sea);
    for(let i=0;i<22;i++){const hill=new THREE.Mesh(new THREE.ConeGeometry(15+Math.random()*14,22+Math.random()*32,6),new THREE.MeshStandardMaterial({color:0x718278,roughness:1}));const a=i/22*Math.PI*2;hill.position.set(Math.cos(a)*130,0,Math.sin(a)*130);hill.rotation.y=Math.random();this.scene.add(hill);}
    // Storm boundary / horizon ring.
    const ring=new THREE.Mesh(new THREE.TorusGeometry(58,.22,8,160),new THREE.MeshBasicMaterial({color:0x78d6e8,transparent:true,opacity:.42}));ring.rotation.x=Math.PI/2;ring.position.y=.35;ring.name='stormRing';this.scene.add(ring);
  }
  private makePine(x:number,z:number,s:number){
    const trunk=new THREE.Mesh(new THREE.CylinderGeometry(.16*s,.28*s,2.2*s,6),new THREE.MeshStandardMaterial({color:0x5e4936,roughness:1}));trunk.position.set(x,1.1*s,z);trunk.castShadow=true;this.scene.add(trunk);
    const greens=[0x496b4f,0x557557,0x3f654d];for(let j=0;j<3;j++){const cone=new THREE.Mesh(new THREE.ConeGeometry((1.35-j*.22)*s,(2.5-j*.12)*s,7),new THREE.MeshStandardMaterial({color:greens[(j+Math.floor(x+z))%3],roughness:.95}));cone.position.set(x,(2+j*.8)*s,z);cone.castShadow=true;this.scene.add(cone);}
  }
  private makePOI(x:number,z:number,name:string,color:number){
    const base=new THREE.Mesh(new THREE.CylinderGeometry(12,15,.35,8),new THREE.MeshStandardMaterial({color:0x8b8e70,roughness:1}));base.position.set(x,.15,z);base.receiveShadow=true;this.scene.add(base);
    const path=new THREE.Mesh(new THREE.BoxGeometry(1.4,.06,23),new THREE.MeshStandardMaterial({color:0xb4a77b,roughness:1}));path.position.set(x*.5,.05,z*.5);path.rotation.y=Math.atan2(x,z);this.scene.add(path);
    for(let i=0;i<5;i++){const w=3+Math.random()*2,h=2.5+Math.random()*2.5,d=3+Math.random()*2;const building=new THREE.Group();const wall=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),new THREE.MeshStandardMaterial({color:i%2?color:0xb1a381,roughness:.92}));wall.position.y=h/2;wall.castShadow=true;wall.receiveShadow=true;building.add(wall);const roof=new THREE.Mesh(new THREE.ConeGeometry(Math.max(w,d)*.75,1.8,4),new THREE.MeshStandardMaterial({color:0x594c3e,roughness:.9}));roof.position.y=h+.5;roof.rotation.y=Math.PI/4;roof.castShadow=true;building.add(roof);const bx=x+(Math.random()-.5)*12,bz=z+(Math.random()-.5)*12;building.position.set(bx,0,bz);building.rotation.y=Math.random()*Math.PI;this.scene.add(building);this.obstacles.push(building);}
    const label=this.makeWorldLabel(name);label.position.set(x,8,z);this.scene.add(label);
  }
  private makeWorldLabel(text:string){const canvas=document.createElement('canvas');canvas.width=512;canvas.height=96;const c=canvas.getContext('2d')!;c.fillStyle='rgba(12,20,19,.6)';c.fillRect(0,0,512,96);c.fillStyle='#d8fc66';c.font='bold 48px Arial';c.textAlign='center';c.fillText(text,256,64);const tex=new THREE.CanvasTexture(canvas);const mesh=new THREE.Mesh(new THREE.PlaneGeometry(12,2.25),new THREE.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false}));mesh.userData.billboard=true;return mesh;}
  private makeLootChest(x:number,z:number){const chest=new THREE.Group();const box=new THREE.Mesh(new THREE.BoxGeometry(1.2,.68,.78),new THREE.MeshStandardMaterial({color:0x95603a,roughness:.6,metalness:.12}));box.position.y=.46;box.castShadow=true;chest.add(box);const lid=new THREE.Mesh(new THREE.BoxGeometry(1.24,.23,.83),new THREE.MeshStandardMaterial({color:0xc18743,roughness:.5,metalness:.2}));lid.position.y=.9;lid.castShadow=true;chest.add(lid);const stripe=new THREE.Mesh(new THREE.BoxGeometry(.14,.78,.86),new THREE.MeshStandardMaterial({color:0xe4cf79,metalness:.4,roughness:.35}));stripe.position.y=.59;chest.add(stripe);const glow=new THREE.PointLight(0xffd36a,1.3,4);glow.position.y=1.2;chest.add(glow);chest.position.set(x,.05,z);this.scene.add(chest);}
  private makePickup(x:number,z:number,kind:'ammo'|'shield'){const mesh=new THREE.Group();const color=kind==='ammo'?0xffc35e:0x63c9ff;const core=new THREE.Mesh(new THREE.IcosahedronGeometry(.34,1),new THREE.MeshStandardMaterial({color,emissive:color,emissiveIntensity:.42,metalness:.3,roughness:.28}));core.castShadow=true;mesh.add(core);const ring=new THREE.Mesh(new THREE.TorusGeometry(.56,.035,6,24),new THREE.MeshBasicMaterial({color,transparent:true,opacity:.8}));ring.rotation.x=Math.PI/2;mesh.add(ring);const light=new THREE.PointLight(color,1.6,5);mesh.add(light);mesh.position.set(x,1,z);mesh.userData.baseY=1;this.scene.add(mesh);this.pickups.push({mesh,kind,available:true,phase:Math.random()*Math.PI*2});}
  private async loadHero(){try{const gltf=await this.loader.loadAsync(`${import.meta.env.BASE_URL}assets/soldier.glb`);this.model=gltf.scene;this.clips=gltf.animations;this.model.traverse(o=>{if(o instanceof THREE.Mesh){o.castShadow=true;o.receiveShadow=true;if(o.material instanceof THREE.MeshStandardMaterial){o.material.roughness=.78;}}});const bounds=new THREE.Box3().setFromObject(this.model);const size=bounds.getSize(new THREE.Vector3());const s=1.88/Math.max(size.y,.01);this.model.scale.setScalar(s);const scaled=new THREE.Box3().setFromObject(this.model);this.model.position.y=-scaled.min.y;this.actors.forEach(actor=>this.attachModel(actor));}catch(error){console.error('Unable to load bundled animated character',error);this.onEvent('damage','Character asset could not load. Refresh after checking the downloaded game files.');}}
  private createActor(name:string,bot:boolean,remote:boolean):Actor{const group=new THREE.Group();group.position.y=0;this.scene.add(group);const actor:Actor={id:crypto.randomUUID(),root:group,mixer:null,health:100,maxHealth:100,alive:true,bot,remote,cooldown:.6+Math.random(),walk:false,name, color:bot?'#e4bf55':'#d4fc58',targetX:0,targetZ:0,targetYaw:0,idleAction:null,walkAction:null,activeAction:null};this.attachModel(actor);this.createRifle(actor);const shadow=new THREE.Mesh(new THREE.CircleGeometry(.55,18),new THREE.MeshBasicMaterial({color:0x10160f,transparent:true,opacity:.28,depthWrite:false}));shadow.rotation.x=-Math.PI/2;shadow.position.y=.025;group.add(shadow);if(bot){const marker=new THREE.Mesh(new THREE.ConeGeometry(.18,.42,5),new THREE.MeshBasicMaterial({color:0xffd467}));marker.position.y=2.45;marker.rotation.x=Math.PI;marker.name='enemy-marker';group.add(marker);}return actor;}
  private attachModel(actor:Actor){if(!this.model||actor.root.children.some(c=>c.userData.heroModel))return;const visual=clone(this.model);visual.userData.heroModel=true;visual.position.y=0;visual.traverse(o=>{if(o instanceof THREE.Mesh){o.castShadow=true;o.receiveShadow=true;o.userData.sharedAsset=true;}});actor.root.add(visual);actor.mixer=new THREE.AnimationMixer(visual);const idle=this.clips.find(c=>/idle/i.test(c.name)),move=this.clips.find(c=>/walk/i.test(c.name))??this.clips.find(c=>/run/i.test(c.name)),fallback=idle??move??this.clips[0];actor.idleAction=actor.mixer.clipAction(idle??fallback);actor.walkAction=actor.mixer.clipAction(move??fallback);actor.activeAction=actor.idleAction;actor.activeAction?.play();}
  private tickActor(actor:Actor,dt:number){if(!actor.mixer)return;const idle=actor.idleAction,walk=actor.walkAction;if(idle&&walk&&idle!==walk){const next=actor.walk?walk:idle;if(actor.activeAction!==next){actor.activeAction?.fadeOut(.18);next.reset().fadeIn(.18).play();actor.activeAction=next;}}else if(actor.activeAction){actor.activeAction.timeScale=actor.walk?1:.18;}actor.mixer.update(dt);}
  private createRifle(actor:Actor){const gun=new THREE.Group();gun.name='rifle';const metal=new THREE.MeshStandardMaterial({color:0x2c3637,metalness:.62,roughness:.38});const dark=new THREE.MeshStandardMaterial({color:0x141a1a,roughness:.72});const accent=new THREE.MeshStandardMaterial({color:actor.bot?0xd1a844:0xd4fc58,metalness:.25,roughness:.45});const part=(geometry:THREE.BufferGeometry,material:THREE.Material,x:number,y:number,z:number)=>{const mesh=new THREE.Mesh(geometry,material);mesh.position.set(x,y,z);mesh.castShadow=true;gun.add(mesh);};part(new THREE.BoxGeometry(.17,.18,.63),metal,0,0,0);part(new THREE.BoxGeometry(.08,.09,.46),dark,0,.04,.48);part(new THREE.BoxGeometry(.15,.14,.26),dark,0,0,-.4);part(new THREE.BoxGeometry(.08,.24,.12),dark,0,-.17,-.06);part(new THREE.BoxGeometry(.22,.035,.22),accent,0,.105,.03);part(new THREE.BoxGeometry(.12,.04,.22),metal,0,.105,.48);gun.position.set(.34,1.14,.24);actor.root.add(gun);}
  private bindEvents(){addEventListener('keydown',this.onKeyDown);addEventListener('keyup',this.onKeyUp);addEventListener('mousemove',this.onMouseMove);this.renderer.domElement.addEventListener('mousedown',this.onMouseDown);addEventListener('mouseup',this.onMouseUp);this.renderer.domElement.addEventListener('contextmenu',e=>e.preventDefault());}
  private onKeyDown=(e:KeyboardEvent)=>{if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();this.keys.add(e.code);if(e.repeat)return;if(e.code==='KeyR'&&this.active)this.reload();if(e.code==='Digit1')this.selectWeapon(0);if(e.code==='Digit2')this.selectWeapon(1);if(e.code==='Digit3')this.selectWeapon(2);if(e.code==='Space'&&this.active&&this.player){this.jumpVelocity=8.8;this.player.root.position.y+=.05;}if(e.code==='KeyQ'&&this.active&&this.buildMode)this.placeCover();if(e.code==='KeyE'&&this.active)this.collectPickup();};
  private onKeyUp=(e:KeyboardEvent)=>this.keys.delete(e.code);
  private onMouseMove=(e:MouseEvent)=>{if(document.pointerLockElement===this.renderer.domElement&&this.active){this.yaw-=e.movementX*.0028;this.yaw=THREE.MathUtils.euclideanModulo(this.yaw+Math.PI,Math.PI*2)-Math.PI;}};
  private onMouseDown=(e:MouseEvent)=>{if(!this.active)return;if(e.button===0){this.fireHeld=true;if(document.pointerLockElement!==this.renderer.domElement)this.renderer.domElement.requestPointerLock?.();this.shoot();}if(e.button===2&&this.weapon===2)this.usePotion();};
  private onMouseUp=(e:MouseEvent)=>{if(e.button===0)this.fireHeld=false;};
  private onResize=()=>{this.camera.aspect=innerWidth/innerHeight;this.camera.updateProjectionMatrix();this.renderer.setSize(innerWidth,innerHeight,false);this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.8));};
  private selectWeapon(slot:number){this.weapon=slot;document.querySelectorAll('.weapon-slot').forEach((el,i)=>el.classList.toggle('active',i===slot));const ammo=document.getElementById('ammo-count'),reserve=document.getElementById('reserve-count');if(ammo)ammo.textContent=String(slot===0?this.ammo:slot===1?this.shotgunAmmo:this.potions);if(reserve)reserve.textContent=slot===0?String(this.reserve):slot===1?String(this.shotgunReserve):'—';}
  private reload(){if(this.weapon===0&&this.ammo<30&&this.reserve>0){const amount=Math.min(30-this.ammo,this.reserve);this.ammo+=amount;this.reserve-=amount;}else if(this.weapon===1&&this.shotgunAmmo<8&&this.shotgunReserve>0){const amount=Math.min(8-this.shotgunAmmo,this.shotgunReserve);this.shotgunAmmo+=amount;this.shotgunReserve-=amount;}else return;this.onEvent('reload','RELOADED');this.selectWeapon(this.weapon);}
  private shoot(){if(!this.active||!this.player||this.weapon===2)return;const now=performance.now();if(now-this.lastShot<(this.weapon===0?140:650))return;this.lastShot=now;if(this.weapon===0){if(this.ammo<=0){this.onEvent('reload','OUT OF AMMO · PRESS R');return;}this.ammo--;}else{if(this.shotgunAmmo<=0){this.onEvent('reload','OUT OF AMMO · PRESS R');return;}this.shotgunAmmo--;}this.selectWeapon(this.weapon);const origin=this.player.root.position;this.aim.set(Math.sin(this.yaw),0,Math.cos(this.yaw)).normalize();const maxRange=this.weapon===0?67:27;let target:Actor|null=null;let best=maxRange;for(const actor of this.actors){if(!actor.alive||actor===this.player||actor.remote)continue;const dx=actor.root.position.x-origin.x,dz=actor.root.position.z-origin.z;const along=dx*this.aim.x+dz*this.aim.z;if(along<1||along>maxRange)continue;const perpendicular=Math.abs(dx*this.aim.z-dz*this.aim.x);if(perpendicular<(this.weapon===0?1.4:2.5)&&along<best){best=along;target=actor;}}
    this.makeMuzzle(origin,this.aim);if(target){const damage=this.weapon===0?26:70;target.health-=damage;this.onEvent('hit','');if(target.health<=0){target.alive=false;target.root.visible=false;this.elims++;this.mats+=35;this.onEvent('elim',`${target.name} ELIMINATED`);this.updateElimUI();if(this.actors.filter(a=>a.bot&&a.alive).length===0&&!this.networkSend)this.finish(true);}}
    this.networkSend?.({type:'shoot',yaw:this.yaw,weapon:this.weapon});this.syncHUD();}
  private makeMuzzle(origin:THREE.Vector3,dir:THREE.Vector3){const pos=new THREE.Vector3(origin.x+dir.x*1.2,1.05,origin.z+dir.z*1.2);const flash=new THREE.Mesh(new THREE.SphereGeometry(.12,6,6),new THREE.MeshBasicMaterial({color:0xffeab0}));flash.position.copy(pos);this.scene.add(flash);setTimeout(()=>{this.scene.remove(flash);flash.geometry.dispose();(flash.material as THREE.Material).dispose();},70);const end=new THREE.Vector3(origin.x+dir.x*Math.min(12,55),1,origin.z+dir.z*Math.min(12,55));const geom=new THREE.BufferGeometry().setFromPoints([pos,end]);const beam=new THREE.Line(geom,new THREE.LineBasicMaterial({color:0xffd868,transparent:true,opacity:.5}));this.scene.add(beam);setTimeout(()=>{this.scene.remove(beam);geom.dispose();(beam.material as THREE.Material).dispose();},70);}
  private usePotion(){if(this.weapon!==2)return;if(this.potions<=0){this.onEvent('damage','NO SHIELD POTIONS LEFT');return;}if(this.shield>=100){this.onEvent('damage','SHIELD IS FULL');return;}this.shield=Math.min(100,this.shield+50);this.potions--;this.onEvent('reload','SHIELD +50');this.selectWeapon(0);this.syncHUD();}
  private collectPickup(){if(!this.player)return;const p=this.player.root.position;let chosen:Pickup|null=null,best=3.1;for(const pickup of this.pickups){if(!pickup.available)continue;const d=distance(p,pickup.mesh.position);if(d<best){best=d;chosen=pickup;}}if(!chosen)return;if(chosen.kind==='ammo'){if(this.shotgunReserve>=48){this.onEvent('damage','SHOTGUN AMMO IS FULL');return;}this.shotgunReserve=Math.min(48,this.shotgunReserve+12);this.onEvent('reload','TACTICAL AMMO +12');}else{if(this.potions>=2){this.onEvent('damage','SHIELD POUCH IS FULL');return;}this.potions++;this.onEvent('reload','SHIELD POTION +1');}chosen.available=false;chosen.mesh.visible=false;this.selectWeapon(this.weapon);this.syncHUD();}
  private updatePickupPrompt(){const hint=document.getElementById('pickup-hint');if(!hint)return;let nearest:Pickup|null=null,range=3.1;if(this.active&&this.player){for(const pickup of this.pickups){if(!pickup.available)continue;const d=distance(this.player.root.position,pickup.mesh.position);if(d<range){range=d;nearest=pickup;}}}hint.classList.toggle('hidden',!nearest);if(nearest)hint.textContent=`E · PICK UP ${nearest.kind==='ammo'?'TACTICAL AMMO':'SHIELD POTION'}`;}
  private placeCover(){if(this.mats<10){this.onEvent('damage','NEED 10 WOOD');return;}this.mats-=10;const forward=new THREE.Vector3(Math.sin(this.yaw),0,Math.cos(this.yaw));const pos=this.player!.root.position.clone().addScaledVector(forward,3);const wall=new THREE.Mesh(new THREE.BoxGeometry(4,.2,2.5),new THREE.MeshStandardMaterial({color:0x98734e,roughness:.9}));wall.position.set(pos.x,1.25,pos.z);wall.rotation.y=this.yaw;wall.castShadow=true;wall.receiveShadow=true;this.scene.add(wall);this.obstacles.push(wall);this.temporaryObjects.push(wall);this.onEvent('reload','COVER BUILT');this.syncHUD();}
  private movePlayer(dt:number){if(!this.player)return;const p=this.player.root.position;let x=(this.keys.has('KeyD')?1:0)-(this.keys.has('KeyA')?1:0),z=(this.keys.has('KeyW')?1:0)-(this.keys.has('KeyS')?1:0);if(x||z){const len=Math.hypot(x,z);x/=len;z/=len;const speed=this.keys.has('ShiftLeft')?9.2:6.8;const forwardX=Math.sin(this.yaw),forwardZ=Math.cos(this.yaw),rightX=Math.cos(this.yaw),rightZ=-Math.sin(this.yaw);const nx=p.x+(rightX*x+forwardX*z)*speed*dt,nz=p.z+(rightZ*x+forwardZ*z)*speed*dt;if(Math.hypot(nx,nz)<78&&!this.isBlocked(nx,nz)){p.x=nx;p.z=nz;}this.player.walk=true;}else this.player.walk=false;
    if(this.jumpVelocity!==0){p.y+=this.jumpVelocity*dt;this.jumpVelocity-=22*dt;if(p.y<0){p.y=0;this.jumpVelocity=0;}}
    this.player.root.rotation.y=this.yaw;}
  private isBlocked(x:number,z:number){for(const obj of this.obstacles){const b=new THREE.Box3().setFromObject(obj);if(x>b.min.x-0.7&&x<b.max.x+.7&&z>b.min.z-.7&&z<b.max.z+.7)return true;}return false;}
  private updateBots(dt:number){if(!this.player)return;for(const bot of this.actors){if(!bot.bot||!bot.alive)continue;bot.cooldown-=dt;const p=bot.root.position,pp=this.player.root.position,d=distance(p,pp);if(d<43&&d>7){const dx=(pp.x-p.x)/d,dz=(pp.z-p.z)/d;const strafe=Math.sin(this.elapsed*1.4+bot.id.charCodeAt(0))*.4;p.x+=(-dx*.76+Math.cos(Math.atan2(dz,dx))*strafe)*dt*3.1;p.z+=(-dz*.76+Math.sin(Math.atan2(dz,dx))*strafe)*dt*3.1;bot.root.rotation.y=Math.atan2(dx,dz);bot.walk=true;}else bot.walk=false;
      if(d<31&&bot.cooldown<=0){bot.cooldown=1.4+Math.random()*1.9;const accuracy=clamp((32-d)/36,.12,.56);if(Math.random()<accuracy){const damage=8+Math.floor(Math.random()*8);if(this.shield>0){const absorbed=Math.min(this.shield,damage);this.shield-=absorbed;this.health-=damage-absorbed;}else this.health-=damage;this.onEvent('damage','UNDER FIRE');if(this.health<=0){this.health=0;this.finish(false);return;}this.syncHUD();}}
    }}
  private updateStorm(dt:number){this.stormRadius=Math.max(12,56-Math.max(0,this.elapsed-65)*.18);const ring=this.scene.getObjectByName('stormRing') as THREE.Mesh|null;if(ring&&Math.abs((ring.geometry as THREE.TorusGeometry).parameters.radius-this.stormRadius)>.45){(ring.geometry as THREE.TorusGeometry).dispose();ring.geometry=new THREE.TorusGeometry(this.stormRadius,.22,8,160);}
    if(this.elapsed>=this.nextStorm){this.nextStorm+=48;this.onEvent('storm','STORM EYE SHRINKING');}
    if(this.player&&!this.onlineMode&&Math.hypot(this.player.root.position.x,this.player.root.position.z)>this.stormRadius){ this.stormDamageTimer+=dt;if(this.stormDamageTimer>=1){this.stormDamageTimer=0;const damage=Math.min(5,this.health);if(this.shield>0){const absorbed=Math.min(this.shield,damage);this.shield-=absorbed;this.health-=damage-absorbed;}else this.health-=damage;if(this.health<=0)this.finish(false);this.syncHUD();}}else this.stormDamageTimer=0;
  }
  private syncHUD(){this.onHUD({health:this.health,shield:this.shield,ammo:this.weapon===0?this.ammo:this.weapon===1?this.shotgunAmmo:this.potions,reserve:this.weapon===0?this.reserve:this.weapon===1?this.shotgunReserve:0,weapon:this.weapon,remaining:this.actors.filter(a=>a.bot&&a.alive).length+[...this.peerActors.values()].filter(a=>a.alive).length+1,elims:this.elims,materials:this.mats,time:this.elapsed,storm:this.nextStorm-this.elapsed});}
  private updateElimUI(){const el=document.getElementById('elim-count');if(el)el.textContent=String(this.elims);}
  private finish(won:boolean){if(!this.active)return;this.active=false;this.fireHeld=false;document.exitPointerLock?.();this.onFinish(won);}
  private animate=()=>{if(this.disposed)return;requestAnimationFrame(this.animate);const dt=Math.min(this.clock.getDelta(),.05);this.pickups.forEach(pickup=>{if(pickup.available){pickup.mesh.position.y=1+Math.sin((this.elapsed+pickup.phase)*2.2)*.12;pickup.mesh.rotation.y+=dt*.7;}});this.updatePickupPrompt();if(this.lobby){this.elapsed+=dt;const hero=this.actors.find(a=>!a.bot);if(hero){hero.root.rotation.y=Math.sin(this.elapsed*.3)*.18;this.tickActor(hero,dt);}}
    if(this.active){this.elapsed+=dt;this.movePlayer(dt);this.updateBots(dt);this.updateStorm(dt);if(this.fireHeld)this.shoot();this.actors.forEach(a=>{if(!a.remote)this.tickActor(a,dt);});this.peerActors.forEach(a=>{const blend=1-Math.exp(-11*dt),dx=a.targetX-a.root.position.x,dz=a.targetZ-a.root.position.z;a.root.position.x+=dx*blend;a.root.position.z+=dz*blend;a.walk=Math.hypot(dx,dz)>.12;const turn=Math.atan2(Math.sin(a.targetYaw-a.root.rotation.y),Math.cos(a.targetYaw-a.root.rotation.y));a.root.rotation.y+=turn*blend;this.tickActor(a,dt);});if(this.player){const p=this.player.root.position,forwardX=Math.sin(this.yaw),forwardZ=Math.cos(this.yaw);const target=new THREE.Vector3(p.x-forwardX*8,p.y+6.4,p.z-forwardZ*8);this.camera.position.lerp(target,1-Math.exp(-5.5*dt));this.camera.lookAt(p.x+forwardX*2,p.y+1.35,p.z+forwardZ*2);this.player.root.rotation.y=this.yaw;if(performance.now()-this.lastNetwork>90){this.lastNetwork=performance.now();this.networkSend?.({type:'state',x:p.x,z:p.z,yaw:this.yaw,health:this.health,alive:true});}if(Math.floor(this.elapsed*2)!==Math.floor((this.elapsed-dt)*2))this.syncHUD();}}
    this.scene.traverse(o=>{if(o instanceof THREE.Mesh&&o.userData.billboard)o.quaternion.copy(this.camera.quaternion);});this.renderer.render(this.scene,this.camera);};
}
