/* Óptica Amaru · motor de la presentación
   - Escenario de 1920×1080 escalado a la ventana.
   - Cada escena tiene pasos; cada paso es una función que anima pantallas reales del sistema
     (HTML generado por Django con datos ficticios) cargadas en iframes locales.
   - Retroceder o saltar reconstruye el estado ejecutando los pasos sin animación. */
(() => {
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const norm = t => (t || '').replace(/\s+/g, ' ').trim().toLowerCase();
const PARAMS = new URLSearchParams(location.search);
const CAPTURA = PARAMS.has('captura');
const reducido = () => matchMedia('(prefers-reduced-motion: reduce)').matches || CAPTURA;
const escenario = $('#escenario');
const P = window.PANTALLAS || {};
const REF = window.DEMO_REFS || {};

const BLOQUES = ['Introducción', 'Cliente particular', 'Convenios', 'Empresas', 'Administración', 'Cierre'];

/* ================================================================ estado global */
const E = {
  actual: -1, paso: 0, ocupado: false, saltar: false, cola: null,
  explorando: false, general: false, notas: false, inicioReloj: null,
};

/* ================================================================ ajuste a pantalla */
function ajustar() {
  const k = Math.min(innerWidth / 1920, innerHeight / 1080);
  escenario.style.transform = `translate(-50%,-50%) scale(${k})`;
  E.escala = k;
}
addEventListener('resize', ajustar);
ajustar();

/* ================================================================ búsqueda dentro de una pantalla
   '#id' / '.clase'      → querySelector
   '@texto'              → el elemento más interno visible que contiene el texto
   'css@texto'           → primer elemento css visible cuyo texto contiene el texto
   '...^contenedor'      → sube al ancestro que coincide con el selector */
function visible(e) { return e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; }
function buscar(doc, sel) {
  if (!doc) return null;
  if (sel && sel.nodeType === 1) return sel;
  if (sel.includes('||')) { for (const alt of sel.split('||')) { const r = buscar(doc, alt.trim()); if (r) return r; } return null; }
  if (sel.includes('>>')) { const [a, b] = sel.split('>>'); const cont = buscar(doc, a.trim()); return cont ? buscar(cont, b.trim()) : null; }
  let sube = null;
  if (sel.includes('^')) { [sel, sube] = sel.split('^'); }
  let el = null;
  if (sel.includes('@')) {
    const i = sel.indexOf('@'); const css = sel.slice(0, i); const txt = norm(sel.slice(i + 1));
    const cand = $$(css || (doc.nodeType === 9 ? 'body *' : '*'), doc).filter(e => norm(e.textContent).includes(txt) && visible(e));
    el = css ? cand[0] : (cand.filter(e => !cand.some(o => o !== e && e.contains(o)))[0] || cand[0]);
  } else {
    try { el = $$(sel, doc).find(visible) || doc.querySelector(sel); } catch (_) { el = null; }
  }
  if (el && sube) { try { el = el.closest(sube) || el; } catch (_) { /* selector inválido */ } }
  return el;
}

/* ================================================================ Marco: navegador / teléfono con pantallas reales */
class Marco {
  constructor(fig, opciones = {}) {
    this.fig = fig;
    this.claves = (fig.dataset.pantallas || '').split(',').filter(Boolean);
    this.ancho = +(fig.dataset.ancho || 1440);
    this.interactivo = !!opciones.interactivo;
    fig.innerHTML = `<div class="barra"><i></i><i></i><i></i><span class="url"></span><span class="chip-demo">Datos ficticios</span></div>
      <div class="ventana"><div class="lienzo"></div><div class="capa-mover"></div><div class="visor"></div>
      <svg class="cursor" viewBox="0 0 24 24"><use href="#i-cursor"/></svg></div>`;
    this.ventana = $('.ventana', fig); this.lienzo = $('.lienzo', fig);
    this.visorEl = $('.visor', fig); this.cursorEl = $('.cursor', fig); this.url = $('.url', fig);
    this.frames = {}; this.promesas = {}; this.sucios = new Set();
    this.actual = null; this.cam = { x: 0, y: 0, s: 1 };
  }
  get Vw() { return this.ventana.clientWidth; }
  get Vh() { return this.ventana.clientHeight; }
  s0() { return this.Vw / this.ancho; }
  doc(k = this.actual) { const f = this.frames[k]; return f && f.contentDocument; }
  win(k = this.actual) { const f = this.frames[k]; return f && f.contentWindow; }

  /* crea (o recarga) el iframe de una pantalla */
  cargar(k, recargar = false) {
    if (!P[k]) { console.warn('Pantalla inexistente', k); return Promise.resolve(); }
    if (this.promesas[k] && !recargar) return this.promesas[k];
    let f = this.frames[k];
    if (!f) {
      f = document.createElement('iframe');
      f.className = 'pantalla'; f.tabIndex = -1; f.title = 'Pantalla del sistema: ' + k;
      f.setAttribute('aria-hidden', 'true');
      f.style.width = this.ancho + 'px';
      this.lienzo.appendChild(f); this.frames[k] = f;
    }
    f.style.height = Math.ceil((this.Vh || 800) / (this.s0() || 1)) + 'px';
    this.promesas[k] = new Promise(res => {
      f.onload = () => { this.preparar(f).then(res); };
      f.srcdoc = P[k].html;
    });
    this.sucios.delete(k);
    return this.promesas[k];
  }
  async preparar(f) {
    const d = f.contentDocument, w = f.contentWindow;
    if (!d) return;
    const st = d.createElement('style');
    st.textContent = `.demo-foco{outline:none!important;border-color:#0b6ba8!important;box-shadow:0 0 0 .25rem rgba(11,107,168,.22)!important}
      html{scroll-behavior:auto!important}*{caret-color:transparent}`;
    d.head.appendChild(st);
    // la copia de demostración no navega ni envía formularios
    d.addEventListener('click', e => {
      const a = e.target.closest('a[href]');
      if (a && !a.getAttribute('href').startsWith('#') && !a.hasAttribute('data-bs-toggle')) {
        e.preventDefault(); if (this.interactivo) aviso('En la copia local los enlaces no navegan. Usa «Sistema en línea» para la versión real.');
      }
    }, true);
    d.addEventListener('submit', e => { e.preventDefault(); if (this.interactivo) aviso('Copia de demostración: el formulario no se envía.'); }, true);
    // las teclas de la presentación siguen funcionando aunque el foco quede dentro de la pantalla
    d.addEventListener('keydown', e => { if (!this.interactivo || e.key === 'Escape') teclado(e); });
    // las confirmaciones del sistema (confirm/alert/prompt) abrirían una ventana del navegador y sacarían de pantalla completa:
    // en la copia de demostración se responden solas como «Aceptar», sin mostrar nada
    try { w.confirm = () => true; w.alert = () => {}; w.prompt = (_m, v) => (v === undefined ? '' : v); } catch (_) { /* nada */ }
    // la firma usa setPointerCapture; con eventos simulados no hay puntero real que capturar
    try {
      const orig = w.Element.prototype.setPointerCapture;
      w.Element.prototype.setPointerCapture = function (id) { try { orig.call(this, id); } catch (_) { /* simulado */ } };
    } catch (_) { /* nada */ }
    try { await Promise.race([d.fonts.ready, sleep(1500)]); } catch (_) { /* nada */ }
    await Promise.all($$('img', d).map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; setTimeout(r, 1500); })));
    this.medir(f);
    setTimeout(() => this.medir(f), 400);
  }
  medir(f) {
    const d = f.contentDocument; if (!d || !d.documentElement) return;
    const min = Math.ceil(this.Vh / this.s0());
    const h = Math.max(min, d.documentElement.scrollHeight, d.body ? d.body.scrollHeight : 0);
    f.style.height = h + 'px';
  }
  async mostrar(k, o = {}) {
    await this.cargar(k);
    const f = this.frames[k];
    Object.values(this.frames).forEach(x => x.classList.toggle('visible', x === f));
    if (o.instantaneo) { f.style.transition = 'none'; requestAnimationFrame(() => (f.style.transition = '')); }
    this.actual = k;
    const info = P[k] || {};
    this.url.textContent = info.correo ? `Correo recibido · ${info.correo.para.join(', ')}` : ('optica-amaru.onrender.com' + acortar(info.ruta || '/'));
    this.ocultarVisor(); this.quitarAnotaciones();
    if (!o.mantenerCamara) this.general(0);
  }
  /* cámara */
  aplicar(c, ms) {
    this.cam = c;
    this.lienzo.style.transition = ms ? `transform ${ms}ms cubic-bezier(.65,0,.35,1)` : 'none';
    this.lienzo.style.transform = `translate(${-c.x * c.s}px,${-c.y * c.s}px) scale(${c.s})`;
  }
  docH() { const f = this.frames[this.actual]; return f ? parseFloat(f.style.height) : this.Vh / this.s0(); }
  general(ms = 900) { this.aplicar({ x: 0, y: 0, s: this.s0() }, ms); }
  rect(sel) {
    if (sel && typeof sel === 'object' && 'w' in sel && 'x' in sel) return sel;
    const el = buscar(this.doc(), sel);
    if (!el) { console.warn('No encontrado:', sel, 'en', this.actual); return null; }
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height, el };
  }
  destino(r, o = {}) {
    const m = o.margen ?? 36, s0 = this.s0();
    let s = o.zoom ? s0 * o.zoom : Math.min(this.Vw / (r.w + 2 * m), this.Vh / (r.h + 2 * m));
    s = clamp(s, o.min ?? s0, o.max ?? s0 * 2.3);
    const vw = this.Vw / s, vh = this.Vh / s;
    let x = r.x + r.w / 2 - vw / 2;
    let y = o.arriba ? r.y - m : r.y + r.h / 2 - vh / 2;
    x = clamp(x, 0, Math.max(0, this.ancho - vw));
    y = clamp(y, 0, Math.max(0, this.docH() - vh));
    return { x, y, s };
  }
  enfocar(sel, o = {}, rapido = false) {
    const r = this.rect(sel); if (!r) return null;
    const c = this.destino(r, o);
    this.aplicar(c, rapido ? 0 : (o.ms ?? 1100));
    if (o.visor !== false) this.visor(r, c, o.pad, rapido); else this.ocultarVisor();
    return r;
  }
  visor(r, c = this.cam, pad = 10, rapido = false) {
    const v = this.visorEl;
    if (rapido) v.style.transition = 'none';
    Object.assign(v.style, {
      left: ((r.x - c.x) * c.s - pad) + 'px', top: ((r.y - c.y) * c.s - pad) + 'px',
      width: (r.w * c.s + 2 * pad) + 'px', height: (r.h * c.s + 2 * pad) + 'px',
    });
    v.classList.add('on');
    if (rapido) requestAnimationFrame(() => (v.style.transition = ''));
  }
  ocultarVisor() { this.visorEl.classList.remove('on'); this.cursorEl.classList.remove('on'); }
  puntoEnVentana(r, fx = .5, fy = .5) { const c = this.cam; return { x: (r.x + r.w * fx - c.x) * c.s, y: (r.y + r.h * fy - c.y) * c.s }; }
  moverCursor(r, fx = .55, fy = .6) {
    const p = this.puntoEnVentana(r, fx, fy);
    Object.assign(this.cursorEl.style, { left: p.x + 'px', top: p.y + 'px' });
    this.cursorEl.classList.add('on');
    return p;
  }
  onda(p) {
    const o = document.createElement('div'); o.className = 'onda';
    o.style.left = p.x + 'px'; o.style.top = p.y + 'px';
    this.ventana.appendChild(o); setTimeout(() => o.remove(), 700);
  }
  anotar(sel, html, lado = 'derecha', rapido = false) {
    const r = this.rect(sel); if (!r) return;
    const c = this.cam;
    const a = document.createElement('div'); a.className = 'anotacion'; a.innerHTML = html;
    this.ventana.appendChild(a);
    const L = (r.x - c.x) * c.s, T = (r.y - c.y) * c.s, W = r.w * c.s, H = r.h * c.s;
    const aw = Math.min(420, a.offsetWidth), ah = a.offsetHeight;
    let x, y;
    if (lado === 'derecha') { x = L + W + 26; y = T + H / 2 - ah / 2; }
    else if (lado === 'izquierda') { x = L - aw - 26; y = T + H / 2 - ah / 2; }
    else if (lado === 'abajo') { x = L + W / 2 - aw / 2; y = T + H + 22; }
    else { x = L + W / 2 - aw / 2; y = T - ah - 22; }
    x = clamp(x, 16, this.Vw - aw - 16); y = clamp(y, 16, this.Vh - ah - 16);
    a.style.left = x + 'px'; a.style.top = y + 'px';
    if (rapido) a.style.transition = 'none';
    requestAnimationFrame(() => a.classList.add('on'));
  }
  quitarAnotaciones() { $$('.anotacion', this.ventana).forEach(a => a.remove()); }
  async reiniciar() {
    this.ocultarVisor(); this.quitarAnotaciones();
    const recargas = [...this.sucios].map(k => this.cargar(k, true));
    await Promise.all(recargas);
    if (this.claves[0]) await this.mostrar(this.claves[0], { instantaneo: true });
  }
}
function acortar(ruta) { return ruta.replace(/[A-Za-z0-9_\-]{30,}/g, m => m.slice(0, 8) + '…'); }

/* ================================================================ contexto de un paso */
class Ctx {
  constructor(esc, rapido) { this.esc = esc; this.rapidoBase = rapido; }
  get r() { return this.rapidoBase || E.saltar || reducido(); }
  m(n) { return this.esc.marcos[n]; }
  async esperar(ms) { if (this.r) return; const fin = performance.now() + ms; while (performance.now() < fin) { if (E.saltar) return; await sleep(Math.min(40, fin - performance.now())); } }
  on(sel, cls = 'on') { $$(sel, this.esc.el).forEach(e => e.classList.add(cls)); }
  off(sel, cls = 'on') { $$(sel, this.esc.el).forEach(e => e.classList.remove(cls)); }
  lista(nombre, i) {
    $$(`[data-lista="${nombre}"] li`, this.esc.el).forEach((li, j) => {
      li.classList.toggle('hecho', j < i); li.classList.toggle('actual', j === i);
    });
  }
  marcarItems(sel, i, todos = false) {
    $$(sel, this.esc.el).forEach((li, j) => { li.classList.toggle('hecho', todos || j < i); li.classList.toggle('actual', !todos && j === i); });
  }
  async ver(marco, k) { await this.m(marco).mostrar(k, { instantaneo: this.r }); if (!this.r) await this.esperar(350); }
  async enfocar(marco, sel, o = {}) { const r = this.m(marco).enfocar(sel, o, this.r); await this.esperar(o.espera ?? 1150); return r; }
  general(marco) { this.m(marco).ocultarVisor(); this.m(marco).general(this.r ? 0 : 900); return this.esperar(900); }
  anotar(marco, sel, html, lado) { this.m(marco).anotar(sel, html, lado, this.r); return this.esperar(300); }
  async clic(marco, sel, o = {}) {
    const M = this.m(marco), r = M.rect(sel); if (!r) return;
    if (o.enfocar !== false) { M.enfocar(r, o, this.r); await this.esperar(o.esperaFoco ?? 900); }
    if (!this.r) { const p = M.moverCursor(r); await this.esperar(750); M.onda(p); await this.esperar(200); }
    if (o.disparar !== false) { r.el.click(); M.sucios.add(M.actual); }
    await this.esperar(350);
  }
  async escribir(marco, sel, texto, o = {}) {
    const M = this.m(marco), r = M.rect(sel); if (!r) return;
    if (o.enfocar !== false) { M.enfocar(r, o, this.r); await this.esperar(o.esperaFoco ?? 850); }
    const el = r.el, w = M.win();
    el.classList.add('demo-foco'); M.sucios.add(M.actual);
    const disparar = () => el.dispatchEvent(new w.Event('input', { bubbles: true }));
    el.value = '';
    if (this.r) { el.value = texto; disparar(); }
    else for (const ch of texto) {
      if (E.saltar) { el.value = texto; disparar(); break; }
      el.value += ch; disparar(); await sleep(o.vel ?? 55);
    }
    el.dispatchEvent(new w.Event('change', { bubbles: true }));
    if (o.blur !== false) { el.dispatchEvent(new w.FocusEvent('blur')); }
    if (!o.mantenerFoco) setTimeout(() => el.classList.remove('demo-foco'), this.r ? 0 : 600);
    await this.esperar(250);
  }
  valor(marco, sel, v) {
    const M = this.m(marco), el = buscar(M.doc(), sel); if (!el) return;
    el.value = v; el.dispatchEvent(new (M.win().Event)('change', { bubbles: true })); el.dispatchEvent(new (M.win().Event)('input', { bubbles: true }));
    M.sucios.add(M.actual);
  }
  marcar(marco, sel, estado = true) {
    const M = this.m(marco), el = buscar(M.doc(), sel); if (!el) return;
    if (el.checked !== estado) el.click();
    M.sucios.add(M.actual);
  }
  archivo(marco, sel, nombre) {
    const M = this.m(marco), el = buscar(M.doc(), sel), w = M.win(); if (!el) return;
    try {
      const dt = new w.DataTransfer();
      dt.items.add(new w.File([new Uint8Array([137, 80, 78, 71])], nombre, { type: 'image/png' }));
      el.files = dt.files; el.dispatchEvent(new w.Event('change', { bubbles: true }));
    } catch (_) { /* navegadores sin DataTransfer */ }
    M.sucios.add(M.actual);
  }
  async firmar(marco, sel, semilla = 1) {
    const M = this.m(marco), r = M.rect(sel); if (!r) return;
    const w = M.win(), el = r.el;
    const puntos = trazoFirma(semilla);
    const ev = (tipo, p) => el.dispatchEvent(new w.PointerEvent(tipo, {
      bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: tipo === 'pointerup' ? 0 : 1,
      clientX: r.x + p[0] * r.w, clientY: r.y + p[1] * r.h,
    }));
    M.sucios.add(M.actual);
    for (const trazo of puntos) {
      ev('pointerdown', trazo[0]);
      for (let i = 1; i < trazo.length; i++) {
        ev('pointermove', trazo[i]);
        if (!this.r && i % 3 === 0) {
          const q = M.puntoEnVentana(r, trazo[i][0], trazo[i][1]);
          Object.assign(M.cursorEl.style, { transition: 'none', left: q.x + 'px', top: q.y + 'px' });
          M.cursorEl.classList.add('on');
          await sleep(14);
        }
      }
      ev('pointerup', trazo[trazo.length - 1]);
    }
    M.cursorEl.style.transition = '';
    await this.esperar(300);
  }
  riel(cfg) { aplicarRiel(cfg); }
}

/* firma ficticia: dos trazos en coordenadas relativas al lienzo */
function trazoFirma(sem = 1) {
  const t1 = [], t2 = [];
  for (let i = 0; i <= 90; i++) {
    const t = i / 90;
    t1.push([.10 + t * .62, .55 - .22 * Math.sin(t * 8.5 + sem) * (1 - t * .35) - .09 * Math.sin(t * 21 + sem * 2)]);
  }
  for (let i = 0; i <= 24; i++) { const t = i / 24; t2.push([.16 + t * .66, .78 - .03 * t]); }
  return [t1, t2];
}

/* ================================================================ riel del recorrido */
const RIEL = $('#riel');
function aplicarRiel(cfg) {
  if (!cfg) { RIEL.classList.remove('on'); return; }
  RIEL.classList.add('on');
  RIEL.classList.toggle('oscuro', !!cfg.oscuro);
  RIEL.classList.toggle('neutro', !!cfg.neutro);
  RIEL.style.setProperty('--rc', cfg.color || 'var(--azul)');
  const nodos = $$('.nodo', RIEL);
  const act = new Set(cfg.activos || []);
  nodos.forEach((n, i) => {
    const k = n.dataset.k;
    n.classList.toggle('act', act.has(k));
    const sig = nodos[i + 1];
    n.classList.toggle('sig', act.has(k) && sig && act.has(sig.dataset.k));
    $('small', n).textContent = (cfg.variantes && cfg.variantes[k]) || '';
  });
}
const C_PART = 'var(--azul)', C_CONV = 'var(--verde)', C_EMP = 'var(--naranja)', C_GES = 'var(--azul-o)';

/* ================================================================ ESCENAS */
const ESCENAS = [
/* 1 */ {
  id: 'portada', b: 0, t: 'Portada', dur: 20, oscuro: true,
  notas: ['[Integrante 1] saluda a la clienta y a la profesora y presenta al equipo: nombre y rol de cada uno.', 'Una frase: «Construimos Óptica Amaru, la plataforma web de una óptica real de Calama».', 'Avanzar sin detenerse.'],
  pasos: [async c => { c.on('[data-entra]'); c.on('h1'); c.on('#iris'); }],
},
/* 2 */ {
  id: 'problema', b: 0, t: 'Lo que necesitaba la óptica', dur: 45,
  notas: ['Hablar de la óptica, no de problemas generales.', 'Convenios en papel, recetas en fotos, transferencias por distintos medios, pedidos de empresas en planillas.', 'Nombrar dos o tres tarjetas, no leerlas todas.', 'Cerrar con la consecuencia: más tiempo respondiendo «¿en qué va mi pedido?» y datos personales difíciles de proteger.'],
  pasos: [
    async c => { c.on('[data-entra]'); await c.esperar(320); const fr = $$('.frag', c.esc.el); for (let i = 0; i < fr.length; i++) { fr[i].classList.add('on'); await c.esperar(170); } },
    async c => { c.on('[data-entra]'); c.on('.frag'); c.on('.fragmentos', 'dispersa'); await c.esperar(300); c.on('.consecuencia'); },
  ],
},
/* 3 */ {
  id: 'propuesta', b: 0, t: 'Qué es Óptica Amaru', dur: 70, riel: { neutro: true, activos: [] },
  notas: ['Qué es: una plataforma web para pedir, pagar, seguir, entregar y garantizar lentes.', 'Quiénes la usan: clientes particulares, beneficiarios de convenios, empresas y el personal de la óptica.', 'Cómo acceden: el sitio público se usa con RUT y un código, sin crear cuentas; el personal entra al panel con su usuario y rol.', 'No hablar de tecnología aquí.'],
  pasos: [
    async c => { c.on('[data-entra]'); $('#hub', c.esc.el).classList.add('on1'); await c.esperar(900); },
    async c => { const h = $('#hub', c.esc.el); h.classList.add('on1', 'on2'); await c.esperar(1600); },
    async c => {
      const h = $('#hub', c.esc.el); h.classList.add('on1', 'on2', 'acc-publico'); h.classList.remove('acc-panel');
      c.on('.entrega'); c.on('.entrega', 'solo-publico'); c.on('[data-acceso="publico"]', 'activo'); c.off('[data-acceso="panel"]', 'activo');
    },
    async c => {
      const h = $('#hub', c.esc.el); h.classList.add('on1', 'on2', 'acc-panel'); h.classList.remove('acc-publico');
      c.on('.entrega'); c.off('.entrega', 'solo-publico'); c.off('[data-acceso="publico"]', 'activo'); c.on('[data-acceso="panel"]', 'activo');
      c.riel({ neutro: false, activos: ['necesidad', 'solicitud', 'gestion', 'seguimiento', 'pago', 'entrega', 'garantia'], color: 'var(--tinta)' });
    },
  ],
},
/* 4 · transición al sistema real */ {
  id: 'envivo', b: 0, t: 'Transición a la demostración', dur: 15, oscuro: true, riel: null,
  notas: ['Decir: «Ahora veamos cómo funciona Óptica Amaru en la práctica».', '→ comienza la demostración integrada con el catálogo (escena 5).', 'El recorrido de la derecha abre cualquier módulo con un clic; V vuelve a esta escena.', 'Opcional: «Abrir el sistema real» o tecla S abre el sitio publicado en otra pestaña. Para volver: Alt + Tab (Windows) o Cmd + Tab (Mac).'],
  pasos: [
    async c => { c.on('#lente-vivo'); c.on('.vivo-titulo'); c.on('[data-entra]'); await c.esperar(1200); },
    async c => { c.on('#lente-vivo'); c.on('.vivo-titulo'); c.on('[data-entra]'); c.on('#lente-vivo', 'atras'); c.on('#recorrido'); c.on('#vivo-volver'); },
  ],
},
/* 4 */ {
  id: 'catalogo', b: 1, t: 'Inicio y catálogo', dur: 50, riel: { activos: ['necesidad'], color: C_PART, variantes: { necesidad: 'Elegir un lente' } },
  notas: ['Portada real del sistema: banner administrable y accesos directos.', 'Catálogo por tipo de lente, con cantidad de modelos.', 'Cada lente muestra precio y meses de garantía (los define la óptica).', 'El botón «Solicitar» lleva al formulario con el lente ya elegido.'],
  explorar: ['inicio', 'catalogo'],
  pasos: [
    async c => { c.lista('cat', 0); await c.enfocar('cat', '.portada', { margen: 30, espera: 900 }); },
    async c => { c.lista('cat', 0); await c.enfocar('cat', '.row.g-3.mt-4', { margen: 24 }); },
    async c => { c.lista('cat', 1); await c.ver('cat', 'catalogo'); await c.enfocar('cat', '@Catálogos por tipo de lente^section', { margen: 24 }); },
    async c => { c.lista('cat', 2); await c.enfocar('cat', '.producto-card@Lente de seguridad Clear', { margen: 30, max: 1.6 }); },
    async c => {
      c.lista('cat', 3);
      await c.clic('cat', '.producto-card@Lente de seguridad Clear >> a@Solicitar', { enfocar: false, disparar: false });
      c.on('[data-nota]');
    },
  ],
},
/* 5 */ {
  id: 'solicitud', b: 1, t: 'Solicitud particular', dur: 95, riel: { activos: ['solicitud'], color: C_PART, variantes: { solicitud: 'Formulario en 3 pasos' } },
  notas: ['Arriba la persona elige para quién es el pedido: particular, empresa o convenio.', 'RUT: el dígito verificador se revisa al escribir y otra vez en el servidor.', 'Si llega desde el catálogo, el lente ya viene elegido; si no, describe el marco que busca.', 'Sin receta: marca «No tengo receta vigente»; se envía igual y puede pedir hora.', 'Tratamientos: son preferencias, la óptica confirma valor y disponibilidad.', 'Sin consentimiento el formulario no se envía.'],
  explorar: ['solicitar', 'solicitar_libre', 'creada'],
  pasos: [
    async c => { c.lista('sol', -1); await c.enfocar('sol', '@¿Para quién es este pedido?^.tarjeta', { margen: 24 }); },
    async c => {
      c.lista('sol', 1);
      await c.escribir('sol', '#id_rut', '123456784', { margen: 120, max: 1.6, blur: false });
      await c.esperar(1300);
      await c.escribir('sol', '#id_rut', '123456785', { enfocar: false, blur: false });
      await c.esperar(900);
    },
    async c => {
      c.lista('sol', 0);
      await c.enfocar('sol', '@Tus datos^.tarjeta', { margen: 20, espera: 700 });
      await c.escribir('sol', '#id_nombre', 'Camila Fuentes Ejemplo', { enfocar: false, vel: 35 });
      c.marcar('sol', '#id_contacto_0');
      await c.escribir('sol', '#id_telefono', '+56 9 0000 0001', { enfocar: false, vel: 35 });
      await c.escribir('sol', '#id_email', 'camila@example.com', { enfocar: false, vel: 30 });
    },
    async c => {
      c.lista('sol', 2);
      await c.enfocar('sol', '.producto-seleccionado', { margen: 30, max: 1.5 });
      if (!c.r) await c.esperar(700);
      c.lista('sol', 3);
      await c.enfocar('sol', '#id_tipo_0^.mb-3', { margen: 24, max: 1.35, espera: 900 });
      await c.clic('sol', '#id_tipo_5^label', { enfocar: false });
    },
    async c => {
      c.lista('sol', 4);
      await c.enfocar('sol', '#id_receta', { margen: 150, max: 1.5 });
      c.archivo('sol', '#id_receta', 'receta-ejemplo.png');
      await c.esperar(500);
      c.m('sol').enfocar('#id_sin_receta^label', { margen: 30, max: 1.5 }, c.r);
      await c.esperar(1000);
      await c.anotar('sol', '#id_sin_receta^label', '<b>Sin receta vigente:</b> se marca esta opción y la solicitud se envía igual. La persona puede reservar su examen en «Pedir una hora».', 'abajo');
      c.on('[data-nota]');
    },
    async c => {
      c.lista('sol', 5);
      c.m('sol').quitarAnotaciones();
      await c.enfocar('sol', '#id_filtro_azul^.mb-3', { margen: 20, max: 1.4, espera: 900 });
      await c.clic('sol', '#id_filtro_azul', { enfocar: false });
      c.lista('sol', 6);
      await c.clic('sol', '#id_tratamientos_1', { enfocar: false });
      c.lista('sol', 7);
      await c.escribir('sol', '#id_indicaciones', 'Uso en faena, turnos 7x7', { margen: 30, max: 1.4, vel: 40 });
    },
    async c => {
      c.lista('sol', 8);
      await c.enfocar('sol', '@Confirmación^.tarjeta', { margen: 20, max: 1.5 });
      await c.clic('sol', '#id_acepta_datos', { enfocar: false });
      c.lista('sol', 9);
      await c.clic('sol', 'button@Enviar solicitud', { enfocar: false });
    },
    async c => {
      c.marcarItems('[data-lista="sol"] li', 10, true);
      await c.ver('sol', 'creada');
      await c.enfocar('sol', '.codigo', { margen: 120, max: 1.8 });
    },
  ],
},
/* 6 */ {
  id: 'seguimiento', b: 1, t: 'Pago, código y seguimiento', dur: 70, riel: { activos: ['seguimiento', 'pago'], color: C_PART, variantes: { pago: 'Transferencia', seguimiento: 'RUT + folio' } },
  notas: ['El folio AMR nace al enviar la solicitud.', 'Pago por transferencia: datos bancarios de la óptica y subida del comprobante (PDF, JPG o PNG; se revisa que el archivo sea válido).', 'El personal confirma o rechaza con motivo; el cliente lo ve en su consulta.', 'La consulta pide RUT + folio; si no coinciden, el mensaje no dice cuál falló.', 'Las seis etapas son las del sistema; al llegar a «Lista para retiro» sale un correo.'],
  explorar: ['creada', 'pago', 'pago_enviado', 'pago_rut', 'estado', 'estado_resultado', 'estado_error'],
  pasos: [
    async c => { marcarPago(c, 'pendiente'); c.marcarItems('#estados-sol li', 0); await c.enfocar('seg', '.codigo', { margen: 100, max: 1.7 }); },
    async c => { marcarPago(c, 'pendiente'); await c.ver('seg', 'pago'); await c.enfocar('seg', '#bloque-datos-bancarios', { margen: 24, max: 1.35 }); },
    async c => {
      marcarPago(c, 'pendiente');
      await c.enfocar('seg', '#id_comprobante^form', { margen: 24, max: 1.35 });
      c.archivo('seg', '#id_comprobante', 'comprobante-ejemplo.pdf');
      c.valor('seg', '#id_fecha_transferencia', REF.hoy || '2026-12-19');
      await c.esperar(400);
    },
    async c => { marcarPago(c, 'enviado'); await c.ver('seg', 'pago_enviado'); await c.enfocar('seg', '.alert', { margen: 60, max: 1.5 }); },
    async c => {
      marcarPago(c, 'confirmado');
      await c.ver('seg', 'estado');
      await c.escribir('seg', '#id_rut', '123456785', { margen: 60, max: 1.4, vel: 45 });
      await c.escribir('seg', '#id_folio', REF.folio || 'AMR-', { enfocar: false, vel: 45 });
      await c.clic('seg', 'button@Ver mi solicitud', { enfocar: false, disparar: false });
    },
    async c => {
      marcarPago(c, 'confirmado'); c.marcarItems('#estados-sol li', 2);
      await c.ver('seg', 'estado_resultado');
      await c.enfocar('seg', '.linea^.tarjeta || .tarjeta@Hola', { margen: 16 });
      c.on('[data-nota]');
    },
  ],
},
/* 7 */ {
  id: 'horas', b: 1, t: 'Reserva de horas', dur: 60, riel: { activos: ['necesidad', 'gestion'], color: C_PART, variantes: { necesidad: 'Examen visual', gestion: 'Agenda' } },
  notas: ['Reserva desde el celular: elige fecha y ve qué horas están libres, tomadas o pasadas.', 'Datos + consentimiento; el sistema vuelve a comprobar el cupo al confirmar.', 'Para cancelar: RUT + código de la reserva (no se puede cancelar una hora pasada).', 'El personal ve todo en el calendario (FullCalendar): mes, semana, día y lista; puede arrastrar una cita a otro bloque libre.', 'El horario semanal lo edita administración porque cambia seguido.'],
  explorar: ['pedir_hora', 'cita_creada', 'cancelar_hora', 'cancelar_hora_encontrada', 'calendario', 'panel_horario'],
  pasos: [
    async c => { c.lista('hora', 0); await c.enfocar('tel', '#fecha-hora', { margen: 10, espera: 400 }); await c.enfocar('cal', '.fc', { margen: 70, arriba: true, visor: false, espera: 200 }); },
    async c => { c.lista('hora', 1); await c.enfocar('tel', '@Detalles de tu atención^.tarjeta', { margen: 10, arriba: true }); },
    async c => { c.lista('hora', 2); await c.ver('tel', 'cita_creada'); await c.enfocar('tel', '@Código^.tarjeta || .tarjeta', { margen: 10 }); },
    async c => { c.lista('hora', 2); await c.ver('tel', 'cancelar_hora_encontrada'); await c.enfocar('tel', 'button@Confirmar cancelación', { margen: 160 }); },
    async c => {
      c.lista('hora', 3);
      await agrandarCalendario(c);
      await c.clic('cal', '.fc-timeGridWeek-button', { margen: 60, max: 1.6 });
      await c.esperar(500);
      await c.enfocar('cal', '.fc-timegrid-body || .fc-view-harness', { margen: 4, visor: false, max: 1.3 });
    },
    async c => { c.lista('hora', 4); await agrandarCalendario(c); await c.ver('cal', 'panel_horario'); await c.enfocar('cal', 'main', { margen: 0, visor: false, arriba: true }); c.on('[data-nota]'); },
  ],
},
/* 8 */ {
  id: 'convenios', b: 2, t: 'Convenios digitales', dur: 85, riel: { activos: ['solicitud', 'gestion', 'pago'], color: C_CONV, variantes: { gestion: 'Verificación', pago: 'Planilla' } },
  notas: ['Convenios vigentes con su modalidad de verificación.', 'Al entrar por un convenio, el catálogo muestra solo los lentes permitidos.', 'Todos los convenios pagan por planilla: la persona elige cuotas y firma en pantalla.', 'La institución recibe un enlace único (vence; se guarda como hash): confirma y deja nombre y cargo.', 'Explicar las tres modalidades sin mezclarlas. El padrón no reemplaza la autorización cuando hay descuento.', 'Al confirmarse, el sistema emite la autorización AUT con QR.'],
  explorar: ['convenios', 'catalogo_convenio', 'solicitar_convenio', 'convenio_creada', 'correo_verificacion', 'verificacion_externa', 'verificacion_ok', 'portal_detalle_autorizada', 'panel_padron', 'panel_convenio_revision_interna'],
  pasos: [
    async c => { pasosConv(c, 1); await c.enfocar('conv', '@Convenio Sindicato Ejemplo^.tarjeta || @Convenio Sindicato Ejemplo^.card', { margen: 24, max: 1.4 }); },
    async c => { pasosConv(c, 3); await c.ver('conv', 'catalogo_convenio'); await c.enfocar('conv', '@Estás eligiendo^div || .alert', { margen: 30, max: 1.4 }); },
    async c => {
      pasosConv(c, 5);
      await c.ver('conv', 'solicitar_convenio');
      await c.enfocar('conv', '@Lente que elegiste^.border || @Lente que elegiste^div', { margen: 30, max: 1.4, espera: 800 });
      await c.escribir('conv', '#id_rut', '666666666', { margen: 140, max: 1.4, vel: 40 });
      await c.escribir('conv', '#id_nombre', 'Tomás Herrera Ejemplo', { enfocar: false, vel: 30 });
    },
    async c => {
      pasosConv(c, 6);
      await c.enfocar('conv', '@Pago por planilla en cuotas^div || #id_num_cuotas', { margen: 20, max: 1.35 });
      c.valor('conv', '#id_num_cuotas', '3');
      await c.esperar(500);
      await c.enfocar('conv', '#resumen-cuotas', { margen: 80, max: 1.6, espera: 900 });
      await c.enfocar('conv', '#lienzo-firma', { margen: 30, max: 1.35, espera: 700 });
      await c.firmar('conv', '#lienzo-firma', 2);
      c.marcar('conv', 'input[name=acepta_descuento]'); c.marcar('conv', 'input[name=acepta_datos]');
    },
    async c => { pasosConv(c, 7); await c.ver('conv', 'convenio_creada'); await c.enfocar('conv', '.codigo || @CNV-', { margen: 110, max: 1.7 }); },
    async c => { pasosConv(c, 8); c.on('#modalidades'); $('#carriles', c.esc.el).style.opacity = .0; await c.esperar(400); },
    async c => {
      pasosConv(c, 8); c.off('#modalidades'); $('#carriles', c.esc.el).style.opacity = '';
      await c.ver('conv', 'correo_verificacion'); await c.enfocar('conv', 'body > div, table', { margen: 10, max: 1.2, visor: false, arriba: true });
    },
    async c => {
      pasosConv(c, 8);
      await c.ver('conv', 'verificacion_externa');
      await c.enfocar('conv', 'form', { margen: 20, max: 1.3 });
    },
    async c => { pasosConv(c, 10); await c.ver('conv', 'portal_detalle_autorizada'); await c.enfocar('conv', 'svg[aria-label="Código QR de autorización"]^.tarjeta', { margen: 20, max: 1.5 }); },
  ],
},
/* 9 */ {
  id: 'qr', b: 2, t: 'Autorización y retiro con QR', dur: 60, riel: { activos: ['seguimiento', 'entrega'], color: C_CONV, variantes: { entrega: 'Retiro con QR', seguimiento: 'Portal' } },
  notas: ['El beneficiario ve su autorización AUT y el QR en su portal (RUT + código CNV).', 'El QR solo trae un enlace con un código aleatorio; no expone datos personales.', 'El personal lo lee y el sistema revisa: autorización vigente y pedido «Lista para retiro».', 'Se registra nombre, RUT y firma de quien retira; la autorización pasa a «Utilizada» y nace la garantía.', 'Si el QR no corresponde, el sistema explica por qué no se puede entregar.'],
  explorar: ['portal_detalle_lista', 'panel_qr_lista', 'panel_qr_entregada', 'panel_qr_no_lista', 'panel_retiros', 'panel_convenio_detalle'],
  pasos: [
    async c => {
      await prepararQR(c);
      await c.enfocar('qrtel', 'svg[aria-label="Código QR de autorización"]^.tarjeta', { margen: 8 });
      $('#qr-grande', c.esc.el).classList.add('on');
      await c.esperar(1200);
    },
    async c => { await prepararQR(c); $('#qr-grande', c.esc.el).classList.add('on'); c.on('#qr-explica'); },
    async c => {
      await prepararQR(c); $('#qr-grande', c.esc.el).classList.add('on'); c.on('#qr-explica');
      $('.lamina', c.esc.el).classList.add('escaneando');
      await c.esperar(1500);
      await c.enfocar('qrpanel', 'table', { margen: 20, max: 1.3 });
    },
    async c => {
      await prepararQR(c); $('#qr-grande', c.esc.el).classList.add('on'); c.on('#qr-explica');
      await c.escribir('qrpanel', '#id_receptor_rut', '666666666', { margen: 60, max: 1.3, vel: 40 });
      await c.enfocar('qrpanel', 'canvas', { margen: 24, max: 1.3, espera: 700 });
      await c.firmar('qrpanel', 'canvas', 4);
      await c.clic('qrpanel', 'button@Confirmar y registrar entrega', { margen: 40, max: 1.3 });
      await c.ver('qrpanel', 'panel_qr_entregada');
      await c.enfocar('qrpanel', 'img[alt*="Firma de"]^table || .alert', { margen: 30, max: 1.5 });
    },
    async c => {
      $('#qr-grande', c.esc.el).style.opacity = 0; $('#qr-bloqueos', c.esc.el).style.opacity = 1;
      $('[data-marco="qrtel"]', c.esc.el).classList.add('oculto');
      await c.ver('qrpanel', 'panel_qr_no_lista');
      await c.enfocar('qrpanel', '@aún no está listo', { margen: 40, max: 1.3 });
    },
  ],
},
/* 10 */ {
  id: 'empresas', b: 3, t: 'Óptica Amaru para empresas', dur: 80, riel: { activos: ['solicitud', 'pago'], color: C_EMP, variantes: { solicitud: 'Pedido grupal', pago: 'Transferencia' } },
  notas: ['Un pedido EMP con varios trabajadores; cada uno con su lente, tratamientos y forma de entregar la receta.', 'Las cuatro formas de resolver la receta son las del formulario.', 'La empresa ve un enlace privado por trabajador para copiarlo y enviarlo.', 'El trabajador sube su receta desde el celular y da su propio consentimiento.', 'El pago es igual que el particular: transferencia y comprobante.'],
  explorar: ['empresas', 'crear_pedido', 'detalle_pedido', 'pagar_pedido', 'receta_trabajador', 'receta_trabajador_ok', 'detalle_pedido_recetas'],
  pasos: [
    async c => { await c.enfocar('emp', '@¿Cómo funciona?^section || main', { margen: 10, visor: false, arriba: true, espera: 600 }); },
    async c => {
      await c.ver('emp', 'crear_pedido');
      await c.enfocar('emp', '@1. Datos de la empresa^.tarjeta || @1. Datos de la empresa^div', { margen: 20, max: 1.2, espera: 700 });
      await c.escribir('emp', '#id_empresa_nombre', 'Minera Ejemplo SpA', { enfocar: false, vel: 30 });
      await c.escribir('emp', '#id_empresa_rut', '777777777', { enfocar: false, vel: 30 });
      await c.escribir('emp', '#id_contacto_nombre', 'Coordinación de Prevención', { enfocar: false, vel: 22 });
    },
    async c => {
      await c.enfocar('emp', '#btn-agregar-trabajador^.tarjeta || #btn-agregar-trabajador^.card', { margen: 16, zoom: 1, arriba: true, espera: 800 });
      await llenarTrabajadores(c);
    },
    async c => {
      await llenarTrabajadores(c, true);
      await c.enfocar('emp', '.trabajador-fila:nth-of-type(1) select[name=modo_receta]^.trabajador-fila', { margen: 10, max: 1.05, visor: false, espera: 300 });
      const sels = $$('select[name=modo_receta]', c.m('emp').doc());
      for (let i = 0; i < sels.length; i++) {
        const r = c.m('emp').rect(sels[i]);
        if (r) { c.m('emp').enfocar(r, { margen: 260, max: 1.25 }, c.r); }
        $$('.trab', c.esc.el)[i].classList.add('modo');
        await c.esperar(900);
      }
      c.on('[data-nota]');
    },
    async c => { $$('.trab', c.esc.el).forEach(t => t.classList.add('modo')); await c.ver('emp', 'detalle_pedido'); await c.enfocar('emp', '@Copiar enlace privado^table || table', { margen: 16, max: 1.2 }); },
    async c => {
      $$('.trab', c.esc.el).forEach(t => t.classList.add('modo'));
      $('[data-marco="emptel"]', c.esc.el).classList.remove('oculto');
      await c.m('emptel').mostrar('receta_trabajador', { instantaneo: c.r });
      await c.esperar(600);
      await c.general('emptel');
    },
    async c => { $('[data-marco="emptel"]', c.esc.el).classList.add('oculto'); await c.ver('emp', 'pagar_pedido'); await c.enfocar('emp', '#bloque-datos-bancarios || @Datos para transferir', { margen: 20, max: 1.3 }); },
  ],
},
/* 11 */ {
  id: 'gestion-emp', b: 3, t: 'Gestión empresarial', dur: 50, riel: { activos: ['gestion', 'seguimiento'], color: C_EMP, variantes: { gestion: 'Recetas y estados' } },
  notas: ['Lista de pedidos con filtro por estado.', 'En la ficha: pago revisado (quién y cuándo), estado del pedido y una fila por trabajador.', 'La óptica valida cada receta y deja observaciones.', '«Esperando recetas» se actualiza solo según las recetas pendientes.', 'Al entregar con firma se activa una garantía por trabajador.'],
  explorar: ['panel_empresas', 'panel_empresa_detalle', 'panel_empresa_listo', 'panel_empresa_entregado'],
  pasos: [
    async c => { c.marcarItems('#estados-emp li', 1); await c.enfocar('gemp', 'table', { margen: 20, max: 1.3 }); },
    async c => { c.marcarItems('#estados-emp li', 1); await c.ver('gemp', 'panel_empresa_detalle'); await c.enfocar('gemp', '@Estado del pago^.tarjeta || @Estado del pago^div', { margen: 20, max: 1.3 }); },
    async c => { c.marcarItems('#estados-emp li', 1); await c.enfocar('gemp', '@Trabajadores y validación de recetas^.tarjeta || @Trabajadores y validación de recetas^div', { margen: 12, max: 1.15 }); c.on('[data-nota]'); },
    async c => { c.marcarItems('#estados-emp li', 7, true); await c.ver('gemp', 'panel_empresa_entregado'); await c.enfocar('gemp', '@GAR-^table || table', { margen: 14, max: 1.15 }); },
  ],
},
/* 12 */ {
  id: 'operaciones', b: 4, t: 'Centro de operaciones', dur: 60, oscuro: true, riel: null,
  notas: ['Todos los módulos que existen hoy alrededor del panel real.', 'Comprobantes: confirmar o rechazar (el rechazo exige motivo).', 'Roles: Gerencia (superusuaria), Administradora y Asistente de ventas, con grupos y permisos de Django.', 'Las cuentas se desactivan, no se borran.', 'Mismo panel visto por ventas: no ve comprobantes de pago.'],
  explorar: ['panel', 'usuarios', 'crear_usuario', 'panel_ventas', 'usuarios_ventas', 'panel_convenios', 'panel_convenios_gestion', 'panel_garantias', 'agregar_lente', 'banners', 'login'],
  pasos: [
    async c => { dibujarConexiones(c); const ms = $$('.modulo', c.esc.el); for (const m of ms) { m.classList.add('on'); await c.esperar(70); } $('#ops', c.esc.el).classList.add('on'); await c.enfocar('ops', '.row.g-3.my-3 || @Activas^.row', { margen: 30, max: 1.25, visor: false }); },
    async c => { dibujarConexiones(c); $$('.modulo', c.esc.el).forEach(m => m.classList.add('on')); $('#ops', c.esc.el).classList.add('on'); $$('.modulo[data-k="pago"]', c.esc.el).forEach(m => m.classList.add('foco')); await c.enfocar('ops', '@Comprobantes de pago^section || @Revisa las transferencias^div', { margen: 16, max: 1.15 }); },
    async c => {
      dibujarConexiones(c); $$('.modulo', c.esc.el).forEach(m => m.classList.add('on')); $('#ops', c.esc.el).classList.add('on');
      const fig = $('[data-marco="ops"]', c.esc.el); fig.style.transform = 'translateY(-110px) scale(.86)'; $('#ops', c.esc.el).classList.add('dim');
      $('#ops-bajada', c.esc.el).style.opacity = 0;
      await c.ver('ops', 'usuarios'); await c.enfocar('ops', 'table', { margen: 20, max: 1.2, visor: false });
      c.on('#roles');
    },
  ],
},
/* 13 */ {
  id: 'garantias', b: 4, t: 'Entrega digital y garantías', dur: 80, riel: { activos: ['entrega', 'garantia'], color: C_GES, variantes: { entrega: 'Firma en pantalla', garantia: 'Código + RUT' } },
  notas: ['Desde «Lista para retiro» y con pago confirmado: nombre, RUT válido y firma de quien retira.', 'Se guarda la constancia y nace la garantía con los meses del producto.', 'La persona recibe un correo y consulta con su código de compra + RUT (no recibe otro código).', 'Reclamo con motivo, descripción y foto; solo con garantía vigente.', 'El personal resuelve en su panel: aprobado, no cubierto o resuelto.'],
  explorar: ['detalle_lista', 'detalle_entregada', 'correo_garantia', 'garantias', 'garantia_consulta', 'reclamo_form', 'reclamo_ok', 'panel_garantias'],
  pasos: [
    async c => { infoGar(c, 0); c.marcarItems('#linea-pv .h', 0); await c.enfocar('gar', '@Registrar entrega de los lentes^div || @Entrega de los lentes^.tarjeta', { margen: 14, max: 1.6 }); },
    async c => {
      infoGar(c, 0); c.marcarItems('#linea-pv .h', 2);
      await c.escribir('gar', '#id_receptor_rut', '123456785', { margen: 60, max: 1.35, vel: 40 });
      await c.enfocar('gar', 'canvas', { margen: 24, max: 1.35, espera: 700 });
      await c.firmar('gar', 'canvas', 6);
      await c.clic('gar', 'button@Confirmar y registrar entrega', { margen: 40, max: 1.3 });
    },
    async c => { infoGar(c, 1); c.marcarItems('#linea-pv .h', 4); await c.ver('gar', 'detalle_entregada'); await c.enfocar('gar', '@Entrega de los lentes^.tarjeta || img[alt*="Firma de"]^table', { margen: 16, max: 1.2 }); },
    async c => { infoGar(c, 2); c.marcarItems('#linea-pv .h', 5); await c.ver('gar', 'correo_garantia'); await c.enfocar('gar', 'body > div', { margen: 10, max: 1.25, visor: false, arriba: true }); },
    async c => { infoGar(c, 2); c.marcarItems('#linea-pv .h', 5); await c.ver('gar', 'garantia_consulta'); await c.enfocar('gar', 'a@Reclamar garantía^.tarjeta || @GAR-^.tarjeta', { margen: 16, max: 1.25 }); },
    async c => {
      infoGar(c, 3); c.marcarItems('#linea-pv .h', 6); await c.ver('gar', 'reclamo_form');
      await c.enfocar('gar', 'form', { margen: 16, max: 1.2, espera: 800 });
      c.valor('gar', '#id_motivo', 'falla_marco');
      await c.escribir('gar', '#id_descripcion', 'La bisagra derecha quedó suelta después de dos semanas de uso.', { enfocar: false, vel: 22 });
      c.archivo('gar', '#id_evidencia', 'foto-bisagra.jpg');
      await c.clic('gar', 'button@Enviar mi reclamo', { enfocar: false });
      await c.ver('gar', 'reclamo_ok');
      await c.enfocar('gar', '.alert || @REC-', { margen: 40, max: 1.5 });
    },
    async c => { infoGar(c, 3); c.marcarItems('#linea-pv .h', 7); await c.ver('gar', 'panel_garantias'); await c.enfocar('gar', '@REC-^.tarjeta || @REC-^table || @Reclamos^div', { margen: 14, max: 1.15 }); },
  ],
},
/* 14 */ {
  id: 'tecnologia', b: 5, t: 'Tecnología, seguridad y decisiones', dur: 60, riel: null,
  notas: ['Seguridad: consentimiento, RUT revisado y parcialmente oculto, cada rol ve lo suyo, enlaces que vencen.', 'Ley: hoy rige la 19.628; la 21.719 empieza el 15/10/2027. Separar lo que el sistema ya hace de lo que requiere evaluación legal. No decir «cumplimos la ley».', 'Versiones comprobadas en el repositorio (requirements, .python-version y plantillas).', 'Esquema simple: usuario → aplicación → validaciones → datos y servicios → resultado.', 'Decisiones basadas en lo que el proyecto usa; no inventar alternativas evaluadas.', 'Ley: hoy rige la 19.628; la 21.719 se postergó al 15/10/2027. No declarar cumplimiento total.'],
  pasos: [
    async c => { const n = $$('#flujo-tec .n', c.esc.el); for (const x of n) { x.classList.add('on'); await c.esperar(160); } },
    async c => { $$('#flujo-tec .n', c.esc.el).forEach(x => x.classList.add('on')); c.off('[data-panel]'); c.on('[data-panel="decisiones"]'); },
    async c => { $$('#flujo-tec .n', c.esc.el).forEach(x => x.classList.add('on')); c.off('[data-panel]'); c.on('[data-panel="seguridad"]'); },
    async c => { $$('#flujo-tec .n', c.esc.el).forEach(x => x.classList.add('on')); c.off('[data-panel]'); c.on('[data-panel="ley"]'); },
  ],
},
/* 15 */ {
  id: 'cierre', b: 5, t: 'Cierre', dur: 30, oscuro: true, riel: null,
  notas: ['[Integrante a cargo del cierre] lee la frase final con calma.', 'Agradecer a la clienta y a la profesora.', 'Abrir la ronda de preguntas (no cuenta en los 15 minutos). Tener a mano el sistema en línea y la vista general (O).'],
  pasos: [
    async c => { $('#sintesis', c.esc.el).classList.add('on'); },
    async c => { $('#sintesis', c.esc.el).classList.add('on'); c.on('#cierre-firma'); },
    async c => { $('#sintesis', c.esc.el).classList.add('on'); c.on('#cierre-firma'); c.on('#cierre-preguntas'); },
  ],
},
];

/* ---------------------------------------------------------------- ayudas de escenas */
function marcarPago(c, e) {
  $$('#chips-pago span', c.esc.el).forEach(x => x.classList.toggle('act', x.dataset.e === e));
}
function pasosConv(c, n) {
  $$('#carriles li', c.esc.el).forEach(li => { const k = +li.dataset.n; li.classList.toggle('hecho', k < n); li.classList.toggle('actual', k === n); });
  if (n >= 10) $$('#carriles li', c.esc.el).forEach(li => { const k = +li.dataset.n; li.classList.toggle('hecho', k < 10); li.classList.toggle('actual', k === 10); });
}
async function agrandarCalendario(c) {
  const fig = $('[data-marco="cal"]', c.esc.el); if (fig.classList.contains('grande')) return;
  $('[data-marco="tel"]', c.esc.el).classList.add('oculto');
  fig.classList.add('grande');
  fig.style.setProperty('--w', '1262px'); fig.style.setProperty('--h', '848px'); fig.style.top = '0px';
  const M = c.m('cal'); Object.values(M.frames).forEach(f => M.medir(f)); M.general(0);
  await c.esperar(500);
}
function infoGar(c, i) { $$('[data-info]', c.esc.el).forEach(t => t.classList.toggle('on', +t.dataset.info === i)); }
async function prepararQR(c) {
  const M = c.m('qrtel'); await M.cargar('portal_detalle_lista');
  const d = M.doc('portal_detalle_lista'); const svg = d && d.querySelector('svg[aria-label="Código QR de autorización"]');
  const dest = $('#qr-svg', c.esc.el);
  if (svg && !dest.firstChild) { const copia = svg.cloneNode(true); copia.removeAttribute('width'); copia.removeAttribute('height'); dest.appendChild(copia); }
  $('#qr-codigo', c.esc.el).textContent = REF.aut || 'AUT';
  const vig = d && buscar(d, '@Válida hasta');
  $('#qr-vig', c.esc.el).textContent = vig ? vig.textContent.trim() : 'Autorización digital';
}
async function llenarTrabajadores(c, rapido = false) {
  const M = c.m('emp'), d = M.doc();
  const datos = [
    ['Pedro Araya Ejemplo', '111111111', 'Operador de planta', 'Lente de seguridad Pro', 'adjunta_empresa'],
    ['Luisa Campos Ejemplo', '222222222', 'Prevención de riesgos', 'Lente de seguridad Clear', 'enlace_trabajador'],
    ['Andrés Silva Ejemplo', '333333333', 'Mantención', 'Lente de seguridad Pro graduado', 'evaluacion_optica'],
    ['Marta Díaz Ejemplo', '444444444', 'Bodega', 'Lente de seguridad Clear', 'sin_receta'],
  ];
  const btn = d.getElementById('btn-agregar-trabajador');
  while ($$('.trabajador-fila', d).length < datos.length) btn.click();
  M.sucios.add(M.actual);
  const filas = $$('.trabajador-fila', d);
  for (let i = 0; i < datos.length; i++) {
    const f = filas[i], [n, rut, cargo, prod, modo] = datos[i];
    const sel = f.querySelector('select[name=producto_id]');
    const opt = [...sel.options].find(o => o.textContent.includes(prod) && (prod.includes('graduado') || !o.textContent.includes('graduado')));
    if (!rapido && !c.r) { M.enfocar(M.rect(f), { margen: 14, zoom: 1 }, false); $$('.trab', c.esc.el)[i].classList.add('on'); await c.esperar(650); }
    const inN = f.querySelector('input[name=trabajador_nombre]'), inR = f.querySelector('input[name=trabajador_rut]'), inC = f.querySelector('input[name=cargo_area]');
    const w = M.win();
    inN.value = n; inC.value = cargo; inR.value = rut; inR.dispatchEvent(new w.Event('input', { bubbles: true })); inR.dispatchEvent(new w.FocusEvent('blur'));
    if (opt) { sel.value = opt.value; sel.dispatchEvent(new w.Event('change', { bubbles: true })); }
    const sm = f.querySelector('select[name=modo_receta]'); sm.value = modo; sm.dispatchEvent(new w.Event('change', { bubbles: true }));
    $$('.trab', c.esc.el)[i].classList.add('on');
    if (!rapido && !c.r) await c.esperar(500);
  }
  M.medir(M.frames[M.actual]);
}
function dibujarConexiones(c) {
  const svg = $('#ops-lineas', c.esc.el); if (svg.dataset.listo) return;
  const fig = $('[data-marco="ops"]', c.esc.el);
  const F = { x: 460, y: 300, w: 1000, h: 580 };
  fig.style.left = F.x + 'px'; fig.style.top = F.y + 'px';
  let d = '';
  $$('.modulo', c.esc.el).forEach(m => {
    const x = parseFloat(m.style.left), y = parseFloat(m.style.top), w = 250, h = m.offsetHeight || 70;
    if (x < F.x) { const sx = x + w, sy = y + h / 2, ex = F.x, ey = clamp(sy, F.y + 40, F.y + F.h - 40); d += `M${sx} ${sy} C ${sx + 60} ${sy}, ${ex - 60} ${ey}, ${ex} ${ey} `; }
    else if (x > F.x + F.w - 10) { const sx = x, sy = y + h / 2, ex = F.x + F.w, ey = clamp(sy, F.y + 40, F.y + F.h - 40); d += `M${sx} ${sy} C ${sx - 60} ${sy}, ${ex + 60} ${ey}, ${ex} ${ey} `; }
    else { const sx = x + w / 2, sy = y + h, ex = clamp(sx, F.x + 40, F.x + F.w - 40), ey = F.y; d += `M${sx} ${sy} C ${sx} ${sy + 40}, ${ex} ${ey - 40}, ${ex} ${ey} `; }
  });
  svg.innerHTML = `<path d="${d}"/>`; svg.dataset.listo = '1';
}

/* ================================================================ escenas en ejecución */
class Escena {
  constructor(def, i) {
    this.def = def; this.i = i; this.el = $('#esc-' + def.id);
    this.marcos = {};
    $$('[data-marco]', this.el).forEach(f => (this.marcos[f.dataset.marco] = new Marco(f)));
    this.inicial = new Map($$('*', this.el).filter(e => !(e.parentElement && e.parentElement.closest('.marco'))).map(e => [e, [e.getAttribute('class'), e.getAttribute('style')]]));
  }
  async preparar() {
    await Promise.all(Object.values(this.marcos).map(m => m.claves[0] ? m.cargar(m.claves[0]) : 0));
  }
  precargarResto() {
    (async () => { for (const m of Object.values(this.marcos)) for (const k of m.claves) { await m.cargar(k); } })();
  }
  async reiniciar() {
    for (const [e, [cl, st]] of this.inicial) {
      if (cl === null) e.removeAttribute('class'); else if (e.getAttribute('class') !== cl) e.setAttribute('class', cl);
      if (st === null) e.removeAttribute('style'); else if (e.getAttribute('style') !== st) e.setAttribute('style', st);
    }
    await Promise.all(Object.values(this.marcos).map(m => m.reiniciar()));
  }
}
let ESC = [];

/* ================================================================ navegación */
function totalPasos(i) { return ESCENAS[i].pasos.length; }
async function irA(i, paso = 0, animarUltimo = true) {
  i = clamp(i, 0, ESCENAS.length - 1);
  paso = clamp(paso, 0, totalPasos(i) - 1);
  if (E.ocupado) { E.saltar = true; E.cola = [i, paso, animarUltimo]; return; }
  E.ocupado = true; E.saltar = false;
  try {
    const nueva = ESC[i], anterior = E.actual >= 0 ? ESC[E.actual] : null;
    const cambia = !anterior || anterior !== nueva;
    if (cambia) {
      await nueva.preparar();
      await nueva.reiniciar();
      // estado previo al paso (sin animar) antes de mostrar la escena
      for (let p = 0; p < (animarUltimo ? paso : paso + 1); p++) await ESCENAS[i].pasos[p](new Ctx(nueva, true));
      await transicion(anterior, nueva);
      E.actual = i; E.paso = paso; actualizarHUD();
      if (animarUltimo) await ESCENAS[i].pasos[paso](new Ctx(nueva, false));
      nueva.precargarResto();
      gestionarMemoria(i);
    } else if (paso === E.paso + 1 && animarUltimo) {
      E.paso = paso; actualizarHUD();
      await ESCENAS[i].pasos[paso](new Ctx(nueva, false));
    } else {
      await nueva.reiniciar();
      for (let p = 0; p <= paso; p++) await ESCENAS[i].pasos[p](new Ctx(nueva, true));
      E.paso = paso; actualizarHUD();
    }
  } catch (err) { console.error(err); }
  E.ocupado = false; E.saltar = false;
  if (E.cola) { const [a, b, c] = E.cola; E.cola = null; irA(a, b, c); }
}
async function transicion(sal, ent) {
  escenario.classList.toggle('modo-oscuro', !!ent.def.oscuro);
  aplicarRiel(ent.def.riel || null);
  ent.el.classList.add('activa');
  if (!sal) return;
  const dur = reducido() ? 1 : 900;
  if (dur > 1) {
    // la escena nueva entra apenas desplazada y la anterior se retira hacia atrás: sin cortes ni destellos
    ent.el.animate([{ opacity: 0, transform: 'translate3d(0,14px,0) scale(1.015)' }, { opacity: 1, transform: 'none' }], { duration: dur, easing: 'cubic-bezier(.2,.75,.15,1)' });
    const a = sal.el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translate3d(0,-8px,0) scale(.985)' }], { duration: dur * .65, easing: 'cubic-bezier(.55,0,.45,1)', fill: 'forwards' });
    await Promise.race([a.finished, sleep(dur)]);
    a.cancel();
  }
  sal.el.classList.remove('activa');
}
const idx = id => ESCENAS.findIndex(e => e.id === id);
/* escena y paso que siguen al último paso de una escena (la escena 4 salta a la síntesis de datos) */
function destino(i) {
  const d = ESCENAS[i].despues;
  if (d) return [idx(d[0]), d[1]];
  return i + 1 < ESCENAS.length ? [i + 1, 0] : null;
}
function siguiente() {
  if (E.ocupado) { E.saltar = true; return; }
  const dst = destino(E.actual);
  if (E.paso + 1 < totalPasos(E.actual)) irA(E.actual, E.paso + 1);
  else if (dst) irA(dst[0], dst[1]);
  if (!E.inicioReloj) E.inicioReloj = Date.now();
}
function anterior() {
  if (E.paso > 0) irA(E.actual, E.paso - 1, false);
  else if (E.actual > 0) irA(E.actual - 1, totalPasos(E.actual - 1) - 1, false);
}
/* sistema real en una pestaña con nombre: si ya está abierta, se vuelve a ella sin recargarla */
const URL_SISTEMA = 'https://optica-amaru.onrender.com/';
let VS = null;
function abrirSistema() {
  if (VS && !VS.closed) { try { VS.focus(); } catch (_) { /* nada */ } aviso('El sistema ya está abierto en otra pestaña.'); return; }
  VS = window.open(URL_SISTEMA, 'amaru-sistema');
  if (!VS) aviso('El navegador bloqueó la pestaña. Usa el botón «Sistema en línea».');
}
function irRecorrido() { irA(idx('envivo'), totalPasos(idx('envivo')) - 1, false); }
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && VS && E.actual === idx('envivo')) aviso('De vuelta en la presentación: → continúa la demostración · V vuelve al recorrido');
});
/* libera pantallas de escenas lejanas para no cargar todo en memoria */
function gestionarMemoria(i) {
  ESC.forEach((e, j) => {
    if (Math.abs(j - i) > 2) Object.values(e.marcos).forEach(m => { Object.values(m.frames).forEach(f => f.remove()); m.frames = {}; m.promesas = {}; m.actual = null; });
  });
  [i + 1, i - 1].forEach(j => { if (ESC[j]) ESC[j].preparar(); });
}

/* ================================================================ HUD */
function construirProgreso() {
  const nav = $('#progreso');
  BLOQUES.forEach((nombre, b) => {
    const idx = ESCENAS.map((e, i) => e.b === b ? i : -1).filter(i => i >= 0);
    const bt = document.createElement('button');
    bt.type = 'button'; bt.style.setProperty('--n', idx.length); bt.dataset.b = b;
    bt.innerHTML = `<span class="seg">${idx.map(i => `<i data-i="${i}"></i>`).join('')}</span>${nombre}`;
    bt.setAttribute('aria-label', `Ir al bloque ${nombre}`);
    bt.addEventListener('click', e => { e.stopPropagation(); irA(idx[0], 0); });
    nav.appendChild(bt);
  });
}
function actualizarHUD() {
  const i = E.actual, d = ESCENAS[i];
  $$('#progreso button').forEach(bt => bt.classList.toggle('actual', +bt.dataset.b === d.b));
  $$('#progreso .seg i').forEach(s => { const j = +s.dataset.i; s.classList.toggle('pasada', j < i); s.classList.toggle('actual', j === i); });
  $('#contador').textContent = `${String(i + 1).padStart(2, '0')} / ${ESCENAS.length}`;
  $('#num-diapo').textContent = i + 1;
  history.replaceState(null, '', `#${i + 1}${E.paso ? '.' + (E.paso + 1) : ''}`);
  // notas
  $('#notas-titulo').textContent = `${i + 1}. ${d.t}`;
  $('#notas-tiempo').textContent = `${franja(d)} · paso ${E.paso + 1}/${d.pasos.length}`;
  $('#notas-lista').innerHTML = d.notas.map(n => `<li>${n}</li>`).join('');
  $$('#general .tarjeta').forEach(t => t.classList.toggle('actual', +t.dataset.i === i));
  actualizarPresentador();
}
/* ventana del presentador (segunda pantalla): notas, paso y reloj sincronizados */
let VP = null;
function abrirPresentador() {
  VP = window.open('', 'amaru-presentador', 'width=960,height=720');
  if (!VP) { aviso('El navegador bloqueó la ventana. Permite ventanas emergentes para este archivo.'); return; }
  VP.document.open();
  VP.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Notas del presentador · Óptica Amaru</title>
  <style>body{margin:0;font-family:Inter,system-ui,sans-serif;background:#0f1b33;color:#e8eef8;padding:32px 40px}
  h1{font-size:30px;margin:0 0 6px}h2{font-size:18px;color:#ffc89f;margin:0 0 20px;font-weight:600}
  ul{font-size:22px;line-height:1.5;padding-left:24px}li+li{margin-top:8px}
  .fila{display:flex;justify-content:space-between;gap:20px;margin-top:26px;padding-top:18px;border-top:1px solid #2c3d63;font-size:18px;color:#9fb1cf}
  b{color:#fff}.reloj{font-size:44px;font-weight:700;color:#fff;font-variant-numeric:tabular-nums}
  p.ayuda{font-size:15px;color:#7184a6;margin-top:24px}</style></head>
  <body><div id="app"></div><p class="ayuda">Las flechas, la barra espaciadora, O, E y Home/End también funcionan desde esta ventana.</p></body></html>`);
  VP.document.close();
  VP.document.addEventListener('keydown', e => teclado(e));
  actualizarPresentador();
}
function actualizarPresentador() {
  if (!VP || VP.closed || E.actual < 0) return;
  const i = E.actual, d = ESCENAS[i], dst = destino(i), sig = dst && ESCENAS[dst[0]];
  const t = E.inicioReloj ? mmss((Date.now() - E.inicioReloj) / 1000) : '00:00';
  const app = VP.document.getElementById('app'); if (!app) return;
  app.innerHTML = `<h1>${i + 1}. ${d.t}</h1><h2>Paso ${E.paso + 1} de ${d.pasos.length} · ${franja(d)}</h2>
    <ul>${d.notas.map(n => `<li>${n}</li>`).join('')}</ul>
    <div class="fila"><span>Siguiente: <b>${sig ? (dst[0] + 1) + '. ' + sig.t : 'Fin de la presentación'}</b></span><span class="reloj">${t}</span></div>`;
}
/* minuto objetivo de cada escena, acumulado según su duración */
function franja(d) {
  const i = ESCENAS.indexOf(d), ini = ESCENAS.slice(0, i).reduce((a, e) => a + e.dur, 0);
  return `minuto ${mmss(ini)}–${mmss(ini + d.dur)}`;
}
const mmss = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.round(s % 60)).padStart(2, '0')}`;
setInterval(() => { $('#reloj').textContent = E.inicioReloj ? mmss((Date.now() - E.inicioReloj) / 1000) : '00:00'; actualizarPresentador(); }, 1000);
$('#reloj-reiniciar').addEventListener('click', e => { e.stopPropagation(); E.inicioReloj = Date.now(); });

function construirGeneral() {
  const cont = $('#general-bloques');
  const fila = document.createElement('div'); fila.className = 'ir-bloque';
  fila.innerHTML = '<span>Ir al bloque</span>';
  BLOQUES.forEach((nombre, b) => {
    const i0 = ESCENAS.findIndex(e => e.b === b);
    const bt = document.createElement('button'); bt.type = 'button'; bt.textContent = nombre; bt.dataset.b = b;
    bt.addEventListener('click', ev => { ev.stopPropagation(); cerrarGeneral(); irA(i0, 0); });
    fila.appendChild(bt);
  });
  cont.appendChild(fila);
  const rej = document.createElement('div'); rej.className = 'rejilla';
  const grupo = (titulo, nota, filtro) => {
    const h = document.createElement('h3'); h.innerHTML = `${titulo}<small>${nota}</small>`; rej.appendChild(h);
    ESCENAS.forEach((e, i) => {
      if (!filtro(e)) return;
      const t = document.createElement('button'); t.type = 'button'; t.className = 'tarjeta'; t.dataset.i = i; t.dataset.b = e.b;
      t.innerHTML = `<div class="mini" style="background-image:url(assets/miniaturas/escena-${String(i + 1).padStart(2, '0')}.jpg)"></div><span><em>${BLOQUES[e.b]}</em><b>${i + 1}</b>${e.t}<small>${mmss(e.dur)} aprox.</small></span>`;
      t.addEventListener('click', ev => { ev.stopPropagation(); cerrarGeneral(); irA(i, 0); });
      rej.appendChild(t);
    });
  };
  grupo('Introducción', 'portada, necesidades, propuesta y transición', e => e.b === 0);
  grupo('Demostración del sistema', 'pantallas reales de Óptica Amaru generadas con datos ficticios', e => e.b > 0 && e.id !== 'tecnologia' && e.id !== 'cierre');
  grupo('Cierre', 'tecnología, seguridad y conclusión', e => e.id === 'tecnologia' || e.id === 'cierre');
  cont.appendChild(rej);
}
function abrirGeneral() { E.general = true; $('#general').classList.add('on'); const t = $(`#general .tarjeta[data-i="${E.actual}"]`); t && t.focus(); }
function cerrarGeneral() { E.general = false; $('#general').classList.remove('on'); }
function alternarNotas() { E.notas = !E.notas; $('#notas').classList.toggle('on', E.notas); $('[data-accion="notas"]').classList.toggle('activo', E.notas); }
function pantallaCompleta() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => aviso('El navegador no permitió la pantalla completa. Prueba con F11.'));
}
let avisoT;
function aviso(txt) { const a = $('#aviso'); a.textContent = txt; a.classList.add('on'); clearTimeout(avisoT); avisoT = setTimeout(() => a.classList.remove('on'), 2600); }

/* ================================================================ exploración */
const PUNTOS = {
  solicitar: [['Para quién es el pedido', '@¿Para quién es este pedido?^.tarjeta'], ['Validación del RUT', '#id_rut'], ['Lente elegido', '.producto-seleccionado'], ['Tipo de lente', '#id_tipo_0^.mb-3'], ['Receta o «No tengo receta»', '#id_sin_receta^label'], ['Tratamientos', '#id_filtro_azul^.mb-3'], ['Consentimiento y Ley 19.628', '#id_acepta_datos^.mb-3']],
  creada: [['Folio de seguimiento', '.codigo']],
  pago: [['Datos bancarios', '#bloque-datos-bancarios'], ['Subir comprobante', '#id_comprobante^form']],
  estado_resultado: [['Línea de etapas', '.tarjeta@Hola'], ['Estado del pago', '@Estado del pago']],
  catalogo: [['Tipos de lente', '@Catálogos por tipo de lente^section'], ['Tarjeta de producto', '@Lente de seguridad Clear^.card']],
  inicio: [['Portada', '.portada'], ['Accesos', '.row.g-3.mt-4'], ['Lentes destacados', '.mini-catalogo']],
  calendario: [['Contadores', '@Pendientes^.row'], ['Calendario', '.fc']],
  solicitar_convenio: [['Lente elegido', '@Lente que elegiste^div'], ['Cuotas', '#id_num_cuotas'], ['Resumen de cuotas', '#resumen-cuotas'], ['Firma', '#lienzo-firma']],
  verificacion_externa: [['Datos a confirmar', 'table'], ['Respuesta de la institución', 'form']],
  portal_detalle_autorizada: [['Código QR', 'svg[aria-label="Código QR de autorización"]'], ['Seguimiento', '@Seguimiento^div'], ['Historial', '@Historial de movimientos^div']],
  panel_qr_lista: [['Datos verificados', 'table'], ['Firma de quien retira', 'canvas']],
  crear_pedido: [['Datos de la empresa', '#id_empresa_nombre'], ['Trabajadores', '#btn-agregar-trabajador'], ['Forma de entregar la receta', 'select[name=modo_receta]']],
  detalle_pedido: [['Enlaces privados', '@Copiar enlace privado']],
  panel_empresa_detalle: [['Pago', '@Estado del pago'], ['Trabajadores y recetas', '@Trabajadores y validación de recetas']],
  panel: [['Indicadores', '@Activas^.row'], ['Solicitudes', 'table'], ['Comprobantes de pago', '@Comprobantes de pago']],
  usuarios: [['Usuarios y roles', 'table']],
  detalle_lista: [['Cambio de estado', '@Cambiar estado'], ['Entrega con firma', 'canvas']],
  garantia_consulta: [['Garantía', '@GAR-']],
  panel_garantias: [['Reclamos', '@REC-']],
};
const EXP = { marco: null, claves: [], herramienta: 'interactuar' };
function abrirExplorador() {
  const d = ESCENAS[E.actual];
  let claves = d.explorar || [];
  if (!claves.length) claves = [...new Set(Object.values(ESC[E.actual].marcos).flatMap(m => m.claves))];
  if (!claves.length) { aviso('Esta escena no tiene pantallas del sistema para explorar.'); return; }
  E.explorando = true; $('#explorador').classList.add('on');
  const fig = $('#exp-marco'); fig.dataset.pantallas = claves.join(',');
  EXP.marco = new Marco(fig, { interactivo: true }); EXP.claves = claves;
  fig.classList.add('interactuar'); fig.classList.remove('mover'); EXP.herramienta = 'interactuar';
  $$('#explorador .herr [data-h]').forEach(b => b.classList.toggle('sel', b.dataset.h === 'interactuar'));
  const visible = Object.values(ESC[E.actual].marcos).map(m => m.actual).find(k => claves.includes(k));
  const pest = $('#exp-pestanas'); pest.innerHTML = '';
  claves.forEach(k => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = nombrePantalla(k); b.dataset.k = k;
    b.addEventListener('click', () => verExp(k)); pest.appendChild(b);
  });
  conectarExplorador();
  verExp(visible || claves[0]);
}
function nombrePantalla(k) {
  const n = { inicio: 'Inicio', catalogo: 'Catálogo', solicitar: 'Solicitud', solicitar_libre: 'Solicitud sin producto', creada: 'Folio', pago: 'Pago', pago_enviado: 'Comprobante enviado', pago_rut: 'Pago: verificación RUT', estado: 'Consulta', estado_resultado: 'Etapas', estado_error: 'Datos que no coinciden', pedir_hora: 'Pedir hora', cita_creada: 'Reserva creada', cancelar_hora: 'Cancelar hora', cancelar_hora_encontrada: 'Reserva encontrada', calendario: 'Calendario', panel_horario: 'Horario', convenios: 'Convenios', catalogo_convenio: 'Catálogo del convenio', solicitar_convenio: 'Solicitud de convenio', convenio_creada: 'Código CNV', correo_verificacion: 'Correo a la institución', verificacion_externa: 'Verificación externa', verificacion_ok: 'Verificación registrada', portal_detalle_autorizada: 'Portal: autorizada', portal_detalle_lista: 'Portal: lista para retiro', panel_padron: 'Padrón interno', panel_convenio_revision_interna: 'Revisión interna', panel_qr_lista: 'QR: entrega', panel_qr_entregada: 'QR: utilizada', panel_qr_no_lista: 'QR: aún no lista', panel_retiros: 'Retiros', panel_convenio_detalle: 'Detalle del convenio', empresas: 'Empresas', crear_pedido: 'Nuevo pedido', detalle_pedido: 'Pedido EMP', pagar_pedido: 'Pago del pedido', receta_trabajador: 'Receta del trabajador', receta_trabajador_ok: 'Receta recibida', detalle_pedido_recetas: 'Pedido con recetas', panel_empresas: 'Pedidos', panel_empresa_detalle: 'Ficha del pedido', panel_empresa_listo: 'Listo para retiro', panel_empresa_entregado: 'Pedido entregado', panel: 'Panel', usuarios: 'Usuarios', crear_usuario: 'Nuevo usuario', panel_ventas: 'Panel de ventas', usuarios_ventas: 'Acceso denegado', panel_convenios: 'Panel de convenios', panel_convenios_gestion: 'Gestión de convenios', panel_garantias: 'Garantías (panel)', agregar_lente: 'Agregar lente', banners: 'Portada', login: 'Ingreso del personal', detalle_lista: 'Entrega', detalle_entregada: 'Constancia', correo_garantia: 'Correo de garantía', garantias: 'Garantías', garantia_consulta: 'Consulta de garantía', reclamo_form: 'Reclamo', reclamo_ok: 'Reclamo ingresado', detalle_sin_pago: 'Regla: sin pago' };
  return n[k] || k;
}
async function verExp(k) {
  $$('#exp-pestanas button').forEach(b => b.classList.toggle('sel', b.dataset.k === k));
  await EXP.marco.mostrar(k, { instantaneo: true });
  actualizarZoom();
  const lista = $('#exp-puntos');
  const pts = PUNTOS[k] || [];
  lista.innerHTML = `<h4>Detalles de esta pantalla</h4>` + (pts.length ? '' : '<p>Usa la rueda del mouse para recorrer la pantalla y + / − para acercar.</p>');
  pts.forEach(([t, s]) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.addEventListener('click', () => { EXP.marco.enfocar(s, { margen: 40, max: EXP.marco.s0() * 2.5 }); setTimeout(actualizarZoom, 50); }); lista.appendChild(b); });
  lista.insertAdjacentHTML('beforeend', '<p>Rueda: desplazar · Ctrl + rueda: zoom · «Mover» para arrastrar · doble clic para acercar. Los formularios responden como en el sistema, pero no se envían.</p>');
}
function actualizarZoom() { if (!EXP.marco) return; $('#exp-zoom').textContent = Math.round(EXP.marco.cam.s / EXP.marco.s0() * 100) + '%'; }
function zoomExp(f, cx, cy) {
  const M = EXP.marco, c = M.cam, s0 = M.s0();
  const s = clamp(c.s * f, s0 * .6, s0 * 4);
  cx = cx ?? M.Vw / 2; cy = cy ?? M.Vh / 2;
  const px = c.x + cx / c.s, py = c.y + cy / c.s;
  moverExp({ x: px - cx / s, y: py - cy / s, s }, 180);
}
function moverExp(c, ms = 0) {
  const M = EXP.marco, vw = M.Vw / c.s, vh = M.Vh / c.s;
  c.x = clamp(c.x, Math.min(0, M.ancho - vw), Math.max(0, M.ancho - vw));
  c.y = clamp(c.y, 0, Math.max(0, M.docH() - vh));
  M.aplicar(c, ms); M.ocultarVisor(); actualizarZoom();
}
function conectarExplorador() {
  const M = EXP.marco, v = M.ventana;
  const rueda = e => {
    e.preventDefault();
    const sc = E.escala || 1;
    if (e.ctrlKey || e.metaKey) {
      const r = v.getBoundingClientRect();
      zoomExp(Math.exp(-e.deltaY * .002), e.view === window ? (e.clientX - r.left) / sc : e.clientX * M.cam.s - M.cam.x * M.cam.s, e.view === window ? (e.clientY - r.top) / sc : e.clientY * M.cam.s - M.cam.y * M.cam.s);
    } else moverExp({ x: M.cam.x + (e.shiftKey ? e.deltaY : e.deltaX) / M.cam.s, y: M.cam.y + (e.shiftKey ? 0 : e.deltaY) / M.cam.s, s: M.cam.s });
  };
  v.addEventListener('wheel', rueda, { passive: false });
  M._rueda = rueda;
  const lienzo = M.lienzo;
  const obs = new MutationObserver(() => {
    Object.values(M.frames).forEach(f => { if (!f.dataset.rueda && f.contentDocument) { f.dataset.rueda = 1; f.contentDocument.addEventListener('wheel', rueda, { passive: false }); } });
  });
  obs.observe(lienzo, { childList: true });
  setInterval(() => obs.takeRecords(), 2000);
  let arrastre = null;
  const capa = $('.capa-mover', M.fig);
  capa.addEventListener('pointerdown', e => { arrastre = [e.clientX, e.clientY, { ...M.cam }]; capa.setPointerCapture(e.pointerId); });
  capa.addEventListener('pointermove', e => { if (!arrastre) return; const sc = E.escala || 1; const [x0, y0, c] = arrastre; moverExp({ x: c.x - (e.clientX - x0) / sc / c.s, y: c.y - (e.clientY - y0) / sc / c.s, s: c.s }); });
  capa.addEventListener('pointerup', () => (arrastre = null));
  capa.addEventListener('dblclick', e => { const r = v.getBoundingClientRect(), sc = E.escala || 1; zoomExp(1.6, (e.clientX - r.left) / sc, (e.clientY - r.top) / sc); });
}
function cerrarExplorador() {
  E.explorando = false; $('#explorador').classList.remove('on');
  if (EXP.marco) { Object.values(EXP.marco.frames).forEach(f => f.remove()); }
  EXP.marco = null; $('#exp-marco').innerHTML = '';
  window.focus();
}
$$('#explorador .herr [data-h]').forEach(b => b.addEventListener('click', ev => {
  ev.stopPropagation();
  const h = b.dataset.h, M = EXP.marco; if (!M) return;
  if (h === 'interactuar' || h === 'mover') {
    EXP.herramienta = h; M.fig.classList.toggle('mover', h === 'mover'); M.fig.classList.toggle('interactuar', h === 'interactuar');
    $$('#explorador .herr [data-h="interactuar"],#explorador .herr [data-h="mover"]').forEach(x => x.classList.toggle('sel', x.dataset.h === h));
  } else if (h === 'mas') zoomExp(1.25);
  else if (h === 'menos') zoomExp(.8);
  else if (h === 'ajustar') { M.general(300); setTimeout(actualizarZoom, 20); }
  else if (h === 'cerrar') cerrarExplorador();
}));
$('#explorador').addEventListener('click', e => e.stopPropagation());
$('#general').addEventListener('click', e => { e.stopPropagation(); if (e.target.id === 'general') cerrarGeneral(); });
$('#notas').addEventListener('click', e => e.stopPropagation());

/* ================================================================ teclado, clic y controles */
/* ---------- presentador inalámbrico USB ----------
   Los presentadores se conectan como un teclado: envían PageDown/PageUp o las flechas para avanzar y retroceder,
   F5 o Mayús+F5 para la pantalla completa, Escape para salir y «.» o «B» para la pantalla negra.
   Todo pasa por las mismas funciones de navegación de la presentación (siguiente, anterior, pantallaCompleta). */
const TECLAS_AVANZAR = ['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'];
const TECLAS_RETROCEDER = ['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'];
let ultimaNav = { tecla: '', t: 0 };
/* evita dobles avances: una tecla mantenida (repetición automática) o dos eventos casi simultáneos cuentan una vez */
function pulsacionDuplicada(e) {
  if (e.repeat) return true;
  const ahora = performance.now(), dup = e.key === ultimaNav.tecla && ahora - ultimaNav.t < 80;
  ultimaNav = { tecla: e.key, t: ahora };
  return dup;
}
let negro = null;
function pantallaNegra(mostrar) {
  if (!negro) {
    negro = document.createElement('div');
    negro.setAttribute('aria-hidden', 'true');
    negro.style.cssText = 'position:fixed;inset:0;background:#000;z-index:2147483647;cursor:none;opacity:0;pointer-events:none;transition:opacity .25s';
    document.body.appendChild(negro);
    negro.addEventListener('click', ev => { ev.stopPropagation(); pantallaNegra(false); });
  }
  const on = mostrar === undefined ? negro.style.opacity !== '1' : mostrar;
  negro.style.opacity = on ? '1' : '0';
  negro.style.pointerEvents = on ? 'auto' : 'none';
}
const negroActivo = () => !!negro && negro.style.opacity === '1';

function teclado(e) {
  const k = e.key;
  // F5 / Mayús+F5 del presentador: pantalla completa en vez de recargar la página
  if (k === 'F5') { e.preventDefault(); if (!e.repeat) pantallaCompleta(); return; }
  // pantalla negra («.» o «B», como en PowerPoint); cualquier tecla de navegación la quita sin mover la presentación
  if (negroActivo()) {
    if (TECLAS_AVANZAR.includes(k) || TECLAS_RETROCEDER.includes(k) || k === 'Escape' || k === '.' || k === 'b' || k === 'B') { e.preventDefault(); if (!e.repeat) pantallaNegra(false); }
    return;
  }
  if (!e.ctrlKey && !e.metaKey && !e.altKey && (k === '.' || k === 'b' || k === 'B')) { e.preventDefault(); if (!e.repeat) pantallaNegra(true); return; }
  if (E.explorando) { if (k === 'Escape') { e.preventDefault(); cerrarExplorador(); } return; }
  if (E.general) {
    if (k === 'Escape' || k === 'o' || k === 'O') { e.preventDefault(); cerrarGeneral(); }
    else if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(k)) {
      e.preventDefault();
      const ts = $$('#general .tarjeta'); let i = ts.indexOf(document.activeElement); if (i < 0) i = E.actual;
      const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 6, ArrowUp: -6 }[k];
      ts[clamp(i + d, 0, ts.length - 1)].focus();
    }
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (TECLAS_AVANZAR.includes(k)) { e.preventDefault(); if (!pulsacionDuplicada(e)) siguiente(); return; }
  if (TECLAS_RETROCEDER.includes(k)) { e.preventDefault(); if (!pulsacionDuplicada(e)) anterior(); return; }
  switch (k) {
    case 'Home': e.preventDefault(); irA(0, 0); break;
    case 'End': e.preventDefault(); irA(ESCENAS.length - 1, 0); break;
    case 'f': case 'F': e.preventDefault(); pantallaCompleta(); break;
    case 'o': case 'O': e.preventDefault(); abrirGeneral(); break;
    case 'n': case 'N': e.preventDefault(); alternarNotas(); break;
    case 'e': case 'E': e.preventDefault(); abrirExplorador(); break;
    case 'p': case 'P': e.preventDefault(); abrirPresentador(); break;
    case 's': case 'S': e.preventDefault(); abrirSistema(); break;
    case 'v': case 'V': e.preventDefault(); irRecorrido(); break;
    case 'Escape': if (E.notas) alternarNotas(); break;
    default:
      if (/^[1-9]$/.test(k) && e.shiftKey === false && $('#general').classList.contains('on')) irA(+k - 1, 0);
  }
}
addEventListener('keydown', e => {
  const foco = document.activeElement;
  if (foco && foco.closest && foco.closest('#controles,#progreso') && (e.key === 'Enter' || e.key === ' ') && !negroActivo()) return;
  teclado(e);
});
escenario.addEventListener('click', e => {
  const ir = e.target.closest('[data-ir]'), abrir = e.target.closest('[data-abrir-sistema]');
  if (ir) { e.stopPropagation(); ir.blur(); irA(idx(ir.dataset.ir), 0); return; }
  if (abrir) { e.stopPropagation(); abrir.blur(); abrirSistema(); return; }
  if (e.target.closest('#controles,#progreso,#notas,#general,#explorador,.recorrido,.vivo-acceso')) return;
  if (E.explorando || E.general) return;
  siguiente();
});
$$('#controles [data-accion]').forEach(b => b.addEventListener('click', e => {
  e.stopPropagation();
  ({ anterior, siguiente, general: abrirGeneral, notas: alternarNotas, pantalla: pantallaCompleta, explorar: abrirExplorador })[b.dataset.accion]();
}));
$('#controles a.en-linea').addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); abrirSistema(); });
let dormir;
function despertar() { $('#controles').classList.remove('dormido'); clearTimeout(dormir); dormir = setTimeout(() => { if (!$('#controles').matches(':hover')) $('#controles').classList.add('dormido'); }, 3200); }
addEventListener('mousemove', despertar); addEventListener('keydown', despertar);

/* ================================================================ arranque */
(async () => {
  if (CAPTURA) escenario.classList.add('captura', 'sin-movimiento');
  construirProgreso(); construirGeneral();
  try { await Promise.race([document.fonts.ready, sleep(2500)]); } catch (_) { /* nada */ }
  ESC = ESCENAS.map((d, i) => new Escena(d, i));
  const h = (location.hash || '').slice(1).split('.');
  const i = clamp((+h[0] || 1) - 1, 0, ESCENAS.length - 1), p = Math.max(0, (+h[1] || 1) - 1);
  await irA(i, p, false);
  const carga = $('#carga'); carga.style.opacity = 0; setTimeout(() => carga.remove(), 650);
  despertar();
  window.__PRESENTACION__ = { irA, E, ESCENAS, ESC, siguiente, anterior, destino, listo: true };
  addEventListener('hashchange', () => {
    const h2 = (location.hash || '').slice(1).split('.');
    const j = clamp((+h2[0] || 1) - 1, 0, ESCENAS.length - 1), q = Math.max(0, (+h2[1] || 1) - 1);
    if (j !== E.actual || q !== E.paso) irA(j, q, false);
  });
})();
})();
