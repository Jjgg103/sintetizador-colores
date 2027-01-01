// Pruebas de la partitura y del motor de reconocimiento. Se corren con: node --test pruebas/
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/partitura.js');
require('../js/motor.js');

const nota = (cuando, dura, midi = 60) => ({ cuando, dura, midi });

test('todos los compases quedan llenos, en 4/4 y en 3/4', () => {
  for (const largo of [16, 12]) {
    for (let i = 0; i < 300; i++) {
      const notas = [];
      for (let t = i % 5; t < 60;) {
        const d = 1 + ((i * 7 + t * 3) % 9);
        notas.push(nota(t, d));
        t += d + ((i + t) % 4 === 0 ? 2 : 0);
      }
      const total = Math.ceil(Math.max(...notas.map((n) => n.cuando + n.dura)) / largo);
      for (const c of P.repartir(notas, largo, total)) {
        assert.equal(c.reduce((s, e) => s + e.d, 0), largo);
      }
    }
  }
});

test('una nota que pasa de compás se liga', () => {
  const [a, b] = P.repartir([nota(12, 8)], 16, 2);
  assert.deepEqual(a.filter((e) => e.notas.length).map((e) => [e.pos, e.d, e.ligada]), [[12, 4, true]]);
  assert.deepEqual([b[0].d, b[0].sigue, b[0].ligada], [4, true, false]);
});

test('el dibujo no tiene números rotos, con graves, agudos y acordes', () => {
  const casos = [[], [nota(0, 16)], [nota(0, 4, 36), nota(0, 4, 84), nota(4, 3, 61), nota(7, 1, 60), nota(8, 6, 62), nota(8, 6, 64)]];
  for (const ancho of [320, 900]) {
    for (const c of casos) assert.doesNotMatch(P.dibujar(c, { ancho }).svg, /NaN|undefined|Infinity/);
  }
});

test('el motor en WebAssembly reconoce una nota y su onda', async () => {
  const { instance } = await WebAssembly.instantiate(Buffer.from(globalThis.MOTOR_WASM, 'base64'));
  const m = instance.exports;
  const s = m.crear(48000);
  for (let i = 0; i < 48000; i += 1024) {
    const hueco = new Float32Array(m.memory.buffer, m.entrada(s), 1024);
    for (let k = 0; k < 1024; k++) hueco[k] = 0.1 * Math.sign(Math.sin((2 * Math.PI * 440 * (i + k)) / 48000));
    m.procesar(s, 1024);
  }
  const e = new Float32Array(m.memory.buffer, m.estado(s), 39);
  assert.equal(e[0], 3); // nota
  assert.equal(e[9], 3); // cuadrada
  assert.equal(m.partitura(s, 0), 1);
  assert.equal(new Float32Array(m.memory.buffer, m.notas(s), 5)[2], 69);
});
