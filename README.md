# Sintetizador de colores

Sintetizador didáctico para crear música en el navegador, donde cada nota tiene
un color y lo que se oye siempre se ve en pantalla.

**Probarlo:** https://jjgg103.github.io/sintetizador-colores/

También funciona sin internet: basta con abrir `index.html`. No hay que instalar nada.

## Cómo se toca

- **Ratón o dedos:** toca las teclas de color; arrastra para pasar de una a otra.
- **Teclado del PC:** de `Z` a `M` la primera octava (sostenidos en `S D G H J`) y de
  `Q` a `I` la segunda (sostenidos en `2 3 5 6 7`).
- **Cambiar de octava:** coma (más grave) y punto (más agudo), de Do 0 a Do 9.

En pantallas pequeñas se muestra una sola octava. Algunos teclados no registran
ciertas combinaciones de tres o más teclas a la vez; es un límite del teclado.

## Los colores

Cada una de las 12 notas conserva su color en todas las octavas: más oscuro en las
graves, más claro en las agudas. Hay tres repartos y se puede alternar entre ellos:

- **En orden (cromático):** Do rojo, Re naranja, Mi amarillo... Fácil de memorizar.
- **Por quintas:** las notas a distancia de quinta tienen colores vecinos, lo que
  ayuda a ver la armonía.
- **Un color:** todas las notas son tonos del color elegido (Azul, Pinky&Cerebro, Verde...
  o cualquier otro), de Do, el más oscuro, a Si, el más claro.

Cada tecla muestra también su nombre, para no depender solo del color.

## Funciones

### Primera versión (hecha)

- [x] **Teclado de colores:** ratón, dedos y teclado del PC
- [x] **Onda en vivo**, pintada con los colores de las notas que suenan
- [x] **Controles del sonido:** forma de onda, filtro, envolvente y eco, cada uno con una
      frase que lo explica. El eco empieza apagado. Los avanzados están en "Más controles"
- [x] **Tuya:** quinta forma de onda, que dibuja la persona. Se parte de una conocida, se
      puede suavizar y escuchar mientras se dibuja, y queda guardada en el navegador
- [x] **Sin notas malas:** solo suenan las notas de la escala elegida
- [x] **Only:** solo da notas que se oyen bien, según la onda y el filtro. Está en la página
      principal y en Spaze. Es un cálculo para un altavoz pequeño, no una medida del real
- [x] **Spaze:** pantalla a oscuras, llena de piezas que suenan y encajan entre sí. Su forma
      depende de la onda: círculos ondulados (seno), triángulos, ruedas dentadas (sierra),
      cuadrados y hexágonos (Tuya). Al tocar una se encienden los bordes, menos cuanto más
      lejos, y al soltar se apagan enseguida. "Notas" muestra u oculta los nombres. También
      se toca con el teclado del PC; se sale con `Esc`. Al entrar avisa de los destellos
- [x] **Teclado completo:** diez octavas a la vez, de Do 0 a Si 9. En el móvil solo se ve
      mientras suena una toma

### Reconocimiento (hecho, falta que convenza con canciones reales)

- [x] **Escuchar** el micrófono o el propio sintetizador y separar el sonido en frecuencias.
      Distingue silencio, ruido, golpes, notas, acordes y sonidos que se deslizan
- [x] **Partitura** de lo que suena. De una canción, solo la melodía; o todas las notas
- [x] **Onda reconstruida** a partir de los armónicos. "Tocar solo la partitura" suena con
      ella, y se puede pasar a Tuya (sustituye el dibujo que hubiera)
- [x] **Tocar lo que se oyó:** recrea la toma entera, voces incluidas, con tres tonos puros en
      cada una de 116 teclas, que cambian unas cien veces por segundo. Los platillos y las
      consonantes suenan como ruido filtrado
- [ ] Ensayarlo con una canción real y ajustarlo

El sonido se analiza en el equipo y no se envía. La toma se borra al escuchar otra cosa o
cerrar la página, y dura como mucho tres minutos.

### Segunda etapa: modificar audio

- [ ] Abrir un archivo de audio y ver su onda
- [ ] Cortar y unir trozos
- [ ] Cambiar el tono y la velocidad
- [ ] Aplicarle el filtro y el eco del sintetizador
- [ ] Exportar a WAV

### Después

- [ ] Secuenciador: cuadrícula para pintar melodía y batería en bucle
- [ ] Retos cortos: copiar una melodía, encontrar el acorde triste, imitar una campana
- [ ] Guardar canciones
- [ ] Controlador MIDI
- [ ] Quizá: empaquetar como app de escritorio

## Decisiones tomadas (31-12-2026)

1. **Para quién:** principiantes de cualquier edad, con los controles avanzados escondidos.
2. **Colores:** tres repartos, empezando por el cromático.
3. **Tecnología:** HTML, JavaScript y Web Audio, sin dependencias.
4. **Spaze:** solo se colorean los bordes, y cada uno toma un único color. Antes salían ondas
   de cada pieza y con varias notas la pantalla se saturaba.
5. **Canciones de ensayo:** no se publican, por derechos de autor.
6. **Motor en Rust:** el mismo código sirve para la web (WebAssembly) y para los ensayos en Python.
7. **Voces:** una voz no cabe en "notas y una onda". Los dos primeros intentos (apuntar todas las
   notas, y luego solo la melodía) no se parecían a la canción. Por eso existe "Tocar lo que se oyó".

## Para retomar

**Estado (01-01-2027):** la primera versión está publicada y probada en un iPhone. El
reconocimiento está hecho en la rama `reconocimiento`, **sin pasar a `main` ni publicar**.

**Lo siguiente:** ensayar "Tocar lo que se oyó" con «Demasiado fanfarrón», de Pickle y Maní:

1. Recargar con Ctrl+Mayús+R, abrir Reconocimiento, elegir Micrófono y pulsar Escuchar.
2. Poner 20 o 30 segundos, con el altavoz cerca y sin que distorsione.
3. Parar y pulsar "Tocar lo que se oyó".

Según lo que salga:

- **Se reconoce, pero suena metálico o sucio:** afinar `motor/src/teclas.rs`.
- **Hay música, pero no se entiende la voz:** ajustar el ruido filtrado
  (`PLANO`). Ya hay tres tonos por tecla; con cinco apenas mejora.
- **No se parece en nada:** mirar cómo entra el sonido por el micrófono, y abrir el archivo de la
  canción directamente. Eso es también el primer paso de la segunda etapa.

### Cómo trabajar en el proyecto

- **Ver los cambios:** abrir `index.html` en el navegador. Solo hay que compilar si
  cambia el motor de reconocimiento.
- **Publicar:** hacer `git push` a `main`; GitHub Pages se actualiza en uno o dos minutos.
- **Caché:** al cambiar algo en `css/` o `js/`, subir el número de `?v=` en todos los
  enlaces de `index.html`. Si no, se mezclan archivos nuevos y viejos y la página falla.
- **Pruebas:** `node --test pruebas/` revisa la lógica y la geometría. El sonido y la
  pantalla se probaron aparte con Chromium; esas pruebas no están en el repositorio.
- **Si `node` no arranca** (pasó en Debian por el paquete `node-minimatch`), sirve el de
  VS Code, un archivo cada vez:
  `ELECTRON_RUN_AS_NODE=1 /usr/share/code/code pruebas/musica.test.js`

### Motor de reconocimiento

Está en Rust, sin dependencias, en `motor/`. `motor/compilar.sh` crea `js/motor.js` (WebAssembly,
para la web) y la biblioteca que usan los ensayos en Python. Hace falta Rust con el destino
`wasm32-unknown-unknown`, y numpy y scipy para los ensayos. **Al cambiar algo en `motor/src`, hay
que volver a compilar y subir `js/motor.js`.**

- `python3 motor/ensayo.py`: batería de sonidos inventados. Con `--azar 4`, melodías al azar.
- `python3 motor/ensayo.py --cancion`: canciones con batería, bajo y acordes. Mide si saca la
  melodía (`motor/src/melodia.rs`). Con `--cancion 100`, otras distintas.
- `python3 motor/ensayo.py --voces`: ¿se entiende la voz al volver a tocarla? Usa el índice STOI.
- `python3 motor/ensayo.py --micro 10`: escucha 10 segundos por el micrófono (PipeWire).
- `python3 motor/ensayo.py archivo.wav`: analiza un archivo.

Último resultado, siempre con sonidos inventados (31-12-2026):

| Ensayo | Resultado |
|---|---|
| Batería fija | 31 de 33 casos bien; 98,4 % de las notas |
| `--azar 4` | 62 de 68 casos bien; 98,5 % de las notas (antes de añadir el teclado que habla) |
| `--cancion 200` | 88 % de las notas de la melodía; apuntándolo todo, 18 % |
| `--voces` (STOI; más de 0,75 se entiende) | voz sola 0,97; con música 0,89; canción 0,75 (medias de 4, con tres tonos por tecla y ruido filtrado; 01-01-2027) |
| Una canción en la página real, con Chromium | STOI 0,66 (con un tono por tecla y sin ruido) |

Los fallos que quedan en las baterías son los límites conocidos, así que `ensayo.py` termina en
error aunque todo esté como siempre: hay que comparar con esta tabla.

Límites conocidos:

- "Tocar lo que se oyó" suena algo metálico, y quita el zumbido constante de la sala.

- Dos notas iguales muy seguidas a veces salen como una larga, sobre todo con ruido o en acordes.
- La melodía de una canción es la voz más fuerte y continua, con algo de ventaja para las agudas
  y desde Mi 3. Si canta muy por debajo del resto, se cuela el acompañamiento. La onda
  reconstruida es una media: no imita la letra, el vibrato ni los cambios de volumen.
- No distingue dos notas a una octava exacta, ni acordes muy graves.
- En la partitura, una nota larga se corta cuando entra otra. Supone que la primera nota cae en
  el primer pulso, escribe todo con sostenidos y no usa tresillos.
- La onda se compara con las cuatro básicas; un instrumento real suele dar "compleja".

### Canciones de ensayo (solo en el equipo)

Al abrir la página desde el propio equipo (`file:` o `localhost`), `js/app.js` busca
`Sounds/ensayo.js`. Si existe, añade una barra que toca la canción sola, con velocidad, manos,
compás de inicio y bucle. La web pública no lo busca.

- La carpeta `Sounds/` está en `.gitignore`: **no tiene copia en GitHub**, hay que guardarla aparte.
- La canción está escrita por compases como `cuándo:duración:nota` y mano (`d` o `i`), en
  semicorcheas; `~` marca una nota ligada a la anterior.
- No sigue los cambios de volumen de la partitura.

### Dónde se ajusta cada cosa

| Qué | Dónde |
|---|---|
| Cuánto se extiende la luz en Spaze y cuánto tarda en irse | `ALCANCE` y `APAGADO`, en `js/spaze.js` |
| Forma y encaje de las piezas | `FIGURAS`, `CONTORNOS` y `REDES`, en `js/spaze.js` |
| Qué notas deja pasar Only | `MARGEN`, en `js/musica.js` |
| Gama de un solo color | `tonoUnico()`, en `js/musica.js`; los colores ofrecidos, en `index.html` |
| Volumen de cada onda | `NIVEL_ONDA`, en `js/audio.js`; el de Tuya, en `analizarCiclo()` |
| Qué se toma por melodía (ventaja de los agudos, saltos, silencios) | `cuadro()`, en `motor/src/melodia.rs` |
| Cuándo se considera que suena una canción | `es_mezcla()`, en `motor/src/motor.rs` |
| Detalle del teclado que habla en graves y agudos | `BANDAS`, en `motor/src/teclas.rs` |
| Cuántos tonos tiene cada tecla que habla | `POR_TECLA`, en `motor/src/teclas.rs` |
| Qué se toma por ruido y desde qué nota | `PLANO` y `RUIDO_DESDE`, en `motor/src/teclas.rs` |
| Brillo de las teclas mientras habla | `hablar()`, en `js/app.js` |
| Sonido en iPhone con el modo silencio | `saltarSilencio()`, en `js/audio.js` |

### Sin probar todavía

- Firefox y Android.
- "Tocar lo que se oyó" con un micrófono y una canción reales. Las dos versiones anteriores sí se
  probaron así, y no se parecían.
- Reconocimiento en un móvil. En iPhone cambia el modo de sonido mientras escucha (`conMicro()`,
  en `js/audio.js`).

## Código

| Archivo | Contenido |
|---|---|
| `js/musica.js` | Notas, escalas, colores, notas audibles y análisis de la onda dibujada. Sin sonido ni pantalla |
| `js/audio.js` | Motor de sonido con Web Audio |
| `js/app.js` | Teclado, onda en vivo, editor de onda y controles |
| `js/spaze.js` | Modo Spaze: piezas, bordes y animación |
| `js/reconocer.js` | Panel de reconocimiento: micrófono, frecuencias y resultado |
| `js/partitura.js` | Reparte las notas en compases y dibuja la partitura |
| `js/motor.js` | El motor compilado. Lo genera `motor/compilar.sh`; no se edita |
| `motor/src/motor.rs` | Escucha por trozos, clasifica y sigue las notas |
| `motor/src/melodia.rs` | Saca la melodía de una canción y mide su timbre |
| `motor/src/teclas.rs` | El teclado que habla: descompone el sonido y lo recrea |
| `motor/src/tono.rs`, `onda.rs`, `fft.rs` | Altura, acordes, tipo de onda y espectro |
| `motor/src/partitura.rs` | Busca el pulso y ajusta las notas a la semicorchea |
| `motor/ensayo.py` | Ensayos en Python |
| `pruebas/` | Pruebas de `musica.js`, `spaze.js`, `partitura.js` y el motor: `node --test pruebas/` |

---

Juan José García Gil. Desarrollado con la ayuda de Claude (Anthropic).
