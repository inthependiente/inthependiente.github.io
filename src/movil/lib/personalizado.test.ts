import assert from 'node:assert/strict';
import test from 'node:test';
import type { ClienteAgencia, CrewLlamado } from '../types';
import { horaCliente, horaDeLink, horaPersonalizada } from './personalizado';

const crew: CrewLlamado[] = [
  {
    id: 1,
    crew_id: 7,
    orden: 1,
    hora_llamado: '6:15',
    notas: null,
    crew: {
      id: 7,
      nombre: 'Daniela Rojas',
      cargo: 'Directora',
      departamento: 'Dirección',
      celular: null,
      llamado_hora: '08:00',
      notas: null,
    },
  },
  {
    id: 2,
    crew_id: 9,
    orden: 2,
    hora_llamado: null,
    notas: null,
    crew: {
      id: 9,
      nombre: 'Marco Díaz',
      cargo: 'Gaffer',
      departamento: 'Iluminación',
      celular: null,
      llamado_hora: '07:45',
      notas: null,
    },
  },
  {
    id: 3,
    crew_id: 11,
    orden: 3,
    hora_llamado: null,
    notas: null,
    crew: {
      id: 11,
      nombre: 'Sin Hora',
      cargo: null,
      departamento: null,
      celular: null,
      llamado_hora: null,
      notas: null,
    },
  },
];

test('usa la hora propia del crew en el llamado', () => {
  assert.deepEqual(horaPersonalizada(crew, { crewId: 7, nombre: 'Daniela Rojas' }, '07:00'), {
    nombre: 'Daniela Rojas',
    hora: '06:15',
  });
});

test('cae a la hora del crew y luego a la general', () => {
  assert.deepEqual(horaPersonalizada(crew, { crewId: 9, nombre: 'Marco Díaz' }, '07:00'), {
    nombre: 'Marco Díaz',
    hora: '07:45',
  });
  assert.deepEqual(horaPersonalizada(crew, { crewId: 11, nombre: 'Sin Hora' }, '7:00'), {
    nombre: 'Sin Hora',
    hora: '07:00',
  });
  assert.deepEqual(horaPersonalizada(crew, { crewId: 11, nombre: 'Sin Hora' }, null), {
    nombre: 'Sin Hora',
    hora: null,
  });
});

test('sin persona identificada no personaliza', () => {
  assert.equal(horaPersonalizada(crew, null, '07:00'), null);
});

test('usa el nombre del crew aunque el de la caché venga vacío', () => {
  assert.deepEqual(horaPersonalizada(crew, { crewId: 7, nombre: '' }, null), {
    nombre: 'Daniela Rojas',
    hora: '06:15',
  });
});

const clientes: ClienteAgencia[] = [
  {
    id: 21,
    llamado_id: 4,
    tipo: 'Cliente',
    nombre: 'Felipe Martínez',
    empresa: 'Marca',
    horario_loc: '10:00 AM',
  },
  {
    id: 22,
    llamado_id: 4,
    tipo: 'Agencia',
    nombre: 'Ana Silva',
    empresa: 'Agencia',
    horario_loc: '11:30',
  },
];

test('el link de cliente usa el horario_loc del primer contacto', () => {
  assert.deepEqual(horaCliente(clientes, '07:00'), {
    nombre: 'Felipe Martínez',
    hora: '10:00',
  });
});

test('el link de cliente cae a la hora general si el primer contacto no tiene horario', () => {
  const sinHora = [{ ...clientes[0], horario_loc: null }];
  assert.deepEqual(horaCliente(sinHora, '7:00'), {
    nombre: 'Felipe Martínez',
    hora: '07:00',
  });
  assert.deepEqual(horaCliente([], '7:00'), null);
  assert.deepEqual(horaCliente(null, '7:00'), null);
});

test('el link general para compartir usa la hora general y no el horario del cliente', () => {
  assert.equal(
    horaDeLink('general', {
      clientes,
      crew,
      persona: { crewId: 7, nombre: 'Daniela Rojas' },
      credencialReconocida: true,
      horaGeneral: '8:15am',
    }),
    null,
  );
});

test('el link de cliente sí usa el horario_loc del primer contacto', () => {
  assert.deepEqual(horaDeLink('cliente', { clientes, horaGeneral: '8:15am' }), {
    nombre: 'Felipe Martínez',
    hora: '10:00',
  });
});

test('el link personal mantiene su hora propia', () => {
  assert.deepEqual(
    horaDeLink('personal', {
      crew,
      persona: { crewId: 7, nombre: 'Daniela Rojas' },
      credencialReconocida: true,
      horaGeneral: '8:15am',
    }),
    { nombre: 'Daniela Rojas', hora: '06:15' },
  );
});
