// Spaze: la pantalla a oscuras, llena de piezas que suenan, con la forma de la
// onda elegida (en el código, "cuadros": cada una ocupa uno). De cada pieza
// salen el nombre de la nota y figuras con esa misma forma.
// Juan José García Gil. Desarrollado con la ayuda de Claude (Anthropic).
(function (raiz) {
  'use strict';

  const VUELTA = Math.PI * 2;
  const DIENTES = 12;
  const resto = (a, b) => ((a % b) + b) % b;
  // Polígono regular con un vértice en el ángulo "desde".
  const poligono = (lados, desde) => (a) => {
    const paso = VUELTA / lados;
    return Math.cos(paso / 2) / Math.cos(resto(a - desde, paso) - paso / 2);
  };

  // Cada figura es un radio (alrededor de 1) según el ángulo.
  const FIGURAS = {
    sine: (a) => 1 + 0.07 * Math.sin(a * 10),
    triangle: poligono(3, -Math.PI / 2),
    square: poligono(4, Math.PI / 4),
    sawtooth: (a) => 0.84 + 0.2 * (resto(a, VUELTA / DIENTES) / (VUELTA / DIENTES)),
  };

  const vertices = (n, desde, figura) => Array.from({ length: n }, (_, i) => {
    const a = desde + (i * VUELTA) / n;
    return [Math.cos(a) * figura(a), Math.sin(a) * figura(a)];
  });
  const CONTORNOS = {
    sine: vertices(120, 0, FIGURAS.sine),
    triangle: vertices(3, -Math.PI / 2, FIGURAS.triangle),
    square: vertices(4, Math.PI / 4, FIGURAS.square),
    sawtooth: Array.from({ length: DIENTES }, (_, i) => {
      const a = (i * VUELTA) / DIENTES;
      const b = a + VUELTA / DIENTES;
      return [[Math.cos(a) * 0.84, Math.sin(a) * 0.84], [Math.cos(b) * 1.04, Math.sin(b) * 1.04]];
    }).flat(),
  };

  // El mismo contorno, agrandado y centrado para llenar un cuadro de -1 a 1.
  // "centro" es la altura a la que queda el centro de la figura: el triángulo
  // lo tiene más abajo que el del cuadro.
  const PIEZAS = Object.fromEntries(Object.entries(CONTORNOS).map(([onda, puntos]) => {
    const xs = puntos.map((p) => p[0]);
    const ys = puntos.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const escala = 2 / Math.max(x1 - x0, y1 - y0);
    const mx = (x0 + x1) / 2;
    const my = (y0 + y1) / 2;
    return [onda, { puntos: puntos.map(([x, y]) => [(x - mx) * escala, (y - my) * escala]), centro: -my * escala }];
  }));

  // Reparte cuadros por todo el espacio y le da una nota a cada uno: hacia la
  // derecha se sube un paso de la escala; hacia arriba, un salto pequeño.
  function repartir(ancho, alto, pasos, base) {
    const lado = Math.max(68, Math.sqrt((ancho * alto) / 77));
    const columnas = Math.max(1, Math.round(ancho / lado));
    const filas = Math.max(1, Math.round(alto / lado));
    const salto = pasos.length === 12 ? 5 : pasos.length >= 7 ? 3 : 2;
    const nota = (grado) => pasos[grado % pasos.length] + 12 * Math.floor(grado / pasos.length);
    const mayor = nota(columnas - 1 + (filas - 1) * salto);
    while (base + mayor > 103 && base > 24) base -= 12;
    const w = ancho / columnas;
    const h = alto / filas;
    const t = Math.min(w, h) * 0.72;
    const cuadros = [];
    for (let f = 0; f < filas; f++) {
      for (let c = 0; c < columnas; c++) {
        cuadros.push({
          x: (c + 0.5) * w, y: alto - (f + 0.5) * h, lado: t,
          midi: base + nota(c + f * salto),
        });
      }
    }
    return { cuadros, columnas, filas, w, h };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { FIGURAS, CONTORNOS, PIEZAS, repartir };
    return;
  }

  // Un anillo cada 0,36 s: menos de 3 destellos por segundo y nota, por
  // cuidado con las personas fotosensibles. Las notas agudas van más lentas y así sus
  // figuras quedan más apretadas, igual que su onda.
  const CADA = 0.36;
  const VIDA = 3;
  const MAX_ANILLOS = 160;

  raiz.crearSpaze = function ({ estado, sinte, tocar, soltar, soltarTodo }) {
    const caja = document.querySelector('#spaze');
    const lienzo = document.querySelector('#espacio');
    const ayuda = document.querySelector('#ayuda-spaze');
    const abrirBoton = document.querySelector('#abrir-spaze');
    const aviso = document.querySelector('#aviso-spaze');
    const mandos = caja.querySelector('.mandos');
    const resto = [...document.querySelectorAll('body > header, body > main, body > footer')];
    const pincel = lienzo.getContext('2d');
    const calma = matchMedia('(prefers-reduced-motion: reduce)');
    const encendidos = new Map(); // fuente -> { cuadro, tinta, proximo, faltan, suelta }
    const elegido = new Map(); // fuente -> cuadro que se tocó con el dedo o ratón
    let malla = null;
    let anillos = [];
    let nombres = [];
    let abierto = false;
    let avisando = false;
    let quieto = false; // figuras sin movimiento, según lo elegido en el aviso
    let cuadroAnim = 0;

    const ahora = () => performance.now() / 1000;
    const tinta = (midi) => Musica.colorClaro(midi, estado.reparto);

    function medir() {
      if (!abierto) return;
      const escala = devicePixelRatio || 1;
      const ancho = lienzo.clientWidth;
      const alto = lienzo.clientHeight;
      lienzo.width = Math.round(ancho * escala);
      lienzo.height = Math.round(alto * escala);
      pincel.setTransform(escala, 0, 0, escala, 0, 0);
      const pasos = estado.guia ? Musica.ESCALAS[estado.escala].pasos : [...Array(12).keys()];
      const base = estado.octava * 12 + (estado.guia ? estado.raiz : 0);
      malla = repartir(ancho, alto, pasos, base);
    }

    // La llama la aplicación cada vez que una nota empieza, venga de donde venga.
    function encender(fuente, midi) {
      if (!abierto) return;
      let cuadro = elegido.get(fuente);
      if (!cuadro) {
        // Tecla del PC: se busca su cuadro, el más cercano al centro.
        const cx = lienzo.clientWidth / 2;
        const cy = lienzo.clientHeight / 2;
        const lejos = (q) => Math.hypot(q.x - cx, q.y - cy)
          + (q.midi === midi ? 0 : 1e4 + Math.abs(q.midi - midi) * 100);
        const iguales = malla.cuadros.filter((q) => Musica.clase(q.midi) === Musica.clase(midi));
        if (!iguales.length) return;
        cuadro = iguales.reduce((a, b) => (lejos(b) < lejos(a) ? b : a));
      }
      const t = ahora();
      const color = tinta(midi);
      encendidos.set(fuente, { cuadro, midi, tinta: color, proximo: t, faltan: quieto ? 1 : 3, suelta: false });
      nombres.push({ x: cuadro.x, y: cuadro.y, lado: cuadro.lado, texto: Musica.nombre(midi), hex: color.hex, inicio: t });
      ayuda.classList.add('vista');
    }

    function apagar(fuente) {
      const e = encendidos.get(fuente);
      if (!e) return;
      // Un toque corto también suelta sus tres figuras.
      encendidos.delete(fuente);
      if (e.faltan > 0) encendidos.set(Symbol('final'), { ...e, suelta: true });
    }

    // Deja trazada la pieza de un cuadro, lista para rellenarla.
    function trazarPieza(q) {
      const m = q.lado / 2;
      pincel.beginPath();
      for (const [vx, vy] of PIEZAS[sinte.ajustes.onda].puntos) pincel.lineTo(q.x + vx * m, q.y + vy * m);
      pincel.closePath();
    }

    function emitir(t) {
      for (const [fuente, e] of encendidos) {
        if (t < e.proximo) continue;
        if (e.faltan > 0 || (!e.suelta && !quieto)) {
          const agudo = Math.min(1, Math.max(0, (e.midi - 36) / 60));
          anillos.push({
            x: e.cuadro.x, y: e.cuadro.y + PIEZAS[sinte.ajustes.onda].centro * e.cuadro.lado / 2,
            hex: e.tinta.hex, inicio: t,
            figura: sinte.ajustes.onda, radio: e.cuadro.lado / 2, veloz: 520 - 340 * agudo,
          });
          if (e.faltan > 0) e.faltan--;
          e.proximo = t + CADA;
        }
        if (e.suelta && e.faltan === 0) encendidos.delete(fuente);
      }
      if (anillos.length > MAX_ANILLOS) anillos = anillos.slice(-MAX_ANILLOS);
    }

    function dibujar() {
      if (!abierto) return;
      cuadroAnim = requestAnimationFrame(dibujar);
      const t = ahora();
      emitir(t);
      anillos = anillos.filter((a) => t - a.inicio < VIDA);
      nombres = nombres.filter((n) => t - n.inicio < 1.8);
      pincel.globalAlpha = 1;
      pincel.fillStyle = '#060706';
      pincel.fillRect(0, 0, lienzo.clientWidth, lienzo.clientHeight);

      for (const a of anillos) {
        const edad = t - a.inicio;
        a.r = quieto ? a.radio * 2.4 : a.radio + a.veloz * edad;
        a.fuerza = Math.pow(1 - edad / VIDA, 1.4);
      }

      // Piezas oscuras, encendidas un momento por cada figura que las cruza.
      for (const q of malla.cuadros) {
        trazarPieza(q);
        pincel.globalAlpha = 1;
        pincel.fillStyle = '#181b19';
        pincel.fill();
        if (quieto) continue;
        for (const a of anillos) {
          const dx = q.x - a.x;
          const dy = q.y - a.y;
          const d = Math.hypot(dx, dy) / FIGURAS[a.figura](Math.atan2(dy, dx));
          const cerca = 1 - Math.abs(d - a.r) / (q.lado * 0.8);
          if (cerca <= 0) continue;
          pincel.globalAlpha = cerca * a.fuerza * 0.6;
          pincel.fillStyle = a.hex;
          pincel.fill();
        }
      }

      pincel.lineJoin = 'miter';
      for (const a of anillos) {
        pincel.globalAlpha = a.fuerza;
        pincel.strokeStyle = a.hex;
        pincel.lineWidth = 2 + 4 * a.fuerza;
        pincel.beginPath();
        for (const [vx, vy] of CONTORNOS[a.figura]) pincel.lineTo(a.x + vx * a.r, a.y + vy * a.r);
        pincel.closePath();
        pincel.stroke();
      }

      pincel.globalAlpha = 1;
      for (const e of encendidos.values()) {
        if (e.suelta) continue;
        trazarPieza(e.cuadro);
        pincel.fillStyle = e.tinta.hex;
        pincel.fill();
      }

      pincel.textAlign = 'center';
      pincel.textBaseline = 'middle';
      const letra = getComputedStyle(caja).fontFamily;
      for (const n of nombres) {
        const p = (t - n.inicio) / 1.8;
        const sube = quieto ? 0.95 : 0.95 * Math.min(1, p * 5) + p * 0.9;
        // Cerca del borde de arriba, el nombre sale hacia abajo.
        const sentido = n.y < n.lado * 2.2 ? 1 : -1;
        pincel.globalAlpha = Math.min(1, (1 - p) * 2);
        pincel.font = `700 ${Math.round(n.lado * 0.46)}px ${letra}`;
        pincel.lineWidth = 6;
        pincel.lineJoin = 'round';
        pincel.strokeStyle = '#060706';
        pincel.strokeText(n.texto, n.x, n.y + sentido * sube * n.lado);
        pincel.fillStyle = n.hex;
        pincel.fillText(n.texto, n.x, n.y + sentido * sube * n.lado);
      }
    }

    /* ---------- Ratón y dedos ---------- */

    // Cuenta toda la celda, no solo la pieza: así es más fácil acertar.
    function cuadroEn(e) {
      const r = lienzo.getBoundingClientRect();
      const c = Math.floor((e.clientX - r.left) / malla.w);
      const f = Math.floor((r.bottom - e.clientY) / malla.h);
      if (c < 0 || f < 0 || c >= malla.columnas || f >= malla.filas) return null;
      return malla.cuadros[f * malla.columnas + c];
    }
    function mover(e) {
      const fuente = 's' + e.pointerId;
      const q = cuadroEn(e);
      if (!q) { elegido.delete(fuente); soltar(fuente); return; }
      if (elegido.get(fuente) === q) return;
      elegido.set(fuente, q);
      tocar(fuente, q.midi);
    }
    const dedos = new Set();
    lienzo.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      dedos.add(e.pointerId);
      lienzo.setPointerCapture(e.pointerId);
      mover(e);
    });
    lienzo.addEventListener('pointermove', (e) => { if (dedos.has(e.pointerId)) mover(e); });
    for (const tipo of ['pointerup', 'pointercancel']) {
      lienzo.addEventListener(tipo, (e) => {
        if (!dedos.delete(e.pointerId)) return;
        elegido.delete('s' + e.pointerId);
        soltar('s' + e.pointerId);
        sinte.despertar();
      });
    }
    lienzo.addEventListener('contextmenu', (e) => e.preventDefault());

    /* ---------- Abrir y cerrar ---------- */

    const formas = [...caja.querySelectorAll('input[name="forma-spaze"]')];
    // El control principal sigue siendo el que manda sobre la onda.
    formas.forEach((r) => r.addEventListener('change', () => {
      const principal = document.querySelector(`input[name="forma"][value="${r.value}"]`);
      principal.checked = true;
      principal.dispatchEvent(new Event('change'));
    }));

    // Primero el aviso de destellos; nada se mueve ni suena hasta elegir.
    function avisar() {
      soltarTodo();
      avisando = true;
      caja.hidden = false;
      aviso.hidden = false;
      mandos.hidden = true;
      lienzo.hidden = true;
      resto.forEach((el) => { el.inert = true; });
      // Quien pidió menos movimiento en su sistema encuentra esa opción lista.
      document.querySelector(calma.matches ? '#entrar-quieto' : '#entrar-spaze').focus();
    }

    function abrir(sinMovimiento) {
      quieto = sinMovimiento;
      avisando = false;
      abierto = true;
      aviso.hidden = true;
      mandos.hidden = false;
      lienzo.hidden = false;
      formas.forEach((r) => { r.checked = r.value === sinte.ajustes.onda; });
      ayuda.classList.remove('vista');
      medir();
      lienzo.focus();
      // Si el navegador no permite pantalla completa, se queda en la ventana.
      caja.requestFullscreen?.()
        .then(() => { if (!abierto) document.exitFullscreen(); })
        .catch(() => {});
      cancelAnimationFrame(cuadroAnim);
      dibujar();
    }

    function cerrar() {
      if (!abierto && !avisando) return;
      soltarTodo();
      abierto = false;
      avisando = false;
      cancelAnimationFrame(cuadroAnim);
      encendidos.clear();
      elegido.clear();
      dedos.clear();
      anillos = [];
      nombres = [];
      caja.hidden = true;
      resto.forEach((el) => { el.inert = false; });
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      abrirBoton.focus();
    }

    abrirBoton.addEventListener('click', avisar);
    document.querySelector('#entrar-spaze').addEventListener('click', () => abrir(false));
    document.querySelector('#entrar-quieto').addEventListener('click', () => abrir(true));
    document.querySelector('#volver-spaze').addEventListener('click', cerrar);
    document.querySelector('#cerrar-spaze').addEventListener('click', cerrar);
    addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrar(); });
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) cerrar(); });
    new ResizeObserver(medir).observe(lienzo);

    return { encender, apagar, medir, get abierto() { return abierto; }, get avisando() { return avisando; } };
  };
})(typeof self !== 'undefined' ? self : this);
