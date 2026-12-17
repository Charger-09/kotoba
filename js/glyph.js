// Glyph renderer: a small 3D scene (signed distance fields, ray-marched on the GPU) is drawn
// at one sample per character cell, then every cell becomes a character whose density follows
// the light. A soft copy of the low-res scene sits under the characters as glow.
// No libraries; WebGL2 (iOS 15+). Scenes: 'face' (AI) and 'pet' (moji).

const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;

// ---- pass 1: scene at grid resolution -> rgb = colour, a = light (glyph density)
const SCENE = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform vec2 uGrid;      // cols, rows
uniform float uCellAsp;  // cell height / cell width
uniform float uTime, uScene, uYaw, uPitch, uBlink, uBounce, uDroop, uSmile, uSquash, uZoom;
uniform vec3 uA, uB, uC; // palette: shadow, light, rim

mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float smin(float a, float b, float k){ float h = clamp(.5 + .5 * (b - a) / k, 0., 1.); return mix(b, a, h) - k * h * (1. - h); }
float smax(float a, float b, float k){ return -smin(-a, -b, k); }
float sdE(vec3 p, vec3 r){ float k0 = length(p / r), k1 = length(p / (r * r)); return k0 * (k0 - 1.) / k1; }
float sdS(vec3 p, float r){ return length(p) - r; }
float sdCap(vec3 p, vec3 a, vec3 b, float r){ vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.); return length(pa - ba * h) - r; }
float sdCone(vec3 p, vec3 a, vec3 b, float r1, float r2){ vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.); return length(pa - ba * h) - mix(r1, r2, h); }

// material: 0 skin, 1 eye (emissive), 2 cheek
float mat;
float face(vec3 p){
  float d = sdE(p - vec3(0., .08, 0.), vec3(.74, .96, .84));
  d = smin(d, sdE(p - vec3(0., -.42, .1), vec3(.56, .5, .6)), .22);                 // jaw
  d = smin(d, sdCap(p, vec3(0., -1.5, -.1), vec3(0., -.7, -.05), .34), .25);        // neck
  d = smin(d, sdE(p - vec3(0., .34, .62), vec3(.52, .1, .16)), .1);                 // brow
  vec3 q = vec3(abs(p.x), p.yz);
  d = smax(d, -sdS(q - vec3(.29, .14, .72), .19), .08);                            // sockets
  d = smin(d, sdCap(p, vec3(0., .14, .8), vec3(0., -.16, .93), .085), .07);         // nose
  d = smin(d, sdE(p - vec3(0., -.42, .77), vec3(.21, .055 + .02 * uSmile, .09)), .04); // lips
  d = smin(d, sdE(q - vec3(.76, .04, -.02), vec3(.1, .24, .16)), .08);              // ears
  float e = sdS(q - vec3(.29, .12, .63), .13 * mix(1., .25, uBlink));
  mat = e < d ? 1. : 0.;
  return min(d, e);
}
float pet(vec3 p){
  p.y -= uBounce;
  vec3 sq = vec3(1. + .18 * uSquash, 1. - .2 * uSquash, 1. + .18 * uSquash);
  vec3 ps = p / sq;
  float d = sdE(ps - vec3(0., -.5, 0.), vec3(.6, .46, .55));                         // body
  d = smin(d, sdE(ps - vec3(0., .22, .05), vec3(.74, .64, .66)), .24);              // head
  vec3 q = vec3(abs(ps.x), ps.yz);
  vec3 tip = vec3(.62 + .3 * uDroop, 1.25 - .7 * uDroop, -.1 + .35 * uDroop);
  d = smin(d, sdCone(q, vec3(.3, .7, 0.), tip, .16, .06), .12);                     // ears
  d = smin(d, sdE(q - vec3(.3, -.94, .16), vec3(.18, .1, .24)), .08);               // feet
  d = smin(d, sdS(ps - vec3(0., -.45, -.72), .17), .1);                             // tail
  d = smax(d, -sdE(ps - vec3(0., .02, .66), vec3(.08, .035 + .05 * uSmile, .1)), .03); // mouth
  float open = mix(1., .14, max(uBlink, uSmile * .85));
  float e = sdE(q - vec3(.27, .27, .6), vec3(.12, .16 * open, .08));
  float c = sdE(q - vec3(.46, .08, .52), vec3(.11, .06, .05));
  mat = e < d ? 1. : (c < d + .02 ? 2. : 0.);
  return min(d, e);
}
float map(vec3 p){
  p.yz *= rot(uPitch); p.xz *= rot(uYaw);
  return uScene < .5 ? face(p) : pet(p);
}
vec3 nrm(vec3 p){ vec2 e = vec2(.004, 0.); return normalize(vec3(map(p + e.xyy) - map(p - e.xyy), map(p + e.yxy) - map(p - e.yxy), map(p + e.yyx) - map(p - e.yyx))); }

void main(){
  vec2 s = (uv - .5) * vec2(uGrid.x, uGrid.y * uCellAsp);
  s /= uGrid.y * uCellAsp * .5;                                    // y in [-1,1]
  vec3 ro = vec3(0., 0., 3.6 / uZoom), rd = normalize(vec3(s * .62, -1.));
  float t = 0., d = 0.; bool hit = false;
  for (int i = 0; i < 72; i++) { d = map(ro + rd * t); if (d < .002) { hit = true; break; } t += d; if (t > 8.) break; }
  if (!hit) { o = vec4(0.); return; }
  vec3 p = ro + rd * t; float m = mat; vec3 n = nrm(p);
  vec3 L = normalize(vec3(-.55, .65, .8));
  float dif = max(dot(n, L), 0.), rim = pow(1. - max(dot(n, -rd), 0.), 2.6), spe = pow(max(dot(reflect(-L, n), -rd), 0.), 24.);
  float lum = .06 + .62 * dif + .55 * rim + .35 * spe;
  vec3 col = mix(uA, uB, clamp(dif * .9 + spe, 0., 1.)) + uC * rim;
  if (m > .5 && m < 1.5) { lum = 1.05; col = vec3(1.); }
  if (m > 1.5) { lum = max(lum, .55); col = mix(col, uB, .6); }
  o = vec4(col, clamp(lum, 0., 1.1) / 1.1);
}`;

// ---- pass 2: characters + glow
const GLYPH = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D uScene, uAtlas;
uniform vec2 uGrid, uRes; uniform float uN, uTime, uReveal, uGlow, uScatter; uniform vec3 uBg;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  vec2 cellF = uv * uGrid, cell = floor(cellF), loc = fract(cellF);
  // scatter: each cell reads the scene from a drifting source, so the image streams apart
  vec2 src = cell;
  if (uScatter > 0.) {
    float k = uScatter * uScatter;
    src += vec2((h(vec2(cell.y, 3.)) - .5) * 90. * k, (h(cell * .37) - .2) * 140. * k * (.4 + h(vec2(cell.x, 7.))));
  }
  vec4 s = texelFetch(uScene, ivec2(clamp(src, vec2(0.), uGrid - 1.)), 0);
  if (src.x < 0. || src.y < 0. || src.x >= uGrid.x || src.y >= uGrid.y) s = vec4(0.);
  s.a *= 1. - smoothstep(.55, 1., uScatter);
  float lum = s.a;
  // assemble: cells switch on in noisy order; the edge shows random flicker
  float r = h(cell), edge = clamp((uReveal - r) * 6., 0., 1.);
  float g = floor(clamp(lum, 0., .999) * uN);
  float fl = h(cell + floor(uTime * 7.));
  if (fl < .035 && g > 0.) g = clamp(g + (fl < .017 ? 1. : -1.), 1., uN - 1.);
  if (edge < 1. && uReveal < 1.) { g = edge > 0. ? floor(h(cell + floor(uTime * 20.)) * uN) : 0.; lum = max(lum, edge * .6); }
  float a = texture(uAtlas, vec2((g + loc.x) / uN, 1. - loc.y)).r;
  vec3 base = s.rgb / max(max(s.r, max(s.g, s.b)), .001);
  vec3 ink = mix(base * .9, vec3(1.), pow(lum, 3.)) * (.35 + .9 * lum);
  // glow: the low-res scene, filtered, under and around the characters
  vec2 px = 1. / uGrid; vec3 bl = vec3(0.);
  for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++) { vec4 t = texture(uScene, uv + vec2(i, j) * px * 1.6); bl += t.rgb * t.a; }
  bl /= 25.;
  vec3 under = texture(uScene, uv).rgb * texture(uScene, uv).a;
  vec3 c = ink * a * min(1., uReveal * 1.4 + edge) + (under * .16 + bl * .55) * uGlow * smoothstep(0., .6, uReveal);
  float v = smoothstep(1.25, .35, length(uv - .5) * 1.6);
  o = vec4(uBg + c * v, 1.);
}`;

const RAMP = ' .·-:=+*t2z#%@';

export class GlyphView {
  constructor(canvas, opt = {}) {
    this.cv = canvas;
    this.opt = { cell: 8, font: 'Term', ramp: RAMP, glow: 1, ...opt };
    this.p = { scene: 'pet', yaw: 0, pitch: 0, blink: 0, bounce: 0, droop: 0, smile: 0, squash: 0, reveal: 1, zoom: 1,
      a: [0.03, 0.16, 0.07], b: [0.55, 1.0, 0.62], c: [0.15, 0.45, 0.4], ...opt.p };
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: !!opt.keep });
    this.ok = !!gl;
    if (!gl) return;
    this.scene = this.prog(SCENE); this.glyph = this.prog(GLYPH);
    const buf = this.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.tex = gl.createTexture(); this.fbo = gl.createFramebuffer();
    this.atlas = gl.createTexture();
    this.resize();
  }
  prog(fs) {
    const gl = this.gl, mk = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh)); return sh; };
    const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  }
  resize() {
    if (!this.ok) return;
    const gl = this.gl, dpr = this.opt.dpr || Math.min(window.devicePixelRatio || 1, 3);
    const w = Math.round((this.cv.clientWidth || this.opt.w || 0) * dpr) || this.cv.width, hh = Math.round((this.cv.clientHeight || this.opt.h || 0) * dpr) || this.cv.height;
    this.cv.width = w; this.cv.height = hh;
    const cw = this.opt.cell * dpr, ch = cw * 1.7;
    this.cols = Math.max(8, Math.floor(w / cw)); this.rows = Math.max(8, Math.floor(hh / ch));
    this.cellAsp = (hh / this.rows) / (w / this.cols);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.cols, this.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.makeAtlas(Math.round(cw * 2), Math.round(ch * 2));
  }
  makeAtlas(gw, gh) {
    const ramp = [...this.opt.ramp], c = document.createElement('canvas');
    c.width = gw * ramp.length; c.height = gh;
    const x = c.getContext('2d');
    x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = `${Math.round(gh * .62)}px ${this.opt.font}, monospace`;
    ramp.forEach((ch, i) => x.fillText(ch, i * gw + gw / 2, gh * .54));
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.n = ramp.length;
  }
  frame(t) {
    if (!this.ok) return;
    const gl = this.gl, P = this.p;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    // pass 1
    let { p, u } = this.scene;
    gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.viewport(0, 0, this.cols, this.rows);
    gl.uniform2f(u.uGrid, this.cols, this.rows); gl.uniform1f(u.uCellAsp, this.cellAsp);
    gl.uniform1f(u.uTime, t); gl.uniform1f(u.uScene, P.scene === 'face' ? 0 : 1);
    for (const [k, v] of [['uYaw', P.yaw], ['uPitch', P.pitch], ['uBlink', P.blink], ['uBounce', P.bounce], ['uDroop', P.droop], ['uSmile', P.smile], ['uSquash', P.squash], ['uZoom', P.zoom]]) gl.uniform1f(u[k], v);
    gl.uniform3fv(u.uA, P.a); gl.uniform3fv(u.uB, P.b); gl.uniform3fv(u.uC, P.c);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // pass 2
    ({ p, u } = this.glyph);
    gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.cv.width, this.cv.height);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.uniform1i(u.uScene, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.atlas); gl.uniform1i(u.uAtlas, 1);
    gl.uniform2f(u.uGrid, this.cols, this.rows); gl.uniform2f(u.uRes, this.cv.width, this.cv.height);
    gl.uniform1f(u.uN, this.n); gl.uniform1f(u.uTime, t); gl.uniform1f(u.uReveal, P.reveal); gl.uniform1f(u.uGlow, this.opt.glow); gl.uniform3fv(u.uBg, this.opt.bg || [14 / 255, 14 / 255, 14 / 255]); gl.uniform1f(u.uScatter, P.scatter || 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  play(update) {
    const t0 = performance.now();
    const loop = now => { const t = (now - t0) / 1000; update && update(t, this.p); this.frame(t); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }
  stop() { cancelAnimationFrame(this.raf); }
}
