// Transformada rápida de Fourier (potencias de dos) y ventana de Hann.
use std::f32::consts::PI;

pub struct Fft {
    n: usize,
    cos: Vec<f32>,
    sen: Vec<f32>,
}

impl Fft {
    pub fn nueva(n: usize) -> Self {
        let ang = |i: usize| -2.0 * std::f64::consts::PI * i as f64 / n as f64;
        Fft {
            n,
            cos: (0..n / 2).map(|i| ang(i).cos() as f32).collect(),
            sen: (0..n / 2).map(|i| ang(i).sin() as f32).collect(),
        }
    }

    pub fn directa(&self, re: &mut [f32], im: &mut [f32]) {
        let n = self.n;
        let mut j = 0;
        for i in 1..n {
            let mut bit = n >> 1;
            while j & bit != 0 {
                j ^= bit;
                bit >>= 1;
            }
            j |= bit;
            if i < j {
                re.swap(i, j);
                im.swap(i, j);
            }
        }
        let mut largo = 2;
        while largo <= n {
            let (medio, paso) = (largo / 2, n / largo);
            for base in (0..n).step_by(largo) {
                for k in 0..medio {
                    let (c, s) = (self.cos[k * paso], self.sen[k * paso]);
                    let (a, b) = (base + k, base + k + medio);
                    let xr = re[b] * c - im[b] * s;
                    let xi = re[b] * s + im[b] * c;
                    re[b] = re[a] - xr;
                    im[b] = im[a] - xi;
                    re[a] += xr;
                    im[a] += xi;
                }
            }
            largo *= 2;
        }
    }
}

pub fn hann(n: usize) -> Vec<f32> {
    (0..n).map(|i| 0.5 - 0.5 * (2.0 * PI * i as f32 / n as f32).cos()).collect()
}

/// Espectro de amplitud: un tono puro de amplitud A da un pico de altura A.
pub struct Espectro {
    fft: Fft,
    ventana: Vec<f32>,
    re: Vec<f32>,
    im: Vec<f32>,
    pub mag: Vec<f32>,
}

impl Espectro {
    pub fn nuevo(n: usize) -> Self {
        Espectro {
            fft: Fft::nueva(n),
            ventana: hann(n),
            re: vec![0.0; n],
            im: vec![0.0; n],
            mag: vec![0.0; n / 2],
        }
    }

    pub fn calcular(&mut self, x: &[f32]) {
        for (r, (a, v)) in self.re.iter_mut().zip(x.iter().zip(&self.ventana)) {
            *r = a * v;
        }
        self.im.fill(0.0);
        self.fft.directa(&mut self.re, &mut self.im);
        let escala = 4.0 / x.len() as f32;
        for (i, m) in self.mag.iter_mut().enumerate() {
            *m = self.re[i].hypot(self.im[i]) * escala;
        }
    }
}
