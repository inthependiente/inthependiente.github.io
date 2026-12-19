import assert from 'node:assert/strict';
import test from 'node:test';
import type { LlamadoData } from '../types';
import {
  buildIcs,
  calendarioAgregado,
  construirEvento,
  marcarCalendarioAgregado,
} from './calendar';

(globalThis as any).window = { location: { href: 'https://app.test/movil/' } };

function datos(overrides: Partial<LlamadoData['llamado']> = {}): LlamadoData {
  return {
    llamado: {
      id: 1,
      identidad: 'ABCDEFGHJK',
      revision: 17,
      proyecto_id: 10,
      d_o_d: null,
      fecha: '2026-12-27',
      llamado_hora: '06:00',
      lugar_llamado: 'Estudio',
      lluvia_c: null,
      ciudad_id: null,
      desayuno: null,
      almuerzo: null,
      cena: null,
      notas: 'Nota de prueba',
      proyectos: {
        id: 10,
        identidad: 'ZYXWVUTSRQ',
        campana: 'PILFRUT SABE',
        productora: 'Casa Productora',
        logo_productora: null,
        direccion_productora: 'Av. Productora 123',
        map_productora: null,
        cliente: null,
        color_cliente: null,
        color_campana: null,
        lat: null,
        lng: null,
      },
      ciudades: null,
      ...overrides,
    },
    crew: [],
    escenas: [],
    pdr: [],
    talento: [],
    clientes: [],
  };
}

test('el .ics conserva el UID de ranura y emite SEQUENCE con la revisión', () => {
  const evento = construirEvento(datos({ revision: 42 }));
  assert.ok(evento);
  assert.equal(evento.sequence, 42);

  const ics = buildIcs(evento, 'llamado-1@llamadoapp');
  assert.match(ics, /\r\nUID:llamado-1@llamadoapp\r\n/);
  assert.match(ics, /\r\nSEQUENCE:42\r\n/);
  assert.match(ics, /\r\nSUMMARY:PILFRUT SABE — Llamado\r\n/);
  assert.match(ics, /\r\nDTSTART:20261227T060000\r\n/);
});

test('dos generaciones con el mismo id no comparten revisión', () => {
  const primero = construirEvento(datos({ id: 1, revision: 5, fecha: '2026-12-20' }));
  const segundo = construirEvento(datos({ id: 1, revision: 9, fecha: '2026-12-27' }));
  assert.ok(primero && segundo);

  const icsPrimero = buildIcs(primero, 'llamado-1@llamadoapp');
  const icsSegundo = buildIcs(segundo, 'llamado-1@llamadoapp');

  assert.match(icsPrimero, /\r\nSEQUENCE:5\r\n/);
  assert.match(icsSegundo, /\r\nSEQUENCE:9\r\n/);
  assert.notEqual(icsPrimero, icsSegundo);
});

test('el link del evento incluye la identidad pública y no la credencial personal', () => {
  const original = (globalThis as any).window;
  (globalThis as any).window = {
    location: { href: 'https://app.test/movil/?c=K7P2QX9' },
  };

  try {
    const evento = construirEvento(datos({ id: 2, identidad: 'ABCDEFGHJK' }));
    assert.ok(evento);
    assert.ok(evento.description?.includes('https://app.test/movil/?id=2&i=ABCDEFGHJK'));
    assert.ok(!evento.description?.includes('K7P2QX9'));
  } finally {
    if (original === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = original;
  }
});

test('la marca de calendario persiste por identidad y solo oculta la revisión coincidente', () => {
  const almacen = new Map<string, string>();
  const original = (globalThis as any).localStorage;
  (globalThis as any).localStorage = {
    getItem: (clave: string) => almacen.get(clave) ?? null,
    setItem: (clave: string, valor: string) => void almacen.set(clave, valor),
    removeItem: (clave: string) => void almacen.delete(clave),
  };

  try {
    assert.equal(calendarioAgregado('ABCDEFGHJK', 17), false);
    assert.equal(calendarioAgregado(null, 17), false);

    marcarCalendarioAgregado('ABCDEFGHJK', 17);

    assert.equal(calendarioAgregado('ABCDEFGHJK', 17), true);
    assert.equal(calendarioAgregado('ABCDEFGHJK', 18), false);
    assert.equal(calendarioAgregado('ZZZZZZZZZZ', 17), false);
    assert.equal(calendarioAgregado(null, 17), false);

    // Una nueva revisión vuelve a mostrar el botón; al añadirla se oculta de nuevo.
    marcarCalendarioAgregado('ABCDEFGHJK', 19);
    assert.equal(calendarioAgregado('ABCDEFGHJK', 17), false);
    assert.equal(calendarioAgregado('ABCDEFGHJK', 19), true);

    // Una limpieza general cambia la identidad: la marca vieja no aplica.
    assert.equal(calendarioAgregado('NUEVAID234', 19), false);
  } finally {
    if (original === undefined) delete (globalThis as any).localStorage;
    else (globalThis as any).localStorage = original;
  }
});
