// K.AI: a code universe. Columns of characters drift down (code rain, as in Rezmason/matrix);
// on top of it random events keep happening: ripples, scan sweeps, glitch blocks, data packets
// racing along a row, and now and then an N2 word assembling itself out of the code
// (luminance -> glyph, as in Codrops' ASCII shader). WebGL2, written small for this app.

const VS = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;
const N_EV = 8;
const FS = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D uAtlas, uWord;
uniform vec2 uGrid; uniform float uN, uTime;
uniform vec4 uEv[${N_EV}];     // type, x, y, start
uniform vec4 uEvB[${N_EV}];    // duration, size, extra, -
uniform vec4 uWordRect;        // x, y, w, h in cell units (origin bottom-left)
uniform vec2 uWordT;           // start, duration
uniform vec3 uBg, uInk;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main(){
  vec2 cellF = uv * uGrid, cell = floor(cellF), loc = fract(cellF);
  // code rain
  float sp = .45 + 1.3 * h(vec2(cell.x, 1.)), len = 5. + 12. * h(vec2(cell.x, 2.));
  float head = mod(uTime * sp * 6. + h(vec2(cell.x, 3.)) * 200., uGrid.y + 40.);
  float d = head - (uGrid.y - 1. - cell.y);
  float rain = d > 0. ? exp(-d / len) : 0.;
  float lum = .05 + .07 * h(cell + floor(uTime * .4 + h(cell) * 3.)) + rain * .5;
  float rate = 7., white = smoothstep(.85, 1., rain) * .7, stable = 0.;
  vec3 tint = uInk;
  // events
  for (int i = 0; i < ${N_EV}; i++) {
    vec4 e = uEv[i], f = uEvB[i];
    float age = uTime - e.w; if (e.x < .5 || age < 0. || age > f.x) continue;
    float k = age / f.x, fade = smoothstep(0., .1, k) * (1. - smoothstep(.7, 1., k));
    vec2 q = cell - e.yz;
    if (e.x < 1.5) {                      // ripple: a ring of light spreading from a point
      float r = k * f.y, dist = length(q * vec2(1., 1.7));
      float ring = exp(-pow((dist - r) / 1.6, 2.)) * fade;
      lum += ring * .9; white += ring * .5; rate += ring * 20.;
    } else if (e.x < 2.5) {               // scan: a band sweeps down the screen
      float y = mix(uGrid.y + 2., -2., k), b = exp(-pow((cell.y - y) / 1.3, 2.));
      lum += b * .8 * fade; white += b * .6; rate += b * 30.;
      lum += step(cell.y, y + 6.) * step(y, cell.y) * .12 * fade;
    } else if (e.x < 3.5) {               // glitch block: a rectangle of characters flips to full light
      vec2 s = vec2(f.y, f.z);
      if (q.x >= 0. && q.y >= 0. && q.x < s.x && q.y < s.y) {
        float on = step(.35, h(vec2(floor(uTime * 18.), e.w)));
        lum = mix(lum, .95, on * fade); white += .3 * on * fade; rate = 40.;
        tint = mix(tint, vec3(.85, 1., .9), .4);
      }
    } else if (e.x < 4.5) {               // packet: a bright head runs along one row, leaving a trail
      if (abs(q.y) < .5) {
        float x = k * (uGrid.x + f.y) - f.y * .5, t = x - cell.x;
        float tail = t > 0. ? exp(-t / f.y) : (t > -1. ? 1. : 0.);
        lum += tail * .9; white += smoothstep(.8, 1., tail); rate += tail * 30.;
      }
    }
  }
  // an N2 word assembling itself out of the code
  float wk = (uTime - uWordT.x) / uWordT.y;
  if (wk > 0. && wk < 1.) {
    vec2 wq = (cell - uWordRect.xy) / uWordRect.zw;
    if (wq.x >= 0. && wq.y >= 0. && wq.x <= 1. && wq.y <= 1.) {
      float m = smoothstep(.25, .6, texture(uWord, vec2(wq.x, 1. - wq.y)).r);
      float lockAt = .06 + .22 * h(cell * 1.7), fade = 1. - smoothstep(.85, 1., wk);
      float on = step(lockAt, wk) * m * fade;
      float flick = (1. - step(lockAt, wk)) * m * step(.6, h(cell + floor(uTime * 20.))) * smoothstep(0., .1, wk);
      lum = max(lum, on * .62 + flick * .4); white = max(white, on * .25); stable = on;
      tint = mix(tint, vec3(.9, 1., .92), on * .4);
    }
  }
  float g = stable > .5 ? floor(h(cell) * uN) : floor(h(cell + floor(uTime * rate + h(cell) * 9.) * 1.31) * uN);
  float a = texture(uAtlas, vec2((g + loc.x) / uN, 1. - loc.y)).r;
  vec3 col = mix(tint * (.45 + .55 * min(lum, 1.)), vec3(1.), clamp(white, 0., 1.));
  vec3 c = col * a * min(lum, 1.2) * 1.25;
  float v = smoothstep(1.3, .4, length((uv - .5) * vec2(1., 1.2)) * 1.5);
  o = vec4(uBg + c * v, 1.);
}`;

const CHARS = '0123456789ABCDEF:=+*<>/アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホ';

export class AiView {
  constructor(canvas, opt = {}) {
    this.cv = canvas; this.opt = { cell: 6.5, ...opt };
    this.ev = Array.from({ length: N_EV }, () => [0, 0, 0, -99, 1, 1, 1, 0]);
    this.word = { start: -99, dur: 1, rect: [0, 0, 1, 1] };
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: !!opt.keep });
    this.ok = !!gl; if (!gl) return;
    const mk = (t, s) => { const sh = gl.createShader(t); gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh)); return sh; };
    const p = this.prog = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    this.u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; this.u[n.replace('[0]', '')] = gl.getUniformLocation(p, n); }
    this.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.atlas = this.tex(); this.wordTex = this.tex();
    this.resize();
  }
  tex() {
    const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  resize() {
    if (!this.ok) return;
    const dpr = this.opt.dpr || Math.min(window.devicePixelRatio || 1, 3);
    const w = Math.round((this.cv.clientWidth || this.opt.w) * dpr), hh = Math.round((this.cv.clientHeight || this.opt.h) * dpr);
    this.cv.width = w; this.cv.height = hh;
    const cw = this.opt.cell * dpr, ch = cw * 1.7;
    this.cols = Math.floor(w / cw); this.rows = Math.floor(hh / ch);
    const chars = [...CHARS], gw = Math.round(cw * 2), gh = Math.round(ch * 2), c = document.createElement('canvas');
    c.width = gw * chars.length; c.height = gh;
    const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `${Math.round(gh * .6)}px Term, JP, monospace`;
    chars.forEach((s, i) => x.fillText(s, i * gw + gw / 2, gh * .54));
    const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.atlas); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    this.n = chars.length;
  }
  // ---- events ----
  event(type, x, y, t, dur, size = 0, extra = 0) {
    const types = { ripple: 1, scan: 2, block: 3, packet: 4 };
    let slot = this.ev.findIndex(e => t - e[3] > e[4]); if (slot < 0) slot = 0;
    this.ev[slot] = [types[type], x, y, t, dur, size, extra, 0];
  }
  showWord(text, t, dur = 4.5) {
    const c = document.createElement('canvas'), W = 512, Hh = 200; c.width = W; c.height = Hh;
    const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, W, Hh);
    x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
    let fs = 170; x.font = `${fs}px JP, Term, sans-serif`;
    while (x.measureText(text).width > W * .9 && fs > 40) { fs -= 6; x.font = `${fs}px JP, Term, sans-serif`; }
    x.fillText(text, W / 2, Hh * .54);
    const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, this.wordTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    // the word texture is W x Hh pixels; a cell is 1.7 times taller than wide
    const ww = Math.min(this.cols - 4, Math.round(this.cols * .92)), wh = Math.max(6, Math.round(ww * Hh / W / 1.7));
    this.word = { start: t, dur, rect: [Math.round((this.cols - ww) / 2), Math.round(this.rows * .5 - wh / 2), ww, wh] };
  }
  frame(t) {
    if (!this.ok) return;
    const gl = this.gl, u = this.u;
    gl.useProgram(this.prog); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.viewport(0, 0, this.cv.width, this.cv.height);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.atlas); gl.uniform1i(u.uAtlas, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.wordTex); gl.uniform1i(u.uWord, 1);
    gl.uniform2f(u.uGrid, this.cols, this.rows); gl.uniform1f(u.uN, this.n); gl.uniform1f(u.uTime, t);
    gl.uniform4fv(u.uEv, this.ev.flatMap(e => e.slice(0, 4)));
    gl.uniform4fv(u.uEvB, this.ev.flatMap(e => [e[4], e[5], e[6], 0]));
    gl.uniform4fv(u.uWordRect, this.word.rect); gl.uniform2f(u.uWordT, this.word.start, this.word.dur);
    gl.uniform3fv(u.uBg, this.opt.bg || [14 / 255, 14 / 255, 14 / 255]); gl.uniform3fv(u.uInk, this.opt.ink || [.24, .83, .36]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  play(update) { const t0 = performance.now(); const loop = now => { const t = (now - t0) / 1000; update && update(t, this); this.frame(t); this.raf = requestAnimationFrame(loop); }; this.raf = requestAnimationFrame(loop); }
  stop() { cancelAnimationFrame(this.raf); const e = this.gl && this.gl.getExtension('WEBGL_lose_context'); e && e.loseContext(); }
}
