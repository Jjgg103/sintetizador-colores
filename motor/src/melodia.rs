// Melodía principal de una canción: en cada instante puntúa qué alturas explican mejor
// los picos del espectro y busca el camino más continuo a lo largo del tiempo (Viterbi).
// La batería, el bajo y los acordes saltan o puntúan menos, y quedan fuera.
use crate::onda::ARMONICOS;
use crate::partitura::Nota;
use crate::tono::{a_hz, a_midi, cerca, Pico};

const GRAVE: f32 = 52.0; // Mi 3: por debajo manda el bajo
const POR_SEMI: usize = 4;
const N: usize = 37 * POR_SEMI + 1; // hasta Fa 6
const CALLADA: u8 = 255;
const SALTO_MAX: usize = 12 * POR_SEMI;

struct Cuadro {
    t: f32,
    picos: Vec<Pico>,
    niveles: Vec<u8>, // decibelios + 120 de cada altura, con la ventana corta
    de: Vec<u8>,      // de qué altura viene el mejor camino
    de_callada: u8,
}

pub struct Melodia {
    cuadros: Vec<Cuadro>,
    puntos: Vec<f32>,
    punto_callada: f32,
    costes: Vec<f32>, // de cambiar de altura, de -SALTO_MAX a SALTO_MAX
    referencia: f32,
    pub ataques: Vec<f32>,
    pub timbre: [f32; ARMONICOS],
    pub altura_media: f32,
}

impl Default for Melodia {
    fn default() -> Self {
        Melodia {
            cuadros: Vec::new(),
            puntos: vec![0.0; N],
            punto_callada: 0.0,
            costes: (0..=2 * SALTO_MAX).map(|i| match i.abs_diff(SALTO_MAX) {
                0 => 0.0,
                1 => 0.03,
                2 => 0.12,
                d => 1.0 + 0.03 * d as f32 / POR_SEMI as f32,
            }).collect(),
            referencia: 1e-4,
            ataques: Vec::new(),
            timbre: [0.0; ARMONICOS],
            altura_media: 0.0,
        }
    }
}

fn mediana(v: &mut [f32]) -> f32 {
    v.sort_by(f32::total_cmp);
    v[v.len() / 2]
}

impl Melodia {
    pub fn cuadro(&mut self, t: f32, picos: &[Pico], medio: &[f32], hz: f32, callado: bool) {
        let alto = picos.iter().fold(0.0f32, |a, p| a.max(p.amp));
        let mut s = [0.0f32; N];
        if !callado {
            for p in picos.iter().filter(|p| p.amp > alto * 0.006 && p.f < 6000.0) {
                let fuerza = p.amp.powf(0.8);
                let m = a_midi(p.f);
                let mut peso = 1.0;
                for h in 1..=10 {
                    let b = (m - 12.0 * (h as f32).log2() - GRAVE) * POR_SEMI as f32;
                    if b < -1.5 {
                        break;
                    }
                    for k in (b - 1.5).ceil().max(0.0) as usize..=((b + 1.5).floor().max(0.0) as usize).min(N - 1) {
                        let d = (k as f32 - b).abs() / 2.0;
                        s[k] += fuerza * peso * (1.0 - d * d);
                    }
                    peso *= 0.75;
                }
            }
        }
        // Se compara con lo más fuerte de los últimos segundos.
        let maximo = s.iter().fold(0.0f32, |a, v| a.max(*v));
        self.referencia = (self.referencia * 0.9975).max(maximo).max(1e-3);

        let mut nuevos = vec![0.0f32; N];
        let mut de = vec![0u8; N];
        let callada = self.punto_callada - 0.5;
        for k in 0..N {
            let (mut mejor, mut origen) = (callada, CALLADA);
            let (ini, fin) = (k.saturating_sub(SALTO_MAX), (k + SALTO_MAX + 1).min(N));
            let costes = &self.costes[ini + SALTO_MAX - k..];
            for (j, (p, c)) in self.puntos[ini..fin].iter().zip(costes).enumerate() {
                let v = p - c;
                if v > mejor {
                    (mejor, origen) = (v, (ini + j) as u8);
                }
            }
            de[k] = origen;
            // La melodía suele ser la voz más aguda: una ventaja pequeña.
            nuevos[k] = mejor + s[k] * (1.0 + 0.5 * k as f32 / N as f32) / self.referencia;
        }
        let (k, v) = self.puntos.iter().enumerate().fold((0, f32::MIN), |a, (i, v)| if *v > a.1 { (i, *v) } else { a });
        let (de_callada, base) = if v - 0.5 > self.punto_callada { (k as u8, v - 0.5) } else { (CALLADA, self.punto_callada) };
        self.punto_callada = base + 0.35;
        self.puntos = nuevos;
        // Se resta lo común para que los números no crezcan sin fin.
        let resta = self.punto_callada;
        self.puntos.iter_mut().for_each(|v| *v -= resta);
        self.punto_callada = 0.0;

        let niveles = (0..N).map(|k| {
            let f = a_hz(GRAVE + k as f32 / POR_SEMI as f32);
            let e: f32 = (1..=4).map(|h| cerca(medio, hz, f * h as f32).powi(2)).sum();
            (10.0 * e.max(1e-12).log10() + 120.0).clamp(0.0, 255.0) as u8
        }).collect();
        let mut picos = picos.to_vec();
        picos.sort_by(|a, b| b.amp.total_cmp(&a.amp));
        picos.truncate(60);
        self.cuadros.push(Cuadro { t, picos, niveles, de, de_callada });
    }

    /// Altura en cada instante (índice), o nada donde no hay melodía.
    fn camino(&self) -> Vec<Option<usize>> {
        let (k, v) = self.puntos.iter().enumerate().fold((0, f32::MIN), |a, (i, v)| if *v > a.1 { (i, *v) } else { a });
        let mut aqui = if v > self.punto_callada { k as u8 } else { CALLADA };
        let mut salida = vec![None; self.cuadros.len()];
        for (i, c) in self.cuadros.iter().enumerate().rev() {
            if aqui == CALLADA {
                aqui = c.de_callada;
            } else {
                salida[i] = Some(aqui as usize);
                aqui = c.de[aqui as usize];
            }
        }
        salida
    }

    /// Notas de la melodía. De paso mide su timbre.
    pub fn notas(&mut self) -> Vec<Nota> {
        let camino = self.camino();
        // Altura afinada con el pico más cercano, en semitonos.
        let fina: Vec<Option<f32>> = camino.iter().zip(&self.cuadros).map(|(k, c)| k.map(|k| {
            let m = GRAVE + k as f32 / POR_SEMI as f32;
            c.picos.iter().map(|p| a_midi(p.f)).filter(|x| (x - m).abs() < 0.3)
                .min_by(|a, b| (a - m).abs().total_cmp(&(b - m).abs())).unwrap_or(m)
        })).collect();
        self.medir_timbre(&fina);
        // La canción puede no estar afinada a 440: se corrige el desvío común.
        let (mut x, mut y) = (0.0f32, 0.0f32);
        for m in fina.iter().flatten() {
            let a = m.fract() * std::f32::consts::TAU;
            x += a.cos();
            y += a.sin();
        }
        let desvio = y.atan2(x) / std::f32::consts::TAU;

        let mut notas: Vec<(usize, usize, i32)> = Vec::new(); // primer y último cuadro
        let lisa: Vec<Option<f32>> = (0..fina.len()).map(|i| {
            fina[i]?;
            let mut v: Vec<f32> = fina[i.saturating_sub(5)..(i + 6).min(fina.len())].iter().flatten().copied().collect();
            Some(mediana(&mut v) - desvio)
        }).collect();
        for (i, m) in lisa.iter().enumerate() {
            let Some(m) = m else { continue };
            match notas.last_mut() {
                // Un poco de margen: el vibrato no cambia de nota.
                Some(n) if n.1 + 3 >= i && (m - n.2 as f32).abs() < 0.65 => n.1 = i,
                _ => notas.push((i, i, m.round() as i32)),
            }
        }
        // Las notas de paso de una subida o de un adorno no se escriben.
        notas.retain(|n| n.1 - n.0 >= 6);
        let mut juntas: Vec<(usize, usize, i32)> = Vec::new();
        for n in notas {
            match juntas.last_mut() {
                Some(u) if u.2 == n.2 && n.0 - u.1 < 7 => u.1 = n.1,
                _ => juntas.push(n),
            }
        }
        let mut salida = Vec::new();
        for (a, b, midi) in juntas {
            let mut desde = self.ajustar(self.cuadros[a].t);
            for t in self.repeticiones(a, b, midi as f32 + desvio) {
                if t - desde > 0.1 && self.cuadros[b].t - t > 0.07 {
                    salida.push(Nota { inicio: desde, fin: t, midi });
                    desde = t;
                }
            }
            salida.push(Nota { inicio: desde, fin: self.cuadros[b].t.max(desde + 0.06), midi });
        }
        for i in 1..salida.len() {
            salida[i - 1].fin = salida[i - 1].fin.min(salida[i].inicio);
        }
        salida.retain(|n| n.fin - n.inicio > 0.05);
        salida
    }

    /// El ataque que hay junto a un momento, si lo hay.
    fn ajustar(&self, t: f32) -> f32 {
        self.ataques.iter().copied().filter(|g| (-0.09..0.09).contains(&(g - t)))
            .min_by(|a, b| (a - t).abs().total_cmp(&(b - t).abs())).unwrap_or(t)
    }

    /// La misma nota tocada otra vez: su nivel baja y vuelve a subir.
    fn repeticiones(&self, a: usize, b: usize, midi: f32) -> Vec<f32> {
        let k = (((midi - GRAVE) * POR_SEMI as f32).round().max(0.0) as usize).min(N - 1);
        // La ventana corta va adelantada media ventana larga respecto a los cuadros.
        let v: Vec<f32> = (a..=b).map(|i| self.cuadros[i.saturating_sub(4)].niveles[k] as f32).collect();
        let mut salida = Vec::new();
        for i in 6..v.len().saturating_sub(6) {
            let (antes, luego) = (&v[i.saturating_sub(8)..i], &v[i + 1..(i + 9).min(v.len())]);
            if antes.iter().any(|x| *x < v[i]) || luego.iter().any(|x| *x < v[i]) || v[i - 1] == v[i] {
                continue;
            }
            let alto = |s: &[f32]| s.iter().fold(0.0f32, |m, x| m.max(*x));
            let hondo = alto(antes).min(alto(luego)) - v[i];
            let t = self.cuadros[a + i].t;
            let g = self.ataques.iter().copied().filter(|g| (g - t).abs() < 0.07)
                .min_by(|x, y| (x - t).abs().total_cmp(&(y - t).abs()));
            if hondo >= if g.is_some() { 4.0 } else { 7.0 } {
                salida.push(g.unwrap_or(t));
            }
        }
        salida
    }

    /// Fuerza de cada armónico: la mediana a lo largo de la melodía. Lo que suena por
    /// detrás coincide con un armónico solo a ratos, así que la mediana lo ignora.
    fn medir_timbre(&mut self, fina: &[Option<f32>]) {
        let mut medidas: [Vec<f32>; ARMONICOS] = Default::default();
        let mut alturas = Vec::new();
        for (m, c) in fina.iter().zip(&self.cuadros) {
            let Some(m) = m else { continue };
            let f0 = a_hz(*m);
            let h: Vec<f32> = (1..=ARMONICOS).map(|k| {
                let f = f0 * k as f32;
                c.picos.iter().filter(|p| (1200.0 * (p.f / f).log2()).abs() < 35.0).fold(0.0f32, |a, p| a.max(p.amp))
            }).collect();
            let total = h.iter().map(|v| v * v).sum::<f32>().sqrt();
            if total > 1e-6 {
                alturas.push(*m);
                (0..ARMONICOS).filter(|k| f0 * (*k + 1) as f32 <= 8500.0).for_each(|k| medidas[k].push(h[k] / total));
            }
        }
        self.timbre = [0.0; ARMONICOS];
        if alturas.len() < 5 {
            return;
        }
        for (t, v) in self.timbre.iter_mut().zip(medidas.iter_mut()) {
            if v.len() > alturas.len() / 4 {
                *t = mediana(v);
            }
        }
        self.altura_media = mediana(&mut alturas);
    }
}
