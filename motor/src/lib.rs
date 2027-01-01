// Motor de reconocimiento de sonido. Sin dependencias: se compila a WebAssembly para
// la web y a biblioteca nativa para los ensayos en Python. Las dos usan estas funciones.
// Juan José García Gil. Desarrollado con la ayuda de Claude (Anthropic).
pub mod fft;
pub mod melodia;
pub mod motor;
pub mod onda;
pub mod partitura;
pub mod teclas;
pub mod tono;

use motor::{Motor, BARRAS};
use onda::ARMONICOS;

pub const ENTRADA: usize = 4096;
/// Posiciones del estado: 0 tipo, 1 nivel dB, 2 frecuencia, 3 claridad, 4 tonalidad,
/// 5 onda, 6 confianza de la onda, 7 segundos, 8 golpes, 9 onda de toda la escucha,
/// 10 su confianza, 11 pulso, 12 cuántas notas suenan, 13-18 cuáles,
/// 19-24 instantes de cada tipo, 25-36 armónicos, 37 si es una mezcla,
/// 38 instantes con una sola nota limpia.
pub const ESTADO: usize = 27 + ARMONICOS;

pub struct Sesion {
    motor: Motor,
    entrada: [f32; ENTRADA],
    estado: [f32; ESTADO],
    salida: Vec<f32>,
    fuerzas: [f32; teclas::TECLAS],
}

#[no_mangle]
pub extern "C" fn crear(sr: f32) -> *mut Sesion {
    Box::into_raw(Box::new(Sesion {
        motor: Motor::nuevo(sr.clamp(8000.0, 192000.0)),
        entrada: [0.0; ENTRADA],
        estado: [0.0; ESTADO],
        salida: Vec::new(),
        fuerzas: [0.0; teclas::TECLAS],
    }))
}

/// # Safety
/// `s` viene de `crear` y no se usa después.
#[no_mangle]
pub unsafe extern "C" fn liberar(s: *mut Sesion) {
    drop(Box::from_raw(s));
}

/// # Safety
/// `s` viene de `crear`. Caben ENTRADA muestras.
#[no_mangle]
pub unsafe extern "C" fn entrada(s: *mut Sesion) -> *mut f32 {
    (*s).entrada.as_mut_ptr()
}

/// # Safety
/// `s` viene de `crear`.
#[no_mangle]
pub unsafe extern "C" fn procesar(s: *mut Sesion, n: usize) {
    let s = &mut *s;
    s.motor.procesar(&s.entrada[..n.min(ENTRADA)]);
}

/// # Safety
/// `s` viene de `crear`. Devuelve ESTADO números.
#[no_mangle]
pub unsafe extern "C" fn estado(s: *mut Sesion) -> *const f32 {
    let s = &mut *s;
    let m = &s.motor;
    let e = &mut s.estado;
    let (onda, seguro) = m.onda_ya();
    let (total, seguro_total) = m.onda_total();
    e[..11].copy_from_slice(&[
        m.tipo as f32, m.nivel, m.f0, m.claridad, m.tonalidad, onda as f32, seguro,
        m.tiempo(), m.num_golpes as f32, if m.hay_onda() { total as f32 } else { -1.0 }, seguro_total,
    ]);
    let n = m.sonando.len().min(6);
    e[12] = n as f32;
    for i in 0..6 {
        e[13 + i] = m.sonando.get(i).map_or(0.0, |v| *v as f32);
        e[19 + i] = m.cuadros[i] as f32;
    }
    e[25..25 + ARMONICOS].copy_from_slice(&m.fuerzas);
    e[25 + ARMONICOS] = m.es_mezcla() as u8 as f32;
    e[26 + ARMONICOS] = m.limpios as f32;
    e.as_ptr()
}

/// # Safety
/// `s` viene de `crear`. Devuelve 96 barras de 0 a 1.
#[no_mangle]
pub unsafe extern "C" fn barras(s: *mut Sesion) -> *const f32 {
    const _: () = assert!(BARRAS == 96);
    (*s).motor.barras.as_ptr()
}

/// Prepara el teclado que habla: vuelve a crear todo lo oído. Devuelve los instantes.
/// # Safety
/// `s` viene de `crear`.
#[no_mangle]
pub unsafe extern "C" fn recrear(s: *mut Sesion, sr: f32, velocidad: f32) -> usize {
    let m = &mut (*s).motor;
    let paso = m.segundos_por_instante();
    m.teclas.preparar(sr, paso, velocidad.clamp(0.2, 5.0));
    m.teclas.cuantos()
}

/// Las siguientes muestras (hasta ENTRADA), que quedan en `entrada`. 0 al acabar.
/// # Safety
/// `s` viene de `crear`, y antes se llamó a `recrear`.
#[no_mangle]
pub unsafe extern "C" fn recrear_mas(s: *mut Sesion) -> usize {
    let s = &mut *s;
    s.motor.teclas.sonar(&mut s.entrada)
}

/// Fuerza de las 116 teclas, desde Mi 0, en un instante.
/// # Safety
/// `s` viene de `crear`.
#[no_mangle]
pub unsafe extern "C" fn teclas(s: *mut Sesion, instante: usize) -> *const f32 {
    let s = &mut *s;
    for k in 0..teclas::TECLAS {
        s.fuerzas[k] = s.motor.teclas.fuerza(instante, k) * s.motor.teclas.volumen();
    }
    s.fuerzas.as_ptr()
}

/// 1: de una canción, solo la melodía. 0: todas las notas.
/// # Safety
/// `s` viene de `crear`.
#[no_mangle]
pub unsafe extern "C" fn solo_melodia(s: *mut Sesion, si: u32) {
    (*s).motor.solo_melodia = si != 0;
}

/// Armónicos de la melodía, medidos en la última llamada a `partitura`.
/// # Safety
/// `s` viene de `crear`.
#[no_mangle]
pub unsafe extern "C" fn timbre(s: *mut Sesion) -> *const f32 {
    (*s).motor.timbre().as_ptr()
}

/// Calcula las notas de toda la escucha. Cada una son cinco números: inicio y fin en
/// segundos, nota, y cuándo y cuánto en semicorcheas. Con `bpm` 0 busca el pulso.
/// # Safety
/// `s` viene de `crear`. El resultado se lee con `notas`.
#[no_mangle]
pub unsafe extern "C" fn partitura(s: *mut Sesion, bpm: f32) -> usize {
    let s = &mut *s;
    let notas = s.motor.notas_escritas();
    let bpm = if bpm > 0.0 { bpm.clamp(30.0, 300.0) } else { partitura::pulso(&notas) };
    s.estado[11] = bpm;
    let figuras = partitura::escribir(&notas, bpm);
    s.salida.clear();
    // Las repetidas dentro de un acorde se escriben una vez: se busca la original.
    let mut i = 0;
    for f in &figuras {
        while i < notas.len() && notas[i].midi != f.midi {
            i += 1;
        }
        let Some(n) = notas.get(i) else { break };
        s.salida.extend([n.inicio, n.fin, f.midi as f32, f.cuando as f32, f.dura as f32]);
        i += 1;
    }
    s.salida.len() / 5
}

/// # Safety
/// `s` viene de `crear`.
#[no_mangle]
pub unsafe extern "C" fn notas(s: *mut Sesion) -> *const f32 {
    (*s).salida.as_ptr()
}
