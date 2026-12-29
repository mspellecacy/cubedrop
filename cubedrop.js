// The page's half of the game: the slices of SDL2, OpenGL and WASI that Cubedrop calls, on top of the browser.
const canvas = document.getElementById("screen");
const note = document.getElementById("note");
const SAVE = "cubedrop.town";
const RATE = 44100;

const say = (text) => { note.textContent = text; note.hidden = !text; };

let wasm, memory;
const view = () => new DataView(memory.buffer);
const bytes = (p, n) => new Uint8Array(memory.buffer, p >>> 0, Number(n));
const floats = (p, n) => new Float32Array(memory.buffer, p >>> 0, Number(n));
const put = (p, v) => view().setInt32(p >>> 0, v, true);
const text = (p) => {
  const all = new Uint8Array(memory.buffer);
  p >>>= 0;
  return new TextDecoder().decode(all.slice(p, all.indexOf(0, p)));
};

// ---------------------------------------------------------------- the window

// Slow machines get fewer pixels: see `pace`.
let sharp = 1;
function fit() {
  const k = Math.min(devicePixelRatio || 1, 2) * sharp;
  const w = Math.max(64, Math.round(innerWidth * k)), h = Math.max(64, Math.round(innerHeight * k));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
}

let last = 0, span = 0, late = 0, seen = 0;
/** Draws at a lower resolution when most frames of the last two seconds were late. */
function pace(now) {
  const dt = now - last;
  last = now;
  // A tab coming back from the background is not a slow machine.
  if (dt > 1500) { span = late = seen = 0; return; }
  span += dt;
  seen++;
  if (dt > 24) late++;
  if (span < 2000) return;
  if (late > seen * 0.6 && sharp > 0.4) { sharp = Math.max(0.4, sharp * (span / seen > 60 ? 0.5 : 0.8)); fit(); }
  span = late = seen = 0;
}

// ---------------------------------------------------------------- keys and pads

// Browser key positions to SDL scancodes. F11 is left to the browser.
const KEYS = {
  KeyA: 4, KeyC: 6, KeyD: 7, KeyM: 16, KeyP: 19, KeyS: 22, KeyV: 25, KeyW: 26, KeyX: 27, KeyZ: 29,
  Digit1: 30, Digit2: 31, Digit3: 32, Enter: 40, Escape: 41, Space: 44, NumpadEnter: 88,
  ArrowRight: 79, ArrowLeft: 80, ArrowDown: 81, ArrowUp: 82, ControlLeft: 224, ShiftLeft: 225, ShiftRight: 229,
};
// Standard gamepad buttons to SDL's.
const PADS = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 9, 5: 10, 8: 4, 9: 6, 12: 11, 13: 12, 14: 13, 15: 14 };
const events = [];
const held = new Map();

function key(e, down) {
  const code = KEYS[e.code];
  if (code === undefined || e.altKey || e.metaKey || (e.ctrlKey && e.code !== "ControlLeft")) {
    // Never leave a key stuck because a modifier joined in before it came up.
    if (code !== undefined && !down) events.push([0x301, code, 0]);
    return;
  }
  e.preventDefault();
  wake();
  events.push([down ? 0x300 : 0x301, code, e.repeat ? 1 : 0]);
}
addEventListener("keydown", (e) => key(e, true));
addEventListener("keyup", (e) => key(e, false));
addEventListener("pointerdown", () => { wake(); canvas.focus(); });
const away = () => events.push([0x200, 0, 13]);
addEventListener("blur", away);
document.addEventListener("visibilitychange", () => { if (document.hidden) away(); });

function pads() {
  for (const pad of navigator.getGamepads?.() ?? []) {
    if (!pad || pad.mapping !== "standard") continue;
    for (const [from, to] of Object.entries(PADS)) {
      const id = pad.index + ":" + from, down = pad.buttons[from]?.pressed ?? false;
      if (down === (held.get(id) ?? false)) continue;
      held.set(id, down);
      events.push([down ? 0x650 : 0x651, 0, to]);
    }
  }
}

function poll(p) {
  const e = events.shift();
  if (!e) return 0;
  const v = view();
  p >>>= 0;
  for (let i = 0; i < 16; i++) v.setUint32(p + i * 4, 0, true);
  const [kind, code, extra] = e;
  v.setUint32(p, kind, true);
  v.setUint32(p + 16, code, true);
  // Keys keep their repeat flag one byte further along than windows and pads keep theirs.
  v.setUint8(p + (kind === 0x300 || kind === 0x301 ? 13 : 12), extra);
  return 1;
}

// ---------------------------------------------------------------- sound

let ctx = null, end = 0;
// Browsers hold sound back until the player does something.
function wake() { if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {}); }
function openAudio() {
  try { ctx = new AudioContext({ sampleRate: RATE, latencyHint: "interactive" }); } catch { return 0; }
  return 1;
}
function queue(p, n) {
  const from = floats(p, (n >>> 0) / 4), frames = from.length / 2;
  if (!frames) return 0;
  const b = ctx.createBuffer(2, frames, RATE), l = b.getChannelData(0), r = b.getChannelData(1);
  for (let i = 0; i < frames; i++) { l[i] = from[2 * i]; r[i] = from[2 * i + 1]; }
  const s = ctx.createBufferSource();
  s.buffer = b;
  s.connect(ctx.destination);
  if (end < ctx.currentTime) end = ctx.currentTime + 0.01;
  s.start(end);
  end += frames / RATE;
  return 0;
}
const queued = () => Math.max(0, Math.floor((end - ctx.currentTime) * RATE)) * 8;

// ---------------------------------------------------------------- OpenGL as WebGL 2

const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance" });
const things = [null];
const keep = (x) => things.push(x) - 1;
const gen = (make) => (n, p) => { for (let i = 0; i < n; i++) put(p + 4 * i, keep(make())); };
const spots = [null];
const names = new Map();

function spot(p, namePtr) {
  // The same few names are asked for every frame.
  const id = p + ":" + (namePtr >>> 0);
  let at = names.get(id);
  if (at === undefined) {
    const u = gl.getUniformLocation(things[p], text(namePtr));
    at = u ? spots.push(u) - 1 : -1;
    names.set(id, at);
  }
  return at;
}
const U = (l) => (l < 0 ? null : spots[l]);

function source(s, n, list) {
  let src = "";
  for (let i = 0; i < n; i++) src += text(Number(view().getBigUint64((list >>> 0) + 8 * i, true)));
  gl.shaderSource(things[s], src.replace("#version 330 core",
    "#version 300 es\nprecision highp float; precision highp int; precision highp sampler2DShadow;"));
}
function log(s, max, n, out) {
  const b = new TextEncoder().encode(gl.getShaderInfoLog(things[s]) ?? "").slice(0, max - 1);
  bytes(out, b.length).set(b);
  put(n, b.length);
}

const opengl = {
  glViewport: (x, y, w, h) => gl.viewport(x, y, w, h),
  glClearColor: (r, g, b, a) => gl.clearColor(r, g, b, a),
  glClear: (m) => gl.clear(m),
  glEnable: (k) => gl.enable(k),
  glDisable: (k) => gl.disable(k),
  glBlendFunc: (a, b) => gl.blendFunc(a, b),
  glBlendFuncSeparate: (a, b, c, d) => gl.blendFuncSeparate(a, b, c, d),
  glGenerateMipmap: (k) => gl.generateMipmap(k),
  glDepthMask: (on) => gl.depthMask(!!on),
  glCullFace: (f) => gl.cullFace(f),
  glCreateShader: (k) => keep(gl.createShader(k)),
  glShaderSource: source,
  glCompileShader: (s) => gl.compileShader(things[s]),
  glGetShaderiv: (s, k, p) => put(p, Number(gl.getShaderParameter(things[s], k))),
  glGetShaderInfoLog: log,
  glCreateProgram: () => keep(gl.createProgram()),
  glAttachShader: (p, s) => gl.attachShader(things[p], things[s]),
  glLinkProgram: (p) => gl.linkProgram(things[p]),
  glGetProgramiv: (p, k, v) => put(v, Number(gl.getProgramParameter(things[p], k))),
  glUseProgram: (p) => gl.useProgram(things[p]),
  glGetUniformLocation: spot,
  glUniform1i: (l, v) => gl.uniform1i(U(l), v),
  glUniform1f: (l, a) => gl.uniform1f(U(l), a),
  glUniform2f: (l, a, b) => gl.uniform2f(U(l), a, b),
  glUniform3f: (l, a, b, c) => gl.uniform3f(U(l), a, b, c),
  glUniform4f: (l, a, b, c, d) => gl.uniform4f(U(l), a, b, c, d),
  glUniform4fv: (l, n, p) => gl.uniform4fv(U(l), floats(p, n * 4)),
  glUniformMatrix4fv: (l, n, t, p) => gl.uniformMatrix4fv(U(l), !!t, floats(p, n * 16)),
  glGenVertexArrays: gen(() => gl.createVertexArray()),
  glBindVertexArray: (v) => gl.bindVertexArray(things[v]),
  glGenBuffers: gen(() => gl.createBuffer()),
  glBindBuffer: (k, v) => gl.bindBuffer(k, things[v]),
  glBufferData: (k, n, p, usage) => gl.bufferData(k, bytes(p, n), usage),
  glVertexAttribPointer: (i, n, t, norm, stride, at) => gl.vertexAttribPointer(i, n, t, !!norm, stride, Number(at)),
  glEnableVertexAttribArray: (i) => gl.enableVertexAttribArray(i),
  glVertexAttribDivisor: (i, n) => gl.vertexAttribDivisor(i, n),
  glDrawElementsInstanced: (m, n, t, at, count) => gl.drawElementsInstanced(m, n, t, Number(at), count),
  glDrawArrays: (m, first, n) => gl.drawArrays(m, first, n),
  glGenTextures: gen(() => gl.createTexture()),
  glBindTexture: (k, v) => gl.bindTexture(k, things[v]),
  glActiveTexture: (k) => gl.activeTexture(k),
  glTexParameteri: (k, p, v) => gl.texParameteri(k, p, v),
  glTexImage2D: (k, level, inner, w, h, border, f, t, p) =>
    gl.texImage2D(k, level, inner, w, h, border, f, t, p ? bytes(p, w * h * 4) : null),
  glPixelStorei: (k, v) => gl.pixelStorei(k, v),
  glGenFramebuffers: gen(() => gl.createFramebuffer()),
  glBindFramebuffer: (k, v) => gl.bindFramebuffer(k, things[v]),
  glFramebufferTexture2D: (k, a, tt, t, level) => gl.framebufferTexture2D(k, a, tt, things[t], level),
  glCheckFramebufferStatus: (k) => gl.checkFramebufferStatus(k),
  glGenRenderbuffers: gen(() => gl.createRenderbuffer()),
  glBindRenderbuffer: (k, v) => gl.bindRenderbuffer(k, things[v]),
  glRenderbufferStorageMultisample: (k, n, f, w, h) => gl.renderbufferStorageMultisample(k, n, f, w, h),
  glFramebufferRenderbuffer: (k, a, rk, r) => gl.framebufferRenderbuffer(k, a, rk, things[r]),
  glBlitFramebuffer: (...a) => gl.blitFramebuffer(...a),
  glDrawBuffer: (b) => gl.drawBuffers([b]),
  glReadBuffer: (b) => gl.readBuffer(b),
  glReadPixels: (x, y, w, h, f, t, p) => gl.readPixels(x, y, w, h, f, t, bytes(p, w * h * 4)),
  glGetError: () => gl.getError(),
};

// ---------------------------------------------------------------- SDL2 and the save

const sdl = {
  SDL_Init: () => 0,
  SDL_Quit: () => {},
  SDL_GL_SetAttribute: () => 0,
  SDL_CreateWindow: () => 1n,
  SDL_GL_CreateContext: () => 1n,
  SDL_GL_SetSwapInterval: () => 0,
  SDL_GL_SwapWindow: rest,
  SDL_GL_GetDrawableSize: (_, w, h) => { put(w, canvas.width); put(h, canvas.height); },
  SDL_GetWindowSize: (_, w, h) => { put(w, innerWidth); put(h, innerHeight); },
  SDL_SetWindowFullscreen: () => 0,
  SDL_PollEvent: poll,
  // Counted from 1970, because the first reading also seeds the game.
  SDL_GetPerformanceCounter: () => BigInt(Math.round((performance.timeOrigin + performance.now()) * 1000)),
  SDL_GetPerformanceFrequency: () => 1000000n,
  SDL_Delay: () => {},
  SDL_OpenAudioDevice: openAudio,
  SDL_PauseAudioDevice: () => {},
  SDL_GetQueuedAudioSize: queued,
  SDL_QueueAudio: (_, p, n) => queue(p, n),
  SDL_GameControllerOpen: () => 0n,
  SDL_ShowCursor: () => 0,
  SDL_StopTextInput: () => {},
};

// The game reads its save from standard input and writes it to standard output.
let saved = new Uint8Array(), written = "";
function load() {
  try { saved = new TextEncoder().encode(localStorage.getItem(SAVE) ?? ""); } catch (e) { console.warn("no save:", e); }
}
function store() {
  if (!written) return;
  try { localStorage.setItem(SAVE, written); } catch (e) { console.warn("could not save:", e); }
  written = "";
}
/** Calls `f` with each buffer in a WASI list, and returns the sum of what it gives back. */
function each(list, n, f) {
  let total = 0;
  for (let i = 0; i < n; i++) total += f(bytes(view().getUint32(list + 8 * i, true), view().getUint32(list + 8 * i + 4, true)));
  return total;
}
const wasi = {
  fd_read: (fd, list, n, got) => {
    if (fd !== 0) return 8;
    put(got, each(list, n, (b) => { const k = Math.min(b.length, saved.length); b.set(saved.subarray(0, k)); saved = saved.subarray(k); return k; }));
    return 0;
  },
  fd_write: (fd, list, n, wrote) => {
    let out = "";
    put(wrote, each(list, n, (b) => { out += new TextDecoder().decode(b); return b.length; }));
    if (fd === 1) written += out; else console.warn(out.trimEnd());
    return 0;
  },
  proc_exit: (code) => { throw new Error("the game stopped with code " + code); },
  random_get: (p, n) => { crypto.getRandomValues(bytes(p, n)); return 0; },
};
const libc = { getentropy: (p, n) => { crypto.getRandomValues(bytes(p, n)); return 0; } };

// ---------------------------------------------------------------- one frame at a time

// The game loops for ever, which a page can't. Binaryen's Asyncify lets it stop inside SDL_GL_SwapWindow: the stack
// is unwound into `nap`, the browser gets its turn, and the next frame winds it back to carry on from there.
const NAP = 64 * 1024;
let nap = 0, resting = false;

function rest() {
  if (!resting) {
    resting = true;
    view().setInt32(nap, nap + 8, true);
    view().setInt32(nap + 4, nap + NAP, true);
    wasm.asyncify_start_unwind(nap);
  } else {
    resting = false;
    wasm.asyncify_stop_rewind();
  }
}

function frame(now) {
  try {
    pace(now);
    pads();
    wasm.asyncify_start_rewind(nap);
    turn();
  } catch (e) { fail(e); }
}

function turn() {
  wasm._start();
  store();
  if (resting) { wasm.asyncify_stop_unwind(); requestAnimationFrame(frame); }
}

function fail(e) {
  console.error(e);
  say("The game fell off its horse. Reload the page to try again; your town is saved.");
}

canvas.addEventListener("webglcontextlost", () => fail(new Error("the graphics context was lost")));

async function start() {
  if (!gl) return say("Cubedrop needs WebGL 2. Try a newer browser, or turn on hardware acceleration.");
  if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) {
    return say("Cubedrop needs a graphics card that can draw in high dynamic range.");
  }
  load();
  fit();
  addEventListener("resize", fit);
  const module = await WebAssembly.compileStreaming(fetch("cubedrop.wasm"));
  const given = { env: { ...libc, ...opengl, ...sdl }, wasi_snapshot_preview1: wasi };
  // The desktop's file calls are linked in but never reached.
  for (const { module: m, name } of WebAssembly.Module.imports(module)) {
    given[m] ??= {};
    given[m][name] ??= () => { throw new Error("the page has no " + name); };
  }
  wasm = (await WebAssembly.instantiate(module, given)).exports;
  memory = wasm.memory;
  // Room for the sleeping stack, on pages nothing else will be given.
  nap = memory.grow(NAP / 65536) * 65536;
  canvas.focus();
  // Let the browser paint the note before the sprites and sounds are made.
  await new Promise((r) => setTimeout(r, 30));
  turn();
  if (matchMedia("(pointer: coarse) and (hover: none)").matches) {
    say("Cubedrop needs a keyboard or a gamepad.");
    addEventListener("keydown", () => say(""), { once: true });
    addEventListener("gamepadconnected", () => say(""), { once: true });
  } else say("");
}
start().catch(fail);
