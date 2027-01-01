#!/usr/bin/env python3
"""Ensayos del motor de reconocimiento, con la misma biblioteca que usa la web.

  python3 motor/ensayo.py              batería de sonidos inventados, con nota final
  python3 motor/ensayo.py --azar 5     lo mismo con melodías y acordes al azar
  python3 motor/ensayo.py --cancion    canciones enteras: ¿saca la melodía?
  python3 motor/ensayo.py --voces      ¿se entiende la voz al volver a tocarla?
  python3 motor/ensayo.py cancion.wav  analiza un archivo
  python3 motor/ensayo.py --micro 10   escucha 10 segundos por el micrófono (PipeWire)

Antes: cargo build --release --manifest-path motor/Cargo.toml
Juan José García Gil. Desarrollado con la ayuda de Claude (Anthropic).
"""
import argparse
import ctypes as C
import subprocess
import sys
import tempfile
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
from pathlib import Path

import numpy as np
from scipy import signal
from scipy.io import wavfile

SR = 48000
TIPOS = ['silencio', 'ruido', 'golpe', 'nota', 'acorde', 'inestable']
ONDAS = ['seno', 'triángulo', 'sierra', 'cuadrada', 'otra']
NOMBRES = ['Do', 'Do♯', 'Re', 'Re♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si']
BIBLIOTECA = Path(__file__).parent / 'target/release/libreconocimiento.so'


def motor():
    if not BIBLIOTECA.exists():
        sys.exit('Falta compilar: cargo build --release --manifest-path motor/Cargo.toml')
    m = C.CDLL(str(BIBLIOTECA))
    flotantes = C.POINTER(C.c_float)
    m.crear.restype, m.crear.argtypes = C.c_void_p, [C.c_float]
    m.entrada.restype, m.entrada.argtypes = flotantes, [C.c_void_p]
    m.procesar.restype, m.procesar.argtypes = None, [C.c_void_p, C.c_size_t]
    m.estado.restype, m.estado.argtypes = flotantes, [C.c_void_p]
    m.partitura.restype, m.partitura.argtypes = C.c_size_t, [C.c_void_p, C.c_float]
    m.notas.restype, m.notas.argtypes = flotantes, [C.c_void_p]
    m.solo_melodia.restype, m.solo_melodia.argtypes = None, [C.c_void_p, C.c_uint32]
    m.timbre.restype, m.timbre.argtypes = flotantes, [C.c_void_p]
    m.recrear.restype, m.recrear.argtypes = C.c_size_t, [C.c_void_p, C.c_float, C.c_float]
    m.recrear_mas.restype, m.recrear_mas.argtypes = C.c_size_t, [C.c_void_p]
    m.liberar.restype, m.liberar.argtypes = None, [C.c_void_p]
    return m


def analizar(x, sr=SR, melodia=True):
    m = motor()
    s = m.crear(sr)
    hueco = np.ctypeslib.as_array(m.entrada(s), (4096,))
    for i in range(0, len(x), 1024):
        trozo = x[i:i + 1024]
        hueco[:len(trozo)] = trozo
        m.procesar(s, len(trozo))
    def escribir(solo):
        m.solo_melodia(s, int(solo))
        n = m.partitura(s, 0)
        return np.ctypeslib.as_array(m.notas(s), (n * 5,)).reshape(n, 5).copy() if n else np.zeros((0, 5))
    otras = escribir(not melodia)
    notas = escribir(melodia)
    e = np.ctypeslib.as_array(m.estado(s), (39,)).copy()
    timbre = np.ctypeslib.as_array(m.timbre(s), (12,)).copy()
    m.liberar(s)
    cuadros = e[19:25]
    oidos = cuadros[1:]
    return {
        'tipo': TIPOS[1 + int(oidos.argmax())] if oidos.sum() > 5 else 'silencio',
        'reparto': dict(zip(TIPOS, (cuadros / max(1, cuadros.sum())).round(2).tolist())),
        'onda': ONDAS[int(e[9])] if e[9] >= 0 else None, 'seguro': float(e[10]),
        'golpes': int(e[8]), 'pulso': float(e[11]), 'notas': notas, 'otras': otras,
        'mezcla': bool(e[37]), 'limpio': float(e[38] / max(1, oidos.sum())), 'timbre': timbre,
    }


# ---------- Sonidos inventados ----------

@lru_cache(maxsize=256)
def onda(tipo, f, n):
    """Onda sin armónicos por encima de lo que cabe (como hace Web Audio)."""
    t = np.arange(n) / SR
    if tipo == 'voz':
        # Cantada: vibrato de un cuarto de tono y resonancias de la vocal «a».
        fase = f * t + f * 0.015 / (2 * np.pi * 5.5) * (1 - np.cos(2 * np.pi * 5.5 * t))
        y = np.zeros(n)
        for k in range(1, int(5000 / f) + 1):
            a = sum(g / (1 + ((k * f - c) / b) ** 2) for g, c, b in [(1, 750, 130), (.6, 1200, 150), (.25, 2600, 250)]) + .15 / k
            y += a * np.sin(2 * np.pi * k * fase)
        return y / np.abs(y).max()
    y = np.zeros(n)
    for k in range(1, int(min(60, SR * 0.45 / f)) + 1):
        a = {'seno': float(k == 1), 'triángulo': (k % 2) * (-1) ** (k // 2) / k**2, 'sierra': 1 / k,
             'cuadrada': (k % 2) / k, 'piano': 0.8 ** k * (1 + 0.6 * np.sin(k * 2.1))}[tipo]
        if a:
            y += a * np.sin(2 * np.pi * f * k * t) * (np.exp(-t * (1 + 0.5 * k)) if tipo == 'piano' else 1)
    return y / np.abs(y).max()


def tocar(notas, tipo, rng, largo=None):
    """notas: (inicio, fin, midi)."""
    largo = largo or max(n[1] for n in notas) + 0.6
    y = np.zeros(int(largo * SR))
    for ini, fin, midi in notas:
        cola = 0.12
        n = int((fin - ini + cola) * SR)
        v = onda(tipo, 440 * 2 ** ((midi - 69) / 12), n)
        env = np.minimum(1, np.arange(n) / (0.01 * SR))
        suelta = int((fin - ini) * SR)
        env[suelta:] *= np.exp(-np.arange(n - suelta) / (0.03 * SR))
        a = int(ini * SR)
        y[a:a + n] += (v * env)[:len(y) - a]
    return 0.15 * y


def sala(x, rng, senal_ruido=28):
    """Lo que añade un micrófono de verdad: eco corto, graves perdidos y ruido."""
    eco = rng.normal(size=int(0.25 * SR)) * np.exp(-np.arange(int(0.25 * SR)) / (0.05 * SR))
    eco *= 0.25 / np.sqrt((eco**2).sum())
    eco[0] = 1
    y = signal.fftconvolve(x, eco)[:len(x)]
    y = signal.sosfilt(signal.butter(2, 90, 'high', fs=SR, output='sos'), y)
    y = signal.sosfilt(signal.butter(1, 9000, 'low', fs=SR, output='sos'), y)
    fuerza = np.sqrt((y**2).mean()) * 10 ** (-senal_ruido / 20)
    return y + rng.normal(size=len(y)) * fuerza


ESCALA = [60, 62, 64, 65, 67, 69, 71, 72]
ALEGRIA = [(64, 1), (64, 1), (65, 1), (67, 1), (67, 1), (65, 1), (64, 1), (62, 1),
           (60, 1), (60, 1), (62, 1), (64, 1), (64, 1.5), (62, .5), (62, 2)]


def melodia(figuras, bpm, temblor=0.0, rng=None, corte=0.92):
    t, salida = 0.5, []
    for midi, d in figuras:
        seg = d * 60 / bpm
        mueve = rng.normal() * temblor if rng is not None else 0
        if midi:
            salida.append((t + mueve, t + seg * corte, midi))
        t += seg
    return salida


def casos():
    """(nombre, sonido, lo que debe salir)."""
    lista = []
    azar = lambda k: np.random.default_rng(k)
    for i, o in enumerate(ONDAS[:4]):
        for j, (f, bpm) in enumerate([(ALEGRIA, 110), ([(m, .5) for m in ESCALA + ESCALA[::-1]], 120),
                                      ([(m - 12, 1) for m in ESCALA], 90), ([(m + 12, .5) for m in ESCALA], 100)]):
            lista.append((f'melodía {j + 1} {o}', 'melodia', dict(f=f, bpm=bpm, o=o, k=i * 9 + j), dict(tipo='nota', onda=o)))
    lista.append(('melodía piano', 'melodia', dict(f=ALEGRIA, bpm=100, o='piano', k=50), dict(tipo='nota')))
    lista.append(('melodía con pulso humano', 'melodia', dict(f=ALEGRIA, bpm=96, o='triángulo', k=51, temblor=.018), dict(tipo='nota', onda='triángulo')))
    lista.append(('melodía con más ruido', 'melodia', dict(f=ALEGRIA, bpm=110, o='sierra', k=52, sr=14), dict(tipo='nota', onda='sierra')))
    lista.append(('semicorcheas', 'melodia', dict(f=[(m, .25) for m in ESCALA * 3] + [(60, 1)], bpm=100, o='cuadrada', k=53), dict(tipo='nota', onda='cuadrada')))
    lista.append(('con silencios', 'melodia', dict(f=[(60, 1), (0, 1), (64, 1), (67, .5), (0, .5), (72, 2)] * 2, bpm=100, o='sierra', k=54), dict(tipo='nota', onda='sierra')))
    acordes = [(60, 64, 67), (57, 60, 64), (53, 57, 60), (55, 59, 62, 65), (60, 67), (62, 65, 69)]
    for i, o in enumerate(ONDAS[:4] + ['piano']):
        lista.append((f'acordes {o}', 'acordes', dict(a=acordes, o=o, k=60 + i), dict(tipo='acorde')))
    for c in ('blanco', 'rosa', 'marrón', 'ventilador'):
        lista.append((f'ruido {c}', 'ruido', dict(c=c, k=70), dict(tipo='ruido', vacia=True)))
    lista.append(('silencio de sala', 'ruido', dict(c='blanco', k=71, v=2e-4), dict(tipo='silencio', vacia=True)))
    lista.append(('palmas', 'palmas', dict(k=72), dict(tipo='golpe', vacia=True, golpes=8)))
    lista.append(('sirena', 'sirena', dict(k=73), dict(tipo='inestable')))
    return lista


def al_azar(semilla):
    """Melodías y acordes que no se usaron para ajustar el motor."""
    rng, lista = np.random.default_rng(1000 + semilla), []
    for i in range(12):
        o = ['seno', 'triángulo', 'sierra', 'cuadrada', 'piano', 'voz'][i % 6]
        nota, f = int(rng.integers(55, 74)), []
        for _ in range(6):
            for d in [(1,), (.5, .5), (1, 1), (1.5, .5), (2,), (.5, .5, 1)][rng.integers(6)]:
                f.append((nota, d))
                nota = int(np.clip(nota + rng.choice([-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5]), 48, 84))
        debe = dict(tipo='nota') | ({'onda': o} if i % 6 < 4 else {})
        lista.append((f'azar {semilla}.{i} {o}', 'melodia',
                      dict(f=f, bpm=int(rng.integers(75, 135)), o=o, k=semilla * 100 + i, temblor=.008, sr=float(rng.uniform(18, 32))), debe))
    for i, o in enumerate(ONDAS[:4] + ['piano']):
        a = []
        for _ in range(5):
            r = int(rng.integers(50, 66))
            a.append([(r, r + 4, r + 7), (r, r + 3, r + 7), (r, r + 7), (r, r + 4, r + 7, r + 10), (r, r + 5, r + 9)][rng.integers(5)])
        lista.append((f'azar {semilla} acordes {o}', 'acordes', dict(a=a, o=o, k=semilla * 100 + 50 + i), dict(tipo='acorde')))
    return lista


def fabricar(clase, p):
    rng = np.random.default_rng(p['k'])
    if clase == 'melodia':
        notas = melodia(p['f'], p['bpm'], p.get('temblor', 0), rng)
        return sala(tocar(notas, p['o'], rng), rng, p.get('sr', 28)), notas
    if clase == 'acordes':
        notas = [(0.5 + i * 1.2, 0.5 + i * 1.2 + 1.1, m) for i, a in enumerate(p['a']) for m in a]
        return sala(tocar(notas, p['o'], rng) * 0.5, rng), notas
    n = 5 * SR
    if clase == 'ruido':
        x = rng.normal(size=n)
        filtro = {'rosa': lambda v: np.fft.irfft(np.fft.rfft(v) / np.sqrt(np.arange(n // 2 + 1) + 20), n),
                  'marrón': lambda v: np.fft.irfft(np.fft.rfft(v) / (np.arange(n // 2 + 1) + 200), n),
                  'ventilador': lambda v: signal.sosfilt(signal.butter(2, [200, 900], 'band', fs=SR, output='sos'), v)}
        x = filtro.get(p['c'], lambda v: v)(x)
        return x / x.std() * p.get('v', 0.05), []
    if clase == 'palmas':
        x = np.zeros(n)
        for i in range(8):
            a = int((0.5 + i * 0.5) * SR)
            x[a:a + 9600] += rng.normal(size=9600) * np.exp(-np.arange(9600) / (0.012 * SR))
        x = signal.sosfilt(signal.butter(1, [700, 5000], 'band', fs=SR, output='sos'), x)
        return 0.4 * x + rng.normal(size=n) * 4e-4, []
    f = 500 + 250 * np.sin(2 * np.pi * 0.7 * np.arange(n) / SR)
    return sala(0.1 * signal.sawtooth(2 * np.pi * np.cumsum(f) / SR), rng), []


def cancion(k, o, ventaja):
    """Canción entera por un altavoz de portátil: melodía, bajo, acordes y batería.
    ventaja: decibelios de la melodía sobre todo lo demás junto."""
    rng = np.random.default_rng(500 + k)
    bpm = int(rng.integers(80, 130))
    negra = 60 / bpm
    raices = [[0, 9, 5, 7], [0, 7, 9, 5], [9, 5, 0, 7], [2, 7, 0, 9]][k % 4]
    escala = [0, 2, 4, 5, 7, 9, 11]
    figuras, grado = [], int(rng.integers(7, 12))
    for _ in range(8):
        for d in [(1, 1, 2), (.5, .5, 1, 1, 1), (1.5, .5, 1, 1), (2, 2), (1, .5, .5, 2), (1, 1, 1, 0)][rng.integers(6)]:
            figuras.append((53 + 12 * (grado // 7) + escala[grado % 7] if d else 0, d or 1))
            grado = int(np.clip(grado + rng.choice([-3, -2, -1, -1, 0, 1, 1, 2, 3]), 5, 15))
    buenas = melodia(figuras, bpm, .008, rng)
    largo = 0.5 + 32 * negra + 1
    canta = tocar(buenas, o, rng, largo)
    fondo = np.zeros_like(canta)
    bajo, acordes = [], []
    for c in range(8):
        r, t = 53 + raices[c % 4], 0.5 + c * 4 * negra
        tercera = 4 if raices[c % 4] in (0, 5, 7) else 3
        acordes += [(t, t + 3.8 * negra, r + i) for i in (0, tercera, 7)]
        bajo += [(t + i * negra, t + (i + .8) * negra, r - 24 + 12 * (r - 24 < 33)) for i in range(4)]
    fondo += 1.2 * tocar(bajo, 'sierra', rng, largo) + .5 * tocar(acordes, ['piano', 'sierra', 'triángulo'][k % 3], rng, largo)
    for i in range(64):
        a, n = int((0.5 + i * negra / 2) * SR), 9600
        t = np.arange(n) / SR
        fondo[a:a + n] += .03 * rng.normal(size=n) * np.exp(-t / .015)
        if i % 4 == 0:
            fondo[a:a + n] += .3 * np.sin(2 * np.pi * (50 * t + 4 * (1 - np.exp(-t / .03)))) * np.exp(-t / .07)
        if i % 4 == 2:
            fondo[a:a + n] += .12 * rng.normal(size=n) * np.exp(-t / .05)
    # El altavoz quita los graves antes de medir quién suena más.
    altavoz = signal.butter(2, 180, 'high', fs=SR, output='sos')
    canta, fondo = signal.sosfilt(altavoz, canta), signal.sosfilt(altavoz, fondo)
    canta *= fondo.std() / canta.std() * 10 ** (ventaja / 20)
    x = sala(canta + fondo, rng, 30)
    return (x * .05 / x.std()).astype(np.float32), buenas


def parecido(buenas, oidas, largo):
    """Parte del tiempo en que lo escrito coincide con la melodía de verdad."""
    def linea(notas):
        v = np.zeros((int(largo * 100), 128), bool)
        for ini, fin, m in notas:
            v[int(ini * 100):int(fin * 100), int(m)] = True
        return v
    a, b = linea(buenas), linea([n[:3] for n in oidas])
    return (a & b).sum() / max(1, (a | b).sum())


def recrear(x, sr=SR, velocidad=1):
    """Lo que toca el teclado que habla después de oír x."""
    m = motor()
    s = m.crear(sr)
    hueco = np.ctypeslib.as_array(m.entrada(s), (4096,))
    for i in range(0, len(x), 4096):
        hueco[:len(x[i:i + 4096])] = x[i:i + 4096]
        m.procesar(s, len(x[i:i + 4096]))
    m.recrear(s, sr, velocidad)
    trozos = []
    while n := m.recrear_mas(s):
        trozos.append(hueco[:n].copy())
    m.liberar(s)
    return np.concatenate(trozos)


def habla(k):
    """Sílabas inventadas: consonante (s, f, t, k, m) y vocal, con entonación."""
    rng = np.random.default_rng(900 + k)
    vocales = [(750, 1250, 2600), (480, 1850, 2550), (300, 2250, 3000), (500, 900, 2500), (320, 750, 2400)]
    base, trozos = [120, 200][k % 2], [np.zeros(SR // 2)]
    for _ in range(28):
        c, n = rng.integers(5), int(SR * rng.uniform(.05, .1))
        ruido = rng.normal(size=n) * np.hanning(n)
        if c < 2:
            trozos.append(.25 * signal.sosfilt(signal.butter(2, [(4500, 9500), (1500, 8000)][c], 'band', fs=SR, output='sos'), ruido))
        elif c < 4:
            n2 = n // 3
            r = rng.normal(size=n2) * np.exp(-np.arange(n2) / (.006 * SR))
            trozos += [np.zeros(n - n2), .6 * signal.sosfilt(signal.butter(2, [(2500, 7000), (1200, 3000)][c - 2], 'band', fs=SR, output='sos'), r)]
        n = int(SR * rng.uniform(.1, .22))
        t = np.arange(n) / n
        f0 = base * (1 + rng.uniform(-.15, .2) * t + rng.uniform(-.1, .1))
        pulso = signal.sawtooth(2 * np.pi * np.cumsum(f0) / SR)
        v = sum(signal.sosfilt(signal.tf2sos(*signal.iirpeak(f, f / 90, fs=SR)), pulso) * g
                for f, g in zip(vocales[rng.integers(5)], (1, .7, .4)))
        trozos.append(v * np.minimum(1, np.minimum(t, 1 - t) * 8) * .5)
        if rng.random() < .15:
            trozos.append(np.zeros(SR // 6))
    x = np.concatenate(trozos)
    return x * .05 / x.std()


def stoi(a, b):
    """Cuánto se entiende b comparado con a (STOI, Taal 2011): por encima de 0,75, bien."""
    a, b = (signal.resample_poly(v, 5, 24) for v in (a, b))  # a 10 kHz
    def tercios(x):
        e = np.abs(signal.stft(x, 10000, 'hann', 256, 128, 512)[2]) ** 2
        f = np.fft.rfftfreq(512, 1e-4)
        c = 150 * 2 ** (np.arange(15) / 3)
        return np.sqrt(np.array([e[(f >= k / 2 ** (1 / 6)) & (f < k * 2 ** (1 / 6))].sum(0) for k in c]))
    X, Y = tercios(a), tercios(b)
    n = min(X.shape[1], Y.shape[1])
    X, Y = X[:, :n], Y[:, :n]
    nivel = np.sqrt((X**2).sum(0))
    oidos = nivel > nivel.max() * 10 ** (-40 / 20)
    X, Y = X[:, oidos], Y[:, oidos]
    d = []
    for m in range(30, X.shape[1]):
        x, y = X[:, m - 30:m], Y[:, m - 30:m]
        y = y * np.linalg.norm(x, axis=1, keepdims=True) / (np.linalg.norm(y, axis=1, keepdims=True) + 1e-12)
        y = np.minimum(y, x * (1 + 10 ** (15 / 20)))
        x, y = x - x.mean(1, keepdims=True), y - y.mean(1, keepdims=True)
        d.append(((x * y).sum(1) / (np.linalg.norm(x, axis=1) * np.linalg.norm(y, axis=1) + 1e-12)).mean())
    return float(np.mean(d))


def solo_melodia(x):
    """Lo que se tocaba antes: la melodía con una onda fija. Para comparar."""
    notas = [tuple(n[:3]) for n in analizar(x)['notas']]
    return tocar(notas, 'sierra', None, len(x) / SR + 1) if notas else np.zeros(len(x))


def ensayar_voz(caso):
    nombre, k = caso
    if nombre == 'canción':
        x = cancion(k, 'voz', 3)[0][:12 * SR]
    else:
        v = habla(k)
        x = v.copy()
        if nombre == 'voz con música':
            f = cancion(k, 'piano', 0)[0]
            x += np.resize(f, len(v)) * v.std() / f.std() * 10 ** (-8 / 20)
        x = sala(x, np.random.default_rng(k), 30)
    x = x.astype(np.float32)
    return caso, stoi(x, solo_melodia(x)), stoi(x, recrear(x))


def voces():
    casos_ = [(n, k) for n in ('habla', 'voz con música', 'canción') for k in range(4)]
    with ProcessPoolExecutor(6) as grupo:
        salidas = list(grupo.map(ensayar_voz, casos_))
    print('Parecido con lo que se oyó (STOI; más de 0,75 se entiende)')
    for (n, k), antes, ahora in salidas:
        print(f'{"bien" if ahora > .75 else "mal "}  {n:15} {k}   solo melodía {antes:5.2f}   teclado que habla {ahora:5.2f}')
    return all(s[2] > .75 for s in salidas)


def ensayar_cancion(caso):
    k, o, ventaja = caso
    x, buenas = cancion(k, o, ventaja)
    r = analizar(x)
    salida = [f(buenas, n, *a) for n in (r['otras'], r['notas']) for f, a in ((comparar, ()), (parecido, (len(x) / SR,)))]
    return caso, salida, r['mezcla'], r['onda']


def canciones(desde=0):
    casos_ = [(desde + k, o, v) for k, (o, v) in enumerate((o, v) for v in (6, 3, 0) for o in ('sierra', 'cuadrada', 'voz', 'piano'))]
    with ProcessPoolExecutor(6) as grupo:
        salidas = list(grupo.map(ensayar_cancion, casos_))
    print('                                  todas las notas      solo la melodía')
    for (k, o, v), s, mezcla, oida in salidas:
        print(f'canción {k:3} {o:9} {v:+d} dB     ' + '      '.join(f'notas {a:4.0%} igual {b:4.0%}' for a, b in (s[:2], s[2:])) + f'   {"" if mezcla else "NO MEZCLA "}{oida}')
    m = np.mean([s[1] for s in salidas], axis=0)
    print(f'media: todas {m[0]:.0%} / {m[1]:.0%}   melodía {m[2]:.0%} / {m[3]:.0%}')
    return m[2] > 0.7


def comparar(buenas, oidas):
    """Aciertos: misma nota y ataque a menos de 80 ms."""
    libres, bien = list(range(len(oidas))), 0
    for ini, _, midi in buenas:
        k = next((i for i in libres if oidas[i][2] == midi and abs(oidas[i][0] - ini) < 0.08), None)
        if k is not None:
            libres.remove(k)
            bien += 1
    return 2 * bien / max(1, len(buenas) + len(oidas))


def ensayar(caso):
    nombre, clase, p, debe = caso
    x, buenas = fabricar(clase, p)
    r = analizar(x.astype(np.float32), melodia=clase != 'acordes')
    fallos, f1, compas = [], None, None
    if r['tipo'] != debe['tipo']:
        fallos.append(f"tipo {r['tipo']} {r['reparto']}")
    if 'onda' in debe and r['onda'] != debe['onda']:
        fallos.append(f"onda {r['onda']}")
    if buenas:
        f1 = comparar(buenas, r['notas'])
        if f1 < 0.9:
            fallos.append('oye ' + ' '.join(f'{n[0]:.2f}-{n[1]:.2f}:{int(n[2])}' for n in r['notas'][:24]))
    if debe.get('vacia') and len(r['notas']):
        fallos.append(f"inventa {len(r['notas'])} notas")
    if r['golpes'] != debe.get('golpes', 0):
        fallos.append(f"{r['golpes']} golpes")
    if clase == 'melodia':
        # El ritmo escrito debe ser el tocado, aunque el pulso salga al doble o a la mitad.
        t, debe_q = 0, []
        for m, d in p['f']:
            if m:
                debe_q.append(t)
            t += d * 4
        q = r['notas'][:, 3]
        compas = len(q) == len(debe_q) and any(np.allclose(q, np.array(debe_q) * k) for k in (0.5, 1, 2))
        if not compas:
            fallos.append(f"ritmo a {r['pulso']:.0f} (era {p['bpm']}): {q.astype(int).tolist()[:24]}")
    return nombre, f1, compas, fallos


def bateria(vueltas):
    lista = casos() if not vueltas else [c for v in range(vueltas) for c in al_azar(v)]
    with ProcessPoolExecutor(6) as grupo:
        salidas = list(grupo.map(ensayar, lista))
    for nombre, f1, _, fallos in salidas:
        print(f"{'mal ' if fallos else 'bien'}  {nombre:28} {'' if f1 is None else f'notas {f1:4.0%}'}  {'; '.join(fallos)}")
    con = [s[1] for s in salidas if s[1] is not None]
    buenos = sum(not s[3] for s in salidas)
    ritmo = [s[2] for s in salidas if s[2] is not None]
    print(f'\nRitmo exacto: {sum(ritmo)} de {len(ritmo)}. Onda mal: {sum("onda " in f for s in salidas for f in s[3])}.')
    print(f'{buenos} de {len(salidas)} casos bien. Acierto medio en notas: {np.mean(con):.1%}')
    return buenos == len(salidas)


def contar(r):
    print(f"Parece: {r['tipo']}   {r['reparto']}")
    if r['onda']:
        print(f"Onda: {r['onda']} (seguridad {r['seguro']:.0%})")
    print(f"Golpes: {r['golpes']}   Pulso: {r['pulso']:.0f}")
    for ini, fin, midi, cuando, dura in r['notas']:
        print(f'  {ini:6.2f} s  {fin - ini:5.2f} s  {NOMBRES[int(midi) % 12]} {int(midi) // 12 - 1}'
              f'   compás {int(cuando) // 16 + 1}, {int(dura)} semicorcheas')


def leer(ruta):
    sr, x = wavfile.read(ruta)
    if x.dtype.kind == 'i':
        x = x / np.iinfo(x.dtype).max
    elif x.dtype.kind == 'u':
        x = (x - 128.0) / 128
    return (x.mean(axis=1) if x.ndim > 1 else x).astype(np.float32), sr


if __name__ == '__main__':
    p = argparse.ArgumentParser(description='Ensayos del motor de reconocimiento')
    p.add_argument('archivo', nargs='?', help='un WAV para analizar')
    p.add_argument('--micro', type=float, metavar='SEGUNDOS', help='escucha por el micrófono')
    p.add_argument('--azar', type=int, default=0, metavar='VUELTAS', help='batería con melodías al azar')
    p.add_argument('--cancion', type=int, nargs='?', const=0, metavar='SEMILLA', help='canciones con batería, bajo y acordes')
    p.add_argument('--voces', action='store_true', help='¿se entiende la voz al volver a tocarla?')
    a = p.parse_args()
    if a.cancion is not None:
        sys.exit(0 if canciones(a.cancion) else 1)
    if a.voces:
        sys.exit(0 if voces() else 1)
    if a.micro:
        # La grabación se borra al terminar.
        with tempfile.TemporaryDirectory() as d:
            ruta = f'{d}/toma.wav'
            print(f'Escuchando {a.micro:g} segundos…')
            subprocess.run(['timeout', '-s', 'INT', str(a.micro), 'pw-record', '--rate', str(SR), '--channels', '1', ruta])
            contar(analizar(*leer(ruta)))
    elif a.archivo:
        contar(analizar(*leer(a.archivo)))
    else:
        sys.exit(0 if bateria(a.azar) else 1)
