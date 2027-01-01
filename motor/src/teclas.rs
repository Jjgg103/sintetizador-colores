// El teclado que habla: descompone el sonido en una tecla por semitono, de Mi 0 a
// Si 9, y lo vuelve a crear con tres tonos puros por tecla. Cada centésima de segundo
// cada tono cambia de fuerza y se afina un poco, y así salen también las voces y la batería.
// En los agudos, lo que no tiene nota (platillos, consonantes) suena como ruido filtrado.
use crate::fft::{Espectro, Fft};
use crate::tono::{a_hz, a_midi};
use std::collections::VecDeque;
use std::f32::consts::TAU;

pub const PRIMERA: usize = 16;
pub const TECLAS: usize = 116;
/// Tonos puros que se reparten cada tecla. Impar, para que uno caiga en su centro.
const POR_TECLA: usize = 3;
const TONOS: usize = TECLAS * POR_TECLA;

/// Bandas de ruido, para platillos y consonantes: de cuatro teclas, desde Do 7.
const RUIDO_DESDE: usize = 96 - PRIMERA;
const ANCHO: usize = 4;
const RUIDOS: usize = (TECLAS - RUIDO_DESDE) / ANCHO;
/// Lo plano que es el espectro de una banda: por debajo es todo tono; por encima, todo
/// ruido. El ruido puro da cerca de 0,56.
const PLANO: (f32, f32) = (0.35, 0.55);
const VENTANA: (usize, usize) = (1, 4); // qué espectro lo mide y cuánto va atrasado
const BUCLE: usize = 1 << 16; // muestras de ruido preparadas de cada banda

/// Altura del centro de un tono.
fn centro(j: usize) -> f32 {
    PRIMERA as f32 - 0.5 + (j as f32 + 0.5) / POR_TECLA as f32
}

/// Un instante: fuerza de cada tono en medios decibelios (0 = callado) y cuánto se
/// aparta de su centro, en centésimas de semitono.
#[derive(Clone)]
struct Instante {
    fuerza: [u8; TONOS],
    afina: [i8; TONOS],
    ruido: [u8; RUIDOS], // qué parte de cada banda es ruido, de 0 a 255
}
const NADA: Instante = Instante { fuerza: [0; TONOS], afina: [0; TONOS], ruido: [0; RUIDOS] };

fn a_byte(amp: f32) -> u8 {
    (2.0 * (20.0 * amp.max(1e-7).log10() + 100.0)).clamp(0.0, 255.0) as u8
}
fn de_byte(b: u8) -> f32 {
    if b == 0 { 0.0 } else { 10f32.powf((b as f32 * 0.5 - 100.0) / 20.0) }
}

/// Primera tecla de cada banda y cuántos instantes va atrasada su ventana. Los graves
/// necesitan ventanas largas para separar notas; los agudos, cortas para las consonantes.
const BANDAS: [(usize, usize); 5] = [(0, 8), (55 - PRIMERA, 4), (78 - PRIMERA, 2), (98 - PRIMERA, 1), (TECLAS, 0)];

/// Un tono deja un pico y valles hondos; el ruido llena toda la banda por igual.
fn medir_ruido(m: &[f32], sr: f32) -> [u8; RUIDOS] {
    let hz = sr / (2 * m.len()) as f32;
    std::array::from_fn(|b| {
        let borde = |b: usize| (a_hz((PRIMERA + RUIDO_DESDE + b * ANCHO) as f32 - 0.5) / hz) as usize;
        let (a, z) = (borde(b), borde(b + 1).min(m.len()));
        if z < a + 4 {
            return 0;
        }
        let (mut suma, mut logs) = (0.0f32, 0.0f32);
        for v in &m[a..z] {
            let e = v * v + 1e-14;
            suma += e;
            logs += e.ln();
        }
        let n = (z - a) as f32;
        let plano = (logs / n).exp() / (suma / n);
        (255.0 * ((plano - PLANO.0) / (PLANO.1 - PLANO.0)).clamp(0.0, 1.0)) as u8
    })
}

/// Ruido de cada banda, con la fuerza de un tono de amplitud 1. Se hace dando a cada
/// frecuencia de la banda una fase al azar; así el bucle se repite sin saltos.
fn crear_ruidos(sr: f32) -> Vec<Vec<f32>> {
    let fft = Fft::nueva(BUCLE);
    let mut azar = 0x2545_F491u32;
    (0..RUIDOS).map(|b| {
        let (mut re, mut im) = (vec![0.0f32; BUCLE], vec![0.0f32; BUCLE]);
        let medio = (PRIMERA + RUIDO_DESDE + b * ANCHO) as f32 - 0.5 + ANCHO as f32 / 2.0;
        let mut energia = 0.0f32;
        for i in 1..BUCLE / 2 {
            let d = (a_midi(i as f32 * sr / BUCLE as f32) - medio).abs() - 1.0;
            if d >= 2.0 {
                continue;
            }
            // Las bandas vecinas se cruzan sin dejar huecos ni sumar de más.
            let peso = (d.max(0.0) * TAU / 8.0).cos();
            azar ^= azar << 13;
            azar ^= azar >> 17;
            azar ^= azar << 5;
            let (s, c) = (azar as f32 / u32::MAX as f32 * TAU).sin_cos();
            (re[i], im[i]) = (peso * c, peso * s);
            energia += peso * peso;
        }
        fft.directa(&mut re, &mut im);
        let escala = 1.0 / energia.max(1e-9).sqrt();
        re.iter_mut().for_each(|v| *v *= escala);
        re
    }).collect()
}

#[derive(Default)]
pub struct Teclas {
    instantes: Vec<Instante>,
    // Reproducción
    suelo: Vec<f32>,
    fases: Vec<f32>,
    amplitudes: Vec<f32>,
    frecuencias: Vec<f32>,
    ruidos: Vec<Vec<f32>>, // un bucle de ruido filtrado por banda
    soplos: [f32; RUIDOS], // su fuerza ahora
    volumen: f32,
    por_instante: f32,
    sr: f32,
    hecho: u64,
    pendiente: VecDeque<f32>,
}

impl Teclas {
    /// `espectros`: ventanas de 2n, n, n/2 y n/4 que acaban todas ahora.
    pub fn apuntar(&mut self, espectros: [&Espectro; 4], sr: f32) {
        let ahora = self.instantes.len();
        self.instantes.push(NADA);
        if ahora >= VENTANA.1 {
            self.instantes[ahora - VENTANA.1].ruido = medir_ruido(&espectros[VENTANA.0].mag, sr);
        }
        for (e, par) in espectros.iter().zip(BANDAS.windows(2)) {
            let ((desde, atraso), hasta) = (par[0], par[1].0);
            if ahora < atraso {
                continue;
            }
            let fila = &mut self.instantes[ahora - atraso];
            let m = &e.mag;
            let hz = sr / (2 * m.len()) as f32;
            let a = ((a_hz((PRIMERA + desde) as f32 - 1.0) / hz) as usize).max(1);
            let b = ((a_hz((PRIMERA + hasta) as f32 + 1.0) / hz) as usize + 1).min(m.len() - 2);
            let mut energia = [0.0f32; TONOS];
            let mut mayor = [0.0f32; TONOS];
            let mut valle = a;
            for i in a..b {
                if m[i] < m[i - 1] || m[i] <= m[i + 1] {
                    continue;
                }
                // Cada pico se queda la energía que hay entre sus dos valles.
                let mut fin = i + 1;
                while fin < m.len() - 1 && m[fin + 1] < m[fin] {
                    fin += 1;
                }
                let suya = m[valle..fin].iter().map(|v| v * v).sum::<f32>() / 1.5;
                valle = fin;
                let (x, y, z) = (m[i - 1].max(1e-9).ln(), m[i].max(1e-9).ln(), m[i + 1].max(1e-9).ln());
                let q = x - 2.0 * y + z;
                let p = if q < -1e-6 { (0.5 * (x - z) / q).clamp(-0.5, 0.5) } else { 0.0 };
                let midi = a_midi((i as f32 + p) * hz);
                let j = (midi - PRIMERA as f32 + 0.5) * POR_TECLA as f32;
                if j < (desde * POR_TECLA) as f32 || j >= (hasta * POR_TECLA) as f32 {
                    continue;
                }
                let k = j as usize;
                energia[k] += suya;
                if suya > mayor[k] {
                    mayor[k] = suya;
                    fila.afina[k] = ((midi - centro(k)) * 100.0) as i8;
                }
            }
            for k in desde * POR_TECLA..hasta * POR_TECLA {
                fila.fuerza[k] = a_byte(energia[k].sqrt());
            }
        }
    }

    pub fn cuantos(&self) -> usize {
        self.instantes.len()
    }

    /// Lo que suena una tecla: la suma de sus tonos.
    fn entera(&self, instante: usize, tecla: usize) -> f32 {
        self.instantes.get(instante).map_or(0.0, |i| {
            i.fuerza[tecla * POR_TECLA..][..POR_TECLA].iter().map(|b| de_byte(*b).powi(2)).sum::<f32>().sqrt()
        })
    }
    pub fn fuerza(&self, instante: usize, tecla: usize) -> f32 {
        let a = self.entera(instante, tecla);
        // El zumbido constante de la sala y del micrófono no se toca.
        let s = self.suelo.get(tecla).copied().unwrap_or(0.0);
        (a * a - s * s).max(0.0).sqrt()
    }
    pub fn volumen(&self) -> f32 {
        self.volumen
    }

    /// Prepara la reproducción. `velocidad` no cambia la altura.
    pub fn preparar(&mut self, sr: f32, segundos_por_instante: f32, velocidad: f32) {
        if self.ruidos.is_empty() || self.sr != sr {
            self.ruidos = crear_ruidos(sr);
        }
        self.soplos = [0.0; RUIDOS];
        self.sr = sr;
        self.por_instante = (segundos_por_instante * sr / velocidad).max(16.0);
        self.hecho = 0;
        self.pendiente.clear();
        self.amplitudes = vec![0.0; TONOS];
        self.frecuencias = vec![0.0; TONOS];
        // Fases repartidas: si todas empezaran a cero habría un chasquido.
        self.fases = (0..TONOS).map(|k| (k * k) as f32 * 2.399963 % TAU).collect();
        self.suelo = (0..TECLAS).map(|k| {
            let mut v: Vec<f32> = (0..self.cuantos()).map(|i| self.entera(i, k)).collect();
            if v.len() < 100 {
                return 0.0;
            }
            v.sort_by(f32::total_cmp);
            (v[v.len() / 33] * 1.5).min(0.003)
        }).collect();
        let mut niveles: Vec<f32> = (0..self.cuantos())
            .map(|i| (0..TECLAS).map(|k| self.fuerza(i, k).powi(2)).sum::<f32>()).collect();
        niveles.sort_by(f32::total_cmp);
        let fuerte = niveles.get(niveles.len() * 19 / 20).copied().unwrap_or(0.0).sqrt();
        self.volumen = if fuerte > 1e-5 { (0.3 / fuerte).min(400.0) } else { 0.0 };
    }

    /// Crea las siguientes muestras. Devuelve cuántas; 0 al acabar.
    pub fn sonar(&mut self, salida: &mut [f32]) -> usize {
        while self.pendiente.len() < salida.len() {
            let i = (self.hecho as f64 / self.por_instante as f64).round() as usize;
            if self.por_instante == 0.0 || i > self.cuantos() {
                break;
            }
            self.instante(i);
        }
        let n = salida.len().min(self.pendiente.len());
        for v in &mut salida[..n] {
            *v = self.pendiente.pop_front().unwrap();
        }
        n
    }

    fn instante(&mut self, i: usize) {
        let fin = ((i + 1) as f64 * self.por_instante as f64).round() as u64;
        let n = (fin - self.hecho) as usize;
        let desde = self.hecho as usize;
        self.hecho = fin;
        let mut trozo = vec![0.0f32; n];
        let (antes, giros, fases) = (self.amplitudes.clone(), self.frecuencias.clone(), self.fases.clone());
        let mut nuevas: Vec<f32> = (0..TECLAS).flat_map(|t| {
            let toda = self.entera(i, t);
            let g = if toda > 0.0 { self.fuerza(i, t) / toda * self.volumen } else { 0.0 };
            (0..POR_TECLA).map(move |j| (t * POR_TECLA + j, g))
        }).map(|(k, g)| self.instantes.get(i).map_or(0.0, |x| de_byte(x.fuerza[k]) * g)).collect();
        for b in 0..RUIDOS {
            // Se reparte la energía: una parte a los tonos de la banda y otra al ruido.
            let parte = self.instantes.get(i).map_or(0.0, |x| x.ruido[b] as f32 / 255.0);
            let tonos = &mut nuevas[(RUIDO_DESDE + b * ANCHO) * POR_TECLA..][..ANCHO * POR_TECLA];
            let a1 = (parte * tonos.iter().map(|a| a * a).sum::<f32>()).sqrt();
            tonos.iter_mut().for_each(|a| *a *= (1.0 - parte).sqrt());
            let a0 = std::mem::replace(&mut self.soplos[b], a1);
            if a0 < 2e-5 && a1 < 2e-5 {
                continue;
            }
            let sube = (a1 - a0) / n as f32;
            for (j, v) in trozo.iter_mut().enumerate() {
                *v += (a0 + sube * j as f32) * self.ruidos[b][(desde + j) % BUCLE];
            }
        }
        for k in 0..TONOS {
            let (a0, mut w0) = (antes[k], if antes[k] > 0.0 { giros[k] } else { 0.0 });
            let a1 = nuevas[k];
            let afina = self.instantes.get(i).map_or(0.0, |x| x.afina[k] as f32 / 100.0);
            let f = a_hz(centro(k) + afina);
            // Si el sonido se desliza desde el tono de al lado, sigue su misma onda.
            if a0 == 0.0 && a1 > 0.0 {
                let vecino = [k.wrapping_sub(1), k + 1].into_iter()
                    .filter(|v| *v < TONOS && antes[*v] > 0.0 && nuevas[*v] == 0.0)
                    .max_by(|x, y| antes[*x].total_cmp(&antes[*y]));
                if let Some(v) = vecino {
                    self.fases[k] = fases[v];
                    w0 = giros[v];
                }
            }
            let a1 = if f < self.sr * 0.47 { a1 } else { 0.0 };
            let w1 = if a1 > 0.0 { TAU * f / self.sr } else { w0 };
            let w0 = if w0 > 0.0 { w0 } else { w1 };
            self.amplitudes[k] = a1;
            self.frecuencias[k] = w1;
            if a0 < 2e-5 && a1 < 2e-5 {
                continue;
            }
            // Un punto que gira: z es la onda, r lo que gira cada vez y q lo que cambia r.
            let cambio = (w1 - w0) / n as f32;
            let (mut zs, mut zc) = self.fases[k].sin_cos();
            let (mut rs, mut rc) = (w0 + 0.5 * cambio).sin_cos();
            let (qs, qc) = cambio.sin_cos();
            let sube = (a1 - a0) / n as f32;
            let mut a = a0;
            for v in trozo.iter_mut() {
                *v += a * zs;
                a += sube;
                (zs, zc) = (zs * rc + zc * rs, zc * rc - zs * rs);
                (rs, rc) = (rs * qc + rc * qs, rc * qc - rs * qs);
            }
            self.fases[k] = (self.fases[k] + 0.5 * (w0 + w1) * n as f32) % TAU;
        }
        self.pendiente.extend(trozo);
    }
}
