// Motor de sonido con Web Audio.
// Cada nota: oscilador -> envolvente. Todas juntas: filtro -> eco -> salida.
// Juan José García Gil. Desarrollado con la ayuda de Claude (Anthropic).
(function () {
  'use strict';

  // Sierra y cuadrada suenan más fuerte con la misma amplitud: se compensa.
  const NIVEL_ONDA = { sine: 0.26, triangle: 0.28, sawtooth: 0.15, square: 0.12 };

  class Sinte {
    constructor() {
      this.ctx = null;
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

    ajustar(nombre, valor) {
      this.ajustes[nombre] = valor;
      if (!this.ctx) return;
      if (nombre === 'onda') {
        for (const voz of this.voces.values()) {
          voz.osc.type = valor;
          voz.nivel.gain.setTargetAtTime(NIVEL_ONDA[valor], this.ctx.currentTime, 0.01);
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
      // De 120 Hz a unos 16 kHz, en pasos iguales para el oído.
      poner(this.filtro.frequency, Math.min(120 * Math.pow(2, a.brillo * 7), this.ctx.sampleRate / 2.2));
      poner(this.filtro.Q, a.resonancia);
      poner(this.retardo.delayTime, a.ecoTiempo);
      poner(this.repeticion.gain, a.ecoRepeticion);
      poner(this.nivelEco.gain, a.ecoActivo ? a.eco : 0);
      poner(this.salida.gain, a.volumen * a.volumen);
    }

    pulsar(midi) {
      this.despertar();
      if (this.ctx.state !== 'running') this.enEspera.set(midi, false);
      else this.sonar(midi);
    }

    soltar(midi) {
      if (this.enEspera.has(midi)) this.enEspera.set(midi, true);
      else this.callar(midi);
    }

    sonar(midi) {
      this.callar(midi);
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const { onda, ataque, caida, sosten } = this.ajustes;
      const osc = ctx.createOscillator();
      const nivel = ctx.createGain();
      const env = ctx.createGain();
      osc.type = onda;
      osc.frequency.value = Musica.frecuencia(midi);
      nivel.gain.value = NIVEL_ONDA[onda];
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(1, t + ataque);
      env.gain.setTargetAtTime(sosten, t + ataque, caida / 4);
      osc.connect(nivel).connect(env).connect(this.filtro);
      osc.start(t);
      osc.onended = () => env.disconnect();
      this.voces.set(midi, { osc, nivel, env, inicio: t, forma: { ataque, caida, sosten } });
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
