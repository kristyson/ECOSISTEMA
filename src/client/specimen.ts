/** Procedural ammonite study. A visual interpretation, not a scan of the museum collection. */
export function specimenMarkup(compact = false) {
  return `<div class="specimen ${compact ? 'specimen-compact' : ''}">
    <div class="specimen-coordinates" aria-hidden="true"><span>ESTUDO DE FORMA / 001</span><span>PALEONTOLOGIA</span></div>
    <div class="specimen-orbit" aria-hidden="true"></div>
    <canvas class="specimen-canvas" role="img" aria-label="Estudo tridimensional de uma concha em espiral, inspirado em um amonite"></canvas>
    <svg class="specimen-fallback" viewBox="0 0 300 300" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2"><path d="M217 224C91 285 26 167 91 91S262 95 219 176 108 212 108 153s85-66 79-7-64 48-58 7 36-29 30-8"/><path d="M231 202C128 269 43 176 96 107S244 95 211 164 122 209 119 156s68-57 59-11"/></g></svg>
    <div class="specimen-caption"><span><b>Ammonoidea</b><small>Uma forma, milhões de histórias.</small></span><span class="specimen-controls"><button type="button" data-specimen="wire" aria-label="Mostrar malha do modelo" aria-pressed="false">Malha ↗</button><button type="button" data-specimen="pause" aria-label="Pausar animação" aria-pressed="false">Ⅱ</button></span></div>
    <span class="specimen-disclaimer">Interpretação digital · modelo procedural</span>
  </div>`;
}

type Vec3 = [number, number, number];
const normalize = (v: Vec3): Vec3 => { const length = Math.hypot(...v) || 1; return [v[0] / length, v[1] / length, v[2] / length]; };
function point(t: number, phi: number): Vec3 {
  const theta = t * Math.PI * 5.2 + .7;
  const radius = .11 * Math.exp(.16 * theta);
  const rib = 1 + .042 * Math.cos(theta * 29 + .2 * Math.sin(phi));
  const tube = radius * .475 * rib;
  return [(radius + tube * Math.cos(phi)) * Math.cos(theta), (radius + tube * Math.cos(phi)) * Math.sin(theta), tube * .75 * Math.sin(phi)];
}
function mesh() {
  const segments = 440, rings = 40;
  const positions: number[] = [], normals: number[] = [], faces: number[] = [], lines: number[] = [];
  for (let i = 0; i <= segments; i++) {
    for (let j = 0; j <= rings; j++) {
      const t = i / segments, phi = j / rings * Math.PI * 2;
      const p = point(t, phi), u = point(t + .00001, phi), v = point(t, phi + .0001);
      const a = u.map((x, k) => x - p[k]), b = v.map((x, k) => x - p[k]);
      const n = normalize([a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]);
      positions.push(...p); normals.push(...n);
      if (i < segments && j < rings) {
        const x = i * (rings + 1) + j, y = x + rings + 1;
        faces.push(x, y, x + 1, y, y + 1, x + 1);
        if (i % 4 === 0) lines.push(x, x + 1);
        if (j % 4 === 0) lines.push(x, y);
      }
    }
  }
  const mins = [Infinity, Infinity, Infinity], maxs = [-Infinity, -Infinity, -Infinity];
  positions.forEach((v, i) => { mins[i % 3] = Math.min(mins[i % 3], v); maxs[i % 3] = Math.max(maxs[i % 3], v); });
  const scale = 3.1 / Math.max(...maxs.map((v, i) => v - mins[i]));
  for (let i = 0; i < positions.length; i++) positions[i] = (positions[i] - (mins[i % 3] + maxs[i % 3]) / 2) * scale;
  return { positions: new Float32Array(positions), normals: new Float32Array(normals), faces: new Uint16Array(faces), lines: new Uint16Array(lines) };
}

const vertex = `attribute vec3 position; attribute vec3 normal;
uniform vec2 rotation; uniform float aspect; uniform float journey; varying vec3 vNormal; varying vec3 vPosition;
void main() {
 float cy=cos(rotation.y), sy=sin(rotation.y), cx=cos(rotation.x), sx=sin(rotation.x);
 mat3 ry=mat3(cy,0.,-sy,0.,1.,0.,sy,0.,cy); mat3 rx=mat3(1.,0.,0.,0.,cx,sx,0.,-sx,cx);
 vec3 expanded=position+normal*sin(journey*3.14159)*.22;
 vec3 p=rx*ry*expanded; vNormal=rx*ry*normal; vPosition=position;
 float z=5.4-p.z; gl_Position=vec4(p.x*2.45/aspect,p.y*2.45,z*.98-.2,z);
}`;
const fragment = `precision mediump float; varying vec3 vNormal; varying vec3 vPosition; uniform float wire;
void main(){
 vec3 n=normalize(vNormal); if(!gl_FrontFacing)n=-n;
 vec3 light=normalize(vec3(-.7,1.1,1.5)); float diffuse=max(dot(n,light),0.);
 float fill=max(dot(n,normalize(vec3(1.,-.4,.8))),0.);
 float grain=sin(vPosition.x*111.)*sin(vPosition.y*127.)*sin(vPosition.z*99.)*.018;
 vec3 bone=vec3(.78,.65,.44)+grain;
 vec3 color=bone*(.28+diffuse*.82+fill*.15);
 float edge=pow(1.-abs(n.z),3.);color+=vec3(.24,.16,.08)*edge;
 float spec=pow(max(dot(n,normalize(light+vec3(0.,0.,1.))),0.),32.);color+=spec*.15;
 color=mix(color,vec3(.83,.72,.46),wire);
 gl_FragColor=vec4(color,1.);
}`;

export function mountSpecimen(container: ParentNode, journey?: () => number): () => void {
  const host = container.querySelector<HTMLElement>('.specimen');
  const canvas = host?.querySelector<HTMLCanvasElement>('canvas');
  if (!host || !canvas) return () => {};
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, powerPreference: 'low-power', preserveDrawingBuffer: false });
  if (!gl) { host.classList.add('specimen-static'); return () => {}; }
  const shaders: WebGLShader[] = [];
  function shader(type: number, source: string) {
    const item = gl!.createShader(type)!; shaders.push(item); gl!.shaderSource(item, source); gl!.compileShader(item);
    if (!gl!.getShaderParameter(item, gl!.COMPILE_STATUS)) throw new Error('Shader unavailable');
    return item;
  }
  const program = gl.createProgram()!;
  try {
    gl.attachShader(program, shader(gl.VERTEX_SHADER, vertex)); gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment)); gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('WebGL unavailable');
  } catch {
    host.classList.add('specimen-static'); shaders.forEach(s => gl.deleteShader(s)); gl.deleteProgram(program);
    return () => {};
  }
  gl.useProgram(program); gl.enable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 0);
  const model = mesh(), buffers: WebGLBuffer[] = [];
  for (const [name, data] of [['position', model.positions], ['normal', model.normals]] as const) {
    const buffer = gl.createBuffer()!; buffers.push(buffer); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const location = gl.getAttribLocation(program, name); gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 0, 0);
  }
  const indices = gl.createBuffer()!; buffers.push(indices); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  const rotation = gl.getUniformLocation(program, 'rotation'), aspect = gl.getUniformLocation(program, 'aspect'), wireLocation = gl.getUniformLocation(program, 'wire');
  const journeyLocation = gl.getUniformLocation(program, 'journey');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let paused = motion.matches, wire = false, frame = 0, disposed = false, visible = true, time = 0, previous = 0, tiltX = 0, tiltY = 0, targetX = 0, targetY = 0;
  const pauseButton = host.querySelector<HTMLButtonElement>('[data-specimen=pause]')!;
  const wireButton = host.querySelector<HTMLButtonElement>('[data-specimen=wire]')!;
  function updatePause() {
    pauseButton.textContent = paused ? '▷' : 'Ⅱ';
    pauseButton.disabled = motion.matches;
    pauseButton.setAttribute('aria-label', motion.matches ? 'Movimento reduzido ativado no dispositivo' : paused ? 'Retomar animação' : 'Pausar animação');
    pauseButton.setAttribute('aria-pressed', String(paused));
  }
  function draw(timestamp: number) {
    if (disposed) return;
    frame = 0;
    if (document.hidden || !visible) { previous = 0; return; }
    if (timestamp - previous < (journey ? 16 : 32) && !paused) { frame = requestAnimationFrame(draw); return; }
    const delta = previous ? Math.min(timestamp - previous, 100) : 0; previous = timestamp;
    if (!paused && !motion.matches) time += delta * .00015;
    tiltX += (targetX - tiltX) * .06; tiltY += (targetY - tiltY) * .06;
    const w = canvas!.clientWidth, h = canvas!.clientHeight, dpr = Math.min(devicePixelRatio || 1, 1.5);
    if (!w || !h) return;
    const width = Math.round(w * dpr), height = Math.round(h * dpr);
    if (canvas!.width !== width || canvas!.height !== height) { canvas!.width = width; canvas!.height = height; }
    gl!.viewport(0, 0, width, height); gl!.clear(gl!.COLOR_BUFFER_BIT | gl!.DEPTH_BUFFER_BIT);
    const travel = motion.matches ? 0 : journey?.() || 0;
    gl!.uniform1f(journeyLocation, travel);
    gl!.uniform2f(rotation, -.12 + tiltX + Math.sin(time * .7) * .08 + travel * .6, -.32 + tiltY + Math.sin(time) * .24 + travel * 5.8);
    gl!.uniform1f(aspect, w / h); gl!.uniform1f(wireLocation, wire ? 1 : 0);
    gl!.drawElements(wire ? gl!.LINES : gl!.TRIANGLES, wire ? model.lines.length : model.faces.length, gl!.UNSIGNED_SHORT, 0);
    if (!paused && !motion.matches) frame = requestAnimationFrame(draw);
  }
  function requestDraw() { if (!frame && !disposed) frame = requestAnimationFrame(draw); }
  function upload() { gl!.bindBuffer(gl!.ELEMENT_ARRAY_BUFFER, indices); gl!.bufferData(gl!.ELEMENT_ARRAY_BUFFER, wire ? model.lines : model.faces, gl!.STATIC_DRAW); requestDraw(); }
  const pointer = (event: PointerEvent) => {
    if (motion.matches) return;
    const bounds = host.getBoundingClientRect(); targetY = ((event.clientX - bounds.left) / bounds.width - .5) * .45; targetX = ((event.clientY - bounds.top) / bounds.height - .5) * .2;
    requestDraw();
  };
  const leave = () => { targetX = targetY = 0; requestDraw(); };
  const visibility = () => { if (!document.hidden) requestDraw(); };
  const changedMotion = () => { paused = motion.matches; updatePause(); requestDraw(); };
  pauseButton.onclick = () => { paused = !paused; updatePause(); requestDraw(); };
  wireButton.onclick = () => {
    wire = !wire; wireButton.setAttribute('aria-pressed', String(wire));
    wireButton.setAttribute('aria-label', wire ? 'Mostrar superfície do modelo' : 'Mostrar malha do modelo');
    wireButton.textContent = wire ? 'Superfície ↗' : 'Malha ↗'; upload();
  };
  host.addEventListener('pointermove', pointer); host.addEventListener('pointerleave', leave);
  document.addEventListener('visibilitychange', visibility); motion.addEventListener('change', changedMotion);
  const resize = new ResizeObserver(requestDraw); resize.observe(host);
  const intersection = new IntersectionObserver(entries => { visible = entries[0].isIntersecting; if (visible) requestDraw(); }); intersection.observe(host);
  const lostContext = (event: Event) => { event.preventDefault(); host.classList.add('specimen-static'); cancelAnimationFrame(frame); };
  canvas.addEventListener('webglcontextlost', lostContext);
  updatePause(); upload();
  return () => {
    disposed = true; cancelAnimationFrame(frame); resize.disconnect(); intersection.disconnect();
    host.removeEventListener('pointermove', pointer); host.removeEventListener('pointerleave', leave);
    document.removeEventListener('visibilitychange', visibility); motion.removeEventListener('change', changedMotion);
    canvas.removeEventListener('webglcontextlost', lostContext);
    buffers.forEach(b => gl.deleteBuffer(b)); shaders.forEach(s => gl.deleteShader(s)); gl.deleteProgram(program);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  };
}
