// Motor de sonido con Web Audio.
// Cada nota: oscilador -> envolvente. Todas juntas: filtro -> eco -> salida.
// Juan José García Gil. Desarrollado con la ayuda de Claude (Anthropic).
(function () {
  'use strict';

  // Sierra y cuadrada suenan más fuerte con la misma amplitud: se compensa.
  const NIVEL_ONDA = { sine: 0.26, triangle: 0.28, sawtooth: 0.15, square: 0.12 };

  // En iPhone y iPad, el modo silencio calla el sonido de Web Audio, pero no el de
  // un reproductor. Los iOS recientes dejan pedirlo (audioSession); en los demás
  // se consigue con un audio mudo en bucle.
  const esIOS = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  let mudo = null;
  let microfono = false; // mientras se usa, iOS necesita otro modo de sonido
  function saltarSilencio() {
    if (navigator.audioSession) { navigator.audioSession.type = microfono ? 'play-and-record' : 'playback'; return; }
    if (!esIOS) return;
    if (!mudo) {
      const n = 8000; // un segundo de silencio, en WAV de 8 bits
      const wav = new DataView(new ArrayBuffer(44 + n));
      const texto = (i, s) => [...s].forEach((c, k) => wav.setUint8(i + k, c.charCodeAt(0)));
      texto(0, 'RIFF'); wav.setUint32(4, 36 + n, true); texto(8, 'WAVEfmt ');
      wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
      wav.setUint32(24, n, true); wav.setUint32(28, n, true);
      wav.setUint16(32, 1, true); wav.setUint16(34, 8, true);
      texto(36, 'data'); wav.setUint32(40, n, true);
      for (let i = 0; i < n; i++) wav.setUint8(44 + i, 128);
      mudo = new Audio(URL.createObjectURL(new Blob([wav.buffer], { type: 'audio/wav' })));
      mudo.loop = true;
      document.addEventListener('visibilitychange', () => { if (document.hidden) mudo.pause(); });
    }
    // Fuera de un toque válido se rechaza; se repite al levantar el dedo.
    if (mudo.paused) mudo.play().catch(() => {});
  }

  class Sinte {
    constructor() {
      this.ctx = null;
      this.propia = null; // la onda dibujada, ya analizada
      this.oida = null; // la que reconstruye el reconocimiento
      this.voces = new Map(); // midi -> voz que está pulsada
      this.enEspera = new Map(); // notas tocadas antes de que arranque el audio
      this.ajustes = {
        onda: 'triangle', brillo: 0.7, resonancia: 1,
        ataque: 0.01, caida: 0.4, sosten: 0.7, salida: 0.3,
        ecoActivo: false, eco: 0.2, ecoTiempo: 0.3, ecoRepeticion: 0.35, volumen: 0.7,
      };
    }

    // El navegador solo deja sonar después de un gesto de la persona.
    despertar() {
      saltarSilencio();
      if (!this.ctx) this.crear();
      if (this.ctx.state === 'running') return;
      this.ctx.resume().then(() => {
        for (const [midi, soltada] of this.enEspera) {
          this.sonar(midi);
          if (soltada) setTimeout(() => this.callar(midi), 250);
        }
        this.enEspera.clear();
      }).catch(() => {});
    }

    conMicro(si) {
      microfono = si;
      saltarSilencio();
    }

    crear() {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.ctx = ctx;
      this.filtro = ctx.createBiquadFilter();
      this.filtro.type = 'lowpass';
      this.retardo = ctx.createDelay(1);
      this.repeticion = ctx.createGain();
      this.nivelEco = ctx.createGain();
      this.limitador = ctx.createDynamicsCompressor();
      this.analizador = ctx.createAnalyser();
      this.analizador.fftSize = 4096;
      this.salida = ctx.createGain();

      this.filtro.connect(this.limitador);
      this.filtro.connect(this.retardo);
      this.retardo.connect(this.repeticion).connect(this.retardo);
      this.retardo.connect(this.nivelEco).connect(this.limitador);
      this.limitador.connect(this.analizador).connect(this.salida).connect(ctx.destination);
      this.aplicar(true);
    }

    // "propia" y "oida" son ondas hechas a medida; las demás las trae Web Audio.
    nivelDe(onda) { return NIVEL_ONDA[onda] ?? this[onda].nivel; }

    formar(osc, onda) {
      if (onda in NIVEL_ONDA) { osc.type = onda; return; }
      const medida = this[onda];
      const { real, imag } = medida;
      // Sin normalizar: el nivel ya está calculado para estos armónicos.
      medida.tabla ||= this.ctx.createPeriodicWave(real, imag, { disableNormalization: true });
      osc.setPeriodicWave(medida.tabla);
    }

    // Cambia la onda dibujada; si está sonando, se oye el cambio al momento.
    dibujada(analisis) {
      this.propia = analisis;
      if (this.ajustes.onda === 'propia') this.ajustar('onda', 'propia');
    }

    ajustar(nombre, valor) {
      this.ajustes[nombre] = valor;
      if (!this.ctx) return;
      if (nombre === 'onda') {
        for (const voz of this.voces.values()) {
          if (voz.prestada) continue;
          this.formar(voz.osc, valor);
          voz.nivel.gain.setTargetAtTime(this.nivelDe(valor), this.ctx.currentTime, 0.01);
        }
      }
      this.aplicar(false);
    }

    aplicar(deGolpe) {
      const a = this.ajustes;
      const t = this.ctx.currentTime;
      const poner = (param, valor) => (deGolpe
        ? param.setValueAtTime(valor, t)
        : param.setTargetAtTime(valor, t, 0.02));
      poner(this.filtro.frequency, Math.min(Musica.corte(a.brillo), this.ctx.sampleRate / 2.2));
      poner(this.filtro.Q, a.resonancia);
      poner(this.retardo.delayTime, a.ecoTiempo);
      poner(this.repeticion.gain, a.ecoRepeticion);
      poner(this.nivelEco.gain, a.ecoActivo ? a.eco : 0);
      poner(this.salida.gain, a.volumen * a.volumen);
    }

    // "prestada": otra onda solo para esta nota.
    pulsar(midi, prestada) {
      this.despertar();
      if (this.ctx.state !== 'running') this.enEspera.set(midi, false);
      else this.sonar(midi, prestada);
    }

    soltar(midi) {
      if (this.enEspera.has(midi)) this.enEspera.set(midi, true);
      else this.callar(midi);
    }

    sonar(midi, prestada) {
      this.callar(midi);
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const { ataque, caida, sosten } = this.ajustes;
      const onda = prestada || this.ajustes.onda;
      const osc = ctx.createOscillator();
      const nivel = ctx.createGain();
      const env = ctx.createGain();
      this.formar(osc, onda);
      osc.frequency.value = Musica.frecuencia(midi);
      nivel.gain.value = this.nivelDe(onda);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(1, t + ataque);
      env.gain.setTargetAtTime(sosten, t + ataque, caida / 4);
      osc.connect(nivel).connect(env).connect(this.filtro);
      osc.start(t);
      osc.onended = () => env.disconnect();
      this.voces.set(midi, { osc, nivel, env, prestada, inicio: t, forma: { ataque, caida, sosten } });
    }

    callar(midi) {
      const voz = this.voces.get(midi);
      if (!voz) return;
      this.voces.delete(midi);
      const t = this.ctx.currentTime;
      const salida = this.ajustes.salida;
      const g = voz.env.gain;
      // Se parte del nivel actual para que no haya chasquido.
      g.cancelScheduledValues(t);
      g.setValueAtTime(Musica.nivelEnvolvente(t - voz.inicio, voz.forma), t);
      g.setTargetAtTime(0, t, salida / 5);
      voz.osc.stop(t + salida * 1.6 + 0.05);
    }
  }

  window.Sinte = Sinte;
})();
