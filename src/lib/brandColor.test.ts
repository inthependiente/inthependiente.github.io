import assert from 'node:assert/strict';
import test from 'node:test';
import { estiloBloqueCampana } from './brandColor';

test('blanco activo: fondo blanco fijo y el color de campaña en la tipografía', () => {
  assert.deepEqual(estiloBloqueCampana('#ffc600', true), {
    backgroundColor: '#ffffff',
    color: '#ffc600',
  });
});

test('blanco activo sin color válido: fondo blanco y tinta del tema', () => {
  assert.deepEqual(estiloBloqueCampana('no-es-hex', true), {
    backgroundColor: '#ffffff',
    color: 'var(--content)',
  });
});

test('blanco apagado: conserva el fondo de campaña con tinta de contraste', () => {
  assert.deepEqual(estiloBloqueCampana('#d7282f', false), {
    backgroundColor: '#d7282f',
    color: '#ffffff',
  });
  assert.deepEqual(estiloBloqueCampana('#ffc600', null), {
    backgroundColor: '#ffc600',
    color: '#0b1f16',
  });
});

test('sin color de campaña: usa el fondo por defecto del tema', () => {
  assert.deepEqual(estiloBloqueCampana(null, false), {
    backgroundColor: 'var(--subtle)',
    color: 'var(--content)',
  });
});
