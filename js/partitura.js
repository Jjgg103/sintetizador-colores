// Dibuja una partitura en SVG a partir de notas en semicorcheas. Sin sonido ni
// página: funciona también en Node, para probarla sola.
// Juan José García Gil. Desarrollado con la ayuda de Claude (Anthropic).
(function (raiz) {
  'use strict';

  const M = typeof module !== 'undefined' && module.exports ? require('./musica.js') : raiz.Musica;
  const PASOS = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6]; // letra de cada nota: Do = 0
  const CLAVES = {
    sol: {
      abajo: 30, // Mi 4, la primera línea
      dibujo: '<path d="M11 34C5 33 6 25 12 25C20 25 20 39 10 39C-1 39 -2 26 5 19C12 12 16 8 16 -1C16 -11 9 -9 9 1C9 8 13 34 14 44C15 54 5 54 5 48" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="7" cy="48" r="3"/>',
    },
    fa: {
      abajo: 18, // Sol 2
      dibujo: '<path d="M3 10C3 -2 18 -2 18 10C18 21 11 28 2 33" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><circle cx="6" cy="10" r="3.6"/><circle cx="23.500" cy="5" r="1.9"/><circle cx="23.500" cy="15" r="1.9"/>',
    },
  };
  const grado = (midi) => M.octava(midi) * 7 + PASOS[M.clase(midi)];

  // Una duración cabe en una sola figura si no esconde dónde cae el pulso.
  function cabe(d, pos) {
    if (d === 16) return pos === 0;
    if (d === 12 || d === 8) return pos % 4 === 0;
    if (d === 6) return pos % 4 === 0 || pos % 8 === 2;
    if (d === 4) return pos % 2 === 0;
    if (d === 3) return pos % 4 < 2;
    if (d === 2) return pos % 4 !== 3;
    return true;
  }

  // Reparte una voz en compases: [{ pos, d, notas, ligada }]. "ligada": continúa en la
  // figura siguiente; "sigue": viene de la anterior.
  function repartir(notas, porCompas, total) {
    const grupos = new Map();
    for (const n of notas) {
      if (!grupos.has(n.cuando)) grupos.set(n.cuando, { cuando: n.cuando, dura: n.dura, notas: [] });
      const g = grupos.get(n.cuando);
      g.notas.push(n.midi);
      g.dura = Math.max(g.dura, n.dura);
    }
    const compases = Array.from({ length: total }, () => []);
    const poner = (desde, hasta, suenan) => {
      const inicio = desde;
      while (desde < hasta) {
        const pos = desde % porCompas;
        const queda = Math.min(hasta - desde, porCompas - pos);
        const d = [16, 12, 8, 6, 4, 3, 2, 1].find((v) => v <= queda && cabe(v, pos));
        compases[Math.floor(desde / porCompas)].push({ pos, d, notas: suenan, sigue: desde > inicio, ligada: suenan.length > 0 && desde + d < hasta });
        desde += d;
      }
    };
    let t = 0;
    const orden = [...grupos.values()].sort((a, b) => a.cuando - b.cuando);
    orden.forEach((g, i) => {
      const fin = Math.min(g.cuando + g.dura, orden[i + 1]?.cuando ?? Infinity, total * porCompas);
      poner(t, g.cuando, []);
      poner(g.cuando, fin, g.notas.sort((a, b) => a - b));
      t = fin;
    });
    poner(t, total * porCompas, []);
    return compases;
  }

  const SILENCIOS = {
    16: '<rect x="-6" y="10" width="12" height="5"/>',
    8: '<rect x="-6" y="15" width="12" height="5"/>',
    4: '<path d="M-3 6L4 15C0 19 1 21 5 26C-1 24 -4 27 0 33C-7 29 -6 22 -1 22L-5 16C-1 13 -1 10 -3 6Z"/>',
    2: '<circle cx="-3" cy="14" r="2.600"/><path d="M-3 16C1 17 4 14 5 12L0 29" fill="none" stroke="currentColor" stroke-width="1.800"/>',
    1: '<circle cx="-3" cy="14" r="2.600"/><circle cx="-5" cy="23" r="2.600"/><path d="M-3 16C1 17 4 14 5 12L-2 38M-5 25C-1 26 1 24 2 21" fill="none" stroke="currentColor" stroke-width="1.800"/>',
  };
  const conPuntillo = (d) => d === 12 || d === 6 || d === 3;
  const base = (d) => (conPuntillo(d) ? (d * 2) / 3 : d);
  const r1 = (v) => Math.round(v * 10) / 10;

  // notas: [{ cuando, dura, midi }] en semicorcheas. Devuelve { svg, compases }.
  function dibujar(notas, { ancho = 900, reparto = 'cromatico', porCompas = 16 } = {}) {
    const graves = notas.filter((n) => n.midi < 60);
    const agudas = notas.filter((n) => n.midi >= 60);
    const extremos = notas.reduce(([a, b], n) => [Math.min(a, n.midi), Math.max(b, n.midi)], [127, 0]);
    const doble = graves.length && agudas.length && extremos[0] < 53 && extremos[1] > 64;
    const media = notas.reduce((s, n) => s + n.midi, 0) / (notas.length || 1);
    const pentas = doble ? [['sol', agudas], ['fa', graves]] : [[media < 57 && notas.length ? 'fa' : 'sol', notas]];
    const fin = notas.reduce((m, n) => Math.max(m, n.cuando + n.dura), 1);
    const total = Math.ceil(fin / porCompas);
    const voces = pentas.map(([clave, n]) => ({ clave: CLAVES[clave], compases: repartir(n, porCompas, total) }));

    // Espacio por encima y por debajo de las líneas, según lo que se salen las notas.
    for (const v of voces) {
      const g = v.compases.flat().flatMap((e) => e.notas.map(grado)).map((x) => x - v.clave.abajo);
      v.sube = Math.max(34, (Math.max(8, ...g) - 8) * 5 + 30);
      v.baja = Math.max(34, -Math.min(0, ...g) * 5 + 34);
    }

    // Dónde cae cada momento del compás: las figuras largas ocupan más, no el doble.
    const tramos = Array.from({ length: total }, (_, c) => {
      const momentos = [...new Set(voces.flatMap((v) => v.compases[c].map((e) => e.pos)))].sort((a, b) => a - b);
      let x = 22;
      const sitio = new Map();
      momentos.forEach((p, i) => {
        sitio.set(p, x);
        x += 24 + 9 * Math.sqrt((momentos[i + 1] ?? porCompas) - p);
      });
      return { sitio, ancho: x };
    });
    const MARGEN = 44;
    const COMPAS = 24; // sitio para 4/4 en la primera línea
    const lineas = [];
    tramos.forEach((t, i) => {
      const u = lineas[lineas.length - 1];
      if (u && u.largo + t.ancho <= ancho - MARGEN - 4) { u.de.push(i); u.largo += t.ancho; }
      else lineas.push({ de: [i], largo: t.ancho + (lineas.length ? 0 : COMPAS) });
    });

    const s = [];
    let arriba = 0;
    const pintura = (midi) => M.color(midi, reparto).hex;
    lineas.forEach((linea, nl) => {
      const inicio = MARGEN + (nl ? 0 : COMPAS);
      const extra = nl ? 0 : COMPAS;
      const libre = ancho - 4 - inicio;
      const estira = (nl === lineas.length - 1 && linea.largo < ancho * 0.6) ? 1 : libre / (linea.largo - extra);
      const derecha = inicio + (linea.largo - extra) * estira;
      const tops = [];
      for (const v of voces) { arriba += v.sube; tops.push(arriba); arriba += 40 + v.baja; }
      voces.forEach((v, nv) => {
        const top = tops[nv];
        for (let k = 0; k < 5; k++) s.push(`<path d="M2 ${top + k * 10}H${r1(derecha)}" class="linea"/>`);
        s.push(`<g transform="translate(8 ${top})">${v.clave.dibujo}</g>`);
        if (!nl) s.push(`<text x="${MARGEN + 4}" y="${top + 19}" class="compas">${porCompas / 4}</text><text x="${MARGEN + 4}" y="${top + 39}" class="compas">4</text>`);
        let x0 = inicio;
        for (const c of linea.de) {
          pintarCompas(s, v, c, top, (pos) => x0 + tramos[c].sitio.get(pos) * estira, x0 + tramos[c].ancho * estira);
          x0 += tramos[c].ancho * estira;
        }
      });
      // Barras de compás, de arriba abajo de todos los pentagramas.
      let x = inicio;
      const abajo = tops[tops.length - 1] + 40;
      for (const c of linea.de) {
        x += tramos[c].ancho * estira;
        if (c === total - 1) s.push(`<path d="M${r1(x - 5)} ${tops[0]}V${abajo}" class="barra-compas"/><path d="M${r1(x - 1)} ${tops[0]}V${abajo}" class="barra-compas final"/>`);
        else s.push(`<path d="M${r1(x)} ${tops[0]}V${abajo}" class="barra-compas"/>`);
      }
    });

    function pintarCompas(s, v, c, top, sitio, derecha) {
      const y = (midi) => top + 40 - (grado(midi) - v.clave.abajo) * 5;
      const sostenidos = new Map(); // alteraciones ya escritas en este compás
      const eventos = v.compases[c];
      if (eventos.every((e) => !e.notas.length)) {
        s.push(`<g transform="translate(${r1((sitio(0) + derecha) / 2 - 10)} ${top})">${SILENCIOS[16]}</g>`);
        return;
      }
      // Corcheas y semicorcheas del mismo pulso van unidas.
      const grupos = [];
      eventos.forEach((e) => { e.x = sitio(e.pos); });
      eventos.forEach((e) => {
        const g = grupos[grupos.length - 1];
        const u = g?.[g.length - 1];
        if (e.notas.length && e.d < 4 && u?.notas.length && u.d < 4 && u.pos + u.d === e.pos
          && Math.floor(u.pos / 4) === Math.floor(e.pos / 4)) g.push(e);
        else grupos.push([e]);
      });
      for (const g of grupos) {
        if (!g[0].notas.length) {
          const e = g[0];
          s.push(`<g transform="translate(${r1(e.x)} ${top})">${SILENCIOS[base(e.d)]}${conPuntillo(e.d) ? '<circle cx="10" cy="16" r="2"/>' : ''}</g>`);
          continue;
        }
        const ys = g.flatMap((e) => e.notas.map(y));
        const arribaPlica = ys.reduce((a, b) => a + b) / ys.length > top + 20;
        const punta = arribaPlica ? Math.min(Math.min(...ys) - 32, top + 20) : Math.max(Math.max(...ys) + 32, top + 20);
        const px = (e) => e.x + (arribaPlica ? 5.6 : -5.6);
        for (const e of g) {
          let anterior = null;
          for (const midi of e.notas) {
            const yy = y(midi);
            const sig = grado(midi);
            // Dos notas pegadas no caben en la misma columna.
            const junto = anterior !== null && sig - anterior === 1;
            const x = e.x + (junto ? 11 : 0);
            anterior = junto ? null : sig;
            for (let l = top + 50; l <= yy; l += 10) s.push(`<path d="M${r1(x - 10)} ${l}h20" class="linea"/>`);
            for (let l = top - 10; l >= yy; l -= 10) s.push(`<path d="M${r1(x - 10)} ${l}h20" class="linea"/>`);
            const alterada = M.esSostenido(midi);
            if (alterada !== (sostenidos.get(sig) || false) && !e.sigue) {
              s.push(alterada
                ? `<path d="M${r1(e.x - 16)} ${yy - 8}v17M${r1(e.x - 12)} ${yy - 9}v17M${r1(e.x - 19)} ${yy - 2}l10 -2.500M${r1(e.x - 19)} ${yy + 4}l10 -2.500" class="signo"/>`
                : `<path d="M${r1(e.x - 16)} ${yy - 11}v15l6 -2M${r1(e.x - 10)} ${yy + 11}v-15l-6 2" class="signo"/>`);
              sostenidos.set(sig, alterada);
            }
            const hueca = base(e.d) >= 8;
            s.push(`<ellipse cx="${r1(x)}" cy="${yy}" rx="6" ry="4.400" transform="rotate(-20 ${r1(x)} ${yy})" class="${hueca ? 'hueca' : 'llena'}" style="--nota:${pintura(midi)}"/>`);
            if (conPuntillo(e.d)) s.push(`<circle cx="${r1(x + 11)}" cy="${yy - ((sig - v.clave.abajo) % 2 === 0 ? 5 : 0)}" r="1.900"/>`);
            if (e.ligada) s.push(`<path d="M${r1(x + 5)} ${yy + 7}q${r1(Math.max(8, (siguiente(eventos, e, derecha) - x - 10) / 2))} 8 ${r1(Math.max(16, siguiente(eventos, e, derecha) - x - 10))} 0" class="liga"/>`);
          }
          if (base(e.d) < 16) {
            const desde = arribaPlica ? Math.max(...e.notas.map(y)) : Math.min(...e.notas.map(y));
            s.push(`<path d="M${r1(px(e))} ${desde}V${r1(punta)}" class="plica"/>`);
          }
          // El nombre, debajo: para quien aún no lee música.
          const nombres = e.sigue ? '' : e.notas.map((m) => M.nombre(m)).join(' ');
          if (nombres && e.notas.length === 1) s.push(`<text x="${r1(e.x)}" y="${top + 40 + v.baja - 8}" class="nombre">${nombres}</text>`);
        }
        const sentido = arribaPlica ? 1 : -1;
        if (g.length > 1) {
          s.push(`<path d="M${r1(px(g[0]))} ${r1(punta)}H${r1(px(g[g.length - 1]))}" class="union"/>`);
          g.forEach((e, i) => {
            if (e.d > 1) return;
            const otra = g[i + 1]?.d === 1 ? g[i + 1] : null;
            const suelta = !otra && g[i - 1]?.d !== 1;
            if (otra) s.push(`<path d="M${r1(px(e))} ${r1(punta + 7 * sentido)}H${r1(px(otra))}" class="union"/>`);
            else if (suelta) s.push(`<path d="M${r1(px(e))} ${r1(punta + 7 * sentido)}h${i ? -8 : 8}" class="union"/>`);
          });
        } else if (g[0].d < 4) {
          for (let k = 0; k < (g[0].d === 1 ? 2 : 1); k++) {
            s.push(`<path d="M${r1(px(g[0]))} ${r1(punta + k * 7 * sentido)}q1 ${6 * sentido} 7 ${9 * sentido}q2 ${4 * sentido} 0 ${9 * sentido}" class="plica gancho"/>`);
          }
        }
      }
    }
    return {
      compases: total,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ancho} ${Math.ceil(arriba)}" width="${ancho}" height="${Math.ceil(arriba)}" role="img" aria-label="Partitura de ${total} ${total === 1 ? 'compás' : 'compases'}">${s.join('')}</svg>`,
    };
  }
  // Hasta dónde llega una ligadura: la figura siguiente o el final del compás.
  function siguiente(eventos, e, derecha) {
    return eventos[eventos.indexOf(e) + 1]?.x ?? derecha + 8;
  }

  const Partitura = { repartir, dibujar };
  if (typeof module !== 'undefined' && module.exports) module.exports = Partitura;
  else raiz.Partitura = Partitura;
})(typeof self !== 'undefined' ? self : this);
