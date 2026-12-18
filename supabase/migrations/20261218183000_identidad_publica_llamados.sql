-- ═══════════════════════════════════════════════════════════════════════════
--  LlamadoAPP · Identidad pública de llamados y proyectos + revisión de
--  calendario
--
--  La Limpieza General reinicia los ids numéricos (1, 2, 3…). Todo lo que
--  sobrevive a la base —la caché del móvil, las confirmaciones en cola y los
--  eventos ya agendados en los calendarios— no puede depender de ese id.
--
--  · `identidad` es un código corto (10 caracteres) único y aleatorio por fila.
--    Se regenera para cada llamado/proyecto nuevo aunque su id vuelva a ser 1.
--  · `revision` es un contador global que nunca se reinicia. El `.ics` lo usa
--    como SEQUENCE: el UID conserva la ranura `llamado-<id>@llamadoapp` para
--    que un evento viejo del mismo id se actualice en el calendario, y una
--    revisión mayor reemplaza la fecha/datos anteriores.
--
--  Aplicar con:  supabase db push
-- ═══════════════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────
--  Generador de identidad pública (10 caracteres sin ambigüedades)
-- ─────────────────────────────────────────────────────────────
create or replace function public.generar_identidad_publica()
returns text
language sql
volatile
as $$
  select string_agg(
           substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ',
                  1 + floor(random() * 31)::int,
                  1),
           ''
         )
    from generate_series(1, 10);
$$;

comment on function public.generar_identidad_publica() is
  'Genera un código público de 10 caracteres irrepetible en la práctica (31^10 combinaciones).';

-- ─────────────────────────────────────────────────────────────
--  Columna identidad en llamados y proyectos
-- ─────────────────────────────────────────────────────────────
alter table public.llamados  add column if not exists identidad text;
alter table public.proyectos add column if not exists identidad text;

do $$
declare
  r     record;
  v_cod text;
begin
  for r in select id from public.llamados where identidad is null order by id loop
    loop
      v_cod := public.generar_identidad_publica();
      exit when not exists (select 1 from public.llamados where identidad = v_cod);
    end loop;

    update public.llamados set identidad = v_cod where id = r.id;
  end loop;

  for r in select id from public.proyectos where identidad is null order by id loop
    loop
      v_cod := public.generar_identidad_publica();
      exit when not exists (select 1 from public.proyectos where identidad = v_cod);
    end loop;

    update public.proyectos set identidad = v_cod where id = r.id;
  end loop;
end $$;

alter table public.llamados  alter column identidad set default public.generar_identidad_publica();
alter table public.proyectos alter column identidad set default public.generar_identidad_publica();
alter table public.llamados  alter column identidad set not null;
alter table public.proyectos alter column identidad set not null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'llamados_identidad_key') then
    alter table public.llamados add constraint llamados_identidad_key unique (identidad);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'llamados_identidad_formato') then
    alter table public.llamados
      add constraint llamados_identidad_formato check (identidad ~ '^[2-9A-HJKMNP-Z]{10}$');
  end if;

  if not exists (select 1 from pg_constraint where conname = 'proyectos_identidad_key') then
    alter table public.proyectos add constraint proyectos_identidad_key unique (identidad);
  end if;

  if not exists (select 1 from pg_constraint where conname = 'proyectos_identidad_formato') then
    alter table public.proyectos
      add constraint proyectos_identidad_formato check (identidad ~ '^[2-9A-HJKMNP-Z]{10}$');
  end if;
end $$;

comment on column public.llamados.identidad is
  'Código público único del llamado; no se reinicia con la Limpieza General.';
comment on column public.proyectos.identidad is
  'Código público único del proyecto; no se reinicia con la Limpieza General.';

-- ─────────────────────────────────────────────────────────────
--  Revisión de calendario (SEQUENCE del .ics)
-- ─────────────────────────────────────────────────────────────
create sequence if not exists public.llamados_revision_seq;

alter table public.llamados add column if not exists revision bigint;

update public.llamados
   set revision = nextval('public.llamados_revision_seq')
 where revision is null;

alter table public.llamados alter column revision set default nextval('public.llamados_revision_seq');
alter table public.llamados alter column revision set not null;
alter sequence public.llamados_revision_seq owned by public.llamados.revision;

comment on column public.llamados.revision is
  'Revisión global creciente del evento de calendario (SEQUENCE). Nunca se reinicia.';

-- Cualquier edición del llamado (fecha, hora, comidas, notas…) lo marca como
-- revisado, salvo que quien escribe ya haya asignado una revisión nueva.
create or replace function public.llamados_tocar_revision()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.revision is not distinct from old.revision then
    new.revision := nextval('public.llamados_revision_seq');
  end if;
  return new;
end;
$$;

drop trigger if exists llamados_tocar_revision on public.llamados;
create trigger llamados_tocar_revision
  before update on public.llamados
  for each row
  execute function public.llamados_tocar_revision();

-- Las tablas que alimentan el evento (proyecto, escenas, PDR, planos y
-- locaciones) también deben subir la revisión para que una nueva descarga
-- reemplace el evento ya agendado.
create or replace function public.llamado_tocar_revision(p_llamado_id bigint)
returns void
language sql
security definer
set search_path = public
as $$
  update public.llamados
     set revision = nextval('public.llamados_revision_seq')
   where id = p_llamado_id;
$$;

create or replace function public.proyectos_tocar_revision_llamados()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.llamados
     set revision = nextval('public.llamados_revision_seq')
   where proyecto_id = new.id;
  return new;
end;
$$;

drop trigger if exists proyectos_tocar_revision_llamados on public.proyectos;
create trigger proyectos_tocar_revision_llamados
  after update on public.proyectos
  for each row
  execute function public.proyectos_tocar_revision_llamados();

create or replace function public.escenas_tocar_revision_llamado()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.llamado_tocar_revision(old.llamado_id);
    return old;
  end if;

  if tg_op = 'UPDATE' and old.llamado_id is distinct from new.llamado_id then
    perform public.llamado_tocar_revision(old.llamado_id);
  end if;
  perform public.llamado_tocar_revision(new.llamado_id);
  return new;
end;
$$;

drop trigger if exists escenas_tocar_revision_llamado on public.escenas;
create trigger escenas_tocar_revision_llamado
  after insert or update or delete on public.escenas
  for each row
  execute function public.escenas_tocar_revision_llamado();

create or replace function public.pdr_tocar_revision_llamado()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.llamado_tocar_revision(old.llamado_id);
    return old;
  end if;

  if tg_op = 'UPDATE' and old.llamado_id is distinct from new.llamado_id then
    perform public.llamado_tocar_revision(old.llamado_id);
  end if;
  perform public.llamado_tocar_revision(new.llamado_id);
  return new;
end;
$$;

drop trigger if exists pdr_tocar_revision_llamado on public.pdr;
create trigger pdr_tocar_revision_llamado
  after insert or update or delete on public.pdr
  for each row
  execute function public.pdr_tocar_revision_llamado();

create or replace function public.shotlist_tocar_revision_llamados()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.llamados l
     set revision = nextval('public.llamados_revision_seq')
   where l.id in (select p.llamado_id from public.pdr p where p.shotlist_id = new.id);
  return new;
end;
$$;

drop trigger if exists shotlist_tocar_revision_llamados on public.shotlist;
create trigger shotlist_tocar_revision_llamados
  after update on public.shotlist
  for each row
  execute function public.shotlist_tocar_revision_llamados();

create or replace function public.locaciones_tocar_revision_llamados()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.llamados l
     set revision = nextval('public.llamados_revision_seq')
   where l.id in (select e.llamado_id from public.escenas e where e.locacion_id = new.id);
  return new;
end;
$$;

drop trigger if exists locaciones_tocar_revision_llamados on public.locaciones;
create trigger locaciones_tocar_revision_llamados
  after update on public.locaciones
  for each row
  execute function public.locaciones_tocar_revision_llamados();

-- ─────────────────────────────────────────────────────────────
--  RPC pública · resolver código/token y registrar acceso/confirmación
--  Ahora devuelve también la identidad pública del llamado.
-- ─────────────────────────────────────────────────────────────
create or replace function public.movil_registrar_evento(
  p_evento text,
  p_token  uuid default null,
  p_codigo text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inv        public.crew_invitaciones;
  v_confirmado timestamptz;
  v_nombre     text;
  v_identidad  text;
  v_headers    jsonb;
  v_codigo     text;
begin
  if p_evento is null or p_evento not in ('acceso', 'confirmacion') then
    return jsonb_build_object('ok', false, 'error', 'evento_invalido');
  end if;

  v_codigo := upper(btrim(coalesce(p_codigo, '')));

  if p_token is null and v_codigo = '' then
    return jsonb_build_object('ok', false, 'error', 'sin_credencial');
  end if;

  if p_token is not null then
    select * into v_inv from public.crew_invitaciones where token = p_token;
  else
    select * into v_inv from public.crew_invitaciones where codigo = v_codigo;
  end if;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'token_invalido');
  end if;

  select nombre into v_nombre from public.crew where id = v_inv.crew_id;
  select identidad into v_identidad from public.llamados where id = v_inv.llamado_id;

  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    v_headers := null;
  end;

  insert into public.llamado_respuestas
    (llamado_id, crew_id, invitacion_id, evento, user_agent, plataforma)
  values (
    v_inv.llamado_id,
    v_inv.crew_id,
    v_inv.id,
    p_evento,
    nullif(left(coalesce(v_headers->>'user-agent', ''), 400), ''),
    nullif(left(trim(both '"' from coalesce(v_headers->>'sec-ch-ua-platform', '')), 40), '')
  )
  on conflict do nothing;

  select min(creado_en) into v_confirmado
    from public.llamado_respuestas
   where llamado_id = v_inv.llamado_id
     and crew_id = v_inv.crew_id
     and evento = 'confirmacion';

  return jsonb_build_object(
    'ok', true,
    'llamado_id', v_inv.llamado_id,
    'llamado_identidad', v_identidad,
    'crew_id', v_inv.crew_id,
    'nombre', v_nombre,
    'confirmado_en', v_confirmado,
    'evento', p_evento
  );
end;
$$;

comment on function public.movil_registrar_evento(text, uuid, text) is
  'App móvil: registra acceso y confirmación a partir del código corto o del token y devuelve la identidad pública del llamado.';

-- ─────────────────────────────────────────────────────────────
--  RPC pública · confirmar sin token (link general)
--  Acepta la identidad pública para que una confirmación en cola de un
--  llamado borrado nunca caiga en un llamado nuevo que heredó el mismo id.
-- ─────────────────────────────────────────────────────────────
drop function if exists public.movil_confirmar_por_nombre(bigint, bigint);
drop function if exists public.movil_confirmar_por_nombre(bigint, bigint, text);

create or replace function public.movil_confirmar_por_nombre(
  p_llamado_id bigint,
  p_crew_id    bigint,
  p_identidad  text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nombre      text;
  v_confirmado  timestamptz;
  v_asignado    boolean;
  v_identidad   text;
begin
  select true, c.nombre, l.identidad
    into v_asignado, v_nombre, v_identidad
    from public.crew_llamado cl
    join public.crew c on c.id = cl.crew_id
    join public.llamados l on l.id = cl.llamado_id
   where cl.llamado_id = p_llamado_id
     and cl.crew_id = p_crew_id
     and (p_identidad is null or l.identidad = p_identidad)
   limit 1;

  if v_asignado is not true then
    return jsonb_build_object('ok', false, 'error', 'crew_no_asignado');
  end if;

  insert into public.llamado_respuestas (llamado_id, crew_id, evento)
  values (p_llamado_id, p_crew_id, 'confirmacion')
  on conflict do nothing;

  select min(creado_en) into v_confirmado
    from public.llamado_respuestas
   where llamado_id = p_llamado_id
     and crew_id = p_crew_id
     and evento = 'confirmacion';

  return jsonb_build_object(
    'ok', true,
    'llamado_id', p_llamado_id,
    'llamado_identidad', v_identidad,
    'crew_id', p_crew_id,
    'nombre', v_nombre,
    'confirmado_en', v_confirmado,
    'evento', 'confirmacion'
  );
end;
$$;

comment on function public.movil_confirmar_por_nombre(bigint, bigint, text) is
  'App móvil: confirma el llamado de una persona cuando se abrió un link general; valida la identidad pública si se envía.';

-- ─────────────────────────────────────────────────────────────
--  Permisos y recarga de esquema
-- ─────────────────────────────────────────────────────────────
revoke all on function public.generar_identidad_publica() from public, anon;
grant execute on function public.generar_identidad_publica() to authenticated, service_role;

revoke all on function public.movil_registrar_evento(text, uuid, text) from public;
grant execute on function public.movil_registrar_evento(text, uuid, text) to anon, authenticated;

revoke all on function public.movil_confirmar_por_nombre(bigint, bigint, text) from public;
grant execute on function public.movil_confirmar_por_nombre(bigint, bigint, text) to anon, authenticated, service_role;

revoke all on function public.llamado_tocar_revision(bigint) from public, anon;
revoke all on function public.llamados_tocar_revision() from public, anon;
revoke all on function public.proyectos_tocar_revision_llamados() from public, anon;
revoke all on function public.escenas_tocar_revision_llamado() from public, anon;
revoke all on function public.pdr_tocar_revision_llamado() from public, anon;
revoke all on function public.shotlist_tocar_revision_llamados() from public, anon;
revoke all on function public.locaciones_tocar_revision_llamados() from public, anon;

grant execute on function public.llamado_tocar_revision(bigint) to authenticated, service_role;
grant execute on function public.llamados_tocar_revision() to authenticated, service_role;
grant execute on function public.proyectos_tocar_revision_llamados() to authenticated, service_role;
grant execute on function public.escenas_tocar_revision_llamado() to authenticated, service_role;
grant execute on function public.pdr_tocar_revision_llamado() to authenticated, service_role;
grant execute on function public.shotlist_tocar_revision_llamados() to authenticated, service_role;
grant execute on function public.locaciones_tocar_revision_llamados() to authenticated, service_role;

notify pgrst, 'reload schema';
