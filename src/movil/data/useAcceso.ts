import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../supabaseClient';
import type { Persona } from '../types';
import { useOnline } from '../lib/online';
import { readJson, removeKey, writeJson } from '../lib/storage';

export type ConfirmacionEstado =
  | 'validando'
  | 'inactivo'
  | 'confirmando'
  | 'confirmado'
  | 'pendiente'
  | 'error';

/** Estado de confirmación, siempre separado por identidad pública + credencial. */
interface Guardado {
  persona: Persona | null;
  confirmadoEn: string | null;
  pendiente: boolean;
  /** Id numérico solo para la RPC de confirmación por nombre (links generales). */
  llamadoId: number | null;
  identidad: string;
}

/** Última resolución de un código/token, para poder abrir su link sin señal. */
interface Resolucion {
  llamadoId: number;
  identidad: string;
  persona: Persona | null;
  guardadoEn: number;
}

/**
 * La versión v4 no lee las claves anteriores (v3): la Limpieza General
 * reinicia los ids y la confirmación de un llamado borrado no debe aparecer
 * en el nuevo llamado que heredó el mismo número.
 */
const claveConfirmacion = (identidad: string, marca: string) =>
  `llamadoapp:movil:confirmacion:v4:${identidad}:${marca}`;

const claveResolucion = (marca: string) => `llamadoapp:movil:resolucion:v1:${marca}`;

function leerGuardado(identidad: string, marca: string): Guardado | null {
  const valor = readJson<Guardado>(claveConfirmacion(identidad, marca));
  if (!valor || typeof valor !== 'object') return null;
  return {
    persona: valor.persona ?? null,
    confirmadoEn: valor.confirmadoEn ?? null,
    pendiente: Boolean(valor.pendiente),
    llamadoId: typeof valor.llamadoId === 'number' ? valor.llamadoId : null,
    identidad,
  };
}

function leerResolucion(marca: string): Resolucion | null {
  const valor = readJson<Resolucion>(claveResolucion(marca));
  if (!valor || typeof valor !== 'object') return null;
  if (typeof valor.identidad !== 'string' || !valor.identidad) return null;
  if (typeof valor.llamadoId !== 'number') return null;
  return {
    llamadoId: valor.llamadoId,
    identidad: valor.identidad,
    persona: valor.persona ?? null,
    guardadoEn: typeof valor.guardadoEn === 'number' ? valor.guardadoEn : 0,
  };
}

function mensajeDeError(codigo?: string | null): string {
  if (codigo === 'PGRST202' || codigo === 'PGRST203') {
    return 'La confirmación todavía no está habilitada para este llamado.';
  }
  return 'No pudimos registrar tu confirmación. Revisa tu conexión e intenta de nuevo.';
}

const esErrorDeRed = (fallo: any) =>
  /failed to fetch|network|load failed|timeout/i.test(String(fallo?.message ?? '')) ||
  (typeof navigator !== 'undefined' && !navigator.onLine);

interface Params {
  /** Llamado del link (`?id=`); puede faltar si el link trae código o identidad. */
  llamadoIdUrl?: number;
  /** Identidad pública del link general/cliente nuevo (`?i=`). */
  identidadUrl?: string | null;
  token?: string | null;
  codigo?: string | null;
}

/**
 * Acceso al llamado y confirmación.
 * · Link con código corto (`?c=XXXXXX`): el código identifica a la persona y el
 *   llamado; el servidor devuelve también la identidad pública.
 * · Link con token (`?id=…&t=…`): formato anterior, sigue funcionando.
 * · Link general nuevo (`?id=…&i=…`): la identidad pública identifica al
 *   llamado aunque su id numérico se reutilice tras una limpieza.
 * · Link general antiguo (`?id=…` sin identidad): se verifica en línea para
 *   obtener su identidad; sin red no se muestra caché vieja.
 * · Sin conexión: solo se usa la copia resuelta de la misma credencial/identidad
 *   y la confirmación queda en cola en el dispositivo.
 */
export function useAcceso({
  llamadoIdUrl,
  identidadUrl = null,
  token = null,
  codigo = null,
}: Params) {
  const online = useOnline();
  const tieneCredencial = Boolean(token || codigo);
  const marca = codigo ? `c:${codigo}` : token ? `t:${token}` : 'l';
  const identidadInicial = !tieneCredencial ? identidadUrl : null;
  const necesitaResolver =
    tieneCredencial || (!identidadInicial && Number.isFinite(llamadoIdUrl as number));

  const [identidad, setIdentidad] = useState<string | null>(identidadInicial);
  const identidadRef = useRef<string | null>(identidadInicial);

  // Con identidad en el link el id numérico es solo una pista; el servidor
  // manda al cargar por identidad y App sincroniza el id real.
  const [llamadoId, setLlamadoId] = useState<number | null>(
    !tieneCredencial && Number.isFinite(llamadoIdUrl as number) ? (llamadoIdUrl as number) : null,
  );
  const llamadoRef = useRef<number | null>(llamadoId);

  const [resolviendo, setResolviendo] = useState(necesitaResolver);
  const [enlaceInvalido, setEnlaceInvalido] = useState(false);
  const [errorResolucion, setErrorResolucion] = useState<string | null>(null);
  const [noEncontrado, setNoEncontrado] = useState(false);
  const [intento, setIntento] = useState(0);
  const [estado, setEstado] = useState<ConfirmacionEstado>(
    necesitaResolver ? 'validando' : 'inactivo',
  );
  const [persona, setPersona] = useState<Persona | null>(null);
  const [confirmadoEn, setConfirmadoEn] = useState<string | null>(null);
  const [pendiente, setPendiente] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [credencialReconocida, setCredencialReconocida] = useState<boolean | null>(
    tieneCredencial ? null : false,
  );

  const enviando = useRef(false);
  const pendienteRef = useRef(false);
  const personaRef = useRef<Persona | null>(null);

  useEffect(() => {
    pendienteRef.current = pendiente;
  }, [pendiente]);

  useEffect(() => {
    personaRef.current = persona;
  }, [persona]);

  useEffect(() => {
    llamadoRef.current = llamadoId;
  }, [llamadoId]);

  const guardar = useCallback(
    (ident: string, cambios: Partial<Omit<Guardado, 'identidad'>>) => {
      const actual = leerGuardado(ident, marca) ?? {
        persona: null,
        confirmadoEn: null,
        pendiente: false,
        llamadoId: null,
        identidad: ident,
      };
      writeJson(claveConfirmacion(ident, marca), {
        ...actual,
        ...cambios,
        identidad: ident,
        llamadoId: cambios.llamadoId ?? actual.llamadoId ?? llamadoRef.current ?? null,
      } satisfies Guardado);
    },
    [marca],
  );

  /** Deja en el estado lo que ya estaba guardado para esta identidad + credencial. */
  const aplicarPrevio = useCallback((ident: string) => {
    const previo = leerGuardado(ident, marca);
    if (previo?.persona) {
      setPersona(previo.persona);
      personaRef.current = previo.persona;
    }
    if (previo?.confirmadoEn) setConfirmadoEn(previo.confirmadoEn);
    if (previo?.pendiente) {
      setPendiente(true);
      pendienteRef.current = true;
    }
    if (previo?.llamadoId && llamadoRef.current == null) {
      setLlamadoId(previo.llamadoId);
      llamadoRef.current = previo.llamadoId;
    }
    return previo;
  }, [marca]);

  // Identificación al abrir el link.
  useEffect(() => {
    let cancelado = false;

    setErrorResolucion(null);
    setEnlaceInvalido(false);
    setNoEncontrado(false);

    if (tieneCredencial) {
      const resolucion = leerResolucion(marca);
      const identPrevia = resolucion?.identidad ?? null;
      if (resolucion) {
        identidadRef.current = resolucion.identidad;
        setIdentidad(resolucion.identidad);
        llamadoRef.current = resolucion.llamadoId;
        setLlamadoId(resolucion.llamadoId);
        if (resolucion.persona) {
          setPersona(resolucion.persona);
          personaRef.current = resolucion.persona;
        }
      }
      const previo = identPrevia ? aplicarPrevio(identPrevia) : null;

      // Con la confirmación ya guardada y la identidad conocida, los datos
      // frescos se encargan igual de actualizarse; no hace falta otro acceso.
      if (previo?.confirmadoEn && identPrevia) {
        setCredencialReconocida(true);
        setResolviendo(false);
        setEstado('confirmado');
        return () => {
          cancelado = true;
        };
      }

      setResolviendo(true);
      setEstado('validando');

      void (async () => {
        const { data, error: fallo } = await supabase.rpc('movil_registrar_evento', {
          p_evento: 'acceso',
          ...(codigo ? { p_codigo: codigo } : { p_token: token }),
        });
        if (cancelado) return;

        setResolviendo(false);

        if (fallo) {
          const esRed = esErrorDeRed(fallo);
          setError(mensajeDeError(fallo.code));

          if (esRed && identPrevia) {
            // La copia de esta credencial/identidad sigue siendo usable sin red.
            setCredencialReconocida(true);
            setEstado(
              previo?.confirmadoEn ? 'confirmado' : previo?.pendiente ? 'pendiente' : 'inactivo',
            );
            return;
          }

          setCredencialReconocida(false);
          setEstado('error');
          if (esRed) {
            if (!identPrevia) {
              setErrorResolucion('Sin conexión: no pudimos verificar tu enlace.');
            }
          } else if (!identPrevia) {
            setEnlaceInvalido(true);
          }
          return;
        }

        if (!data?.ok) {
          // El servidor es la autoridad: un código/token borrado no debe seguir
          // mostrando la copia local de un llamado anterior.
          removeKey(claveResolucion(marca));
          setCredencialReconocida(false);
          setEnlaceInvalido(true);
          return;
        }

        const identResuelta =
          typeof data.llamado_identidad === 'string' && data.llamado_identidad
            ? data.llamado_identidad
            : null;
        const resuelto = typeof data.llamado_id === 'number' ? data.llamado_id : null;

        if (!identResuelta || resuelto === null) {
          // Base todavía sin la migración de identidad pública.
          setCredencialReconocida(false);
          setEstado('error');
          setError('La app todavía no está lista para este llamado. Intenta más tarde.');
          return;
        }

        const identificado: Persona = { crewId: data.crew_id, nombre: data.nombre ?? '' };

        identidadRef.current = identResuelta;
        setIdentidad(identResuelta);
        llamadoRef.current = resuelto;
        setLlamadoId(resuelto);

        setCredencialReconocida(true);
        setPersona(identificado);
        personaRef.current = identificado;

        writeJson(claveResolucion(marca), {
          llamadoId: resuelto,
          identidad: identResuelta,
          persona: identificado,
          guardadoEn: Date.now(),
        } satisfies Resolucion);

        const guardadoPrevio = leerGuardado(identResuelta, marca);

        if (data.confirmado_en) {
          setConfirmadoEn(data.confirmado_en);
          setPendiente(false);
          pendienteRef.current = false;
          guardar(identResuelta, {
            persona: identificado,
            llamadoId: resuelto,
            confirmadoEn: data.confirmado_en,
            pendiente: false,
          });
          setEstado('confirmado');
        } else {
          const estabaPendiente = Boolean(guardadoPrevio?.pendiente);
          setConfirmadoEn(null);
          setPendiente(estabaPendiente);
          pendienteRef.current = estabaPendiente;
          guardar(identResuelta, {
            persona: identificado,
            llamadoId: resuelto,
            confirmadoEn: null,
            pendiente: estabaPendiente,
          });
          setEstado(estabaPendiente ? 'pendiente' : 'inactivo');
        }
      })();

      return () => {
        cancelado = true;
      };
    }

    // Link general o de cliente nuevo: la identidad viene en la URL.
    if (identidadUrl) {
      identidadRef.current = identidadUrl;
      setIdentidad(identidadUrl);
      if (Number.isFinite(llamadoIdUrl as number)) {
        llamadoRef.current = llamadoIdUrl as number;
        setLlamadoId(llamadoIdUrl as number);
      }
      const previo = aplicarPrevio(identidadUrl);
      setCredencialReconocida(false);
      setResolviendo(false);
      setEstado(previo?.pendiente ? 'pendiente' : 'inactivo');
      return () => {
        cancelado = true;
      };
    }

    // Link general antiguo (?id= sin identidad): se consulta en línea para
    // obtener la identidad. Sin red no se puede garantizar que los datos sean
    // del llamado actual, así que no se muestra caché vieja.
    if (!Number.isFinite(llamadoIdUrl as number)) {
      setResolviendo(false);
      return () => {
        cancelado = true;
      };
    }

    setResolviendo(true);
    setEstado('validando');

    void (async () => {
      const { data, error: fallo } = await supabase
        .from('llamados')
        .select('id, identidad')
        .eq('id', llamadoIdUrl as number)
        .maybeSingle();
      if (cancelado) return;

      setResolviendo(false);

      if (fallo) {
        setErrorResolucion(
          'Sin conexión: este enlace antiguo necesita conexión para verificarse. Pide a producción el link actualizado.',
        );
        setEstado('error');
        return;
      }

      const ident = (data as { identidad?: string | null } | null)?.identidad ?? null;
      if (!data || !ident) {
        setNoEncontrado(true);
        return;
      }

      identidadRef.current = ident;
      setIdentidad(ident);
      llamadoRef.current = llamadoIdUrl as number;
      setLlamadoId(llamadoIdUrl as number);

      const previo = aplicarPrevio(ident);
      setCredencialReconocida(false);
      setEstado(previo?.pendiente ? 'pendiente' : 'inactivo');
    })();

    return () => {
      cancelado = true;
    };
  }, [
    marca,
    tieneCredencial,
    codigo,
    token,
    identidadUrl,
    llamadoIdUrl,
    guardar,
    aplicarPrevio,
    intento,
  ]);

  /** Sincroniza el id numérico real (el llamado se cargó por su identidad). */
  const vincularLlamado = useCallback((id: number) => {
    if (!Number.isFinite(id)) return;
    if (llamadoRef.current === id) return;
    llamadoRef.current = id;
    setLlamadoId(id);
  }, []);

  const reintentarResolucion = useCallback(() => setIntento((valor) => valor + 1), []);

  const confirmar = useCallback(
    async (crewIdElegido?: number) => {
      const objetivo = crewIdElegido ?? personaRef.current?.crewId ?? null;
      const llamado = llamadoRef.current;
      const ident = identidadRef.current;

      if (enviando.current) return;

      if (!tieneCredencial) {
        if (!Number.isFinite(llamado as number) || !ident) return;
        if (!objetivo) {
          setError('Elige tu nombre para confirmar tu llamado.');
          setEstado('error');
          return;
        }
      }

      enviando.current = true;
      setError(null);

      const marcarPendiente = () => {
        const identificado = objetivo
          ? (personaRef.current ?? { crewId: objetivo, nombre: '' })
          : personaRef.current;

        setPersona(identificado);
        personaRef.current = identificado;
        setPendiente(true);
        pendienteRef.current = true;
        setEstado('pendiente');
        if (ident) guardar(ident, { persona: identificado, pendiente: true, llamadoId: llamado });
      };

      if (!navigator.onLine) {
        marcarPendiente();
        enviando.current = false;
        return;
      }

      setEstado('confirmando');

      try {
        const respuesta = tieneCredencial
          ? await supabase.rpc('movil_registrar_evento', {
              p_evento: 'confirmacion',
              ...(codigo ? { p_codigo: codigo } : { p_token: token }),
            })
          : await supabase.rpc('movil_confirmar_por_nombre', {
              p_llamado_id: llamado as number,
              p_crew_id: objetivo as number,
              p_identidad: ident,
            });

        if (respuesta.error) throw respuesta.error;
        if (!respuesta.data?.ok) throw new Error(respuesta.data?.error ?? 'sin_respuesta');

        const data = respuesta.data;
        const identificado: Persona = {
          crewId: data.crew_id ?? objetivo ?? 0,
          nombre: data.nombre ?? personaRef.current?.nombre ?? '',
        };
        const registro = data.confirmado_en ?? new Date().toISOString();

        setPersona(identificado);
        personaRef.current = identificado;
        setConfirmadoEn(registro);
        setPendiente(false);
        pendienteRef.current = false;
        setEstado('confirmado');
        if (ident) {
          guardar(ident, {
            persona: identificado,
            confirmadoEn: registro,
            pendiente: false,
            llamadoId: llamado,
          });
        }
      } catch (e: any) {
        const esProblemaDeRed =
          e?.name === 'TypeError' ||
          (typeof navigator !== 'undefined' && !navigator.onLine) ||
          /failed to fetch|network|load failed/i.test(String(e?.message ?? ''));

        if (esProblemaDeRed) {
          marcarPendiente();
        } else {
          setError(
            e?.code ? mensajeDeError(e.code) : 'No pudimos registrar tu confirmación. Intenta de nuevo.',
          );
          setEstado('error');
        }
      } finally {
        enviando.current = false;
      }
    },
    [tieneCredencial, codigo, token, guardar],
  );

  const reintentar = useCallback(() => {
    void confirmar(personaRef.current?.crewId);
  }, [confirmar]);

  // Reintento automático: al recuperar la señal, al volver a abrir la app o
  // cuando el llamado ya cargó y se conoce su id numérico.
  const vaciarCola = useCallback(() => {
    if (!pendienteRef.current || enviando.current) return;
    void confirmar(personaRef.current?.crewId);
  }, [confirmar]);

  useEffect(() => {
    window.addEventListener('online', vaciarCola);
    return () => window.removeEventListener('online', vaciarCola);
  }, [vaciarCola]);

  useEffect(() => {
    const temporizador = window.setTimeout(vaciarCola, 1200);
    return () => window.clearTimeout(temporizador);
  }, [vaciarCola]);

  useEffect(() => {
    if (llamadoId != null) vaciarCola();
  }, [llamadoId, vaciarCola]);

  return {
    llamadoId,
    identidad,
    resolviendo,
    enlaceInvalido,
    errorResolucion,
    noEncontrado,
    reintentarResolucion,
    estado,
    persona,
    confirmadoEn,
    pendiente,
    error,
    online,
    credencialReconocida,
    confirmar,
    reintentar,
    vincularLlamado,
  };
}

export type Acceso = ReturnType<typeof useAcceso>;
