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

  // Color de una nota: el tono depende de la nota; la claridad, de la octava.
  function color(midi, reparto) {
    const { tono, luz } = RUEDA[REPARTOS[reparto](clase(midi))];
    const L = Math.min(0.95, 0.44 + 0.065 * (octava(midi) - 1) + luz);
    // Se baja la saturación hasta que el color existe en una pantalla sRGB.
    let C = 0.19;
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
    return color(midi, reparto);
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

  const Musica = {
    NOTAS, ESCALAS, REPARTOS, TECLAS_PC, clase, octava, nombre, esSostenido,
    frecuencia, enEscala, color, colorClaro, nivelEnvolvente, inicioEstable,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Musica;
  else raiz.Musica = Musica;
})(typeof self !== 'undefined' ? self : this);
