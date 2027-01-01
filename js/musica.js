// Lógica musical y de color, sin sonido ni pantalla. Funciona en el navegador
// (objeto global Musica) y en Node (require), para poder probarla sola.
// Juan José García Gil. Desarrollado con la ayuda de Claude (Anthropic).
(function (raiz) {
  'use strict';

  const NOTAS = ['Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];

  // Rueda de 12 colores: tono (OKLCH, en grados) y ajuste de claridad.
  // El amarillo necesita más luz que el azul para verse como tal.
  const RUEDA = [
    { tono: 25, luz: 0 }, { tono: 42, luz: 0.03 }, { tono: 58, luz: 0.07 }, { tono: 76, luz: 0.10 },
    { tono: 98, luz: 0.14 }, { tono: 142, luz: 0.05 }, { tono: 170, luz: 0.05 }, { tono: 205, luz: 0.05 },
    { tono: 240, luz: 0 }, { tono: 268, luz: -0.04 }, { tono: 303, luz: -0.03 }, { tono: 345, luz: 0 },
  ];

  const REPARTOS = {
    cromatico: (clase) => clase,
    // Cada paso de quinta (7 semitonos) avanza un color en la rueda.
    quintas: (clase) => (clase * 7) % 12,
  };

  const ESCALAS = {
    pentatonica: { nombre: 'Pentatónica', pasos: [0, 2, 4, 7, 9], frase: 'Cinco notas que combinan siempre. La mejor para empezar.' },
    mayor: { nombre: 'Mayor', pasos: [0, 2, 4, 5, 7, 9, 11], frase: 'Suena alegre y luminosa.' },
    menor: { nombre: 'Menor', pasos: [0, 2, 3, 5, 7, 8, 10], frase: 'Suena triste o misteriosa.' },
    blues: { nombre: 'Blues', pasos: [0, 3, 5, 6, 7, 10], frase: 'Suena a guitarra y a noche.' },
  };

  // Código físico de cada tecla del PC, en semitonos desde el primer Do.
  const TECLAS_PC = [
    'KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyV', 'KeyG', 'KeyB', 'KeyH', 'KeyN', 'KeyJ', 'KeyM',
    'KeyQ', 'Digit2', 'KeyW', 'Digit3', 'KeyE', 'KeyR', 'Digit5', 'KeyT', 'Digit6', 'KeyY', 'Digit7', 'KeyU', 'KeyI',
  ];

  const clase = (midi) => ((midi % 12) + 12) % 12;
  const octava = (midi) => Math.floor(midi / 12) - 1;
  const nombre = (midi) => NOTAS[clase(midi)];
  const esSostenido = (midi) => nombre(midi).endsWith('♯');
  const frecuencia = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
  const enEscala = (midi, raizEscala, escala) =>
    ESCALAS[escala].pasos.includes(clase(midi - raizEscala));

  function oklchALineal(L, C, H) {
    const h = (H * Math.PI) / 180;
    const a = C * Math.cos(h);
    const b = C * Math.sin(h);
    const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
    const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
    const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
  }

  const luminancia = (rgb) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];

  // Un color elegido (#rrggbb) en OKLCH: claridad, saturación y tono en grados.
  function hexAOklch(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const q = 0.0259040371 * l + 0.4072456426 * m - 0.4331498108 * s;
    return {
      L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      C: Math.hypot(a, q),
      H: (Math.atan2(q, a) * 180) / Math.PI,
    };
  }

  // Gama de un solo color: de Do a Si, de oscuro a claro, con un giro pequeño del
  // tono para que se distingan mejor. "claro" es para dibujar sobre negro.
  function tonoUnico(midi, hex, claro) {
    const { C, H } = hexAOklch(hex);
    const n = clase(midi);
    return {
      L: claro ? 0.55 + 0.032 * n : 0.37 + 0.034 * n + 0.024 * (octava(midi) - 1),
      C: Math.min(C, 0.25),
      H: H + (n - 5.5) * 2.2,
    };
  }

  // "reparto" es uno de REPARTOS o, para la gama de un solo color, su #rrggbb.
  // Color de una nota: el tono depende de la nota; la claridad, de la octava.
  function color(midi, reparto, claro = false) {
    if (reparto[0] === '#') {
      const { L, C, H } = tonoUnico(midi, reparto, claro);
      return pintar(Math.min(0.95, L), C, H);
    }
    const { tono, luz } = RUEDA[REPARTOS[reparto](clase(midi))];
    return pintar(Math.min(0.95, 0.44 + 0.065 * (octava(midi) - 1) + luz), 0.19, tono);
  }

  function pintar(L, C, tono) {
    // Se baja la saturación hasta que el color existe en una pantalla sRGB.
    let rgb = oklchALineal(L, C, tono);
    while (C > 0 && rgb.some((v) => v < -0.0005 || v > 1.0005)) {
      C -= 0.004;
      rgb = oklchALineal(L, Math.max(C, 0), tono);
    }
    rgb = rgb.map((v) => Math.min(1, Math.max(0, v)));
    const hex = '#' + rgb.map((v) => {
      const s = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
      return Math.round(s * 255).toString(16).padStart(2, '0');
    }).join('');
    const Y = luminancia(rgb);
    // Blanco o negro, lo que contraste más (fórmula de WCAG).
    const conBlanco = 1.05 / (Y + 0.05);
    const conNegro = (Y + 0.05) / 0.05;
    return { hex, texto: conBlanco > conNegro ? '#ffffff' : '#000000', contraste: Math.max(conBlanco, conNegro) };
  }

  // Color para dibujar sobre negro: la misma nota, subida a una octava clara.
  function colorClaro(midi, reparto) {
    while (midi < 72) midi += 12;
    return color(midi, reparto, true);
  }

  // Nivel de la envolvente (0 a 1) t segundos después de pulsar.
  function nivelEnvolvente(t, { ataque, caida, sosten }) {
    if (t <= 0) return 0;
    if (t < ataque) return t / ataque;
    return sosten + (1 - sosten) * Math.exp(-(t - ataque) / (caida / 4));
  }

  // Primer cruce por cero hacia arriba: deja quieta la onda en pantalla.
  function inicioEstable(muestras, limite) {
    for (let i = 1; i < limite; i++) {
      if (muestras[i - 1] < 0 && muestras[i] >= 0) return i;
    }
    return 0;
  }

  // Corte del filtro: de 120 Hz a unos 16 kHz, en pasos iguales para el oído.
  const corte = (brillo) => 120 * Math.pow(2, brillo * 7);

  /* ---------- Qué notas se oyen (modo Only) ---------- */

  // Fuerza de cada armónico según la onda. El seno no tiene más que el primero:
  // por eso sus graves se pierden y los de la sierra no.
  const ARMONICOS = {
    sine: (n) => (n === 1 ? 1 : 0),
    triangle: (n) => (n % 2 ? 1 / (n * n) : 0),
    sawtooth: (n) => 1 / n,
    square: (n) => (n % 2 ? 1 / n : 0),
  };
  // Sensibilidad del oído (curva A): menos en los graves.
  function oido(f) {
    const q = f * f;
    return (1.2589 * 12194 ** 2 * q * q)
      / ((q + 20.6 ** 2) * Math.sqrt((q + 107.7 ** 2) * (q + 737.9 ** 2)) * (q + 12194 ** 2));
  }
  // Un altavoz pequeño, de portátil o móvil, apenas da sonido por debajo de 250 Hz.
  const altavoz = (f) => 1 / Math.sqrt(1 + Math.pow(250 / f, 4));

  // Lo fuerte que se percibe una nota, en decibelios (solo sirve para comparar).
  // "onda" es un nombre o, si la dibujó la persona, la lista de sus armónicos.
  function sonoridad(midi, onda, brillo) {
    const f0 = frecuencia(midi);
    const fc = corte(brillo);
    const fuerza = Array.isArray(onda) ? (n) => onda[n - 1] || 0 : ARMONICOS[onda];
    let potencia = 0;
    for (let n = 1; n <= 60 && n * f0 < 16000; n++) {
      const f = n * f0;
      const filtro = 1 / Math.sqrt(1 + Math.pow(f / fc, 4));
      potencia += (fuerza(n) * filtro * altavoz(f) * oido(f)) ** 2;
    }
    return 10 * Math.log10(potencia);
  }

  // Primera y última nota que se oyen bien: las que no quedan más de MARGEN
  // decibelios por debajo de la más fuerte con el filtro abierto. Si el filtro
  // está tan cerrado que casi nada llega, quedan las dos octavas que mejor se oyen.
  const MARGEN = 24;
  function rangoAudible(onda, brillo) {
    const todas = Array.from({ length: 80 }, (_, i) => 24 + i);
    const abierto = todas.map((m) => sonoridad(m, onda, 1));
    let umbral = Math.max(...abierto) - MARGEN;
    if (!Number.isFinite(umbral)) return { min: 24, max: 103 }; // onda plana: no suena
    // Cerrar el filtro nunca hace audible un grave que no lo era.
    const notas = todas.slice(abierto.findIndex((db) => db >= umbral));
    const niveles = notas.map((m) => sonoridad(m, onda, brillo));
    for (;; umbral--) {
      const oidas = notas.filter((_, i) => niveles[i] >= umbral);
      const min = oidas[0];
      const max = oidas[oidas.length - 1];
      if (max - min >= 24) return { min, max };
    }
  }

  /* ---------- Onda dibujada ---------- */

  // Un ciclo de cada onda conocida, en n puntos de -1 a 1, para empezar a editar.
  const CICLOS = {
    sine: (x) => Math.sin(2 * Math.PI * x),
    triangle: (x) => 1 - 4 * Math.abs(((x + 0.75) % 1) - 0.5),
    sawtooth: (x) => 2 * ((x + 0.5) % 1) - 1,
    square: (x) => (x < 0.5 ? 1 : -1),
  };
  const ciclo = (onda, n) => Array.from({ length: n }, (_, i) => CICLOS[onda](i / n));

  // Descompone un ciclo en sus armónicos (serie de Fourier), como los pide Web Audio.
  function analizarCiclo(puntos, cuantos) {
    const n = puntos.length;
    const real = new Float32Array(cuantos + 1);
    const imag = new Float32Array(cuantos + 1);
    for (let k = 1; k <= cuantos; k++) {
      for (let i = 0; i < n; i++) {
        const a = (2 * Math.PI * k * i) / n;
        real[k] += (puntos[i] * Math.cos(a) * 2) / n;
        imag[k] += (puntos[i] * Math.sin(a) * 2) / n;
      }
    }
    const fuerzas = Array.from({ length: cuantos }, (_, i) => Math.hypot(real[i + 1], imag[i + 1]));
    // Volumen parecido al de las otras ondas, se dibuje lo que se dibuje.
    const oida = Math.sqrt(fuerzas.reduce((s, f, i) => s + (f * oido(262 * (i + 1))) ** 2, 0));
    const plana = oida < 0.004;
    return { real, imag, fuerzas: plana ? [] : fuerzas, nivel: plana ? 0 : Math.min(0.6, 0.09 / oida) };
  }

  // Redondea las esquinas: cada punto pasa a ser la media de sus vecinos.
  function suavizar(puntos) {
    const n = puntos.length;
    const r = Math.round(n / 40);
    return puntos.map((_, i) => {
      let s = 0;
      for (let d = -r; d <= r; d++) s += puntos[(i + d + n) % n];
      return s / (2 * r + 1);
    });
  }

  const Musica = {
    NOTAS, ESCALAS, REPARTOS, TECLAS_PC, clase, octava, nombre, esSostenido,
    frecuencia, enEscala, color, colorClaro, nivelEnvolvente, inicioEstable,
    corte, sonoridad, rangoAudible, ciclo, analizarCiclo, suavizar,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Musica;
  else raiz.Musica = Musica;
})(typeof self !== 'undefined' ? self : this);
