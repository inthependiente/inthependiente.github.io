import assert from 'node:assert/strict';
import test from 'node:test';
import { publicLink, readLinkParams } from './params';

test('el link general nuevo incluye la identidad pública', () => {
  const params = readLinkParams('?id=2&i=abcdefghjk');
  assert.equal(params.llamadoId, 2);
  assert.equal(params.identidad, 'ABCDEFGHJK');
  assert.equal(params.cliente, false);
  assert.equal(params.general, false);
  assert.equal(params.codigo, null);
});

test('el link de cliente conserva la identidad y no acepta credenciales personales', () => {
  const params = readLinkParams('?id=2&i=ABCDEFGHJK&cliente=1&c=K7P2QX9');
  assert.equal(params.identidad, 'ABCDEFGHJK');
  assert.equal(params.cliente, true);
  assert.equal(params.general, false);
  assert.equal(params.codigo, null);
  assert.equal(params.token, null);
});

test('el link general para compartir conserva la identidad y no acepta credenciales personales', () => {
  const params = readLinkParams(
    '?id=2&i=ABCDEFGHJK&general=1&c=K7P2QX9&t=123e4567-e89b-12d3-a456-426614174000',
  );
  assert.equal(params.llamadoId, 2);
  assert.equal(params.identidad, 'ABCDEFGHJK');
  assert.equal(params.cliente, false);
  assert.equal(params.general, true);
  assert.equal(params.codigo, null);
  assert.equal(params.token, null);
});

test('el link general para compartir acepta vista=general y da prioridad a cliente', () => {
  const porVista = readLinkParams('?id=2&i=ABCDEFGHJK&vista=general');
  assert.equal(porVista.general, true);
  assert.equal(porVista.cliente, false);

  const ambos = readLinkParams('?id=2&i=ABCDEFGHJK&cliente=1&general=1');
  assert.equal(ambos.cliente, true);
  assert.equal(ambos.general, false);
});

test('el link general antiguo queda sin identidad para verificarse en línea', () => {
  const params = readLinkParams('?id=2');
  assert.equal(params.llamadoId, 2);
  assert.equal(params.identidad, null);
});

test('publicLink agrega la identidad sin arrastrar la credencial personal', () => {
  const original = (globalThis as any).window;
  (globalThis as any).window = {
    location: { href: 'https://app.test/movil/?c=K7P2QX9#/llamado' },
  };

  try {
    assert.equal(
      publicLink(2, 'ABCDEFGHJK'),
      'https://app.test/movil/?id=2&i=ABCDEFGHJK',
    );
    assert.equal(publicLink(2, null), 'https://app.test/movil/?id=2');
  } finally {
    if (original === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = original;
  }
});
