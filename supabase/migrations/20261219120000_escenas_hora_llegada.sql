-- ═══════════════════════════════════════════════════════════════════════════
--  LlamadoAPP · Hora de llegada / armado por escena
--
--  Cada escena conserva `hora` como horario RTS (Ready to shoot) y suma
--  `hora_llegada` (llegada/armado a la locación). La usa la app móvil; la
--  página public/llamado.html no muestra ni modifica esta columna.
--
--  Aplicar con:  supabase db push
-- ═══════════════════════════════════════════════════════════════════════════

alter table public.escenas add column if not exists hora_llegada text;

comment on column public.escenas.hora_llegada is
  'Hora de llegada/armado a la locación (previa al horario RTS de `hora`).';
