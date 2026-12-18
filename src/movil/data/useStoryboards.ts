import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { readJson, writeJson } from '../lib/storage';

/** Viñeta tal como la guarda el panel de Storyboard (JSONB `panels`). */
export interface PanelStoryboard {
  id: string;
  /** Nombre del plano: «01», «16A»… */
  filename: string;
  image_path: string;
  image_url: string;
  /** Marca de tiempo para invalidar la caché tras reemplazar la imagen. */
  version?: number;
}

/** Fila de la lista: sin los JSONB, para no bajarlos de más. */
export interface StoryboardResumen {
  id: number;
  name: string;
  panel_count: number | null;
  updated_at?: string | null;
}

interface StoryboardCompleto extends StoryboardResumen {
  panels: PanelStoryboard[];
  locutions: string[];
}

interface CachePayload {
  guardadoEn: number;
  proyectoId: number;
  identidad: string;
  lista: StoryboardResumen[];
  /** Solo se guarda el storyboard abierto: el resto se pide al cambiar. */
  detalle: StoryboardCompleto | null;
}

/**
 * La caché se indexa por la identidad pública del proyecto, no por su id
 * numérico (la Limpieza General lo reinicia). La versión v2 no lee las claves v1.
 */
const cacheKey = (identidad: string) => `llamadoapp:movil:storyboards:v2:${identidad}`;

const hayRed = () => (typeof navigator === 'undefined' ? true : navigator.onLine);

/**
 * Storyboards del proyecto del llamado, con caché local.
 *
 * La lista se pide ligera (`panel_count` es una columna generada) y las viñetas
 * completas solo del storyboard elegido: un proyecto puede tener varios y sus
 * JSONB son grandes.
 */
export function useStoryboards(proyectoId: number | null, proyectoIdentidad: string | null) {
  const identidad = proyectoIdentidad ?? null;
  const key = useMemo(() => (identidad ? cacheKey(identidad) : null), [identidad]);

  const [lista, setLista] = useState<StoryboardResumen[]>([]);
  const [detalle, setDetalle] = useState<StoryboardCompleto | null>(null);
  const [seleccionadoId, setSeleccionadoId] = useState<number | null>(null);
  const [guardadoEn, setGuardadoEn] = useState<number | null>(null);
  const [cargandoLista, setCargandoLista] = useState(true);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Igual que en el llamado: una respuesta vieja no debe pisar a la nueva.
  const solicitud = useRef(0);

  const guardarCache = useCallback(
    (nuevaLista: StoryboardResumen[], nuevoDetalle: StoryboardCompleto | null) => {
      if (proyectoId == null || !identidad || !key) return;
      const ahora = Date.now();
      setGuardadoEn(ahora);
      writeJson(key, {
        guardadoEn: ahora,
        proyectoId,
        identidad,
        lista: nuevaLista,
        detalle: nuevoDetalle,
      } satisfies CachePayload);
    },
    [key, proyectoId, identidad],
  );

  const leerCache = useCallback((): CachePayload | null => {
    if (!key || !identidad) return null;
    const cache = readJson<CachePayload>(key);
    if (!cache || cache.identidad !== identidad || cache.proyectoId !== proyectoId) return null;
    return cache;
  }, [key, identidad, proyectoId]);

  const mostrarRespaldo = useCallback(
    (cache: CachePayload | null, mensaje: string | null) => {
      setLista(cache?.lista ?? []);
      setDetalle(cache?.detalle ?? null);
      setSeleccionadoId(cache?.detalle?.id ?? null);
      setGuardadoEn(cache?.guardadoEn ?? null);
      setError(cache ? mensaje : (mensaje ?? 'No pudimos cargar el storyboard.'));
    },
    [],
  );

  const cargarDetalle = useCallback(
    async (id: number): Promise<StoryboardCompleto | null> => {
      const { data, error: fallo } = await supabase
        .from('storyboards')
        .select('id, name, panel_count, updated_at, panels, locutions')
        .eq('id', id)
        .maybeSingle();

      if (fallo) throw new Error(fallo.message);
      if (!data) return null;

      const fila = data as unknown as StoryboardCompleto;
      return {
        ...fila,
        panels: finito(fila.panels),
        locutions: finito(fila.locutions),
        panel_count: fila.panel_count ?? finito(fila.panels).length,
      };
    },
    [],
  );

  /** Carga la lista y, si hay storyboards, el detalle del seleccionado. */
  const cargar = useCallback(
    async (silencioso = false) => {
      if (proyectoId == null || !identidad) {
        setLista([]);
        setDetalle(null);
        setSeleccionadoId(null);
        setCargandoLista(false);
        return;
      }

      solicitud.current += 1;
      const actual = solicitud.current;
      const esVigente = () => solicitud.current === actual;

      if (!silencioso) setCargandoLista(true);
      setError(null);

      if (!hayRed()) {
        mostrarRespaldo(leerCache(), null);
        setCargandoLista(false);
        return;
      }

      try {
        const { data, error: fallo } = await supabase
          .from('storyboards')
          .select('id, name, panel_count, updated_at')
          .eq('proyecto_id', proyectoId)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true });

        if (!esVigente()) return;
        if (fallo) throw new Error(fallo.message);

        const nuevaLista = (data ?? []) as StoryboardResumen[];
        const vigenteId =
          nuevaLista.find((sb) => sb.id === seleccionadoId)?.id ?? nuevaLista[0]?.id ?? null;

        let nuevoDetalle: StoryboardCompleto | null = null;
        if (vigenteId != null) {
          setCargandoDetalle(true);
          nuevoDetalle = await cargarDetalle(vigenteId);
          if (!esVigente()) return;
        }

        setLista(nuevaLista);
        setSeleccionadoId(vigenteId);
        setDetalle(nuevoDetalle);
        setError(null);
        guardarCache(nuevaLista, nuevoDetalle);
      } catch (e) {
        if (esVigente()) {
          const mensaje = (e as Error).message || 'No pudimos cargar el storyboard.';
          const cache = leerCache();
          if (cache) mostrarRespaldo(cache, mensaje);
          else setError(mensaje);
        }
      } finally {
        if (esVigente()) {
          setCargandoLista(false);
          setCargandoDetalle(false);
        }
      }
    },
    [cargarDetalle, guardarCache, proyectoId, identidad, seleccionadoId, leerCache, mostrarRespaldo],
  );

  /** Cambia de storyboard cuando el proyecto tiene varios. */
  const seleccionar = useCallback(
    async (id: number) => {
      if (id === seleccionadoId && detalle) return;

      solicitud.current += 1;
      const actual = solicitud.current;
      setSeleccionadoId(id);
      setCargandoDetalle(true);
      setError(null);

      try {
        const nuevo = await cargarDetalle(id);
        if (solicitud.current !== actual) return;
        setDetalle(nuevo);
        guardarCache(lista, nuevo);
      } catch (e) {
        if (solicitud.current === actual) {
          setError((e as Error).message || 'No pudimos abrir ese storyboard.');
        }
      } finally {
        if (solicitud.current === actual) setCargandoDetalle(false);
      }
    },
    [cargarDetalle, detalle, guardarCache, lista, seleccionadoId],
  );

  // Al cambiar de llamado (otro proyecto u otra identidad) se recarga desde cero.
  const proyectoRef = useRef(`${proyectoId ?? ''}:${identidad ?? ''}`);
  useEffect(() => {
    const actual = `${proyectoId ?? ''}:${identidad ?? ''}`;
    if (proyectoRef.current === actual) return;
    proyectoRef.current = actual;
    setLista([]);
    setDetalle(null);
    setSeleccionadoId(null);
    setGuardadoEn(null);
    void cargar();
  }, [cargar, proyectoId, identidad]);

  // Solo al montar: las recargas posteriores pasan por `recargar` o `seleccionar`.
  useEffect(() => {
    void cargar(false);
  }, []);

  const recargar = useCallback(() => void cargar(true), [cargar]);

  return {
    lista,
    detalle,
    seleccionadoId,
    seleccionar,
    cargando: cargandoLista || cargandoDetalle,
    cargandoDetalle,
    guardadoEn,
    error,
    recargar,
  };
}

/** Los JSONB pueden llegar en null si la fila es antigua. */
function finito<T>(valor: T[] | null | undefined): T[] {
  return Array.isArray(valor) ? valor : [];
}
