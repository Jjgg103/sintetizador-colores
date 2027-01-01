// Tipo de onda: compara los armónicos medidos con los de cada onda conocida.
pub const ARMONICOS: usize = 12;
const SUELO: f32 = -42.0;

fn ideal(onda: usize, k: f32) -> f32 {
    let impar = k as i32 % 2 == 1;
    match onda {
        0 => if k == 1.0 { 1.0 } else { 0.0 },
        1 => if impar { 1.0 / (k * k) } else { 0.0 },
        2 => 1.0 / k,
        _ => if impar { 1.0 / k } else { 0.0 },
    }
}

fn db(v: f32) -> f32 {
    (20.0 * v.max(1e-6).log10()).max(SUELO)
}

/// Error en decibelios de cada onda (seno, triángulo, sierra, cuadrada). El micrófono y
/// los filtros quitan agudos o graves, así que se prueba cada onda también filtrada.
pub fn errores(f0: f32, fuerzas: &[f32; ARMONICOS], validos: usize) -> [f32; 4] {
    let alto = fuerzas.iter().fold(1e-9f32, |a, v| a.max(*v));
    let mut salida = [99.0f32; 4];
    for (onda, mejor) in salida.iter_mut().enumerate() {
        for agudos in [20000.0f32, 8000.0, 5000.0, 3500.0, 2400.0, 1600.0] {
            for graves in [0.0f32, 120.0, 250.0] {
                let mut t = [0.0f32; ARMONICOS];
                for (k, v) in t.iter_mut().enumerate().take(validos) {
                    let f = f0 * (k + 1) as f32;
                    *v = ideal(onda, (k + 1) as f32) / (1.0 + (f / agudos).powi(4)).sqrt()
                        / (1.0 + (graves / f).powi(4)).sqrt();
                }
                let pico = t.iter().fold(1e-9f32, |a, v| a.max(*v));
                let (mut suma, mut peso) = (0.0, 0.0);
                for k in 0..validos {
                    let p = 1.0 / (1.0 + k as f32 * 0.25);
                    let d = (db(t[k] / pico) - db(fuerzas[k] / alto)).abs();
                    suma += p * d;
                    peso += p;
                }
                // Cuanto más filtro hace falta para que encaje, menos creíble.
                let castigo = (20000.0 / agudos).log2() * 0.35 + if graves > 0.0 { 0.4 } else { 0.0 };
                *mejor = mejor.min(suma / peso + castigo);
            }
        }
    }
    salida
}

/// (onda, confianza): 0 seno, 1 triángulo, 2 sierra, 3 cuadrada, 4 otra.
pub fn elegir(e: &[f32; 4]) -> (usize, f32) {
    let mut orden = [0, 1, 2, 3];
    orden.sort_by(|a, b| e[*a].total_cmp(&e[*b]));
    let (a, b) = (e[orden[0]], e[orden[1]]);
    if a > 7.5 {
        return (4, ((a - 7.5) / 6.0).clamp(0.2, 1.0));
    }
    (orden[0], ((b - a) / (b + 0.5)).clamp(0.0, 1.0))
}
