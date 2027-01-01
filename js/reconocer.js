// Reconocimiento: escucha el micrófono (o el propio sintetizador), dice qué suena
// y escribe la partitura. El análisis lo hace el motor en Rust (motor/, js/motor.js).
// El sonido se analiza en este equipo: no se graba ni se envía a ningún sitio.
// Con ese análisis, el teclado vuelve a tocar lo que oyó, voces incluidas.
// Juan José García Gil. Desarrollado con la ayuda de Claude (Anthropic).
(function (raiz) {
  'use strict';

  const TIPOS = [
    { nombre: 'Silencio' },
    { nombre: 'Ruido', frase: 'Muchas frecuencias a la vez, sin ninguna nota clara.' },
    { nombre: 'Golpe', frase: 'Un ruido corto: palmas, percusión.' },
    { nombre: 'Nota', frase: 'Una sola nota a la vez: una melodía.' },
    { nombre: 'Acorde', frase: 'Varias notas a la vez.' },
    { nombre: 'Se desliza', frase: 'Tiene altura, pero no se queda en una nota: voz hablada, una sirena.' },
  ];
  const TOTALES = ['silencio', 'ruido', 'golpes', 'una melodía', 'acordes', 'un sonido que se desliza, como la voz hablada'];
  const ONDAS = ['seno', 'triángulo', 'sierra', 'cuadrada'];
  const MAXIMO = 180; // segundos de escucha
  const BARRAS = 96;
  const TECLAS = 116; // del teclado que habla, desde Mi 0
  const PRIMERA = 16;

  // Pasa el sonido del hilo de audio a la página, en trozos de 1024.
  const PROCESADOR = `registerProcessor('oido', class extends AudioWorkletProcessor {
    constructor() { super(); this.t = new Float32Array(1024); this.n = 0; }
    process([canales]) {
      if (canales.length) for (let i = 0; i < canales[0].length; i++) {
        let v = 0;
        for (const c of canales) v += c[i];
        this.t[this.n++] = v / canales.length;
        if (this.n === 1024) { this.port.postMessage(this.t); this.n = 0; }
      }
      return true;
    }
  });`;

  let compilado = null;
  async function crearMotor(sr) {
    compilado ||= WebAssembly.compile(Uint8Array.from(atob(raiz.MOTOR_WASM), (c) => c.charCodeAt(0)));
    const m = (await WebAssembly.instantiate(await compilado)).exports;
    const s = m.crear(sr);
    // La memoria puede crecer y cambiar de sitio: la vista se pide cada vez.
    const ver = (donde, n) => new Float32Array(m.memory.buffer, donde, n);
    return {
      oir(x) { ver(m.entrada(s), x.length).set(x); m.procesar(s, x.length); },
      barras: () => ver(m.barras(s), BARRAS),
      estado() {
        const e = ver(m.estado(s), 39);
        return {
          tipo: e[0], f0: e[2], onda: e[5], seguro: e[6], segundos: e[7], golpes: e[8],
          ondaTotal: e[9], seguroTotal: e[10], pulso: e[11], notas: [...e.slice(13, 13 + e[12])], cuadros: [...e.slice(19, 25)],
          mezcla: e[37] > 0, armonicos: [...e.slice(25, 37)],
        };
      },
      recrear: (ritmo, velocidad) => m.recrear(s, ritmo, velocidad),
      recrearMas() { const n = m.recrear_mas(s); return ver(m.entrada(s), n); },
      teclas: (instante) => ver(m.teclas(s, instante), TECLAS),
      timbre: () => [...ver(m.timbre(s), 12)],
      partitura(pulso, solo) {
        m.solo_melodia(s, solo ? 1 : 0);
        const n = m.partitura(s, pulso);
        const v = ver(m.notas(s), n * 5);
        return Array.from({ length: n }, (_, i) => ({
          inicio: v[i * 5], fin: v[i * 5 + 1], midi: v[i * 5 + 2], cuando: v[i * 5 + 3], dura: v[i * 5 + 4],
        }));
      },
    };
  }

  raiz.crearReconocer = function ({ estado, sinte, tocar, soltar, usarOnda, hablar }) {
    const $ = (sel) => document.querySelector(sel);
    const panel = $('#reconocer');
    const abrirBoton = $('#abrir-reconocer');
    const boton = $('#escuchar-micro');
    const tocarBoton = $('#tocar-partitura');
    const lienzo = $('#frecuencias');
    const pincel = lienzo.getContext('2d');
    const pulso = $('#pulso');
    let motor = null;
    let escucha = null; // { parar } mientras se oye algo
    let empezando = false;
    let notas = [];
    let pulsoFijo = 0; // 0 = lo busca el motor
    let pulsoOido = 100; // el que encontró
    let ciclo = null; // un ciclo de la onda reconstruida
    let revisado = 0;
    let relojes = [];
    let habla = null; // { parar } mientras el teclado toca lo que oyó
    let hayToma = false;

    /* ---------- Entrada de sonido ---------- */

    async function conectar(ctx, fuente) {
      let oido;
      try {
        // "data:" y no "blob:", que falla al abrir index.html sin servidor.
        if (!ctx.conOido) await ctx.audioWorklet.addModule('data:text/javascript,' + encodeURIComponent(PROCESADOR));
        ctx.conOido = true;
        oido = new AudioWorkletNode(ctx, 'oido', { numberOfOutputs: 1 });
        oido.port.onmessage = (e) => motor?.oir(e.data);
      } catch {
        // El método antiguo, para navegadores que no dejan cargar el anterior.
        oido = ctx.createScriptProcessor(1024, 1, 1);
        oido.onaudioprocess = (e) => motor?.oir(e.inputBuffer.getChannelData(0));
      }
      fuente.connect(oido);
      oido.connect(ctx.destination); // no suena nada: solo hace que trabaje
      return () => {
        fuente.disconnect(oido);
        oido.disconnect();
        if (oido.port) oido.port.onmessage = null; else oido.onaudioprocess = null;
      };
    }

    async function abrirMicro() {
      if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotSupportedError');
      sinte.conMicro(true);
      let flujo;
      let ctx;
      try {
        // Sin los filtros para llamadas: borran la música creyendo que es ruido.
        flujo = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
        ctx = new (raiz.AudioContext || raiz.webkitAudioContext)();
        await ctx.resume();
        motor = await crearMotor(ctx.sampleRate);
        await conectar(ctx, ctx.createMediaStreamSource(flujo));
      } catch (error) {
        flujo?.getTracks().forEach((t) => t.stop());
        ctx?.close();
        sinte.conMicro(false);
        throw error;
      }
      flujo.getTracks()[0].addEventListener('ended', parar); // se desenchufa o se quita el permiso
      return { parar() { flujo.getTracks().forEach((t) => t.stop()); ctx.close(); sinte.conMicro(false); } };
    }

    async function abrirSinte() {
      sinte.despertar();
      await sinte.ctx.resume();
      motor = await crearMotor(sinte.ctx.sampleRate);
      return { parar: await conectar(sinte.ctx, sinte.analizador) };
    }

    const FALLOS = {
      NotAllowedError: 'El navegador no tiene permiso para usar el micrófono. Actívalo en el candado de la barra de direcciones y vuelve a intentarlo.',
      NotFoundError: 'No se encuentra ningún micrófono.',
      NotReadableError: 'Otro programa está usando el micrófono. Ciérralo y vuelve a intentarlo.',
      NotSupportedError: 'Este navegador no deja usar el micrófono en esta página.',
    };

    async function empezar() {
      if (escucha || empezando) return;
      empezando = true;
      callarTodo();
      pulsoFijo = 0;
      const micro = $('input[name="fuente"]:checked').value === 'micro';
      try {
        const nueva = await (micro ? abrirMicro() : abrirSinte());
        // Si se cerró el panel mientras se pedía permiso, no se escucha.
        if (panel.hidden) { nueva.parar(); return; }
        escucha = nueva;
      } catch (error) {
        $('#resumen').textContent = FALLOS[error.name] || `No se puede escuchar: ${error.message}`;
        return;
      } finally { empezando = false; }
      notas = [];
      hayToma = false;
      revisado = 0;
      $('#resumen').textContent = micro ? 'Escuchando el micrófono. Toca, canta o silba.' : 'Escuchando el sintetizador. Toca las teclas de colores.';
      botones();
      escribir();
      mirar();
    }

    function parar() {
      if (!escucha) return;
      escucha.parar();
      escucha = null;
      hayToma = motor.estado().cuadros.slice(1).reduce((a, b) => a + b) >= 10;
      leer();
      reconstruir();
      resumir();
      botones();
      escribir();
    }

    /* ---------- Lo que se ve mientras suena ---------- */

    function mirar() {
      if (!escucha) return;
      requestAnimationFrame(mirar);
      const e = motor.estado();
      const tipo = TIPOS[e.tipo];
      const conNotas = e.tipo === 3 || e.tipo === 4;
      poner('#que-suena', tipo.nombre);
      poner('#frase-suena', e.tipo === 0 ? 'No se oye nada.' : tipo.frase);
      poner('#onda-suena', e.tipo === 3 && e.f0 ? `${Math.round(e.f0)} Hz. ${e.onda < 4 ? `Onda parecida a ${ONDAS[e.onda]}.` : 'Onda compleja.'}` : '');
      const clave = conNotas ? e.notas.join() + estado.reparto : '';
      const caja = $('#notas-suena');
      if (caja.dataset.clave !== clave) {
        caja.dataset.clave = clave;
        caja.replaceChildren(...(conNotas ? e.notas : []).map((m) => {
          const s = document.createElement('span');
          const { hex, texto } = Musica.color(m, estado.reparto);
          s.style.background = hex;
          s.style.color = texto;
          s.textContent = `${Musica.nombre(m)} ${Musica.octava(m)}`;
          return s;
        }));
      }
      pintarBarras(motor.barras());
      if (e.segundos - revisado > 1) {
        revisado = e.segundos;
        leer();
        escribir();
      }
      if (e.segundos > MAXIMO) parar();
    }
    function poner(sel, texto) { const el = $(sel); if (el.textContent !== texto) el.textContent = texto; }

    // Una barra por semitono, de La 0 a Sol♯ 8, con el color de su nota.
    function pintarBarras(barras) {
      const escala = devicePixelRatio || 1;
      const ancho = Math.round(lienzo.clientWidth * escala);
      const alto = Math.round(lienzo.clientHeight * escala);
      if (lienzo.width !== ancho || lienzo.height !== alto) { lienzo.width = ancho; lienzo.height = alto; }
      pincel.clearRect(0, 0, ancho, alto);
      const paso = ancho / BARRAS;
      for (let i = 0; i < BARRAS; i++) {
        pincel.fillStyle = Musica.colorClaro(21 + i, estado.reparto).hex;
        const h = barras[i] * alto * 0.94;
        pincel.fillRect(i * paso + 0.5 * escala, alto - h, paso - escala, h);
      }
    }

    /* ---------- Resultado ---------- */

    const soloMelodia = () => $('input[name="escribir"]:checked').value === 'melodia';
    function leer() {
      notas = motor.partitura(pulsoFijo, soloMelodia());
      if (!pulsoFijo) pulsoOido = motor.estado().pulso;
    }

    // Suma los armónicos medidos: así sale la forma de un ciclo.
    function reconstruir() {
      const e = motor.estado();
      const fuerzas = e.mezcla && soloMelodia() ? motor.timbre() : e.armonicos;
      const N = 512;
      const v = Array.from({ length: N }, (_, i) => fuerzas.reduce((s, f, k) => s + f * Math.sin((2 * Math.PI * (k + 1) * i) / N), 0));
      const alto = Math.max(...v.map(Math.abs));
      ciclo = notas.length && alto > 1e-7 ? v.map((x) => x / alto) : null;
      if (ciclo) {
        sinte.oida = Musica.analizarCiclo(ciclo, 12);
        $('#onda-oida path').setAttribute('d', 'M' + [...ciclo, ...ciclo].map((x, i) => `${(i / 1023 * 76 + 2).toFixed(1)} ${(15 - x * 12).toFixed(1)}`).join('L'));
      }
      $('#onda-oida').toggleAttribute('hidden', !ciclo);
      $('#usar-onda').hidden = !ciclo;
    }

    function resumir() {
      const e = motor.estado();
      const oidos = e.cuadros.slice(1);
      if (oidos.reduce((a, b) => a + b) < 10) { $('#resumen').textContent = 'No se ha oído nada. Acerca el micrófono o sube el volumen.'; return; }
      const gana = 1 + oidos.indexOf(Math.max(...oidos));
      const cancion = e.mezcla && notas.length > 3 && soloMelodia();
      const partes = [cancion ? 'Parece una canción: suenan varias cosas a la vez. De la melodía salen' : `Parece ${TOTALES[gana]}.`];
      if (notas.length) partes.push(`${notas.length} ${notas.length === 1 ? 'nota' : 'notas'}.`);
      if (e.golpes && !cancion) partes.push(`${e.golpes} ${e.golpes === 1 ? 'golpe' : 'golpes'}.`);
      if (notas.length && e.ondaTotal >= 0) {
        if (e.ondaTotal > 3) partes.push('Onda compleja: no se parece a ninguna de las cuatro básicas.');
        else partes.push(`Onda: ${ONDAS[e.ondaTotal]}${e.seguroTotal < 0.35 ? ', aunque con dudas' : ''}.`);
      }
      $('#resumen').textContent = partes.join(' ');
    }

    function escribir() {
      const hay = notas.length > 0;
      $('#zona-partitura').hidden = !hay;
      if (!hay) return;
      const bpm = Math.round(motor.estado().pulso);
      pulso.value = bpm;
      $('output[for="pulso"]').textContent = `${bpm} por minuto`;
      pulso.style.setProperty('--lleno', `${((pulso.value - pulso.min) / (pulso.max - pulso.min)) * 100}%`);
      $('#pulso-solo').disabled = !pulsoFijo;
      const hoja = $('#hoja');
      hoja.innerHTML = Partitura.dibujar(notas, {
        ancho: Math.max(300, hoja.clientWidth - 24), reparto: estado.reparto,
        porCompas: Number($('input[name="compas"]:checked').value),
      }).svg;
      if (escucha) hoja.scrollTop = hoja.scrollHeight;
    }

    function botones() {
      $('#zona-tocar').hidden = !hayToma || !!escucha;
      boton.textContent = escucha ? 'Parar' : 'Escuchar';
      boton.setAttribute('aria-pressed', !!escucha);
      tocarBoton.disabled = !!escucha;
      $('#usar-onda').disabled = !!escucha;
      document.querySelectorAll('input[name="fuente"]').forEach((r) => { r.disabled = !!escucha; });
      $('#vivo').classList.toggle('parado', !escucha);
    }

    // Vuelve a crear todo lo que se oyó: tres tonos puros por tecla, que cambian de fuerza
    // cien veces por segundo. Se prepara por trozos, un poco antes de que suenen.
    async function tocarTodo() {
      callarTodo();
      sinte.despertar();
      const ctx = sinte.ctx;
      await ctx.resume();
      if (habla || escucha) return;
      const velocidad = motor.estado().pulso / pulsoOido || 1;
      const cuantos = motor.recrear(ctx.sampleRate, velocidad);
      const porSegundo = (cuantos / motor.estado().segundos) * velocidad;
      const salida = ctx.createGain();
      salida.connect(sinte.limitador);
      const inicio = ctx.currentTime + 0.15;
      let cuando = inicio;
      let quedan = true;
      let pendientes = [];
      const llenar = () => {
        while (quedan && cuando < ctx.currentTime + 1.2) {
          const x = motor.recrearMas();
          if (!x.length) { quedan = false; break; }
          const trozo = ctx.createBuffer(1, x.length, ctx.sampleRate);
          trozo.copyToChannel(new Float32Array(x), 0);
          const nodo = ctx.createBufferSource();
          nodo.buffer = trozo;
          nodo.connect(salida);
          nodo.start(cuando);
          nodo.onended = () => { pendientes = pendientes.filter((p) => p !== nodo); };
          pendientes.push(nodo);
          cuando += x.length / ctx.sampleRate;
        }
        if (!quedan && ctx.currentTime > cuando) callarTodo();
      };
      const reloj = setInterval(llenar, 100);
      habla = {
        parar() {
          clearInterval(reloj);
          salida.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
          const quedaban = pendientes;
          setTimeout(() => { quedaban.forEach((n) => n.stop()); salida.disconnect(); }, 80);
          hablar(null);
        },
      };
      llenar();
      $('#tocar-todo').textContent = 'Callar';
      const esta = habla;
      (function brillar() {
        if (habla !== esta) return;
        requestAnimationFrame(brillar);
        hablar(motor.teclas(Math.max(0, Math.round((ctx.currentTime - inicio) * porSegundo))), PRIMERA);
      })();
    }
    function callarTodo() {
      callarPartitura();
      habla?.parar();
      habla = null;
      $('#tocar-todo').textContent = 'Tocar lo que se oyó';
    }
    $('#tocar-todo').addEventListener('click', () => (habla ? callarTodo() : tocarTodo()));

    // Toca lo escrito con la onda reconstruida: así se comprueba de oído.
    function callarPartitura() {
      relojes.forEach(clearTimeout);
      relojes = [];
      notas.forEach((_, i) => soltar('partitura' + i));
      tocarBoton.textContent = 'Tocar solo la partitura';
    }
    tocarBoton.addEventListener('click', () => {
      if (relojes.length) { callarPartitura(); return; }
      callarTodo();
      // Con los tiempos que se oyeron, no los redondeados de la partitura. Mover el
      // pulso lo hace todo más rápido o más lento.
      const ritmo = (1000 * pulsoOido) / motor.estado().pulso;
      const origen = Math.min(...notas.map((n) => n.inicio));
      let fin = 0;
      notas.forEach((n, i) => {
        const desde = (n.inicio - origen) * ritmo;
        const hasta = Math.max(desde + 60, (n.fin - origen) * ritmo - 15);
        relojes.push(setTimeout(() => tocar('partitura' + i, n.midi, true, ciclo ? 'oida' : undefined), desde));
        relojes.push(setTimeout(() => soltar('partitura' + i), hasta));
        fin = Math.max(fin, hasta);
      });
      relojes.push(setTimeout(callarPartitura, fin + 50));
      tocarBoton.textContent = 'Callar';
    });

    boton.addEventListener('click', () => (escucha ? parar() : empezar()));
    function fijarPulso(v) {
      callarTodo();
      pulsoFijo = v;
      leer();
      escribir();
    }
    pulso.addEventListener('input', () => fijarPulso(Number(pulso.value)));
    $('#pulso-solo').addEventListener('click', () => fijarPulso(0));
    $('#usar-onda').addEventListener('click', () => usarOnda([...ciclo]));
    document.querySelectorAll('input[name="escribir"]').forEach((r) => r.addEventListener('change', () => {
      if (!motor) return;
      callarTodo();
      leer();
      if (!escucha) { reconstruir(); resumir(); }
      escribir();
    }));
    document.querySelectorAll('input[name="compas"]').forEach((r) => r.addEventListener('change', escribir));

    function mostrar(si) {
      if (!si) { parar(); callarTodo(); }
      panel.hidden = !si;
      abrirBoton.setAttribute('aria-expanded', si);
      if (si) escribir();
    }
    abrirBoton.addEventListener('click', () => mostrar(panel.hidden));
    // Nunca se escucha con la página escondida.
    document.addEventListener('visibilitychange', () => { if (document.hidden) { parar(); callarTodo(); } });
    let anchoAntes = 0;
    new ResizeObserver(() => {
      if (panel.clientWidth === anchoAntes) return;
      anchoAntes = panel.clientWidth;
      escribir();
    }).observe(panel);

    return { repintar: escribir };
  };
})(typeof self !== 'undefined' ? self : this);
