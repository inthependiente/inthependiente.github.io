import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../supabaseClient';
import type {
  ClienteAgencia,
  CrewLlamado,
  Escena,
  Llamado,
  LlamadoData,
  PdrRow,
  Talento,
} from '../types';
import { readJson, removeKey, writeJson } from '../lib/storage';

interface CachePayload {
  guardadoEn: number;
  identidad: string;
  data: LlamadoData;
}

/**
 * La caché se indexa por la identidad pública del llamado, nunca por su id
 * numérico: la Limpieza General reinicia los ids y el llamado nuevo no debe
 * leer la copia de uno borrado. La versión v6 tampoco lee las claves v5.
 */
const cacheKey = (identidad: string) => `llamadoapp:movil:llamado:v6:${identidad}`;

const CAMPOS_CREW =
  'id, crew_id, orden, hora_llamado, notas, crew(id, nombre, cargo, departamento, celular, llamado_hora, notas)';

const CAMPOS_LOCACION =
  'id, locacion, direccion_loc, url_loc, lat, lng, hospitales(id, hospital, direccion_hosp, ubicacion_hosp)';

const CAMPOS_ESCENAS =
  `id, orden, escena, hora, hora_llegada, descripcion, cast_nombres, int_ext, d_n, locacion_id, locaciones(${CAMPOS_LOCACION})`;

const CAMPOS_PDR =
  `id, orden, duracion_min, status, inicio_reg, shotlist(id, esc, plano, descripcion, cast_ids, notas, referencia_urls, locacion_id, locaciones(${CAMPOS_LOCACION}))`;

const CAMPOS_CLIENTE = 'id, llamado_id, tipo, nombre, empresa, horario_loc';

const hayRed = () => (typeof navigator === 'undefined' ? true : navigator.onLine);

/**
 * Carga el llamado completo (cabecera + crew + escenas) por su identidad
 * pública.
 *
 * Con conexión el servidor es la única fuente: no se pinta la caché primero.
 * La copia local queda como respaldo para cuando no hay red o falla la
 * actualización, y entonces `fresco` es false (el botón de calendario no debe
 * usarla). Al no existir el llamado se borra su copia local.
 */
export function useLlamadoData(identidad: string | null) {
  const [data, setData] = useState<LlamadoData | null>(null);
  const [guardadoEn, setGuardadoEn] = useState<number | null>(null);
  const [fresco, setFresco] = useState(false);
  const [cargando, setCargando] = useState(Boolean(identidad));
  const [actualizando, setActualizando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [noEncontrado, setNoEncontrado] = useState(false);

  // Cada carga lleva un número: si la identidad cambia mientras una respuesta
  // está en vuelo, la respuesta vieja se descarta en lugar de pisar a la nueva.
  const solicitud = useRef(0);
  const dataRef = useRef<LlamadoData | null>(null);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  const cargar = useCallback(
    async (silencioso = false) => {
      if (!identidad) {
        setData(null);
        setGuardadoEn(null);
        setFresco(false);
        setCargando(false);
        setActualizando(false);
        return;
      }

      const key = cacheKey(identidad);
      const leerCache = (): CachePayload | null => {
        const cache = readJson<CachePayload>(key);
        return cache && cache.identidad === identidad && cache.data ? cache : null;
      };

      solicitud.current += 1;
      const actual = solicitud.current;
      const esVigente = () => solicitud.current === actual;

      if (silencioso) setActualizando(true);
      else setCargando(true);
      setError(null);
      setNoEncontrado(false);

      // Sin conexión no se intenta red: se muestra el respaldo de esta misma
      // identidad, si existe.
      if (!hayRed()) {
        const cache = leerCache();
        if (!esVigente()) return;
        if (cache) {
          setData(cache.data);
          setGuardadoEn(cache.guardadoEn);
          setFresco(false);
        } else {
          setData(null);
          setGuardadoEn(null);
          setFresco(false);
          setError('Sin conexión y sin una copia guardada de este llamado en el dispositivo.');
        }
        setCargando(false);
        setActualizando(false);
        return;
      }

      try {
        const { data: llamado, error: fallo } = await supabase
          .from('llamados')
          .select('*, proyectos(*), ciudades(*)')
          .eq('identidad', identidad)
          .maybeSingle();

        if (!esVigente()) return;
        if (fallo) throw fallo;

        if (!llamado) {
          removeKey(key);
          setData(null);
          setGuardadoEn(null);
          setFresco(false);
          setNoEncontrado(true);
          return;
        }

        const llamadoId = (llamado as unknown as Llamado).id;
        const [crew, escenas, pdr, talento, clientes] = await Promise.all([
          supabase
            .from('crew_llamado')
            .select(CAMPOS_CREW)
            .eq('llamado_id', llamadoId)
            .order('orden', { ascending: true, nullsFirst: false }),
          supabase
            .from('escenas')
            .select(CAMPOS_ESCENAS)
            .eq('llamado_id', llamadoId)
            .order('orden', { ascending: true }),
          supabase
            .from('pdr')
            .select(CAMPOS_PDR)
            .eq('llamado_id', llamadoId)
            .order('orden', { ascending: true }),
          supabase
            .from('talento')
            .select('id, id_personaje, nombre, rol, llamado_hora, en_set, notas, w_status, locacion_id, locaciones(id, locacion)')
            .eq('llamado_id', llamadoId),
          supabase
            .from('cliente_agencia')
            .select(CAMPOS_CLIENTE)
            .eq('llamado_id', llamadoId)
            .order('id', { ascending: true }),
        ]);

        if (!esVigente()) return;

        const falloHijos =
          crew.error ?? escenas.error ?? pdr.error ?? talento.error ?? clientes.error;
        if (falloHijos) throw falloHijos;

        const payload: LlamadoData = {
          llamado: llamado as unknown as Llamado,
          crew: (crew.data ?? []) as unknown as CrewLlamado[],
          escenas: (escenas.data ?? []) as unknown as Escena[],
          pdr: (pdr.data ?? []) as unknown as PdrRow[],
          talento: (talento.data ?? []) as unknown as Talento[],
          clientes: (clientes.data ?? []) as unknown as ClienteAgencia[],
        };

        const ahora = Date.now();
        setData(payload);
        setNoEncontrado(false);
        setGuardadoEn(ahora);
        setFresco(true);
        writeJson(key, { guardadoEn: ahora, identidad, data: payload } satisfies CachePayload);
      } catch (e: any) {
        if (!esVigente()) return;
        const cache = leerCache();
        if (cache) {
          // Respaldo de la misma identidad: se muestra con aviso, nunca como fresco.
          setData(cache.data);
          setGuardadoEn(cache.guardadoEn);
          setFresco(false);
          setError(e?.message ?? 'No pudimos actualizar el llamado.');
        } else {
          setData(null);
          setGuardadoEn(null);
          setFresco(false);
          setError(e?.message ?? 'No pudimos cargar el llamado.');
        }
      } finally {
        if (esVigente()) {
          setCargando(false);
          setActualizando(false);
        }
      }
    },
    [identidad],
  );

  useEffect(() => {
    // Al cambiar de identidad no debe quedar ni un instante el llamado anterior.
    setData(null);
    setGuardadoEn(null);
    setFresco(false);
    setNoEncontrado(false);
    setError(null);

    if (!identidad) {
      setCargando(false);
      return;
    }

    setCargando(true);
    void cargar(false);
  }, [identidad, cargar]);

  const recargar = useCallback(() => {
    void cargar(Boolean(dataRef.current));
  }, [cargar]);

  // Mientras la identidad recién se conoce y el efecto aún no arranca la carga,
  // no debe mostrarse la pantalla de error: todavía estamos cargando.
  const esperandoCarga = Boolean(identidad) && !data && !error && !noEncontrado;

  return {
    data,
    guardadoEn,
    fresco,
    cargando: cargando || esperandoCarga,
    actualizando,
    error,
    noEncontrado,
    recargar,
  };
}
