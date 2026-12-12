import type { OrbitFrame } from './session';
export type RendererKind = 'canvas2d' | 'webgl' | 'webgl2';
export interface OwnedRenderer { readonly kind: RendererKind; draw(frame: OrbitFrame): void; dispose(): void }
export function createOwnedRenderer(canvas: HTMLCanvasElement, kind: RendererKind, lost: () => void): OwnedRenderer {
  if (kind === 'canvas2d') {
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Canvas 2D unavailable');
    return { kind, draw(frame) {
      context.fillStyle = '#111c2e'; context.fillRect(0, 0, canvas.width, canvas.height);
      context.strokeStyle = '#223550'; context.lineWidth = 1;
      for (let i = 1; i < 8; i++) { const x = canvas.width * i / 8; context.beginPath(); context.moveTo(x, 0); context.lineTo(x, canvas.height); context.stroke(); }
      context.fillStyle = '#61ebcf'; context.beginPath(); context.arc(frame.x * canvas.width, frame.y * canvas.height, 0.06 * canvas.width, 0, 2 * Math.PI); context.fill();
      context.strokeStyle = '#b6ffec'; context.lineWidth = 3; context.stroke();
    }, dispose() {} };
  }
  // Keep the browser's normal antialiasing choice. Forcing it off can leave a
  // correctly drawn buffer black in the compositor on a supported GL context.
  const gl = canvas.getContext(kind, { alpha: false, preserveDrawingBuffer: false });
  if (!(typeof WebGLRenderingContext !== 'undefined' && gl instanceof WebGLRenderingContext) && !(typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext)) throw new Error(`${kind} context unavailable`);
  const modern = kind === 'webgl2';
  const vertex = modern ? '#version 300 es\nin vec2 position;out vec2 uv;void main(){uv=position*.5+.5;gl_Position=vec4(position,0,1);}'
    : 'attribute vec2 position;varying vec2 uv;void main(){uv=position*.5+.5;gl_Position=vec4(position,0,1);}';
  const fragment = `${modern ? '#version 300 es\n' : ''}precision mediump float;${modern ? 'in' : 'varying'} vec2 uv;uniform vec2 center;${modern ? 'out vec4 color;' : ''}void main(){float d=distance(uv,center);float orb=1.-smoothstep(.057,.06,d);vec3 bg=vec3(.067,.11,.18);vec3 paint=mix(bg,vec3(.38,.92,.81),orb);${modern ? 'color' : 'gl_FragColor'}=vec4(paint,1.);}`;
  const program = gl.createProgram(), buffer = gl.createBuffer();
  if (!program || !buffer) throw new Error('Graphics allocation failed');
  const shaders: WebGLShader[] = [];
  let disposed = false, unavailable = false;
  const cleanup = () => { if (disposed) return; disposed = true; gl.deleteBuffer(buffer); gl.deleteProgram(program); shaders.forEach(shader => gl.deleteShader(shader)); canvas.removeEventListener('webglcontextlost', onLost); };
  const onLost = () => { unavailable = true; lost(); };
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type); if (!shader) throw new Error('Shader allocation failed');
      shaders.push(shader); gl.shaderSource(shader, source); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error('Owned shader compilation failed');
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program); if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Owned graphics program linking failed');
    gl.useProgram(program); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, 'position'), center = gl.getUniformLocation(program, 'center');
    if (position < 0 || !center) throw new Error('Owned graphics interface unavailable');
    gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    canvas.addEventListener('webglcontextlost', onLost);
    return { kind, draw(frame) {
      if (disposed || unavailable || gl.isContextLost()) throw new Error('Owned graphics context lost; game state remains in its worker');
      gl.viewport(0, 0, canvas.width, canvas.height); gl.useProgram(program); gl.uniform2f(center, frame.x, 1-frame.y); gl.drawArrays(gl.TRIANGLES, 0, 6);
    }, dispose: cleanup };
  } catch (error) { cleanup(); throw error; }
}
