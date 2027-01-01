// De segundos a figuras: busca el pulso y ajusta cada nota a la semicorchea.
#[derive(Clone, Copy, Debug)]
pub struct Nota {
    pub inicio: f32,
    pub fin: f32,
    pub midi: i32,
}

/// Nota escrita, en semicorcheas desde el principio.
#[derive(Clone, Copy, Debug)]
pub struct Figura {
    pub cuando: i32,
    pub dura: i32,
    pub midi: i32,
}

/// Momentos de ataque; las notas de un acorde cuentan como uno.
fn ataques(notas: &[Nota]) -> Vec<f32> {
    let mut v: Vec<f32> = Vec::new();
    for n in notas {
        if v.last().map_or(true, |u| n.inicio - u > 0.05) {
            v.push(n.inicio);
        }
    }
    v
}

/// Pulso en negras por minuto: el que deja los ataques más cerca de la cuadrícula,
/// prefiriendo los que caen en el pulso a los que caen en medio.
pub fn pulso(notas: &[Nota]) -> f32 {
    let t = ataques(notas);
    if t.len() < 3 {
        return 100.0;
    }
    let mut mejor = (f32::MIN, 100.0);
    for paso in 0..=280 {
        let bpm = 50.0 + paso as f32 * 0.5;
        let negra = 60.0 / bpm;
        let mut nota = 0.0;
        let mut pares = 0.0;
        // Distancias entre ataques cercanos: aguanta que la persona no sea exacta.
        for i in 0..t.len() {
            for j in i + 1..t.len().min(i + 5) {
                let d = (t[j] - t[i]) / negra;
                if d > 4.3 {
                    break;
                }
                let sigma = 0.022 / negra * (1.0 + 0.3 * (j - i) as f32);
                let ajuste = |n: f32| {
                    let e = (d * n - (d * n).round()) / n / sigma;
                    (-0.5 * e * e).exp()
                };
                nota += (1.0 * ajuste(1.0)).max(0.8 * ajuste(2.0)).max(0.55 * ajuste(4.0));
                pares += 1.0;
            }
        }
        let lejos = (bpm / 105.0).log2();
        let total = nota / pares * (-0.5 * (lejos / 0.9) * (lejos / 0.9)).exp();
        if total > mejor.0 {
            mejor = (total, bpm);
        }
    }
    mejor.1
}

pub fn escribir(notas: &[Nota], bpm: f32) -> Vec<Figura> {
    let t = ataques(notas);
    let semi = 15.0 / bpm;
    let mut rejilla: Vec<i32> = Vec::new();
    // El origen sigue a la persona: si se adelanta o atrasa, la cuadrícula va con ella.
    let mut origen = t.first().copied().unwrap_or(0.0);
    for &x in &t {
        let exacto = (x - origen) / semi;
        let mut q = exacto.round() as i32;
        if let Some(&u) = rejilla.last() {
            q = q.max(u + 1);
        }
        origen += 0.35 * (x - origen - q as f32 * semi);
        rejilla.push(q);
    }
    let mut salida: Vec<Figura> = Vec::new();
    for (i, &x) in t.iter().enumerate() {
        let hasta = t.get(i + 1).copied().unwrap_or(f32::MAX);
        let grupo: Vec<&Nota> = notas.iter().filter(|n| n.inicio >= x && n.inicio < hasta).collect();
        let fin = grupo.iter().fold(0.0f32, |a, n| a.max(n.fin));
        let mut dura = (((fin - x) / semi).round() as i32).max(1);
        if let Some(&sig) = rejilla.get(i + 1) {
            let hueco = sig - rejilla[i];
            // Silencios muy cortos: es la articulación, no un silencio escrito.
            dura = if dura * 10 >= hueco * 7 || hueco - dura <= 1 { hueco } else { dura };
        }
        let mut puestas: Vec<i32> = Vec::new();
        for n in grupo {
            if !puestas.contains(&n.midi) {
                puestas.push(n.midi);
                salida.push(Figura { cuando: rejilla[i], dura, midi: n.midi });
            }
        }
    }
    salida
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn negras_y_corcheas_a_120() {
        let mut t = 0.3;
        let mut notas = Vec::new();
        for d in [0.5, 0.25, 0.25, 0.5, 0.5, 1.0, 0.25, 0.25, 0.5] {
            notas.push(Nota { inicio: t, fin: t + d * 0.9, midi: 60 });
            t += d;
        }
        assert!((pulso(&notas) - 120.0).abs() < 2.0);
        let f = escribir(&notas, 120.0);
        assert_eq!(f.iter().map(|f| f.dura).collect::<Vec<_>>(), [4, 2, 2, 4, 4, 8, 2, 2, 4]);
    }

    #[test]
    fn sin_notas_no_falla() {
        assert_eq!(pulso(&[]), 100.0);
        assert!(escribir(&[], 100.0).is_empty());
    }
}
