// Escucha por trozos: clasifica cada instante y va apuntando las notas.
use crate::fft::Espectro;
use crate::melodia::Melodia;
use crate::onda::{self, ARMONICOS};
use crate::partitura::Nota;
use crate::teclas::Teclas;
use crate::tono::{self, a_hz, a_midi, Periodo, Pico};
use std::collections::VecDeque;

pub const SILENCIO: usize = 0;
pub const RUIDO: usize = 1;
pub const GOLPE: usize = 2;
pub const NOTA: usize = 3;
pub const ACORDE: usize = 4;
pub const INESTABLE: usize = 5; // con altura, pero se desliza: voz hablada, sirenas
pub const BARRAS: usize = 96;

struct Pista {
    midi: i32,
    inicio: f32,
    visto: f32,
    cuenta: u32,
    faltas: u32,
    sola: u32,
    activa: bool,
    alto: f32,
    niveles: VecDeque<f32>,
}

pub struct Motor {
    sr: f32,
    n1: usize,
    salto: usize,
    cola: Vec<f32>, // últimas 2·n1 muestras
    nuevas: usize,
    leidas: u64,
    corto: Espectro,
    mitad: Espectro,
    medio: Espectro,
    largo: Espectro,
    periodo: Periodo,
    corto_antes: VecDeque<Vec<f32>>,
    flujo: VecDeque<f32>,
    golpes: VecDeque<f32>, // momentos de ataque recientes
    niveles: VecDeque<f32>,
    suelo: f32,
    alturas: VecDeque<f32>,
    pistas: Vec<Pista>,
    golpe_en: f32,
    votos: VecDeque<usize>,
    pub tipo: usize,
    pub nivel: f32,
    pub f0: f32,
    pub claridad: f32,
    pub tonalidad: f32,
    pub sonando: Vec<i32>,
    pub barras: [f32; BARRAS],
    pub fuerzas: [f32; ARMONICOS],
    pub notas: Vec<Nota>,
    pub cuadros: [u32; 6],
    pub num_golpes: u32,
    errores: [f64; 4],
    pesos: f64,
    errores_ya: [f32; 4],
    melodia: Melodia,
    pub teclas: Teclas,
    pub limpios: u32, // instantes en que una sola nota explica todo lo que suena
    /// Solo la melodía principal, o todas las notas que se oigan.
    pub solo_melodia: bool,
}

/// Hueco en los niveles: dónde está y cuántos decibelios baja.
fn valle(v: &VecDeque<f32>) -> Option<(usize, f32)> {
    const DESPUES: usize = 6;
    if v.len() < 14 {
        return None;
    }
    let k = v.len() - 1 - DESPUES;
    let alto = |a: usize, b: usize| (a..b).fold(f32::MIN, |m, i| m.max(v[i]));
    // Se mira cuando el mínimo pasa justo por esta posición: así solo cuenta una vez.
    let es_minimo = (0..k).all(|i| v[i] > v[k]) && (k + 1..v.len()).all(|i| v[i] >= v[k]);
    es_minimo.then(|| (k, alto(0, k).min(alto(k + 1, v.len())) - v[k]))
}

impl Motor {
    pub fn nuevo(sr: f32) -> Self {
        let n1 = 1usize << (sr * 0.085).log2().round() as u32;
        Motor {
            sr,
            n1,
            salto: n1 / 8,
            cola: vec![0.0; 2 * n1],
            nuevas: 0,
            leidas: 0,
            corto: Espectro::nuevo(n1 / 4),
            mitad: Espectro::nuevo(n1 / 2),
            medio: Espectro::nuevo(n1),
            largo: Espectro::nuevo(2 * n1),
            periodo: Periodo::nuevo(n1),
            corto_antes: VecDeque::new(),
            flujo: VecDeque::new(),
            golpes: VecDeque::new(),
            niveles: VecDeque::new(),
            suelo: -70.0,
            alturas: VecDeque::new(),
            pistas: Vec::new(),
            golpe_en: -9.0,
            votos: VecDeque::new(),
            tipo: SILENCIO,
            nivel: -120.0,
            f0: 0.0,
            claridad: 0.0,
            tonalidad: 0.0,
            sonando: Vec::new(),
            barras: [0.0; BARRAS],
            fuerzas: [0.0; ARMONICOS],
            notas: Vec::new(),
            cuadros: [0; 6],
            num_golpes: 0,
            errores: [0.0; 4],
            pesos: 0.0,
            errores_ya: [99.0; 4],
            melodia: Melodia::default(),
            teclas: Teclas::default(),
            limpios: 0,
            solo_melodia: true,
        }
    }

    pub fn segundos_por_instante(&self) -> f32 {
        self.salto as f32 / self.sr
    }

    pub fn tiempo(&self) -> f32 {
        (self.leidas as f64 / self.sr as f64) as f32
    }

    pub fn procesar(&mut self, x: &[f32]) {
        for trozo in x.chunks(self.salto) {
            let mut resto = trozo;
            while !resto.is_empty() {
                let k = resto.len().min(self.salto - self.nuevas);
                self.cola.copy_within(k.., 0);
                let n = self.cola.len();
                for (d, v) in self.cola[n - k..].iter_mut().zip(resto) {
                    *d = if v.is_finite() { *v } else { 0.0 };
                }
                self.nuevas += k;
                self.leidas += k as u64;
                resto = &resto[k..];
                if self.nuevas == self.salto {
                    self.nuevas = 0;
                    self.cuadro();
                }
            }
        }
    }

    fn cuadro(&mut self) {
        let (n1, n2) = (self.n1, 2 * self.n1);
        let nc = n1 / 4;
        let ahora = self.tiempo();
        let seg = |n: usize| n as f32 / self.sr;
        let (dt, medio_corto, medio1, medio2) = (seg(self.salto), seg(nc / 2), seg(n1 / 2), seg(n1));

        let ultimo = &self.cola[n2 - nc..];
        let media = ultimo.iter().sum::<f32>() / nc as f32;
        let rms = (ultimo.iter().map(|v| (v - media) * (v - media)).sum::<f32>() / nc as f32).sqrt();
        self.nivel = 20.0 * rms.max(1e-6).log10();
        self.niveles.push_back(self.nivel);
        if self.niveles.len() > 24 {
            self.niveles.pop_front();
        }
        // Ruido de la sala: baja rápido y sube muy despacio.
        self.suelo += (self.nivel - self.suelo) * if self.nivel < self.suelo { 0.2 } else { 0.0004 };
        let callado = self.nivel < (self.suelo + 5.0).clamp(-66.0, -50.0);

        self.corto.calcular(&self.cola[n2 - nc..]);
        self.mitad.calcular(&self.cola[n2 - n1 / 2..]);
        self.medio.calcular(&self.cola[n2 - n1..]);
        self.largo.calcular(&self.cola);
        self.teclas.apuntar([&self.largo, &self.medio, &self.mitad, &self.corto], self.sr);
        let (hz1, hz2) = (self.sr / n1 as f32, self.sr / n2 as f32);
        self.dibujar_barras(hz2);
        self.ataque(ahora - medio_corto, dt);

        let (lista, tonalidad) = tono::picos(&self.largo.mag, hz2, 2e-4);
        self.tonalidad = tonalidad;
        self.melodia.cuadro(ahora - medio2, &lista, &self.medio.mag, hz1, callado);
        let (f0, claridad) = self.periodo.buscar(&self.cola[n2 - n1..], self.sr);
        self.f0 = f0;
        self.claridad = claridad;

        // ¿Qué notas hay en este instante?
        let mut ahora_suenan: Vec<i32> = Vec::new();
        let mut sola = false;
        let mut tipo = SILENCIO;
        if !callado {
            let altura = if f0 > 40.0 { a_midi(f0) } else { 0.0 };
            if claridad > 0.82 && altura > 0.0 && tono::es_sola(&self.largo.mag, hz2, f0) {
                sola = true;
                let (mut suyo, mut total) = (0.0, 1e-12);
                for p in &lista {
                    let k = (p.f / f0).round();
                    let e = p.amp * p.amp;
                    total += e;
                    if (1.0..=14.0).contains(&k) && (1200.0 * (p.f / (f0 * k)).log2()).abs() < 30.0 {
                        suyo += e;
                    }
                }
                self.limpios += (suyo > 0.93 * total) as u32;
                self.alturas.push_back(altura);
                if self.alturas.len() > 9 {
                    self.alturas.pop_front();
                }
                let quieta = |n: usize| {
                    let (mut a, mut b) = (f32::MAX, f32::MIN);
                    for v in self.alturas.iter().rev().take(n) {
                        a = a.min(*v);
                        b = b.max(*v);
                    }
                    b - a
                };
                if quieta(3) < 0.6 {
                    // Una nota que ya suena aguanta el vibrato.
                    let midi = self.pistas.iter().filter(|p| p.activa && p.sola > 0)
                        .map(|p| p.midi)
                        .find(|m| (altura - *m as f32).abs() < 0.65)
                        .unwrap_or(altura.round() as i32);
                    ahora_suenan.push(midi);
                }
                let salto = self.alturas.len() > 6 && quieta(7) > 0.6 && self.sonando.is_empty()
                    && !self.golpes.back().is_some_and(|g| ahora - g < 0.2);
                tipo = if salto { INESTABLE } else { NOTA };
            } else {
                self.alturas.clear();
                if tonalidad > 0.55 {
                    ahora_suenan = self.varias(&lista);
                    tipo = match ahora_suenan.len() {
                        0 => INESTABLE,
                        1 => NOTA,
                        _ => ACORDE,
                    };
                } else {
                    tipo = if claridad > 0.6 && altura > 45.0 { INESTABLE } else { RUIDO };
                }
            }
        } else {
            self.alturas.clear();
        }
        // Un golpe: ruido que aparece de pronto y se apaga enseguida.
        if tipo == RUIDO {
            let antes = self.niveles.iter().rev().skip(2).take(8).fold(f32::MAX, |a, v| a.min(*v));
            if self.nivel - antes > 15.0 && ahora - self.golpe_en > 0.09 {
                self.golpe_en = ahora;
                self.num_golpes += 1;
            }
            if ahora - self.golpe_en < 0.14 {
                tipo = GOLPE;
            } else if ahora - self.golpe_en < 0.14 + 1.5 * dt && self.nivel > self.niveles.iter().fold(f32::MIN, |a, v| a.max(*v)) - 6.0 {
                self.num_golpes = self.num_golpes.saturating_sub(1); // siguió sonando: era ruido
            }
        }

        // Si enseguida aparece una nota, el golpe era su ataque.
        if matches!(tipo, NOTA | ACORDE) && ahora - self.golpe_en < 0.2 {
            self.num_golpes = self.num_golpes.saturating_sub(1);
            self.golpe_en = -9.0;
        }

        let t = ahora - if sola { medio1 } else { medio2 };
        self.seguir(&ahora_suenan, sola, t, hz1);

        if sola && tipo == NOTA && self.sonando.len() == 1 {
            self.medir_onda(f0, hz2);
        }
        self.votos.push_back(tipo);
        if self.votos.len() > 9 {
            self.votos.pop_front();
        }
        let mut cuenta = [0; 6];
        self.votos.iter().for_each(|v| cuenta[*v] += 1);
        self.tipo = (0..6).max_by_key(|i| (cuenta[*i], *i == tipo)).unwrap();
        self.cuadros[self.tipo] += 1;
    }

    fn varias(&self, lista: &[Pico]) -> Vec<i32> {
        tono::acorde(lista)
    }

    /// Detecta dónde empieza algo nuevo: energía que aparece en muchas frecuencias.
    fn ataque(&mut self, t: f32, dt: f32) {
        let logs: Vec<f32> = self.corto.mag.iter().take(self.corto.mag.len() / 3)
            .map(|v| (1.0 + 2000.0 * v).ln()).collect();
        if self.corto_antes.len() == 2 {
            let antes = &self.corto_antes[0];
            let f = logs.iter().zip(antes).map(|(a, b)| (a - b).max(0.0)).sum::<f32>() / logs.len() as f32;
            self.flujo.push_back(f);
            self.corto_antes.pop_front();
        }
        self.corto_antes.push_back(logs);
        if self.flujo.len() > 48 {
            self.flujo.pop_front();
        }
        let n = self.flujo.len();
        if n < 8 {
            return;
        }
        let c = n - 4;
        let v = self.flujo[c];
        let mut orden: Vec<f32> = self.flujo.iter().copied().collect();
        orden.sort_by(f32::total_cmp);
        if v > 1.6 * orden[n / 2] + 0.06 && (c - 3..n).all(|i| self.flujo[i] <= v) {
            self.melodia.ataques.push(t - 3.0 * dt);
            self.golpes.push_back(t - 3.0 * dt);
            if self.golpes.len() > 12 {
                self.golpes.pop_front();
            }
        }
    }

    fn seguir(&mut self, suenan: &[i32], sola: bool, t: f32, hz1: f32) {
        let ahora = self.tiempo();
        let dt = self.salto as f32 / self.sr;
        let atraso_corto = self.n1 as f32 / 8.0 / self.sr;
        let atraso_medio = self.n1 as f32 / 2.0 / self.sr;
        let cortos: VecDeque<f32> = self.niveles.iter().rev().take(14).rev().copied().collect();
        for &m in suenan {
            if !self.pistas.iter().any(|p| p.midi == m) {
                self.pistas.push(Pista {
                    midi: m, inicio: t, visto: t, cuenta: 0, faltas: 0, sola: 0,
                    activa: false, alto: -120.0, niveles: VecDeque::new(),
                });
            }
        }
        let mut cerradas = Vec::new();
        for p in self.pistas.iter_mut() {
            let f = a_hz(p.midi as f32);
            let nivel = 20.0 * (1..=3).map(|k| tono::cerca(&self.medio.mag, hz1, f * k as f32).powi(2))
                .sum::<f32>().sqrt().max(1e-6).log10();
            p.niveles.push_back(nivel);
            if p.niveles.len() > 14 {
                p.niveles.pop_front();
            }
            p.alto = p.alto.max(nivel);
            if suenan.contains(&p.midi) && nivel > p.alto - 28.0 {
                p.cuenta += 1;
                p.faltas = 0;
                p.sola = if sola { p.sola + 1 } else { p.sola };
                p.visto = t;
            } else {
                p.faltas += 1;
            }
            // Las notas de un acorde se confirman más despacio: dos notas seguidas
            // se mezclan un momento en la ventana y parecen un acorde.
            if !p.activa && (p.sola >= 5 || p.cuenta >= 12) {
                p.activa = true;
                // El ataque más cercano da el momento exacto.
                if let Some(g) = self.golpes.iter().filter(|g| (-0.11..0.07).contains(&(**g - p.inicio)))
                    .min_by(|a, b| (*a - p.inicio).abs().total_cmp(&(*b - p.inicio).abs())) {
                    p.inicio = *g;
                }
            }
            // La misma nota otra vez: el nivel baja y vuelve a subir. Se decide un poco
            // después del hueco, cuando ya se sabe que la altura no ha cambiado.
            if p.activa && p.faltas == 0 {
                let (serie, retraso, hueco, holgura) = if p.sola > 0 && sola {
                    (&cortos, atraso_corto, [1.2, 3.0], 0.0)
                } else {
                    (&p.niveles, atraso_medio, [2.0, 6.0], 0.03)
                };
                if let Some((k, hondo)) = valle(serie) {
                    let bajo = ahora - retraso - (serie.len() - 1 - k) as f32 * dt;
                    let ataque = self.golpes.iter().copied().filter(|g| (-0.03 - holgura..0.06 + holgura).contains(&(g - bajo)))
                        .min_by(|a, b| (a - bajo).abs().total_cmp(&(b - bajo).abs()));
                    let g = ataque.unwrap_or(bajo + dt);
                    // Si además se oyó un ataque, basta un hueco pequeño.
                    if hondo > hueco[ataque.is_none() as usize] && g > p.inicio + 0.09 {
                        cerradas.push(Nota { inicio: p.inicio, fin: bajo, midi: p.midi });
                        p.inicio = g;
                        p.alto = nivel;
                    }
                }
            }
            if p.activa && p.faltas > 6 {
                cerradas.push(Nota { inicio: p.inicio, fin: p.visto, midi: p.midi });
            }
        }
        self.pistas.retain(|p| if p.activa { p.faltas <= 6 } else { p.faltas <= 2 });
        self.notas.extend(cerradas.into_iter().filter(|n| n.fin - n.inicio > 0.055));
        self.sonando = self.pistas.iter().filter(|p| p.activa && p.faltas < 4).map(|p| p.midi).collect();
        self.sonando.sort();
    }

    fn medir_onda(&mut self, f0: f32, hz: f32) {
        let validos = ((self.sr * 0.45).min(10000.0) / f0) as usize;
        let validos = validos.min(ARMONICOS);
        if validos < 3 {
            return;
        }
        for k in 0..ARMONICOS {
            let v = if k < validos { tono::cerca(&self.largo.mag, hz, f0 * (k + 1) as f32) } else { 0.0 };
            self.fuerzas[k] += 0.25 * (v - self.fuerzas[k]);
        }
        let mut medidas = [0.0; ARMONICOS];
        for k in 0..validos {
            medidas[k] = tono::cerca(&self.largo.mag, hz, f0 * (k + 1) as f32);
        }
        let e = onda::errores(f0, &medidas, validos);
        for i in 0..4 {
            self.errores[i] += e[i] as f64;
            let viejo = if self.errores_ya[i] > 98.0 { e[i] } else { self.errores_ya[i] };
            self.errores_ya[i] = viejo + 0.15 * (e[i] - viejo);
        }
        self.pesos += 1.0;
    }

    /// Onda de lo que suena ahora.
    pub fn onda_ya(&self) -> (usize, f32) {
        if self.pesos == 0.0 { (4, 0.0) } else { onda::elegir(&self.errores_ya) }
    }

    /// Onda de toda la escucha, con sus errores medios.
    pub fn onda_total(&self) -> (usize, f32) {
        if self.solo_melodia && self.es_mezcla() && self.melodia.timbre[..4].iter().any(|v| *v > 0.0) {
            let f0 = a_hz(self.melodia.altura_media);
            let validos = ((8500.0 / f0) as usize).min(ARMONICOS);
            return onda::elegir(&onda::errores(f0, &self.melodia.timbre, validos));
        }
        if self.pesos < 5.0 {
            return (4, 0.0);
        }
        onda::elegir(&self.errores.map(|e| (e / self.pesos) as f32))
    }
    pub fn hay_onda(&self) -> bool {
        self.pesos >= 5.0
    }

    /// 96 barras de La 0 a unos 7 kHz, de 0 a 1 (de -70 a -10 dB).
    fn dibujar_barras(&mut self, hz: f32) {
        for (i, b) in self.barras.iter_mut().enumerate() {
            let centro = a_hz(21.0 + i as f32);
            let a = (centro * 0.9715 / hz).round() as usize;
            let z = ((centro * 1.0293 / hz).round() as usize).max(a + 1).min(self.largo.mag.len());
            let v = if a < z { self.largo.mag[a..z].iter().fold(0.0f32, |m, v| m.max(*v)) } else { 0.0 };
            *b = ((20.0 * v.max(1e-6).log10() + 70.0) / 60.0).clamp(0.0, 1.0);
        }
    }

    /// ¿Suenan varias cosas a la vez, como en una canción? Una melodía sola no lo es.
    pub fn es_mezcla(&self) -> bool {
        let oidos: u32 = self.cuadros[1..].iter().sum();
        (self.limpios as f32) < 0.3 * oidos as f32
    }

    pub fn notas_escritas(&mut self) -> Vec<Nota> {
        let melodia = self.melodia.notas(); // también mide el timbre
        // Entre puro ruido siempre asoma alguna altura suelta: eso no es una melodía.
        let canta: f32 = melodia.iter().map(|n| n.fin - n.inicio).sum();
        let oido = self.cuadros[1..].iter().sum::<u32>() as f32 * self.salto as f32 / self.sr;
        if self.solo_melodia && self.es_mezcla() && canta > 0.15 * oido { melodia } else { self.todas() }
    }
    pub fn timbre(&self) -> &[f32; ARMONICOS] {
        &self.melodia.timbre
    }

    /// Todas las notas de la escucha, limpias y en orden.
    fn todas(&self) -> Vec<Nota> {
        let mut v = self.notas.clone();
        v.extend(self.pistas.iter().filter(|p| p.activa && p.visto - p.inicio > 0.055)
            .map(|p| Nota { inicio: p.inicio, fin: p.visto, midi: p.midi }));
        v.sort_by(|a, b| a.inicio.total_cmp(&b.inicio).then(a.midi.cmp(&b.midi)));
        // El final de una nota que se cuela en la siguiente no es un acorde.
        for i in 0..v.len() {
            for j in i + 1..v.len() {
                let solape = v[i].fin - v[j].inicio;
                if v[j].inicio - v[i].inicio > 0.06 && solape > 0.0 && solape < 0.25 && v[j].fin > v[i].fin {
                    v[i].fin = v[j].inicio;
                }
            }
        }
        v
    }
}
