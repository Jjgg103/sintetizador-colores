# Sintetizador de colores

Sintetizador didáctico para crear música en el navegador, donde cada nota tiene
un color y lo que se oye siempre se ve en pantalla.

**Probarlo:** https://jjgg103.github.io/sintetizador-colores/

También funciona sin internet: basta con abrir `index.html`. No hay que instalar nada.

## Cómo se toca

- **Ratón o dedos:** toca las teclas de color; arrastra para pasar de una a otra.
- **Teclado del PC:** de `Z` a `M` la primera octava (sostenidos en `S D G H J`) y de
  `Q` a `I` la segunda (sostenidos en `2 3 5 6 7`).
- **Cambiar de octava:** coma (más grave) y punto (más agudo).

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

- [x] Teclado de colores: ratón, dedos y teclado del PC
- [x] Onda en vivo, pintada con los colores de las notas que suenan
- [x] Forma de onda, filtro, envolvente y eco, cada uno con una frase que lo explica.
      El eco empieza apagado y se enciende con su interruptor.
      Los avanzados están en "Más controles"
- [x] Modo "Sin notas malas": solo suenan las notas de la escala elegida
- [x] Modo "Only": solo da notas que se oyen bien, según la onda y el filtro. Está en la
      página principal y en Spaze. Es un cálculo (oído y altavoz pequeño), no una medida
      del altavoz real; se ajusta con `MARGEN` en `js/musica.js`

- [x] **Spaze:** la pantalla se oscurece y se llena de piezas que suenan, encajadas
      para dejar el menor hueco posible. Al tocar una sale el nombre de la nota y se
      encienden los bordes, menos cuanto más lejos; al soltar se apagan enseguida.
      Las piezas tienen la forma de la onda: círculos ondulados (seno),
      triángulos, ruedas dentadas (sierra) y cuadrados. También se toca con el teclado
      del PC; se sale con `Esc`.
      El botón "Notas" muestra u oculta los nombres.
      Al entrar avisa de los destellos y ofrece entrar sin movimiento

- [x] **Tuya:** quinta forma de onda, que dibuja la persona. Se parte de una conocida, se puede
      suavizar y escuchar mientras se dibuja, y queda guardada en el navegador. En Spaze sus
      piezas son hexágonos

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

## Para retomar

**Estado (31-12-2026):** la primera versión y Spaze están hechos. Lo siguiente es
la segunda etapa (modificar audio).

### Cómo trabajar en el proyecto

- **Ver los cambios:** abrir `index.html` en el navegador. No hay nada que compilar.
- **Publicar:** hacer `git push` a `main`; GitHub Pages se actualiza en uno o dos minutos.
- **Caché:** al cambiar algo en `css/` o `js/`, subir el número de `?v=` en todos los
  enlaces de `index.html`. Si no, se mezclan archivos nuevos y viejos y la página falla.
- **Pruebas:** `node --test pruebas/` revisa la lógica y la geometría. El sonido y la
  pantalla se probaron aparte con Chromium; esas pruebas no están en el repositorio.
- **Si `node` no arranca** (pasó en Debian por el paquete `node-minimatch`), sirve el de
  VS Code, un archivo cada vez:
  `ELECTRON_RUN_AS_NODE=1 /usr/share/code/code pruebas/musica.test.js`

### Sin probar todavía

- Firefox y Android. En un iPhone real ya se oye (confirmado el 31-12-2026); el sonido con el
  modo silencio se resuelve en `saltarSilencio()`, en `js/audio.js`.

## Código

| Archivo | Contenido |
|---|---|
| `js/musica.js` | Notas, escalas, colores y envolvente. Sin sonido ni pantalla |
| `js/audio.js` | Motor de sonido con Web Audio |
| `js/app.js` | Teclado, onda y controles |
| `js/spaze.js` | Modo Spaze: piezas, bordes y animación |
| `pruebas/` | Pruebas de `musica.js` y `spaze.js`: `node --test pruebas/` |

---

Juan José García Gil. Desarrollado con la ayuda de Claude (Anthropic).
