import * as THREE from 'three';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export function ammoniteGeometry(mobile:boolean){
  const steps=mobile?240:380,rings=mobile?24:40,vertices:number[]=[],indices:number[]=[];
  for(let i=0;i<=steps;i++){
    const theta=.2+i/steps*Math.PI*5.3,r=.08*Math.exp(theta*.16);
    for(let j=0;j<=rings;j++){
      const phi=j/rings*Math.PI*2;
      const rib=1+.045*Math.cos(theta*30+.65*Math.sin(phi));
      const tube=r*.43*rib;
      vertices.push((r+tube*Math.cos(phi))*Math.cos(theta),(r+tube*Math.cos(phi))*Math.sin(theta),tube*.78*Math.sin(phi));
      if(i<steps&&j<rings){const a=i*(rings+1)+j,b=a+rings+1;indices.push(a,b,a+1,a+1,b,b+1);}
    }
  }
  // Close both ends; correctly wound front faces prevent hollow/back-face artifacts.
  for(const end of [0,1]){
    const theta=.2+end*Math.PI*5.3,r=.08*Math.exp(theta*.16),center=vertices.length/3;
    vertices.push(r*Math.cos(theta),r*Math.sin(theta),0);
    const base=end*steps*(rings+1);
    for(let j=0;j<rings;j++)if(end)indices.push(center,base+j+1,base+j);else indices.push(center,base+j,base+j+1);
  }
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));geometry.setIndex(indices);geometry.computeVertexNormals();geometry.computeBoundingBox();
  const size=geometry.boundingBox!.getSize(new THREE.Vector3());geometry.center();geometry.scale(1.75/size.y,1.75/size.y,1.75/size.y);return geometry;
}


/** A fictional museum pavilion, generated locally; no third-party models or textures. */
export function pavilion(host: HTMLElement, progress: () => number, isExploring:()=>boolean=()=>false) {
  let renderer: THREE.WebGLRenderer;
  try { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' }); }
  catch { host.classList.add('pavilion-fallback'); return () => {}; }
  host.append(renderer.domElement);
  renderer.domElement.setAttribute('role', 'img');
  renderer.domElement.setAttribute('aria-label', 'Pavilhão imaginário em três dimensões, com arcos de pedra, escadaria e um amonite de bronze');
  renderer.setPixelRatio(Math.min(devicePixelRatio, innerWidth < 700 ? 1.25 : 1.6));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  const mobile=innerWidth<700;
  renderer.shadowMap.enabled=!mobile;renderer.shadowMap.type=THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background=new THREE.Color('#eee8de');
  scene.fog = new THREE.FogExp2('#eee8de', .016);
  const pmrem=new THREE.PMREMGenerator(renderer),room=new RoomEnvironment();
  const environment=pmrem.fromScene(room,.05);scene.environment=environment.texture;scene.environmentIntensity=.65;room.dispose();pmrem.dispose();
  // Deterministic fine grain: original limestone texture, generated in the browser.
  const grainCanvas=document.createElement('canvas');grainCanvas.width=grainCanvas.height=256;
  const grainContext=grainCanvas.getContext('2d')!,grain=grainContext.createImageData(256,256);let seed=41;
  for(let i=0;i<grain.data.length;i+=4){seed=(seed*1664525+1013904223)>>>0;const v=165+(seed>>>24)%72;grain.data[i]=grain.data[i+1]=grain.data[i+2]=v;grain.data[i+3]=255;}
  grainContext.putImageData(grain,0,0);const grainMap=new THREE.CanvasTexture(grainCanvas);grainMap.wrapS=grainMap.wrapT=THREE.RepeatWrapping;grainMap.repeat.set(5,5);

  const camera = new THREE.PerspectiveCamera(36, 1, .1, 100);
  const ivory = new THREE.MeshStandardMaterial({ color: '#ddd0b6', roughness: .77, bumpMap:grainMap,bumpScale:.018 });
  const wine = new THREE.MeshPhysicalMaterial({ color: '#690013', roughness: .37,metalness:.15,clearcoat:.25,clearcoatRoughness:.35 });
  const gold = new THREE.MeshPhysicalMaterial({ color: '#b08b50', roughness:.4,metalness:.82,clearcoat:.35,clearcoatRoughness:.24,envMapIntensity:1.2 });
  const dark = new THREE.MeshStandardMaterial({ color: '#9c001c', roughness: .8 });
  scene.add(new THREE.HemisphereLight('#fff7e8', '#81664c', 1.4));
  const key = new THREE.DirectionalLight('#fff5de', 3.8); key.position.set(-5, 10, 8);key.castShadow=!mobile;key.shadow.mapSize.set(1024,1024);key.shadow.camera.left=-10;key.shadow.camera.right=10;key.shadow.camera.top=12;key.shadow.camera.bottom=-8;key.shadow.camera.far=35;key.shadow.bias=-.001;key.shadow.normalBias=.04;key.shadow.radius=4;scene.add(key);
  const rim = new THREE.DirectionalLight('#d9a96d', 1.6); rim.position.set(5, 3, -6); scene.add(rim);
  const building = new THREE.Group(); scene.add(building);
  function box(w: number, h: number, d: number, x: number, y: number, z: number, material = ivory) {
    const object = new THREE.Mesh(new RoundedBoxGeometry(w,h,d,2,Math.min(.035,w/5,h/5,d/5)), material);
    object.castShadow=true;object.receiveShadow=true;object.position.set(x, y, z); building.add(object); return object;
  }
  box(10, .26, 8, 0, -.14, 0);
  for (let i = 0; i < 6; i++) box(6.6 - i * .25, .16, 1.8 - i * .19, 0, i * .16, 4.3 - i * .2);
  box(6.2, .6, 5.2, 0, .35, -.3);
  // Three concentric portals provide real perspective as the camera moves through them.
  for (let i = 0; i < 4; i++) {
    const z = 1.7 - i * 1.3;
    box(.42, 3.25, .36, -2.05, 2.1, z);
    box(.42, 3.25, .36, 2.05, 2.1, z);
    const arch = new THREE.Mesh(new THREE.TorusGeometry(2.05, .21, 12, 64, Math.PI), ivory);
    arch.position.set(0, 3.72, z); building.add(arch);
    const outline = new THREE.LineSegments(new THREE.EdgesGeometry(arch.geometry, 30), new THREE.LineBasicMaterial({ color: '#b9a47a', transparent: true, opacity: .18 }));
    outline.position.copy(arch.position); building.add(outline);
  }
  box(.22, 5.7, 4.8, -3.05, 3.2, -.35, wine);
  box(.22, 5.7, 4.8, 3.05, 3.2, -.35, wine);
  box(6.4, .22, 5.1, 0, 6.17, -.35);
  for (let i = 0; i < 9; i++) box(.055, .04, 5.1, -2.7 + i * .67, 6.3, -.35, gold);
  const pedestal = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(0,-.4),new THREE.Vector2(.82,-.4),new THREE.Vector2(.86,-.36),new THREE.Vector2(.86,.34),new THREE.Vector2(.82,.4),new THREE.Vector2(0,.4)],64), ivory);
  pedestal.castShadow=true;pedestal.receiveShadow=true;pedestal.position.set(0, 1.05, -.9); building.add(pedestal);
  const sculpture = new THREE.Mesh(ammoniteGeometry(mobile), gold);
  sculpture.castShadow=true;sculpture.receiveShadow=true;sculpture.position.set(0, 2.38, -.9); building.add(sculpture);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(.5,mobile?32:64,32), new THREE.MeshPhysicalMaterial({color:'#bd742e',metalness:.1,roughness:.12,transmission:mobile?0:.35,thickness:.8,ior:1.45,clearcoat:1,envMapIntensity:1.2}));
  orb.castShadow=true;orb.position.set(3.8, 1.4, 2); building.add(orb);
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(.6, .6, .55, 32), dark);
  plinth.position.set(3.8, .4, 2); building.add(plinth);
  // Ground and a soft painted contact shadow avoid expensive real-time shadow maps.
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ color: '#eee8de', roughness: 1 }));
  ground.receiveShadow=true;ground.rotation.x = -Math.PI / 2; ground.position.y = -.3; scene.add(ground);
  const shadowCanvas = document.createElement('canvas'); shadowCanvas.width = shadowCanvas.height = 128;
  const context = shadowCanvas.getContext('2d')!;
  const gradient = context.createRadialGradient(64,64,8,64,64,64); gradient.addColorStop(0,'#48210d55');gradient.addColorStop(1,'#48210d00');context.fillStyle=gradient;context.fillRect(0,0,128,128);
  const shadowMap = new THREE.CanvasTexture(shadowCanvas);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(17, 13), new THREE.MeshBasicMaterial({map:shadowMap,transparent:true,depthWrite:false}));
  shadow.rotation.x=-Math.PI/2;shadow.position.y=-.28;scene.add(shadow);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0, disposed = false, visible = true, paused = false, prev = 0, clock = 0, px = 0, py = 0, tx = 0, ty = 0, focus=0;
  const path=new THREE.CatmullRomCurve3([new THREE.Vector3(11,8,14),new THREE.Vector3(8,6.2,12),new THREE.Vector3(3.5,4.2,10),new THREE.Vector3(.4,3.1,7),new THREE.Vector3(-6,4.8,10)],false,'centripetal');
  const entry=new THREE.Vector3(0,3.1,5.4),exhibit=new THREE.Vector3(.1,2.6,mobile?4.8:3.2),sculptureAim=new THREE.Vector3(0,2.38,-.9);
  // Illuminated vitrine ring: a quiet architectural detail around the bronze.
  const ring=new THREE.Mesh(new THREE.TorusGeometry(.83,.012,8,96),new THREE.MeshStandardMaterial({color:'#c8b06e',metalness:.8,roughness:.25,emissive:'#ad782d',emissiveIntensity:.18}));ring.rotation.x=-Math.PI/2;ring.position.set(0,1.46,-.9);building.add(ring);

  const look = new THREE.Vector3(0,2,0), aim = new THREE.Vector3();
  function draw(time: number) {
    frame=0; if(disposed || !visible || document.hidden)return;
    const delta = Math.min(64, prev ? time-prev : 16); prev=time;
    if(!paused && !reduced.matches)clock+=delta*.001;
    const p=reduced.matches?0:THREE.MathUtils.clamp(progress(),0,1);
    path.getPoint(p,camera.position);
    if(innerWidth<700)camera.position.multiplyScalar(1.3);
    const focusTarget=isExploring()?1:0;
    focus=reduced.matches?focusTarget:focus+(focusTarget-focus)*(1-Math.exp(-delta/320));

    if(focus<.5)camera.position.lerp(entry,THREE.MathUtils.smoothstep(focus*2,0,1));
    else camera.position.lerpVectors(entry,exhibit,THREE.MathUtils.smoothstep((focus-.5)*2,0,1));
    px+=(tx-px)*(1-Math.exp(-delta/180));py+=(ty-py)*(1-Math.exp(-delta/180));
    if(!reduced.matches){camera.position.x+=px*(.5-focus*.35);camera.position.y+=py*(.3-focus*.2);}
    aim.copy(look);if(innerWidth<700)aim.y=3.3; if(innerWidth>800)aim.x=-3*(1-p);aim.lerp(sculptureAim,focus); camera.lookAt(aim);
    if(!paused&&!reduced.matches){sculpture.rotation.y=-.2+clock*(Math.PI*2/20);sculpture.rotation.x=.06;}
    sculpture.rotation.z=.12+Math.sin(clock*.25)*.035;sculpture.position.y=2.38+Math.sin(clock*.6)*.035;
    orb.rotation.y=clock*.12;orb.position.y=1.5+Math.sin(clock*.65)*.12;
    renderer.render(scene,camera);
    if(!reduced.matches && (!paused||Math.abs(focus-focusTarget)>.001))frame=requestAnimationFrame(draw);
  }
  function request(){if(!frame&&!disposed)frame=requestAnimationFrame(draw);}
  function resize(){const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;camera.aspect=w/h;camera.fov=w<700?53:36;camera.updateProjectionMatrix();renderer.setSize(w,h,false);request();}
  const pointer=(e:PointerEvent)=>{if(e.pointerType==='touch'||reduced.matches)return;const b=host.getBoundingClientRect();tx=(e.clientX-b.left)/b.width-.5;ty=.5-(e.clientY-b.top)/b.height;request();};
  const leave=()=>{tx=ty=0;};
  const visibility=()=>{prev=0;if(!document.hidden)request();};
  const controls=host.parentElement?.querySelector<HTMLButtonElement>('[data-rotation]');
  function motion(){if(controls){controls.disabled=reduced.matches;controls.textContent=reduced.matches?'Movimento reduzido ativo':paused?'Retomar rotação ▷':'Pausar rotação Ⅱ';controls.setAttribute('aria-pressed',String(paused));}request();}
  if(controls)controls.onclick=()=>{paused=!paused;motion();};
  const observer=new IntersectionObserver(e=>{visible=e[0].isIntersecting;if(visible)request();});observer.observe(host);
  const dimensions=new ResizeObserver(resize);dimensions.observe(host);
  host.addEventListener('pointermove',pointer);host.addEventListener('pointerleave',leave);
  window.addEventListener('scroll',request,{passive:true});document.addEventListener('visibilitychange',visibility);reduced.addEventListener('change',motion);
  host.addEventListener('pavilion-focus',request);
  const lost=(e:Event)=>{e.preventDefault();host.classList.add('pavilion-fallback');cancelAnimationFrame(frame);};renderer.domElement.addEventListener('webglcontextlost',lost);
  resize();motion();
  return()=>{disposed=true;cancelAnimationFrame(frame);observer.disconnect();dimensions.disconnect();host.removeEventListener('pointermove',pointer);host.removeEventListener('pointerleave',leave);host.removeEventListener('pavilion-focus',request);window.removeEventListener('scroll',request);document.removeEventListener('visibilitychange',visibility);reduced.removeEventListener('change',motion);renderer.domElement.removeEventListener('webglcontextlost',lost);scene.traverse(o=>{if(o instanceof THREE.Mesh||o instanceof THREE.LineSegments){o.geometry.dispose();const m=Array.isArray(o.material)?o.material:[o.material];m.forEach(x=>x.dispose());}});if(controls)controls.onclick=null;environment.dispose();grainMap.dispose();shadowMap.dispose();renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();};
}
