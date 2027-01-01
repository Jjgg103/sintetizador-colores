// Spaze: la pantalla a oscuras, llena de piezas que suenan, con la forma de la
// onda elegida y encajadas entre sí. Al tocar
// una sale el nombre de la nota y se encienden los bordes de alrededor.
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
    sine: (a) => 1 + 0.07 * Math.sin(a * 12),
    triangle: poligono(3, -Math.PI / 2),
    square: poligono(4, Math.PI / 4),
    propia: poligono(6, -Math.PI / 2), // la onda dibujada: hexágonos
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
    propia: vertices(6, -Math.PI / 2, FIGURAS.propia),
    sawtooth: Array.from({ length: DIENTES }, (_, i) => {
      const a = (i * VUELTA) / DIENTES;
      const b = a + VUELTA / DIENTES;
      return [[Math.cos(a) * 0.84, Math.sin(a) * 0.84], [Math.cos(b) * 1.04, Math.sin(b) * 1.04]];
    }).flat(),
  };

  // Cómo se juntan las piezas para dejar el menor hueco posible, en las mismas
  // unidades que los contornos. pasoX y pasoY separan columnas y filas; "hueco" es
  // lo que va del centro al lado más cercano.
  // - Cuadrados: cuadrícula.
  // - Triángulos: uno derecho y otro invertido, encajados.
  // - Hexágonos, ruedas y círculos: como un panal; los salientes de uno entran en el otro.
  //   "orilla" es lo que se ve de ellos hacia arriba y abajo: el borde les recorta
  //   apenas los salientes, para no dejar una franja vacía.
  const panal = (distancia, orilla, hueco) => ({
    pasoX: distancia, pasoY: distancia * Math.sqrt(3) / 2, orilla, hueco, panal: true,
  });
  const REDES = {
    sine: panal(2, 0.9, 0.93),
    triangle: { pasoX: Math.sqrt(3) / 2, pasoY: 1.5, hueco: 0.5 },
    square: { pasoX: Math.SQRT2, pasoY: Math.SQRT2, hueco: Math.SQRT1_2 },
    sawtooth: panal(1.88, 0.85, 0.84),
    propia: panal(Math.sqrt(3), 0.8, Math.sqrt(3) / 2),
  };

  // Elige cuántas columnas y filas caben con piezas de buen tamaño, estirándolas
  // lo menos posible para llegar justo a los bordes.
  function medidas(ancho, alto, red) {
    const area = Math.max(68 * 68, (ancho * alto) / 77);
    const ideal = Math.sqrt(area / (red.pasoX * red.pasoY));
    const extraX = red.pasoX === red.pasoY || red.panal ? 0 : -red.pasoX; // medios triángulos a los lados
    const extraY = red.panal ? 2 * red.orilla - red.pasoY : 0;
    const c0 = Math.round((ancho / ideal - extraX) / red.pasoX);
    const f0 = Math.round((alto / ideal - extraY) / red.pasoY);
    let mejor = null;
    for (let columnas = Math.max(2, c0 - 2); columnas <= Math.max(2, c0 + 2); columnas++) {
      for (let filas = Math.max(1, f0 - 2); filas <= Math.max(1, f0 + 2); filas++) {
        const ex = ancho / (columnas * red.pasoX + extraX);
        const ey = alto / (filas * red.pasoY + extraY);
        const costo = 3 * Math.abs(Math.log(ex / ey)) + Math.abs(Math.log((ex * ey) / (ideal * ideal)));
        if (!mejor || costo < mejor.costo) mejor = { columnas, filas, ex, ey, costo };
      }
    }
    return mejor;
  }

  // Llena el espacio de piezas y le da una nota a cada una: hacia la derecha se
  // sube un paso de la escala; hacia arriba, un salto pequeño.
  // De cada pieza: x, y es su centro; rx, ry, su tamaño; sentido -1, si va invertida.
  // Con "rango" (modo Only), todas las notas quedan entre rango.min y rango.max.
  function repartir(ancho, alto, pasos, base, onda, rango) {
    const red = REDES[onda];
    const { columnas, filas, ex, ey } = medidas(ancho, alto, red);
    const salto = pasos.length === 12 ? 5 : pasos.length >= 7 ? 3 : 2;
    const nota = (grado) => pasos[grado % pasos.length] + 12 * Math.floor(grado / pasos.length);
    const w = red.pasoX * ex;
    const h = red.pasoY * ey;
    const lado = Math.sqrt(w * h) * 0.72; // para el texto y los brillos
    const separar = (e) => e - 1 / red.hueco; // un píxel por lado, para distinguirlas
    const piezas = [];
    for (let f = 0; f < filas; f++) {
      // En el panal, una fila sí y otra no empieza y acaba con media pieza.
      const corrida = red.panal && f % 2 === 1;
      for (let c = 0; c < columnas + (corrida ? 1 : 0); c++) {
        let x = (c + 0.5) * w;
        let y = alto - (f + 0.5) * h;
        let sentido = 1;
        if (red.panal) {
          if (corrida) x = c * w;
          y = alto - red.orilla * ey - f * h;
        } else if (onda === 'triangle') {
          sentido = (c + f) % 2 ? -1 : 1;
          x = c * w;
          y += sentido * 0.25 * ey;
        }
        piezas.push({ x, y, rx: separar(ex), ry: separar(ey), sentido, lado, grado: c + f * salto });
      }
    }
    const mayor = nota(Math.max(...piezas.map((q) => q.grado)));
    const min = rango ? rango.min : 24;
    const max = rango ? rango.max : 103;
    if (rango) while (base < min) base += 12;
    while (base + mayor > max && base - 12 >= min) base -= 12;
    for (const q of piezas) {
      q.midi = base + nota(q.grado);
      // Si no cabe, se repite la misma nota una octava más grave.
      if (rango) while (q.midi > max) q.midi -= 12;
    }
    return { piezas, onda, paso: Math.sqrt(w * h) };
  }

  // 0 en el centro de la pieza, 1 en su borde y más de 1 fuera.
  function lejania(q, onda, x, y) {
    const dx = (x - q.x) / q.rx;
    const dy = ((y - q.y) / q.ry) * q.sentido;
    return Math.hypot(dx, dy) / FIGURAS[onda](Math.atan2(dy, dx));
  }

  // La pieza que hay en un punto; en un hueco, la más cercana.
  const piezaEn = (malla, x, y) => malla.piezas
    .map((q) => [lejania(q, malla.onda, x, y), q])
    .reduce((a, b) => (b[0] < a[0] ? b : a))[1];

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { FIGURAS, CONTORNOS, repartir, lejania, piezaEn };
    return;
  }

  // Al tocar una pieza se encienden los bordes: el suyo entero y los de alrededor
  // cada vez menos. En cada paso de distancia queda ALCANCE de la luz; al soltar,
  // se apaga en APAGADO segundos.
  const ALCANCE = 0.34;
  const APAGADO = 0.7;
  const MINIMO = 0.03; // por debajo ya no se ve

  raiz.crearSpaze = function ({ estado, sinte, tocar, soltar, soltarTodo, rango }) {
    const caja = document.querySelector('#spaze');
    const lienzo = document.querySelector('#espacio');
    const ayuda = document.querySelector('#ayuda-spaze');
    const abrirBoton = document.querySelector('#abrir-spaze');
    const aviso = document.querySelector('#aviso-spaze');
    const mandos = caja.querySelector('.mandos');
    const resto = [...document.querySelectorAll('body > header, body > main, body > footer')];
    const pincel = lienzo.getContext('2d');
    const calma = matchMedia('(prefers-reduced-motion: reduce)');
    const encendidos = new Map(); // fuente -> { cuadro, midi, hex, fin }
    const elegido = new Map(); // fuente -> cuadro que se tocó con el dedo o ratón
    let malla = null;
    let apagandose = []; // notas soltadas cuyos bordes aún se ven
    let nombres = [];
    let abierto = false;
    let avisando = false;
    let conNombres = true; // si sale el nombre de cada nota
    let quieto = false; // nombres sin movimiento, según lo elegido en el aviso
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
      malla = repartir(ancho, alto, pasos, base, sinte.ajustes.onda, rango());
      // Las notas que siguen sonando pasan a su pieza nueva.
      for (const [fuente, q] of elegido) {
        const nueva = buscar(q.midi, q.x, q.y);
        if (nueva) elegido.set(fuente, nueva); else elegido.delete(fuente);
      }
      for (const [fuente, e] of encendidos) {
        const nueva = buscar(e.midi, e.cuadro.x, e.cuadro.y);
        if (nueva) e.cuadro = nueva; else encendidos.delete(fuente);
      }
      apagandose = apagandose.filter((e) => {
        e.cuadro = buscar(e.midi, e.cuadro.x, e.cuadro.y);
        return e.cuadro;
      });
    }

    // La pieza de una nota más cercana a un punto. Si no está en esa octava, otra.
    function buscar(midi, x, y) {
      const lejos = (q) => Math.hypot(q.x - x, q.y - y)
        + (q.midi === midi ? 0 : 1e4 + Math.abs(q.midi - midi) * 100);
      return malla.piezas.filter((q) => Musica.clase(q.midi) === Musica.clase(midi))
        .reduce((a, b) => (a && lejos(a) <= lejos(b) ? a : b), null);
    }

    // La llama la aplicación cada vez que una nota empieza, venga de donde venga.
    function encender(fuente, midi) {
      if (!abierto) return;
      let cuadro = elegido.get(fuente);
      if (!cuadro) {
        // Tecla del PC: se busca su pieza, la más cercana al centro.
        cuadro = buscar(midi, lienzo.clientWidth / 2, lienzo.clientHeight / 2);
        if (!cuadro) return;
      }
      const t = ahora();
      const color = tinta(midi);
      encendidos.set(fuente, { cuadro, midi, hex: color.hex, fin: Infinity });
      // Si se repite una nota, sustituye a la anterior en vez de amontonarse.
      apagandose = apagandose.filter((e) => e.cuadro !== cuadro);
      nombres = nombres.filter((n) => n.cuadro !== cuadro);
      ayuda.classList.add('vista');
      if (!conNombres) return;
      // En las medias piezas de los lados, el nombre se mete hacia dentro.
      const margen = cuadro.lado * 0.7;
      const x = Math.min(lienzo.clientWidth - margen, Math.max(margen, cuadro.x));
      nombres.push({ cuadro, x, y: cuadro.y, lado: cuadro.lado, salto: cuadro.ry + cuadro.lado * 0.3, texto: Musica.nombre(midi), hex: color.hex, inicio: t });
    }

    function apagar(fuente) {
      const e = encendidos.get(fuente);
      if (!e) return;
      encendidos.delete(fuente);
      apagandose.push({ ...e, fin: ahora() });
    }

    // Traza una pieza; "dentro" la encoge esos píxeles, para que su borde no pise
    // el de la vecina.
    function trazarPieza(q, dentro = 0) {
      const m = dentro / REDES[malla.onda].hueco;
      const rx = q.rx - m;
      const ry = (q.ry - m) * q.sentido;
      pincel.beginPath();
      for (const [vx, vy] of CONTORNOS[malla.onda]) pincel.lineTo(q.x + vx * rx, q.y + vy * ry);
      pincel.closePath();
    }

    function dibujar() {
      if (!abierto) return;
      cuadroAnim = requestAnimationFrame(dibujar);
      const t = ahora();
      apagandose = apagandose.filter((e) => t - e.fin < APAGADO);
      nombres = nombres.filter((n) => t - n.inicio < 1.8);
      pincel.globalAlpha = 1;
      pincel.fillStyle = '#060706';
      pincel.fillRect(0, 0, lienzo.clientWidth, lienzo.clientHeight);

      pincel.fillStyle = '#181b19';
      for (const q of malla.piezas) {
        trazarPieza(q);
        pincel.fill();
      }

      // Cada borde toma solo el color de la nota que más le llega: así, aunque
      // suenen muchas, los colores no se suman.
      const luces = [...encendidos.values(), ...apagandose].map((e) => ({
        ...e, luz: e.fin === Infinity ? 1 : Math.pow(1 - (t - e.fin) / APAGADO, 2),
      }));
      pincel.lineJoin = 'miter';
      if (luces.length) {
        for (const q of malla.piezas) {
          let fuerza = MINIMO;
          let hex = null;
          for (const e of luces) {
            const pasos = Math.hypot(q.x - e.cuadro.x, q.y - e.cuadro.y) / malla.paso;
            const f = e.luz * Math.pow(ALCANCE, pasos);
            if (f > fuerza) { fuerza = f; hex = e.hex; }
          }
          if (!hex) continue;
          const grosor = 1.5 + 4.5 * fuerza;
          trazarPieza(q, grosor / 2);
          pincel.globalAlpha = Math.min(1, fuerza * 1.1);
          pincel.strokeStyle = hex;
          pincel.lineWidth = grosor;
          pincel.stroke();
        }
      }

      pincel.textAlign = 'center';
      pincel.textBaseline = 'middle';
      const letra = getComputedStyle(caja).fontFamily;
      for (const n of nombres) {
        const p = (t - n.inicio) / 1.8;
        const sube = quieto ? n.salto : n.salto * Math.min(1, p * 5) + p * 0.9 * n.lado;
        // Cerca del borde de arriba, el nombre sale hacia abajo.
        const sentido = n.y < n.salto + n.lado * 1.2 ? 1 : -1;
        pincel.globalAlpha = Math.min(1, (1 - p) * 2);
        pincel.font = `700 ${Math.round(n.lado * 0.46)}px ${letra}`;
        pincel.lineWidth = 6;
        pincel.lineJoin = 'round';
        pincel.strokeStyle = '#060706';
        pincel.strokeText(n.texto, n.x, n.y + sentido * sube);
        pincel.fillStyle = n.hex;
        pincel.fillText(n.texto, n.x, n.y + sentido * sube);
      }
    }

    /* ---------- Ratón y dedos ---------- */

    function cuadroEn(e) {
      const r = lienzo.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      if (x < 0 || y < 0 || x >= r.width || y >= r.height) return null;
      return piezaEn(malla, x, y);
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
      // En iPad no se pide: allí, arrastrar el dedo hacia abajo saca de ella.
      const ipad = /iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
      if (!ipad) caja.requestFullscreen?.()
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
      apagandose = [];
      nombres = [];
      caja.hidden = true;
      resto.forEach((el) => { el.inert = false; });
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      abrirBoton.focus();
    }

    const botonNotas = document.querySelector('#notas-spaze');
    botonNotas.addEventListener('click', () => {
      conNombres = !conNombres;
      botonNotas.setAttribute('aria-pressed', conNombres);
      if (!conNombres) nombres = [];
    });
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
