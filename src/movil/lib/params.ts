const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODIGO_RE = /^[2-9A-HJKMNP-Z]{6}$/;
const IDENTIDAD_RE = /^[2-9A-HJKMNP-Z]{10}$/;

export interface LinkParams {
  /** Llamado indicado en la URL; NaN cuando el link trae solo el código o la identidad. */
  llamadoId: number;
  /** Identidad pública del llamado (link general/cliente nuevo: ?id=12&i=XXXXXXXXXX). */
  identidad: string | null;
  /** Link antiguo o generado antes del código corto. */
  token: string | null;
  /** Link personal actual: /movil/?c=K7P2QX9 */
  codigo: string | null;
  /** Link de cliente: solo lectura, sin confirmación ni datos personales. */
  cliente: boolean;
  /** Link general para compartir con terceros: mismo comportamiento que el de cliente, pero separado. */
  general: boolean;
}

const VALORES_SI = new Set(['1', 'true', 'si', 'sí', 'yes']);

/**
 * Lee los parámetros del link:
 *   /movil/?c=K7P2QX9                    → código corto (identifica persona y llamado)
 *   /movil/?id=12&i=ABCDEFGHJK           → link general para el crew (identidad pública)
 *   /movil/?id=12&i=ABCDEFGHJK&cliente=1 → link de cliente
 *   /movil/?id=12&i=ABCDEFGHJK&general=1 → link general para compartir con terceros
 *   /movil/?id=12&t=<uuid>               → formato anterior, sigue soportado
 *   /movil/?id=12                        → link general antiguo (se verifica en línea)
 */
export function readLinkParams(search = window.location.search): LinkParams {
  const params = new URLSearchParams(search);
  const rawId = params.get('id') ?? params.get('llamado_id') ?? '';
  const id = Number.parseInt(rawId, 10);
  const rawToken = (params.get('t') ?? params.get('token') ?? '').trim().toLowerCase();
  const rawCodigo = (params.get('c') ?? params.get('codigo') ?? '').trim().toUpperCase();
  const rawIdentidad = (params.get('i') ?? params.get('identidad') ?? '').trim().toUpperCase();
  const vista = (params.get('vista') ?? params.get('modo') ?? '').trim().toLowerCase();

  // `?cliente=1` o `?vista=cliente`; `?general=1` o `?vista=general`. Ambos son
  // modos de solo lectura y se ignoran las credenciales personales: nunca
  // confirman ni registran accesos. Si vinieran los dos, manda el de cliente.
  const cliente =
    VALORES_SI.has((params.get('cliente') ?? '').trim().toLowerCase()) || vista === 'cliente';
  const general =
    !cliente &&
    (VALORES_SI.has((params.get('general') ?? '').trim().toLowerCase()) || vista === 'general');
  const soloLectura = cliente || general;

  return {
    llamadoId: Number.isFinite(id) && id > 0 ? id : Number.NaN,
    identidad: IDENTIDAD_RE.test(rawIdentidad) ? rawIdentidad : null,
    token: soloLectura ? null : UUID_RE.test(rawToken) ? rawToken : null,
    codigo: soloLectura ? null : CODIGO_RE.test(rawCodigo) ? rawCodigo : null,
    cliente,
    general,
  };
}

/**
 * Link del llamado sin la credencial personal (seguro para compartir o guardar).
 * Incluye la identidad pública para que el destinatario no confunda el llamado
 * con otra generación que reutilizó el mismo id numérico.
 */
export function publicLink(llamadoId: number, identidad?: string | null): string {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  if (Number.isFinite(llamadoId)) url.searchParams.set('id', String(llamadoId));
  if (identidad && IDENTIDAD_RE.test(identidad.toUpperCase())) {
    url.searchParams.set('i', identidad.toUpperCase());
  }
  return url.toString();
}
