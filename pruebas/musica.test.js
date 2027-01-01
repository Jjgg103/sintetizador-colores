// Pruebas de la lógica musical. Se corren con: node --test pruebas/
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../js/musica.js');

test('frecuencias: La 4 = 440 Hz y Do 4 = 261,63 Hz', () => {
  assert.equal(M.frecuencia(69), 440);
  assert.ok(Math.abs(M.frecuencia(60) - 261.6256) < 0.001);
  assert.equal(M.nombre(60) + M.octava(60), 'Do4');
});

test('cada reparto usa 12 colores distintos', () => {
  for (const r of Object.keys(M.REPARTOS)) {
    const colores = new Set(Array.from({ length: 12 }, (_, i) => M.color(60 + i, r).hex));
    assert.equal(colores.size, 12, r);
  }
});

test('por quintas, una quinta avanza un solo color', () => {
  for (let c = 0; c < 12; c++) {
    assert.equal(M.REPARTOS.quintas((c + 7) % 12), (M.REPARTOS.quintas(c) + 1) % 12);
  }
});

test('más claro cuanto más agudo, y el nombre siempre legible (4,5:1)', () => {
  const luz = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (const r of Object.keys(M.REPARTOS)) {
    for (let m = 24; m <= 96; m++) {
      assert.ok(M.color(m, r).contraste >= 4.5, `${r} ${m}`);
      if (m >= 36) assert.ok(luz(M.color(m, r).hex) > luz(M.color(m - 12, r).hex), `${r} ${m}`);
    }
  }
});

test('escalas', () => {
  const notas = (raiz, e) => Array.from({ length: 12 }, (_, i) => 60 + i).filter((m) => M.enEscala(m, raiz, e)).map(M.nombre);
  assert.deepEqual(notas(0, 'mayor'), ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Si']);
  assert.deepEqual(notas(9, 'menor'), ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Si']);
  assert.deepEqual(notas(7, 'pentatonica'), ['Re', 'Mi', 'Sol', 'La', 'Si']);
});

test('25 teclas del PC, sin repetir', () => {
  assert.equal(new Set(M.TECLAS_PC).size, 25);
});

test('envolvente: sube, llega a 1 y baja al sostén', () => {
  const f = { ataque: 0.1, caida: 0.4, sosten: 0.5 };
  assert.equal(M.nivelEnvolvente(0, f), 0);
  assert.ok(Math.abs(M.nivelEnvolvente(0.05, f) - 0.5) < 1e-9);
  assert.equal(M.nivelEnvolvente(0.1, f), 1);
  assert.ok(Math.abs(M.nivelEnvolvente(5, f) - 0.5) < 1e-6);
});

test('sobre negro, las notas graves conservan su propio color', () => {
  for (const r of Object.keys(M.REPARTOS)) {
    for (let m = 24; m < 72; m++) assert.equal(M.colorClaro(m, r).hex, M.color(72 + M.clase(m), r).hex);
  }
});

test('Only: el seno pierde los graves y la sierra no', () => {
  const min = (onda) => M.rangoAudible(onda, 0.7).min;
  const min0 = (onda) => M.rangoAudible(onda, 1).min;
  assert.ok(min('sine') > 43 && min('sine') <= 55, String(min('sine')));
  assert.ok(min('sine') >= min('triangle') && min('triangle') > min('sawtooth'));
  // Cerrar el filtro nunca hace audible un grave que no lo era.
  for (const onda of ['sine', 'triangle', 'sawtooth', 'square']) {
    for (let b = 0; b <= 1; b += 0.05) {
      const r = M.rangoAudible(onda, b);
      assert.ok(r.min >= min0(onda), `${onda} ${b}: ${r.min}`);
      // Con menos de dos octavas, Spaze no podría repartir bien las notas.
      assert.ok(r.max - r.min >= 24, `${onda} ${b}: ${r.min}-${r.max}`);
    }
  }
});

test('un solo color: 12 tonos distintos de la misma familia, legibles y más claros al subir', () => {
  const luz = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).reduce((s, v, i) => s + v * [0.2, 0.7, 0.1][i], 0);
  for (const base of ['#2f6fe4', '#f0569d', '#2fa34a', '#8a4fe0', '#e8701a', '#000000', '#ffffff', '#ffff00']) {
    for (const pinta of [(m) => M.color(m, base), (m) => M.colorClaro(m, base)]) {
      const tonos = Array.from({ length: 12 }, (_, i) => pinta(72 + i).hex);
      assert.equal(new Set(tonos).size, 12, base);
      for (let i = 1; i < 12; i++) assert.ok(luz(tonos[i]) > luz(tonos[i - 1]), `${base} ${tonos}`);
    }
    for (let m = 24; m <= 103; m++) assert.ok(M.color(m, base).contraste >= 4.5, `${base} ${m}`);
  }
  // Con azul manda el azul; con rosa, el rojo.
  for (let m = 48; m < 72; m++) {
    const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const [r, g, b] = rgb(M.color(m, '#2f6fe4').hex);
    assert.ok(b > r && b > g, `azul ${m}: ${r},${g},${b}`);
    const [r2, g2, b2] = rgb(M.color(m, '#f0569d').hex);
    assert.ok(r2 > b2 && b2 > g2, `rosa ${m}: ${r2},${g2},${b2}`);
  }
});
