import type { ClienteAgencia, CrewLlamado, Persona } from '../types';
import { normalizarHora } from './format';

export interface HoraPersonalizada {
  nombre: string;
  hora: string | null;
}

/** Tipo de link abierto, según cómo debe resolverse la hora de llamado. */
export type ModoHora = 'personal' | 'cliente' | 'general';

export interface FuentesHora {
  clientes?: ClienteAgencia[] | null;
  crew?: CrewLlamado[];
  persona?: Persona | null;
  credencialReconocida?: boolean | null;
  horaGeneral?: string | null;
}

/**
 * Hora de llamado de la persona dueña de un link personal.
 *
 * Mantiene la misma prioridad que el panel de invitaciones:
 * `crew_llamado.hora_llamado` → `crew.llamado_hora` → hora general del llamado.
 * Devuelve `null` cuando no hay persona identificada (link general del crew,
 * de cliente o general para compartir).
 */
export function horaPersonalizada(
  crew: CrewLlamado[],
  persona: Persona | null,
  horaGeneral?: string | null,
): HoraPersonalizada | null {
  if (!persona) return null;

  const fila = crew.find((item) => item.crew_id === persona.crewId);
  const nombre = (fila?.crew?.nombre ?? persona.nombre ?? '').trim();
  if (!nombre) return null;

  const hora =
    normalizarHora(fila?.hora_llamado ?? fila?.crew?.llamado_hora ?? null) ??
    normalizarHora(horaGeneral);

  return { nombre, hora };
}

/**
 * Hora de llamado del link de cliente: la primera fila de `cliente_agencia`
 * del llamado aporta su `horario_loc`; si no la define, se usa la general.
 */
export function horaCliente(
  clientes: ClienteAgencia[] | null | undefined,
  horaGeneral?: string | null,
): HoraPersonalizada | null {
  const fila = clientes?.[0];
  if (!fila) return null;

  return {
    nombre: (fila.nombre ?? '').trim(),
    hora: normalizarHora(fila.horario_loc) ?? normalizarHora(horaGeneral),
  };
}

/**
 * Hora personalizada de la tarjeta según el link abierto:
 * - personal: la hora propia de la persona identificada (o null si no la hay).
 * - cliente: el `horario_loc` del primer contacto de cliente_agencia (o la general).
 * - general (para el crew o para compartir): null → hora general del llamado.
 */
export function horaDeLink(modo: ModoHora, fuentes: FuentesHora): HoraPersonalizada | null {
  if (modo === 'cliente') return horaCliente(fuentes.clientes, fuentes.horaGeneral);
  if (modo === 'general') return null;
  if (!fuentes.persona || fuentes.credencialReconocida === false) return null;

  return horaPersonalizada(fuentes.crew ?? [], fuentes.persona, fuentes.horaGeneral);
}
