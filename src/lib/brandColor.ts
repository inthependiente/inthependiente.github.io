/**
 * Colores de marca de un proyecto. El panel admin acepta cualquier hex, así que
 * el contraste de la tipografía se resuelve acá para que el admin, la app móvil
 * y la hoja impresa coincidan.
 */

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Devuelve el color normalizado o undefined si no es un hex válido. */
export function colorSeguro(color?: string | null): string | undefined {
  if (!color) return undefined;
  const valor = color.trim();
  return HEX.test(valor) ? valor : undefined;
}

/** Devuelve un color de texto legible (#0b1f16 o #ffffff) para un fondo dado. */
export function inkSobre(color?: string | null): string {
  const hex = color?.trim();
  if (!hex) return 'var(--content)';

  const match = HEX.exec(hex);
  if (!match) return 'var(--content)';

  const valor = match[1].length === 3 ? match[1].split('').map((c) => c + c).join('') : match[1];
  const r = Number.parseInt(valor.slice(0, 2), 16);
  const g = Number.parseInt(valor.slice(2, 4), 16);
  const b = Number.parseInt(valor.slice(4, 6), 16);

  if ([r, g, b].some((n) => Number.isNaN(n))) return 'var(--content)';

  const luminancia = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminancia > 0.62 ? '#0b1f16' : '#ffffff';
}

/**
 * Estilo del bloque de campaña. Por defecto se pinta con el color de campaña y
 * tinta de contraste; con el toggle "Blanco" el fondo pasa a blanco y la
 * tipografía toma el color de campaña.
 */
export function estiloBloqueCampana(
  color?: string | null,
  blanco?: boolean | null,
  fondoPorDefecto = 'var(--subtle)',
): { backgroundColor: string; color: string } {
  const valido = colorSeguro(color);

  if (blanco) {
    return { backgroundColor: '#ffffff', color: valido ?? 'var(--content)' };
  }

  return {
    backgroundColor: valido ?? fondoPorDefecto,
    color: valido ? inkSobre(valido) : 'var(--content)',
  };
}
