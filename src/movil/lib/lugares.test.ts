import assert from 'node:assert/strict';
import test from 'node:test';
import type { Escena, LlamadoData, Locacion, PdrRow } from '../types';
import { buildPuntos, esSantaCruz } from './lugares';

const locacion = (id: number, nombre: string): Locacion => ({
  id,
  locacion: nombre,
  direccion_loc: `Calle ${id}`,
  url_loc: null,
  lat: null,
  lng: null,
  hospitales: null,
});

const escena = (
  id: number,
  orden: number,
  loc: Locacion | null,
  hora: string | null = null,
  horaLlegada: string | null = null,
): Escena => ({
  id,
  orden,
  escena: `Escena ${id}`,
  hora,
  hora_llegada: horaLlegada,
  descripcion: null,
  cast_nombres: null,
  int_ext: null,
  d_n: null,
  locacion_id: loc?.id ?? null,
  locaciones: loc,
});

/** Fila del PDR con un plano en la locación indicada. */
const filaPdr = (orden: number, loc: Locacion): PdrRow => ({
  id: orden,
  orden,
  duracion_min: 30,
  status: false,
  inicio_reg: null,
  shotlist: {
    id: orden,
    esc: '1',
    plano: '1A',
    descripcion: null,
    cast_ids: null,
    notas: null,
    referencia_urls: null,
    locacion_id: loc.id,
    locaciones: loc,
  },
});

function llamadoData(opciones: {
  ciudad: string | null;
  escenas?: Escena[];
  pdr?: PdrRow[];
}): LlamadoData {
  return {
    llamado: {
      id: 1,
      proyecto_id: 10,
      d_o_d: null,
      fecha: '2026-11-30',
      llamado_hora: '07:00',
      lugar_llamado: null,
      lluvia_c: null,
      ciudad_id: 1,
      desayuno: null,
      almuerzo: null,
      cena: null,
      notas: null,
      proyectos: {
        id: 10,
        campana: 'Campaña',
        productora: 'Casa Productora',
        logo_productora: null,
        direccion_productora: 'Av. Productora 123',
        map_productora: null,
        cliente: null,
        color_cliente: null,
        color_campana: null,
        lat: -17.78,
        lng: -63.18,
      },
      ciudades:
        opciones.ciudad === null
          ? null
          : { id: 1, nombre: opciones.ciudad, lat: null, long: null },
    },
    crew: [],
    escenas: opciones.escenas ?? [],
    pdr: opciones.pdr ?? [],
    talento: [],
    clientes: [],
  };
}

test('solo incluye las locaciones enlazadas en las escenas del llamado', () => {
  const casa = locacion(1, 'Casa');
  const plaza = locacion(2, 'Plaza');
  const soloPdr = locacion(3, 'Solo en el PDR');

  const puntos = buildPuntos(
    llamadoData({
      ciudad: 'Santa Cruz de la Sierra',
      escenas: [escena(10, 1, plaza), escena(11, 2, casa)],
      pdr: [filaPdr(1, soloPdr)],
    }),
  );

  assert.deepEqual(
    puntos.map((punto) => punto.titulo),
    ['Casa Productora', 'Plaza', 'Casa'],
  );
  assert.ok(!puntos.some((punto) => punto.titulo === 'Solo en el PDR'));
});

test('numera las locaciones en orden de escenas y sin repetir', () => {
  const casa = locacion(1, 'Casa');
  const plaza = locacion(2, 'Plaza');

  const puntos = buildPuntos(
    llamadoData({
      ciudad: 'Santa Cruz',
      escenas: [escena(30, 3, casa), escena(10, 1, plaza), escena(20, 2, casa)],
    }),
  );

  assert.deepEqual(
    puntos.map((punto) => [punto.tipo, punto.numero]),
    [
      ['productora', 0],
      ['locacion', 1],
      ['locacion', 2],
    ],
  );
  assert.deepEqual(
    puntos.filter((punto) => punto.tipo === 'locacion').map((punto) => punto.titulo),
    ['Plaza', 'Casa'],
  );
});

test('ignora escenas cuya locación no vino enlazada', () => {
  const sinLocacion: Escena = { ...escena(1, 1, null), locacion_id: 5 };
  const puntos = buildPuntos(llamadoData({ ciudad: 'Santa Cruz', escenas: [sinLocacion] }));

  assert.deepEqual(
    puntos.map((punto) => punto.key),
    ['productora'],
  );
});

test('sin locaciones en las escenas no inventa puntos', () => {
  const puntos = buildPuntos(llamadoData({ ciudad: 'La Paz' }));
  assert.deepEqual(puntos, []);
});

test('esSantaCruz acepta el nombre normalizado y por prefijo', () => {
  assert.equal(esSantaCruz('Santa Cruz'), true);
  assert.equal(esSantaCruz('Santa Cruz de la Sierra'), true);
  assert.equal(esSantaCruz('  santa cruz  '), true);
  assert.equal(esSantaCruz('SANTA CRUZ'), true);
  assert.equal(esSantaCruz('La Paz'), false);
  assert.equal(esSantaCruz(''), false);
  assert.equal(esSantaCruz(null), false);
  assert.equal(esSantaCruz(undefined), false);
});

test('oculta la productora cuando la ciudad no es Santa Cruz', () => {
  for (const ciudad of ['La Paz', 'Cochabamba', '', null]) {
    const puntos = buildPuntos(
      llamadoData({ ciudad, escenas: [escena(1, 1, locacion(1, 'Casa'))] }),
    );

    assert.deepEqual(
      puntos.map((punto) => punto.key),
      ['locacion-1'],
      `ciudad: ${String(ciudad)}`,
    );
  }
});

test('la productora se muestra sin hora aunque el llamado tenga hora general', () => {
  const puntos = buildPuntos(llamadoData({ ciudad: 'Santa Cruz' }));
  const productora = puntos.find((punto) => punto.tipo === 'productora');

  assert.ok(productora);
  assert.equal(productora.primeraHora, null);
  assert.equal(productora.primeraHoraLlegada, null);
});

test('cada locación usa su primer horario RTS según el orden de las escenas', () => {
  const casa = locacion(1, 'Casa');
  const plaza = locacion(2, 'Plaza');

  const puntos = buildPuntos(
    llamadoData({
      ciudad: 'Santa Cruz',
      escenas: [
        escena(30, 3, casa, '16:00'),
        escena(10, 1, casa, null),
        escena(20, 2, casa, '9:05am'),
        escena(40, 4, plaza, null),
      ],
    }),
  );

  const porTitulo = new Map(puntos.map((punto) => [punto.titulo, punto]));
  assert.equal(porTitulo.get('Casa')?.primeraHora, '09:05');
  assert.equal(porTitulo.get('Casa')?.primeraHoraLlegada, null);
  assert.equal(porTitulo.get('Plaza')?.primeraHora, null);
});

test('llegada/armado y RTS se calculan por separado en cada locación', () => {
  const casa = locacion(1, 'Casa');
  const plaza = locacion(2, 'Plaza');

  const puntos = buildPuntos(
    llamadoData({
      ciudad: 'Santa Cruz',
      escenas: [
        escena(30, 3, casa, '16:00', '15:30'),
        escena(10, 1, casa, null, null),
        escena(20, 2, casa, '9:05am', '7:15 am'),
        escena(40, 4, plaza, '11:00', null),
      ],
    }),
  );

  const porTitulo = new Map(puntos.map((punto) => [punto.titulo, punto]));
  assert.equal(porTitulo.get('Casa')?.primeraHora, '09:05');
  assert.equal(porTitulo.get('Casa')?.primeraHoraLlegada, '07:15');
  // La plaza solo tiene RTS: no se usa como llegada/armado.
  assert.equal(porTitulo.get('Plaza')?.primeraHora, '11:00');
  assert.equal(porTitulo.get('Plaza')?.primeraHoraLlegada, null);
});

test('una locación con solo llegada/armado no inventa RTS y admite escenas sin la columna', () => {
  const bodega = locacion(3, 'Bodega');
  const oficina = locacion(4, 'Oficina');

  const puntos = buildPuntos(
    llamadoData({
      ciudad: 'Santa Cruz',
      escenas: [
        escena(50, 5, bodega, null, '06:45'),
        { ...escena(60, 6, oficina, '10:00'), hora_llegada: undefined },
      ],
    }),
  );

  const porTitulo = new Map(puntos.map((punto) => [punto.titulo, punto]));
  assert.equal(porTitulo.get('Bodega')?.primeraHoraLlegada, '06:45');
  assert.equal(porTitulo.get('Bodega')?.primeraHora, null);
  assert.equal(porTitulo.get('Oficina')?.primeraHora, '10:00');
  assert.equal(porTitulo.get('Oficina')?.primeraHoraLlegada, null);
});
