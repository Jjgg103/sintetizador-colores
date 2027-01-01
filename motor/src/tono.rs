// Altura de una nota sola y descomposición de varias a la vez.
use crate::fft::Fft;

pub fn a_midi(f: f32) -> f32 {
    69.0 + 12.0 * (f / 440.0).log2()
}
pub fn a_hz(midi: f32) -> f32 {
    440.0 * 2f32.powf((midi - 69.0) / 12.0)
}

/// Busca cada cuánto se repite la onda (autocorrelación normalizada, método de McLeod).
pub struct Periodo {
    fft: Fft,
    re: Vec<f32>,
    im: Vec<f32>,
    nsdf: Vec<f32>,
}

impl Periodo {
    pub fn nuevo(n: usize) -> Self {
        Periodo {
            fft: Fft::nueva(2 * n),
            re: vec![0.0; 2 * n],
            im: vec![0.0; 2 * n],
            nsdf: vec![0.0; n / 2],
        }
    }

    /// Devuelve (frecuencia, claridad de 0 a 1).
    pub fn buscar(&mut self, x: &[f32], sr: f32) -> (f32, f32) {
        let n = x.len();
        let media = x.iter().sum::<f32>() / n as f32;
        for i in 0..n {
            self.re[i] = x[i] - media;
        }
        self.re[n..].fill(0.0);
        self.im.fill(0.0);
        let mut m: f32 = 2.0 * self.re[..n].iter().map(|v| v * v).sum::<f32>();
        if m < 1e-9 {
            return (0.0, 0.0);
        }
        self.fft.directa(&mut self.re, &mut self.im);
        for i in 0..2 * n {
            self.re[i] = self.re[i] * self.re[i] + self.im[i] * self.im[i];
        }
        self.im.fill(0.0);
        // Espectro de potencia par y real: la directa sirve de inversa.
        self.fft.directa(&mut self.re, &mut self.im);
        let escala = 1.0 / (2 * n) as f32;
        let largo = self.nsdf.len();
        for t in 0..largo {
            self.nsdf[t] = if m > 1e-9 { 2.0 * self.re[t] * escala / m } else { 0.0 };
            let (a, b) = (x[t] - media, x[n - 1 - t] - media);
            m -= a * a + b * b;
        }
        // Un máximo por cada tramo positivo, después del primer cruce por cero.
        let d = &self.nsdf;
        let minimo = (sr / 2200.0) as usize;
        let mut picos: Vec<(usize, f32)> = Vec::new();
        let mut i = 1;
        while i < largo && d[i] > 0.0 {
            i += 1;
        }
        while i < largo - 1 {
            while i < largo - 1 && d[i] <= 0.0 {
                i += 1;
            }
            let mut mejor = (0, 0.0);
            while i < largo - 1 && d[i] > 0.0 {
                if d[i] > mejor.1 && d[i] >= d[i - 1] && d[i] >= d[i + 1] {
                    mejor = (i, d[i]);
                }
                i += 1;
            }
            if mejor.0 >= minimo {
                picos.push(mejor);
            }
        }
        let alto = picos.iter().fold(0.0f32, |a, p| a.max(p.1));
        let Some(&(t, _)) = picos.iter().find(|p| p.1 >= 0.93 * alto) else {
            return (0.0, 0.0);
        };
        let (a, b, c) = (d[t - 1], d[t], d[t + 1]);
        let q = a - 2.0 * b + c;
        let p = if q.abs() > 1e-9 { 0.5 * (a - c) / q } else { 0.0 };
        (sr / (t as f32 + p), (b - 0.25 * (a - c) * p).clamp(0.0, 1.0))
    }
}

#[derive(Clone, Copy)]
pub struct Pico {
    pub f: f32,
    pub amp: f32,
}

/// Picos afilados del espectro y qué parte de la energía se llevan (0 = ruido, 1 = tono).
pub fn picos(mag: &[f32], hz: f32, suelo: f32) -> (Vec<Pico>, f32) {
    let fin = ((9000.0 / hz) as usize).min(mag.len() - 4);
    let ini = ((45.0 / hz) as usize).max(3);
    let mut usado = vec![false; fin + 4];
    let mut lista = Vec::new();
    for i in ini..fin {
        let v = mag[i];
        if v < suelo || v < mag[i - 1] || v <= mag[i + 1] || v < mag[i - 2] || v < mag[i + 2] {
            continue;
        }
        // El nivel de alrededor, sin contar el propio pico.
        // (Más de la mitad de los vecinos muy por debajo: lo mismo que mirar la mediana,
        // sin ordenar nada.)
        let bajo = v / 4.5;
        let lados = mag[i.saturating_sub(14)..i - 2].iter().chain(&mag[i + 3..(i + 15).min(mag.len())]);
        let (mut menores, mut cuantos) = (0, 0);
        for l in lados {
            menores += (*l <= bajo) as usize;
            cuantos += 1;
        }
        if menores * 2 <= cuantos {
            continue;
        }
        let (x, y, z) = (mag[i - 1].max(1e-9).ln(), v.ln(), mag[i + 1].max(1e-9).ln());
        let p = (0.5 * (x - z) / (x - 2.0 * y + z)).clamp(-0.5, 0.5);
        lista.push(Pico { f: (i as f32 + p) * hz, amp: (y - 0.25 * (x - z) * p).exp() });
        usado[i - 3..=i + 3].fill(true);
    }
    let (mut dentro, mut total) = (0.0, 1e-12);
    for i in ini..fin {
        let e = mag[i] * mag[i];
        total += e;
        if usado[i] {
            dentro += e;
        }
    }
    (lista, dentro / total)
}

/// Amplitud más alta cerca de una frecuencia.
pub fn cerca(mag: &[f32], hz: f32, f: f32) -> f32 {
    let margen = (f * 0.02).max(1.5 * hz);
    let a = ((f - margen) / hz).round().max(1.0) as usize;
    let b = (((f + margen) / hz).round() as usize).min(mag.len() - 1);
    if a > b {
        return 0.0;
    }
    mag[a..=b].iter().fold(0.0, |m, v| m.max(*v))
}

/// ¿Es una sola nota, o varias que juntas se repiten cada mucho (un acorde)?
pub fn es_sola(mag: &[f32], hz: f32, f0: f32) -> bool {
    let h: Vec<f32> = (1..=8).map(|k| cerca(mag, hz, f0 * k as f32)).collect();
    let alto = h.iter().fold(0.0f32, |a, v| a.max(*v));
    let hay = |k: usize| h[k - 1] > 0.04 * alto;
    hay(1) || (hay(2) && hay(3) && (hay(5) || hay(7)))
}

/// Reparte los picos entre notas, de grave a agudo: el pico más grave que queda es
/// el fundamental de una nota, y se le descuentan sus armónicos.
pub fn acorde(picos: &[Pico]) -> Vec<i32> {
    let mut resto: Vec<Pico> = picos.to_vec();
    let alto = resto.iter().fold(0.0f32, |a, p| a.max(p.amp));
    let mut notas: Vec<i32> = Vec::new();
    for i in 0..resto.len() {
        let Pico { f, amp } = resto[i];
        if amp < 0.16 * alto || f > 2200.0 {
            continue;
        }
        let midi = a_midi(f).round() as i32;
        if notas.contains(&midi) {
            continue;
        }
        notas.push(midi);
        for p in resto.iter_mut().skip(i + 1) {
            let k = (p.f / f).round();
            if k >= 2.0 && (1200.0 * (p.f / (f * k)).log2()).abs() < 35.0 {
                p.amp -= 1.7 * amp / k;
            }
        }
        if notas.len() == 6 {
            break;
        }
    }
    notas
}
