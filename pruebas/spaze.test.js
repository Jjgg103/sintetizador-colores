// Pruebas de la geometría de Spaze. Se corren con: node --test pruebas/
const test = require('node:test');
const assert = require('node:assert/strict');
const { FIGURAS, CONTORNOS, repartir } = require('../js/spaze.js');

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

test('los cuadros llenan el espacio y todas las notas se oyen bien', () => {
  const escalas = [[...Array(12).keys()], [0, 2, 4, 5, 7, 9, 11], [0, 2, 4, 7, 9], [0, 3, 5, 6, 7, 10]];
  for (const [w, h] of [[1440, 844], [390, 780], [844, 340], [2560, 1380]]) {
    for (const pasos of escalas) {
      for (let octava = 1; octava <= 5; octava++) {
        const m = repartir(w, h, pasos, octava * 12);
        assert.equal(m.cuadros.length, m.columnas * m.filas);
        assert.ok(m.w >= 55 && m.h >= 55, `${w}x${h}`);
        for (const q of m.cuadros) {
          assert.ok(q.x - q.lado / 2 >= 0 && q.x + q.lado / 2 <= w && q.y - q.lado / 2 >= 0 && q.y + q.lado / 2 <= h);
          assert.ok(q.midi >= 12 && q.midi <= 108, `${w}x${h} octava ${octava}: ${q.midi}`);
          assert.ok(pasos.includes(q.midi % 12));
        }
      }
    }
  }
});
