// Pruebas de la geometría de Spaze. Se corren con: node --test pruebas/
const test = require('node:test');
const assert = require('node:assert/strict');
const Musica = require('../js/musica.js');
const { FIGURAS, CONTORNOS, repartir, lejania, piezaEn } = require('../js/spaze.js');

test('cada figura tiene su contorno sobre su propio radio', () => {
  for (const f of ['sine', 'triangle', 'square']) {
    for (const [x, y] of CONTORNOS[f]) {
      assert.ok(Math.abs(Math.hypot(x, y) - FIGURAS[f](Math.atan2(y, x))) < 1e-6, f);
    }
  }
  assert.equal(CONTORNOS.square.length, 4);
  assert.equal(CONTORNOS.triangle.length, 3);
});

test('la figura cuadrada tiene lados rectos y derechos', () => {
  const lado = FIGURAS.square(0);
  for (const a of [-0.7, -0.3, 0, 0.4, 0.7]) assert.ok(Math.abs(Math.cos(a) * FIGURAS.square(a) - lado) < 1e-9);
});

const ONDAS = Object.keys(FIGURAS);
const PANTALLAS = [[1440, 844], [390, 780], [844, 340], [2560, 1380]];

test('las piezas encajan: cubren casi todo y no se montan', () => {
  const minimo = { sine: 0.84, triangle: 0.92, square: 0.92, sawtooth: 0.78, propia: 0.92 };
  for (const [w, h] of PANTALLAS) {
    for (const onda of ONDAS) {
      const m = repartir(w, h, [0, 2, 4, 7, 9], 48, onda);
      let dentro = 0;
      let total = 0;
      for (let x = 1.5; x < w; x += w / 110) {
        for (let y = 1.5; y < h; y += h / 110) {
          const n = m.piezas.filter((q) => lejania(q, onda, x, y) < 1).length;
          assert.ok(n <= 1, `${onda} ${w}x${h}: ${n} piezas en ${x}, ${y}`);
          dentro += n;
          total++;
        }
      }
      assert.ok(dentro / total > minimo[onda], `${onda} ${w}x${h}: ${dentro / total}`);
      const { rx, ry } = m.piezas[0];
      assert.ok(Math.abs(Math.log(rx / ry)) < 0.16, `${onda} ${w}x${h} estirada: ${rx / ry}`);
    }
  }
});

test('al tocar una pieza suena esa pieza', () => {
  for (const onda of ONDAS) {
    const m = repartir(1440, 844, [0, 2, 4, 7, 9], 48, onda);
    for (const q of m.piezas) assert.equal(piezaEn(m, q.x, q.y), q);
  }
});

test('las piezas caben y todas las notas se oyen bien', () => {
  const escalas = [[...Array(12).keys()], [0, 2, 4, 5, 7, 9, 11], [0, 2, 4, 7, 9], [0, 3, 5, 6, 7, 10]];
  for (const [w, h] of PANTALLAS) {
    for (const pasos of escalas) {
      for (const onda of ONDAS) {
        for (let octava = 1; octava <= 5; octava++) {
          for (const q of repartir(w, h, pasos, octava * 12, onda).piezas) {
            assert.ok(q.x >= -1e-6 && q.x <= w + 1e-6);
            for (const [, vy] of CONTORNOS[onda]) {
              const y = q.y + vy * q.ry * q.sentido;
              assert.ok(y >= -q.ry * 0.2 && y <= h + q.ry * 0.2, `${onda} ${w}x${h}: ${y}`);
            }
            assert.ok(q.midi >= 12 && q.midi <= 108, `${onda} ${w}x${h} octava ${octava}: ${q.midi}`);
            assert.ok(pasos.includes(q.midi % 12));
          }
        }
      }
    }
  }
});

test('en modo Only, todas las piezas de Spaze se oyen', () => {
  const escalas = [[...Array(12).keys()], ...Object.values(Musica.ESCALAS).map((e) => e.pasos)];
  for (const [w, h] of PANTALLAS) {
    for (const onda of ONDAS) {
      for (const brillo of [0, 0.3, 0.7, 1]) {
        const r = Musica.rangoAudible(onda === 'propia' ? [0.2, 0.8, 0, 0.3] : onda, brillo);
        for (const pasos of escalas) {
          for (const base of [12, 36, 47, 71]) {
            for (const q of repartir(w, h, pasos, base, onda, r).piezas) {
              assert.ok(q.midi >= r.min && q.midi <= r.max, `${onda} ${brillo}: ${q.midi}`);
              assert.ok(pasos.includes((q.midi - base + 120) % 12));
            }
          }
        }
      }
    }
  }
});
