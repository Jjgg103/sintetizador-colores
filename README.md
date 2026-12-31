# Sintetizador de colores

Sintetizador didáctico para crear música en el navegador, donde cada nota tiene
un color y lo que se oye siempre se ve en pantalla.

**Probarlo:** https://jjgg103.github.io/sintetizador-colores/

También funciona sin internet: basta con abrir `index.html`. No hay que instalar nada.

> **Error pendiente de corregir:** en Spaze, con la onda **triángulo**, el espacio
> sigue lleno de **cuadros** y deberían ser **triángulos**.
> Detalles en [Para retomar](#para-retomar).

## Cómo se toca

- **Ratón o dedos:** toca las teclas de color; arrastra para pasar de una a otra.
- **Teclado del PC:** de `Z` a `M` la primera octava (sostenidos en `S D G H J`) y de
  `Q` a `I` la segunda (sostenidos en `2 3 5 6 7`).
- **Cambiar de octava:** coma (más grave) y punto (más agudo).

En pantallas pequeñas se muestra una sola octava. Algunos teclados no registran
ciertas combinaciones de tres o más teclas a la vez; es un límite del teclado.

## Los colores

Cada una de las 12 notas conserva su color en todas las octavas: más oscuro en las
graves, más claro en las agudas. Hay dos repartos y se puede alternar entre ellos:

- **En orden (cromático):** Do rojo, Re naranja, Mi amarillo... Fácil de memorizar.
- **Por quintas:** las notas a distancia de quinta tienen colores vecinos, lo que
  ayuda a ver la armonía.

Cada tecla muestra también su nombre, para no depender solo del color.

## Funciones

### Primera versión (hecha)

- [x] Teclado de colores: ratón, dedos y teclado del PC
- [x] Onda en vivo, pintada con los colores de las notas que suenan
- [x] Forma de onda, filtro, envolvente y eco, cada uno con una frase que lo explica.
      Los avanzados están en "Más controles"
- [x] Modo "Sin notas malas": solo suenan las notas de la escala elegida

- [x] **Spaze:** la pantalla se oscurece y se llena de cuadros que suenan. De cada uno
      salen el nombre de la nota y figuras según la onda: círculos ondulados (seno),
      triángulos, ruedas dentadas (sierra) y cuadrados. También se toca con el teclado
      del PC; se sale con `Esc`.
      Al entrar avisa de los destellos y ofrece figuras sin movimiento

### Por corregir

- [ ] **Spaze, onda triángulo: hay cuadros, no triángulos** (ver [Para retomar](#para-retomar))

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
2. **Colores:** los dos repartos, empezando por el cromático.
3. **Tecnología:** HTML, JavaScript y Web Audio, sin dependencias.

## Para retomar

**Estado (31-12-2026):** la primera versión y Spaze están publicados. Lo primero es
corregir el error de los triángulos; después, la segunda etapa (modificar audio).

### Error: en modo triángulo hay cuadros, no triángulos

- **Cómo verlo:** entrar en Spaze y elegir la onda triángulo (segundo icono de arriba).
- **Qué pasa:** las figuras que salen al tocar sí son triángulos, pero las piezas que
  llenan la pantalla, la que se oprime y las que se encienden siguen siendo cuadros.
- **Qué se espera:** que en modo triángulo esas piezas sean triángulos.
- **Causa:** en `js/spaze.js`, la función `dibujar()` pinta todas las piezas con
  `fillRect`, sin mirar la onda elegida (`sinte.ajustes.onda`). Son tres sitios: la
  pieza oscura, su encendido al pasar una figura y la pieza oprimida.
- **Por dónde empezar:** cambiar esos `fillRect` por una función que rellene el
  contorno de la onda actual; `CONTORNOS.triangle` ya tiene los tres vértices. El
  triángulo no está centrado en alto (va de -1 a 0,5), así que hay que bajarlo un poco.
- **También hay que revisar:** `cuadroEn()` detecta el toque por celdas rectangulares.
  Puede quedarse así (más fácil de acertar) o ajustarse al triángulo.
- **Por decidir:** si con seno y sierra las piezas también deben cambiar de forma
  (círculos y ruedas dentadas) o seguir siendo cuadros.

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

- Firefox, Safari y un móvil real. En iPhone quizá no haya pantalla completa.

## Código

| Archivo | Contenido |
|---|---|
| `js/musica.js` | Notas, escalas, colores y envolvente. Sin sonido ni pantalla |
| `js/audio.js` | Motor de sonido con Web Audio |
| `js/app.js` | Teclado, onda y controles |
| `js/spaze.js` | Modo Spaze: cuadros, figuras y animación |
| `pruebas/` | Pruebas de `musica.js` y `spaze.js`: `node --test pruebas/` |

---

Juan José García Gil. Desarrollado con la ayuda de Claude (Anthropic).
