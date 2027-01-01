// Pantalla: teclado, onda en vivo y controles.
// Juan José García Gil. Desarrollado con la ayuda de Claude (Anthropic).
(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const sinte = new Sinte();
  const teclado = $('#teclado');
  const pantallaChica = matchMedia('(max-width: 700px)');

  const estado = { reparto: 'cromatico', tono: '#2f6fe4', octava: 3, guia: false, only: false, todo: false, completo: false, raiz: 0, escala: 'pentatonica' };
  const fuentes = new Map(); // qué dedo, ratón o tecla sostiene cada nota
  let hablando = false; // el teclado vuelve a tocar lo que oyó el reconocimiento
  let letras = null; // letras reales del teclado, si el navegador las dice

  /* ---------- Notas ---------- */

  // En modo Only, primera y última nota que se oyen bien con la onda y el filtro.
  const rango = () => (estado.only ? Musica.rangoAudible(
    sinte.ajustes.onda === 'propia' ? sinte.propia.fuerzas : sinte.ajustes.onda, sinte.ajustes.brillo) : null);
  const audible = (midi, r = rango()) => !r || (midi >= r.min && midi <= r.max);
  const permitida = (midi, r) => audible(midi, r)
    && (!estado.guia || Musica.enEscala(midi, estado.raiz, estado.escala));
  const sostenida = (midi) => [...fuentes.values()].includes(midi);
  const boton = (midi) => teclado.querySelector(`[data-midi="${midi}"]`);

  // "ensayo": la toca la canción de ensayo, que suena entera aunque haya notas apagadas.
  function tocar(fuente, midi, ensayo = false, onda = undefined) {
    if (fuentes.get(fuente) === midi) return;
    soltar(fuente);
    if (!ensayo && !permitida(midi)) return;
    const yaSonaba = sostenida(midi);
    fuentes.set(fuente, midi);
    if (!yaSonaba) sinte.pulsar(midi, onda);
    boton(midi)?.classList.add('suena');
    spaze.encender(fuente, midi);
    actualizarSonando();
  }

  function soltar(fuente) {
    const midi = fuentes.get(fuente);
    if (midi === undefined) return;
    fuentes.delete(fuente);
    spaze.apagar(fuente);
    if (sostenida(midi)) return;
    sinte.soltar(midi);
    boton(midi)?.classList.remove('suena');
    actualizarSonando();
  }

  const soltarTodo = () => {
    [...fuentes.keys()].forEach(soltar);
    $('#escuchar').setAttribute('aria-pressed', false);
    $('#escuchar').textContent = 'Escuchar';
  };

  const spaze = crearSpaze({ estado, sinte, tocar, soltar, soltarTodo, rango });
  const reconocer = crearReconocer({ estado, sinte, tocar, soltar, usarOnda, hablar });

  /* ---------- Teclado en pantalla ---------- */

  const primera = () => (estado.octava + 1) * 12;
  const cuantas = () => (pantallaChica.matches ? 13 : 25);

  function letraDe(codigo) {
    return (letras?.get(codigo) || codigo.replace(/^(Key|Digit)/, '')).toUpperCase();
  }

  // Octavas a las que se puede ir; en modo Only, las que tienen algo que se oiga.
  function topes(r) {
    const limitar = (o) => Math.min(7, Math.max(0, o));
    return r ? [limitar(Musica.octava(r.min)), limitar(Musica.octava(r.max))] : [0, 7];
  }

  function dibujarTeclado() {
    const r = rango();
    const [menor, mayor] = topes(r);
    estado.octava = Math.min(mayor, Math.max(menor, estado.octava));
    const todo = estado.todo && !pantallaChica.matches; // cinco octavas y media, para el ensayo
    const completo = estado.completo || hablando; // de Do 0 a Si 9
    const base = completo ? 12 : todo ? 24 : primera();
    const total = completo ? 120 : todo ? 66 : cuantas();
    teclado.classList.toggle('todo', todo || completo);
    teclado.classList.toggle('completo', completo);
    teclado.classList.toggle('hablando', hablando);
    const blancas = Array.from({ length: total }, (_, i) => base + i).filter((m) => !Musica.esSostenido(m)).length;
    teclado.style.setProperty('--blancas', blancas);
    teclado.replaceChildren();
    let columna = 0;
    for (let i = 0; i < total; i++) {
      const midi = base + i;
      const sostenido = Musica.esSostenido(midi);
      const { hex, texto } = Musica.color(midi, estado.reparto);
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.midi = midi;
      b.className = 'tecla' + (sostenido ? ' sostenido' : '');
      b.tabIndex = i === 0 ? 0 : -1;
      b.style.setProperty('--color', hex);
      b.style.setProperty('--texto', texto);
      b.style.setProperty('--col', columna);
      if (!sostenido) columna++;
      const apagada = !permitida(midi, r);
      b.classList.toggle('apagada', apagada);
      b.classList.toggle('suena', sostenida(midi));
      if (apagada) b.setAttribute('aria-disabled', 'true');
      b.setAttribute('aria-label', `${Musica.nombre(midi)} ${Musica.octava(midi)}`);
      const pc = document.createElement('kbd');
      pc.textContent = midi >= primera() && midi < primera() + cuantas() ? letraDe(Musica.TECLAS_PC[midi - primera()]) : '';
      const nota = document.createElement('span');
      nota.className = 'nota';
      // En el completo no caben los nombres: solo se marca cada Do.
      nota.textContent = !completo ? Musica.nombre(midi) : Musica.clase(midi) ? '' : Musica.octava(midi);
      b.append(pc, nota);
      teclado.append(b);
    }
    $('#rango').textContent = `Do ${estado.octava} a Do ${estado.octava + (cuantas() - 1) / 12}`;
    $('#bajar').disabled = estado.octava <= menor;
    $('#subir').disabled = estado.octava >= mayor;
  }

  // El teclado que habla: cada tecla brilla según lo fuerte que suena. Con null, acaba.
  // El brillo sube y baja poco a poco, para que no haya destellos.
  let brillos = null;
  function hablar(fuerzas, primeraTecla) {
    if (!fuerzas !== !hablando) {
      hablando = !!fuerzas;
      brillos = null;
      dibujarTeclado();
    }
    if (!fuerzas) return;
    brillos ||= new Float32Array(teclado.children.length);
    for (let i = 0; i < brillos.length; i++) {
      const v = fuerzas[i + 12 - primeraTecla] || 0;
      const meta = v > 0 ? Math.min(1, Math.max(0, (20 * Math.log10(v) + 50) / 38)) : 0;
      brillos[i] += (meta - brillos[i]) * (meta > brillos[i] ? 0.25 : 0.08);
      teclado.children[i].style.opacity = (0.16 + 0.84 * brillos[i]).toFixed(2);
    }
  }

  // Al cambiar la onda, el filtro o el modo Only cambia qué notas se oyen.
  function revisarAudibles() {
    for (const [fuente, midi] of [...fuentes]) if (fuente !== 'editor' && !permitida(midi)) soltar(fuente);
    dibujarTeclado();
    spaze.medir();
  }

  function moverOctava(paso) {
    const [menor, mayor] = topes(rango());
    const nueva = Math.min(mayor, Math.max(menor, estado.octava + paso));
    if (nueva === estado.octava) return;
    estado.octava = nueva;
    dibujarTeclado();
    spaze.medir();
  }

  // Ratón y dedos: al arrastrar se pasa de una nota a otra.
  const teclaEn = (e) => {
    const b = document.elementFromPoint(e.clientX, e.clientY)?.closest('.tecla');
    return b ? Number(b.dataset.midi) : null;
  };
  const punteros = new Set();
  teclado.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const midi = teclaEn(e);
    if (midi === null) return;
    punteros.add(e.pointerId);
    tocar('p' + e.pointerId, midi);
  });
  addEventListener('pointermove', (e) => {
    if (!punteros.has(e.pointerId)) return;
    const midi = teclaEn(e);
    if (midi === null) soltar('p' + e.pointerId);
    else tocar('p' + e.pointerId, midi);
  });
  for (const tipo of ['pointerup', 'pointercancel']) {
    addEventListener(tipo, (e) => {
      if (!punteros.delete(e.pointerId)) return;
      soltar('p' + e.pointerId);
    });
  }
  // En iPhone y iPad el sonido solo se permite al levantar el dedo, nunca al
  // apoyarlo. Se pide en cualquier parte de la página, también en Spaze.
  for (const tipo of ['touchend', 'pointerup', 'click']) {
    addEventListener(tipo, () => sinte.despertar(), { capture: true, passive: true });
  }
  teclado.addEventListener('contextmenu', (e) => e.preventDefault());

  // Teclado del PC.
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || spaze.avisando) return;
    const i = Musica.TECLAS_PC.indexOf(e.code);
    if (i >= 0 && i < cuantas()) {
      e.preventDefault();
      if (!e.repeat) tocar(e.code, primera() + i);
      return;
    }
    if (e.code === 'Comma' || e.code === 'Period') {
      if (!e.repeat) moverOctava(e.code === 'Comma' ? -1 : 1);
      return;
    }
    // Con el foco en una nota: flechas para moverse, Intro o espacio para tocar.
    const b = e.target.closest?.('.tecla');
    if (!b) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) tocar('foco', Number(b.dataset.midi));
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const otra = e.key === 'ArrowRight' ? b.nextElementSibling : b.previousElementSibling;
      if (!otra) return;
      soltar('foco');
      b.tabIndex = -1;
      otra.tabIndex = 0;
      otra.focus();
    }
  });
  addEventListener('keyup', (e) => {
    soltar(e.code);
    if (e.key === 'Enter' || e.key === ' ') soltar('foco');
  });
  addEventListener('blur', soltarTodo);
  document.addEventListener('visibilitychange', () => { if (document.hidden) soltarTodo(); });

  /* ---------- Onda en vivo ---------- */

  const lienzo = $('#onda');
  const pincel = lienzo.getContext('2d');
  const VENTANA = 0.025; // segundos que se ven
  let colores = [];
  let muestras = null;

  function actualizarSonando() {
    const notas = [...new Set(fuentes.values())].sort((a, b) => a - b);
    // La onda usa los tonos claros de cada nota, que se ven bien sobre negro.
    // Al soltar se conservan los colores: el final y el eco siguen sonando.
    if (notas.length) colores = notas.map((m) => Musica.colorClaro(m, estado.reparto).hex);
    $('#sonando').replaceChildren(...notas.map((m) => {
      const s = document.createElement('span');
      const { hex, texto } = Musica.color(m, estado.reparto);
      s.style.background = hex;
      s.style.color = texto;
      s.textContent = Musica.nombre(m);
      return s;
    }));
    $('#pista').hidden = true;
  }

  function dibujarOnda() {
    requestAnimationFrame(dibujarOnda);
    if (spaze.abierto) return;
    const escala = devicePixelRatio || 1;
    const ancho = Math.round(lienzo.clientWidth * escala);
    const alto = Math.round(lienzo.clientHeight * escala);
    if (lienzo.width !== ancho || lienzo.height !== alto) {
      lienzo.width = ancho;
      lienzo.height = alto;
    }
    pincel.clearRect(0, 0, ancho, alto);
    pincel.lineWidth = 1 * escala;
    pincel.strokeStyle = '#4a4d4b';
    pincel.beginPath();
    pincel.moveTo(0, alto / 2);
    pincel.lineTo(ancho, alto / 2);
    pincel.stroke();
    if (!sinte.ctx || !colores.length) return;

    const total = sinte.analizador.fftSize;
    muestras = muestras || new Float32Array(total);
    sinte.analizador.getFloatTimeDomainData(muestras);
    if (muestras.every((v) => Math.abs(v) < 0.0005)) return;
    const visibles = Math.min(Math.round(sinte.ctx.sampleRate * VENTANA), total / 2);
    const inicio = Musica.inicioEstable(muestras, total - visibles);
    let trazo = colores[0];
    if (colores.length > 1) {
      trazo = pincel.createLinearGradient(0, 0, ancho, 0);
      colores.forEach((c, i) => trazo.addColorStop(i / (colores.length - 1), c));
    }
    pincel.strokeStyle = trazo;
    pincel.lineWidth = 3.5 * escala;
    pincel.lineJoin = 'round';
    pincel.beginPath();
    for (let i = 0; i < visibles; i++) {
      const y = alto / 2 - Math.tanh(muestras[inicio + i] * 2.2) * alto * 0.44;
      pincel.lineTo((i / (visibles - 1)) * ancho, y);
    }
    pincel.stroke();
  }

  /* ---------- Controles ---------- */

  const segundos = (v) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(1).replace('.', ',')} s`);
  const porciento = (v) => `${Math.round(v * 100)} %`;
  // Los tiempos van de forma cuadrática: más precisión en los cortos.
  const cuadratica = (min, max) => ({ de: (x) => min + (max - min) * x * x, a: (v) => Math.sqrt((v - min) / (max - min)) });
  const lineal = (min, max) => ({ de: (x) => min + (max - min) * x, a: (v) => (v - min) / (max - min) });
  const CONTROLES = {
    brillo: { ...lineal(0, 1), texto: porciento },
    resonancia: { ...lineal(0, 18), texto: (v) => v.toFixed(0) },
    ataque: { ...cuadratica(0.005, 2), texto: segundos },
    caida: { ...cuadratica(0.05, 3), texto: segundos },
    sosten: { ...lineal(0, 1), texto: porciento },
    salida: { ...cuadratica(0.03, 4), texto: segundos },
    eco: { ...lineal(0, 0.8), texto: (v) => porciento(v / 0.8) },
    ecoTiempo: { ...lineal(0.05, 0.9), texto: segundos },
    ecoRepeticion: { ...lineal(0, 0.85), texto: porciento },
    volumen: { ...lineal(0, 1), texto: porciento },
  };
  for (const [nombre, c] of Object.entries(CONTROLES)) {
    const entrada = $('#' + nombre);
    const salida = $(`output[for="${nombre}"]`);
    const pintar = (v) => {
      salida.textContent = c.texto(v);
      entrada.setAttribute('aria-valuetext', c.texto(v));
      entrada.style.setProperty('--lleno', entrada.value * 100 + '%');
    };
    entrada.value = c.a(sinte.ajustes[nombre]);
    pintar(sinte.ajustes[nombre]);
    entrada.addEventListener('input', () => {
      const v = c.de(Number(entrada.value));
      sinte.ajustar(nombre, v);
      pintar(v);
      if (nombre === 'brillo' && estado.only) revisarAudibles();
    });
  }

  // El eco empieza apagado; sus controles solo sirven si se enciende.
  function activarEco(si) {
    sinte.ajustar('ecoActivo', si);
    for (const id of ['eco', 'ecoTiempo', 'ecoRepeticion']) $('#' + id).disabled = !si;
  }
  $('#ecoActivo').checked = sinte.ajustes.ecoActivo;
  activarEco(sinte.ajustes.ecoActivo);
  $('#ecoActivo').addEventListener('change', (e) => activarEco(e.target.checked));

  const FRASES_ONDA = {
    sine: 'Suave y redonda, como un silbido.',
    triangle: 'Dulce, como una flauta.',
    sawtooth: 'Brillante y rasposa, como un violín.',
    square: 'Hueca, como un videojuego antiguo.',
    propia: 'La que tú dibujes. Con picos suena brillante; con curvas, suave.',
  };
  const alElegir = (nombre, hacer) => document.querySelectorAll(`input[name="${nombre}"]`)
    .forEach((r) => r.addEventListener('change', () => hacer(r.value)));

  /* ---------- Editor de la onda ---------- */

  const PUNTOS = 512; // de un ciclo
  const ARMONICOS = 100;
  const tablero = $('#dibujo-onda');
  const lapiz = tablero.getContext('2d');
  let puntos = null;
  let pendiente = 0;
  try {
    const guardada = JSON.parse(localStorage.getItem('onda-propia'));
    if (Array.isArray(guardada) && guardada.length === PUNTOS
      && guardada.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)) puntos = guardada;
  } catch { /* sin memoria en este navegador: se empieza de cero */ }

  function pintarTablero() {
    const escala = devicePixelRatio || 1;
    const ancho = Math.round(tablero.clientWidth * escala);
    const alto = Math.round(tablero.clientHeight * escala);
    if (!ancho || !puntos) return;
    tablero.width = ancho;
    tablero.height = alto;
    const y = (v) => alto / 2 - v * alto * 0.45;
    lapiz.lineWidth = escala;
    lapiz.strokeStyle = '#4a4d4b';
    lapiz.beginPath();
    for (const v of [-1, 0, 1]) { lapiz.moveTo(0, y(v)); lapiz.lineTo(ancho, y(v)); }
    for (const x of [0.25, 0.5, 0.75]) { lapiz.moveTo(x * ancho, 0); lapiz.lineTo(x * ancho, alto); }
    lapiz.stroke();
    lapiz.lineWidth = 3.5 * escala;
    lapiz.lineJoin = 'round';
    lapiz.strokeStyle = Musica.colorClaro(60, estado.reparto).hex;
    lapiz.beginPath();
    for (let i = 0; i <= PUNTOS; i++) lapiz.lineTo((i / PUNTOS) * ancho, y(puntos[i % PUNTOS]));
    lapiz.stroke();
  }
  // Como mucho una vez por fotograma, aunque el dedo mande muchos puntos.
  function ondaCambiada() {
    pendiente ||= requestAnimationFrame(() => {
      pendiente = 0;
      pintarTablero();
      sinte.dibujada(Musica.analizarCiclo(puntos, ARMONICOS));
    });
  }
  function ondaTerminada() {
    sinte.dibujada(Musica.analizarCiclo(puntos, ARMONICOS));
    pintarTablero();
    if (estado.only) revisarAudibles();
    try { localStorage.setItem('onda-propia', JSON.stringify(puntos.map((v) => Math.round(v * 1e3) / 1e3))); } catch { /* no se guarda */ }
  }

  let trazo = null; // { id, i, v }: último punto del dibujo en curso
  function dibujarHasta(e) {
    const r = tablero.getBoundingClientRect();
    const i = Math.min(PUNTOS - 1, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * PUNTOS)));
    const v = Math.min(1, Math.max(-1, (r.top + r.height / 2 - e.clientY) / (r.height * 0.45)));
    const desde = trazo.i ?? i;
    const antes = trazo.v ?? v;
    const pasos = Math.max(1, Math.abs(i - desde));
    for (let k = 0; k <= pasos; k++) {
      puntos[desde + Math.sign(i - desde) * k] = i === desde ? v : antes + ((v - antes) * k) / pasos;
    }
    trazo.i = i;
    trazo.v = v;
    ondaCambiada();
  }
  tablero.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || trazo) return;
    trazo = { id: e.pointerId };
    tablero.setPointerCapture(e.pointerId);
    dibujarHasta(e);
  });
  tablero.addEventListener('pointermove', (e) => {
    if (trazo?.id !== e.pointerId) return;
    const juntos = e.getCoalescedEvents?.() || [];
    for (const p of juntos.length ? juntos : [e]) dibujarHasta(p);
  });
  for (const tipo of ['pointerup', 'pointercancel']) {
    tablero.addEventListener(tipo, (e) => {
      if (trazo?.id !== e.pointerId) return;
      trazo = null;
      ondaTerminada();
    });
  }
  new ResizeObserver(pintarTablero).observe(tablero);

  // La onda que reconstruye el reconocimiento pasa a ser "Tuya".
  function usarOnda(ciclo) {
    puntos = ciclo;
    document.querySelector('input[name="forma"][value="propia"]').click();
    ondaTerminada();
  }

  document.querySelectorAll('[data-ciclo]').forEach((b) => b.addEventListener('click', () => {
    puntos = Musica.ciclo(b.dataset.ciclo, PUNTOS);
    ondaTerminada();
  }));
  $('#suavizar').addEventListener('click', () => { puntos = Musica.suavizar(puntos); ondaTerminada(); });
  // Deja una nota sonando para oír los cambios mientras se dibuja.
  const escuchar = $('#escuchar');
  function oirEditor(si) {
    if (si) tocar('editor', 60, true); else soltar('editor');
    escuchar.setAttribute('aria-pressed', si);
    escuchar.textContent = si ? 'Callar' : 'Escuchar';
  }
  escuchar.addEventListener('click', () => oirEditor(!fuentes.has('editor')));

  alElegir('forma', (v) => {
    if (v === 'propia') {
      // La primera vez se parte de la onda que estaba sonando.
      puntos ||= Musica.ciclo(sinte.ajustes.onda, PUNTOS);
      sinte.dibujada(Musica.analizarCiclo(puntos, ARMONICOS));
    } else oirEditor(false);
    $('#editor-onda').hidden = v !== 'propia';
    sinte.ajustar('onda', v);
    revisarAudibles();
    $('#frase-onda').textContent = FRASES_ONDA[v];
  });
  alElegir('reparto', (v) => {
    $('#opciones-color').hidden = v !== 'uno';
    pintarCon(v === 'uno' ? estado.tono : v);
  });
  function pintarCon(reparto) {
    estado.reparto = reparto;
    dibujarTeclado();
    pintarTablero();
    dibujarRaices();
    reconocer.repintar();
  }
  function elegirTono(hex) {
    estado.tono = hex;
    pintarCon(hex);
  }
  alElegir('tono', (v) => { $('#otro-tono').value = v; elegirTono(v); });
  $('#otro-tono').addEventListener('input', (e) => {
    document.querySelectorAll('input[name="tono"]').forEach((r) => { r.checked = r.value === e.target.value; });
    elegirTono(e.target.value);
  });
  alElegir('escala', (v) => {
    estado.escala = v;
    $('#frase-escala').textContent = Musica.ESCALAS[v].frase;
    dibujarTeclado();
  });

  function dibujarRaices() {
    document.querySelectorAll('#raices label').forEach((l, i) => {
      const { hex, texto } = Musica.color(60 + i, estado.reparto);
      l.style.setProperty('--color', hex);
      l.style.setProperty('--texto', texto);
    });
  }
  Musica.NOTAS.forEach((n, i) => {
    const l = document.createElement('label');
    const r = document.createElement('input');
    r.type = 'radio';
    r.name = 'raiz';
    r.value = i;
    r.checked = i === 0;
    const s = document.createElement('span');
    s.textContent = n;
    l.append(r, s);
    $('#raices').append(l);
  });
  alElegir('raiz', (v) => { estado.raiz = Number(v); dibujarTeclado(); });

  $('#guia').addEventListener('change', (e) => {
    soltarTodo();
    estado.guia = e.target.checked;
    $('#opciones-guia').hidden = !estado.guia;
    dibujarTeclado();
  });
  function activarOnly(si) {
    estado.only = si;
    $('#only').checked = si;
    $('#only-spaze').setAttribute('aria-pressed', si);
    $('#frase-only').hidden = !si;
    revisarAudibles();
  }
  $('#only').addEventListener('change', (e) => activarOnly(e.target.checked));
  $('#only-spaze').addEventListener('click', () => activarOnly(!estado.only));
  $('#completo').addEventListener('change', (e) => { soltarTodo(); estado.completo = e.target.checked; dibujarTeclado(); });
  $('#bajar').addEventListener('click', () => moverOctava(-1));
  $('#subir').addEventListener('click', () => moverOctava(1));
  pantallaChica.addEventListener('change', () => { soltarTodo(); dibujarTeclado(); });

  dibujarRaices();
  dibujarTeclado();
  dibujarOnda();
  navigator.keyboard?.getLayoutMap?.().then((m) => { letras = m; dibujarTeclado(); }).catch(() => {});

  // Ensayo de canciones: solo al abrir la página desde el propio equipo, si existe
  // Sounds/ensayo.js. Esa carpeta no se publica.
  if (location.protocol === 'file:' || ['localhost', '127.0.0.1'].includes(location.hostname)) {
    window.colores = {
      tocar: (fuente, midi) => tocar(fuente, midi, true),
      soltar,
      verTodo(si) { estado.todo = si; dibujarTeclado(); },
      async despertar() { sinte.despertar(); await sinte.ctx.resume(); },
      get avisando() { return spaze.avisando; },
    };
    const guion = document.createElement('script');
    guion.src = 'Sounds/ensayo.js';
    document.body.append(guion);
  }

  window.sinte = sinte; // a mano para las pruebas y para curiosear en la consola
})();
