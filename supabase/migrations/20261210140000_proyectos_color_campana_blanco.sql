-- ═══════════════════════════════════════════════════════════════════════════
--  LlamadoAPP · Panel admin · Toggle "Blanco" en Color Campaña
--
--  Cuando está activo, el bloque de campaña (hoja del llamado, app móvil y
--  chip del panel) se pinta con fondo blanco y el color de campaña pasa a la
--  tipografía. Por defecto queda en false: los proyectos existentes no cambian.
--
--  Aplicar con:  supabase db push   (o pegar este archivo en el SQL Editor)
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.proyectos
  add column if not exists color_campana_blanco boolean not null default false;

comment on column public.proyectos.color_campana_blanco is
  'Si es true, el bloque de campaña usa fondo blanco y color_campana en la tipografía.';

notify pgrst, 'reload schema';
