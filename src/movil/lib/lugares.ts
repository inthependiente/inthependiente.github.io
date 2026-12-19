import type { Locacion, LlamadoData } from '../types';
import { normalizarHora } from './format';

export interface Punto {
  /** Clave estable para el mapa y las rutas. */
  key: string;
  tipo: 'productora' | 'locacion';
  /** Número que se muestra en el pin y en la lista. La productora es 0. */
  numero: number;
  titulo: string;
  direccion: string | null;
  lat: number | null;
  lng: number | null;
  /** Link de Google Maps tal como está cargado en el panel. */
  url: string | null;
  hospital: {
    nombre: string;
    direccion: string | null;
    url: string | null;
  } | null;
  /** Escenas y horarios en los que se usa esta locación durante el día. */
  usos: { escena: string; hora: string | null }[];
  /**
   * Primer horario RTS (Ready to shoot) de una escena en esta locación, según
   * el orden de las escenas. La productora no tiene hora.
   */
  primeraHora: string | null;
  /**
   * Primera hora de llegada/armado (`escenas.hora_llegada`) de una escena en
   * esta locación, según el orden de las escenas. Se calcula aparte del RTS:
   * una no reemplaza a la otra. La productora no tiene hora.
   */
  primeraHoraLlegada: string | null;
}

export const tieneCoordenadas = (punto: Punto): punto is Punto & { lat: number; lng: number } =>
  typeof punto.lat === 'number' && typeof punto.lng === 'number';

const normalizarCiudad = (nombre: string | null | undefined) =>
  (nombre ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

/**
 * La dirección de la productora solo se muestra en Santa Cruz. Sin ciudad
 * cargada se oculta. Se acepta "Santa Cruz" y "Santa Cruz de la Sierra".
 */
export const esSantaCruz = (ciudad: string | null | undefined) =>
  normalizarCiudad(ciudad).startsWith('santa cruz');

/**
 * Puntos del día en orden de escenas. Las locaciones salen únicamente de
 * `escenas` del llamado (no del PDR). La productora va primero y solo se
 * incluye si el llamado es en Santa Cruz.
 */
export function buildPuntos(data: LlamadoData): Punto[] {
  const puntos: Punto[] = [];

  if (esSantaCruz(data.llamado.ciudades?.nombre)) {
    const proyecto = data.llamado.proyectos;
    puntos.push({
      key: 'productora',
      tipo: 'productora',
      numero: 0,
      titulo: proyecto?.productora?.trim() || 'Productora',
      direccion: proyecto?.direccion_productora?.trim() || null,
      lat: proyecto?.lat ?? null,
      lng: proyecto?.lng ?? null,
      url: proyecto?.map_productora ?? null,
      hospital: null,
      usos: [],
      primeraHora: null,
      primeraHoraLlegada: null,
    });
  }

  const escenasOrdenadas = [...data.escenas].sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));

  const locaciones = new Map<number, Locacion>();
  const orden: number[] = [];
  for (const escena of escenasOrdenadas) {
    const id = escena.locacion_id;
    if (typeof id !== 'number' || !escena.locaciones || locaciones.has(id)) continue;
    locaciones.set(id, escena.locaciones);
    orden.push(id);
  }

  orden.forEach((id, indice) => {
    const locacion = locaciones.get(id)!;

    const escenasDeLocacion = escenasOrdenadas.filter((escena) => escena.locacion_id === id);
    const usosEscena = escenasDeLocacion.map((escena) => ({
      escena: escena.escena?.trim() || escena.descripcion?.trim() || 'Escena',
      hora: normalizarHora(escena.hora),
    }));
    const primeraHoraLlegada =
      escenasDeLocacion
        .map((escena) => normalizarHora(escena.hora_llegada))
        .find((hora): hora is string => Boolean(hora)) ?? null;

    puntos.push({
      key: `locacion-${id}`,
      tipo: 'locacion',
      numero: indice + 1,
      titulo: locacion.locacion?.trim() || `Locación ${indice + 1}`,
      direccion: locacion.direccion_loc?.trim() || null,
      lat: locacion.lat ?? null,
      lng: locacion.lng ?? null,
      url: locacion.url_loc ?? null,
      hospital: locacion.hospitales
        ? {
            nombre: locacion.hospitales.hospital,
            direccion: locacion.hospitales.direccion_hosp?.trim() || null,
            url: locacion.hospitales.ubicacion_hosp?.trim() || null,
          }
        : null,
      usos: usosEscena,
      primeraHora: usosEscena.find((uso) => uso.hora)?.hora ?? null,
      primeraHoraLlegada,
    });
  });

  return puntos;
}

/** Coordenadas que aún faltan resolver en el servidor. */
export function faltantes(puntos: Punto[], proyectoId?: number) {
  const locacionIds: number[] = [];
  let necesitaProyecto = false;

  for (const punto of puntos) {
    const sinCoordenadas =
      typeof punto.lat !== 'number' || typeof punto.lng !== 'number';
    if (!sinCoordenadas) continue;

    if (punto.tipo === 'productora') necesitaProyecto = true;
    else locacionIds.push(Number(punto.key.replace('locacion-', '')));
  }

  return {
    locacionIds: locacionIds.filter((id) => Number.isFinite(id)),
    proyectoId: necesitaProyecto ? proyectoId : undefined,
  };
}
