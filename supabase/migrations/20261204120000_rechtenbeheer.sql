-- =============================================================================
-- Rechtenbeheer: rechten per rol aanpassen in de app, rechten per persoon,
-- en de gegevens voor de auditoverzichten.
--
-- Uitgangspunten
--   * Welke rechten en rollen er zijn, staat in de code (migraties): een recht
--     werkt alleen als een policy of functie het controleert. In de app kies je
--     alleen welke rol welk recht heeft en welke persoon een extra recht krijgt.
--   * Een persoonlijk recht komt altijd bovenop de rol (alleen toevoegen, nooit
--     afnemen), met een verplichte reden en eventueel een einddatum.
--   * Gevoelige rechten (alleen_via_rol) gaan alleen via een rol.
--   * Een recht kan een ander recht vereisen (vereist), bijvoorbeeld omdat de
--     pagina ook gegevens toont die onder dat andere recht vallen. Geven kan
--     dan pas als de rol of persoon het vereiste recht al heeft.
--   * Niemand geeft zichzelf rechten: niet persoonlijk en niet via de eigen rol.
--   * De beheerder houdt altijd app.gebruiken, gebruikers.beheren en
--     rechten.beheren. Samen met "er blijft altijd een actieve beheerder"
--     (guard_beheerders) kan niemand zichzelf of de organisatie buitensluiten.
--   * Elke wijziging komt via triggers in de auditlog, ook wijzigingen buiten
--     de functies om (SQL in het dashboard, migraties).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Rechten: onderdeel, uitleg in gewone taal en of het alleen via een rol mag
-- -----------------------------------------------------------------------------
alter table public.permissions
  add column onderdeel text not null default 'Algemeen'
    check (char_length(btrim(onderdeel)) between 1 and 80),
  add column uitleg text not null default ''
    check (char_length(uitleg) <= 1000),
  add column alleen_via_rol boolean not null default false,
  add column volgorde smallint not null default 0,
  add column vereist text references public.permissions (id) on update cascade on delete set null;

insert into public.permissions (id, omschrijving) values
  ('rechten.beheren', 'Rechten per rol en per persoon beheren en de overzichten van alle rechten bekijken');

update public.permissions as p set
  onderdeel = v.onderdeel,
  uitleg = v.uitleg,
  alleen_via_rol = v.alleen_via_rol,
  volgorde = v.volgorde
from (values
  ('app.gebruiken', 'Algemeen', 10, true,
   'Je kunt inloggen en je eigen startpagina, werkurenverdeling en rechten zien.'),
  ('werkbelasting.bekijken', 'Werkbelasting', 20, false,
   'Je ziet het teamoverzicht en de gegevens van alle medewerkers: contracten, scholen, projectgroepen, taken, extra uren en werkurenverdeling. Je kunt niets wijzigen.'),
  ('werkbelasting.beheren', 'Werkbelasting', 21, false,
   'Je kunt medewerkers, scholen, programma’s, projectgroepen, overige taken en de staffel toevoegen, wijzigen en verwijderen, en werkurenverdelingen vaststellen en heropenen.'),
  ('projectplan.bekijken', 'Projectplanner', 30, false,
   'Je ziet het dashboard van de projectplanner en het jaarplan met alle projecten. Je kunt niets wijzigen.'),
  ('projectplan.beheren', 'Projectplanner', 31, false,
   'Je kunt jaarplannen en projecten maken en wijzigen, een jaarplan definitief maken en de organisatie (afdelingen, functies en takken) beheren.'),
  ('gebruikers.bekijken', 'Systeem', 40, false,
   'Je ziet de lijst met alle accounts: naam, e-mailadres, rol en wanneer iemand voor het laatst inlogde. Nodig om een medewerker aan een account te koppelen.'),
  ('gebruikers.beheren', 'Systeem', 41, true,
   'Je kunt accounts aanmaken, iemands rol wijzigen, accounts uit- en aanzetten en wachtwoorden en tweestapsverificatie resetten.'),
  ('rechten.beheren', 'Systeem', 42, true,
   'Je kunt per rol en per persoon rechten geven en intrekken, en je ziet de overzichten van wie welke rechten heeft.'),
  ('auditlog.lezen', 'Systeem', 43, true,
   'Je kunt de auditlog lezen: wie wanneer inlogde en welke wijzigingen en beheeracties er zijn gedaan.')
) as v (id, onderdeel, volgorde, alleen_via_rol, uitleg)
where p.id = v.id;

-- -----------------------------------------------------------------------------
-- Rechten per rol: wie gaf het en wanneer. Bestaande koppelingen komen uit de
-- inrichting (migraties) en houden hier leeg.
-- -----------------------------------------------------------------------------
alter table public.role_permissions
  add column toegekend_door uuid references auth.users (id) on delete set null,
  add column toegekend_op timestamptz;
alter table public.role_permissions
  alter column toegekend_op set default now();

insert into public.role_permissions (role_id, permission_id) values
  ('beheerder', 'rechten.beheren');

-- -----------------------------------------------------------------------------
-- Rechten per persoon
-- -----------------------------------------------------------------------------
create table public.user_permissions (
  user_id uuid not null references auth.users (id) on delete cascade,
  permission_id text not null references public.permissions (id) on update cascade on delete cascade,
  reden text not null
    check (char_length(btrim(reden)) between 1 and 500),
  -- Tot en met deze dag (Nederlandse tijd); leeg is zonder einddatum.
  geldig_tot date,
  toegekend_door uuid references auth.users (id) on delete set null,
  toegekend_op timestamptz not null default now(),
  primary key (user_id, permission_id)
);

create index user_permissions_permission_id_idx on public.user_permissions (permission_id);

alter table public.user_permissions enable row level security;
revoke all on public.user_permissions from anon, authenticated;
grant select on public.user_permissions to authenticated;

-- -----------------------------------------------------------------------------
-- authorize(): rol of persoonlijk recht
--
-- De rol in het token moet nog steeds de rol in de database zijn (zie
-- 20261020120100_autorisatie.sql). Een persoonlijk recht leest de database
-- direct: geven, intrekken en verlopen werken dus meteen.
-- -----------------------------------------------------------------------------
create or replace function private.authorize(requested_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_aal2()
    and exists (
      select 1
      from public.profiles p
      join public.user_roles ur on ur.user_id = p.user_id
      where p.user_id = auth.uid()
        and p.is_active
        and not p.must_change_password
        and ur.role_id = auth.jwt() ->> 'user_role'
        and (
          exists (
            select 1 from public.role_permissions rp
            where rp.role_id = ur.role_id and rp.permission_id = requested_permission
          )
          or exists (
            select 1 from public.user_permissions up
            where up.user_id = p.user_id
              and up.permission_id = requested_permission
              and (up.geldig_tot is null
                   or up.geldig_tot >= (now() at time zone 'Europe/Amsterdam')::date)
          )
        )
    )
$$;

-- -----------------------------------------------------------------------------
-- Policies
-- -----------------------------------------------------------------------------
drop policy "Eigen rechten of alle rechten met gebruikers.bekijken" on public.role_permissions;
-- Eigen rol, of alle rollen met gebruikers.bekijken of rechten.beheren.
create policy "Rechten per rol lezen"
  on public.role_permissions for select to authenticated
  using (
    (select private.authorize('gebruikers.bekijken'))
    or (select private.authorize('rechten.beheren'))
    or (
      role_id = (select auth.jwt() ->> 'user_role')
      and (select private.authorize('app.gebruiken'))
    )
  );

create policy "Eigen persoonlijke rechten of alle met rechten.beheren"
  on public.user_permissions for select to authenticated
  using (
    (user_id = (select auth.uid()) and (select private.session_is_valid()))
    or (select private.authorize('rechten.beheren'))
  );

-- -----------------------------------------------------------------------------
-- Regels (triggers): gelden ook voor SQL buiten de functies om
-- -----------------------------------------------------------------------------
create function private.bewaak_rol_rechten()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.role_id = 'beheerder'
     and old.permission_id in ('app.gebruiken', 'gebruikers.beheren', 'rechten.beheren')
     and (tg_op = 'DELETE' or new.role_id <> old.role_id or new.permission_id <> old.permission_id) then
    raise exception 'De beheerder houdt altijd de rechten voor gebruikers- en rechtenbeheer'
      using errcode = 'RB003';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger bewaak_rol_rechten
  before update or delete on public.role_permissions
  for each row execute function private.bewaak_rol_rechten();

create function private.bewaak_persoonlijke_rechten()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.permissions
    where id = new.permission_id and alleen_via_rol
  ) then
    raise exception 'Dit recht kan alleen via een rol worden gegeven'
      using errcode = 'RB002';
  end if;
  return new;
end;
$$;

create trigger bewaak_persoonlijke_rechten
  before insert or update on public.user_permissions
  for each row execute function private.bewaak_persoonlijke_rechten();

-- Auditlog. Actor: de ingelogde gebruiker (functies hieronder) of, buiten de
-- API om, leeg.
create function private.audit_rechten()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := coalesce(auth.uid(), private.current_actor());
begin
  if tg_table_name = 'role_permissions' then
    if tg_op = 'INSERT' then
      perform private.write_audit(v_actor, 'rechten.rol_recht_gegeven', null,
        jsonb_build_object('rol', new.role_id, 'recht', new.permission_id));
    elsif tg_op = 'DELETE' then
      perform private.write_audit(v_actor, 'rechten.rol_recht_ingetrokken', null,
        jsonb_build_object('rol', old.role_id, 'recht', old.permission_id));
    end if;
  else
    if tg_op = 'INSERT' then
      perform private.write_audit(v_actor, 'rechten.persoon_recht_gegeven', new.user_id,
        jsonb_build_object('recht', new.permission_id, 'reden', new.reden, 'geldig_tot', new.geldig_tot));
    elsif tg_op = 'UPDATE' then
      perform private.write_audit(v_actor, 'rechten.persoon_recht_gewijzigd', new.user_id,
        jsonb_build_object('recht', new.permission_id, 'reden', new.reden, 'geldig_tot', new.geldig_tot,
                           'oude_geldig_tot', old.geldig_tot));
    else
      perform private.write_audit(v_actor, 'rechten.persoon_recht_ingetrokken', old.user_id,
        jsonb_build_object('recht', old.permission_id));
    end if;
  end if;
  return null;
end;
$$;

create trigger audit_rechten
  after insert or delete on public.role_permissions
  for each row execute function private.audit_rechten();

create trigger audit_rechten
  after insert or update or delete on public.user_permissions
  for each row execute function private.audit_rechten();

-- -----------------------------------------------------------------------------
-- Functies voor de app (authenticated; elke functie eist rechten.beheren via
-- authorize(), dus ook AAL2)
-- -----------------------------------------------------------------------------
create function private.vereis_rechten_beheren()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.authorize('rechten.beheren') then
    raise exception 'Geen recht om rechten te beheren'
      using errcode = 'insufficient_privilege';
  end if;
end;
$$;

create function private.vereis_recht_bestaat(p_recht text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.permissions where id = p_recht) then
    raise exception 'Onbekend recht' using errcode = 'no_data_found';
  end if;
end;
$$;

-- Heeft een persoon een recht via de rol of een geldig persoonlijk recht?
-- (Zonder de sessie-eisen van authorize(): voor de controle op vereiste rechten.)
create function private.persoon_heeft_recht(p_user uuid, p_recht text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
      select 1 from public.user_roles ur
      join public.role_permissions rp on rp.role_id = ur.role_id
      where ur.user_id = p_user and rp.permission_id = p_recht
    )
    or exists (
      select 1 from public.user_permissions up
      where up.user_id = p_user and up.permission_id = p_recht
        and (up.geldig_tot is null
             or up.geldig_tot >= (now() at time zone 'Europe/Amsterdam')::date)
    )
$$;

-- Recht aan een rol geven (p_aan) of intrekken.
create function public.rol_recht_zetten(p_rol text, p_recht text, p_aan boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.vereis_rechten_beheren();
  perform private.vereis_recht_bestaat(p_recht);
  if not exists (select 1 from public.roles where id = p_rol) then
    raise exception 'Onbekende rol' using errcode = 'no_data_found';
  end if;

  if p_aan then
    if p_rol = (select role_id from public.user_roles where user_id = auth.uid()) then
      raise exception 'Je kunt je eigen rol geen rechten geven'
        using errcode = 'RB001';
    end if;
    if exists (
      select 1 from public.permissions p
      where p.id = p_recht and p.vereist is not null
        and not exists (
          select 1 from public.role_permissions rp
          where rp.role_id = p_rol and rp.permission_id = p.vereist
        )
    ) then
      raise exception 'Geef de rol eerst het vereiste recht'
        using errcode = 'RB006';
    end if;
    insert into public.role_permissions (role_id, permission_id, toegekend_door)
    values (p_rol, p_recht, auth.uid())
    on conflict do nothing;
  else
    if exists (
      select 1 from public.role_permissions rp
      join public.permissions p on p.id = rp.permission_id
      where rp.role_id = p_rol and p.vereist = p_recht
    ) then
      raise exception 'De rol heeft nog rechten die dit recht vereisen'
        using errcode = 'RB007';
    end if;
    delete from public.role_permissions
    where role_id = p_rol and permission_id = p_recht;
  end if;
end;
$$;

-- Persoonlijk recht geven, of de reden en einddatum van een bestaand
-- persoonlijk recht wijzigen.
create function public.persoon_recht_geven(
  p_user uuid,
  p_recht text,
  p_reden text,
  p_geldig_tot date default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reden text := btrim(coalesce(p_reden, ''));
begin
  perform private.vereis_rechten_beheren();
  perform private.vereis_recht_bestaat(p_recht);
  perform private.require_existing_user(p_user);

  if p_user = auth.uid() then
    raise exception 'Je kunt jezelf geen rechten geven'
      using errcode = 'RB001';
  end if;
  if char_length(v_reden) = 0 then
    raise exception 'Vul een reden in' using errcode = 'RB004';
  end if;
  if p_geldig_tot is not null
     and p_geldig_tot < (now() at time zone 'Europe/Amsterdam')::date then
    raise exception 'De einddatum ligt in het verleden' using errcode = 'RB005';
  end if;
  if exists (
    select 1 from public.permissions p
    where p.id = p_recht and p.vereist is not null
      and not private.persoon_heeft_recht(p_user, p.vereist)
  ) then
    raise exception 'Deze persoon heeft het vereiste recht nog niet'
      using errcode = 'RB006';
  end if;

  insert into public.user_permissions (user_id, permission_id, reden, geldig_tot, toegekend_door)
  values (p_user, p_recht, v_reden, p_geldig_tot, auth.uid())
  on conflict (user_id, permission_id) do update
    set reden = excluded.reden,
        geldig_tot = excluded.geldig_tot,
        toegekend_door = excluded.toegekend_door,
        toegekend_op = now()
    where public.user_permissions.reden is distinct from excluded.reden
       or public.user_permissions.geldig_tot is distinct from excluded.geldig_tot;
end;
$$;

create function public.persoon_recht_intrekken(p_user uuid, p_recht text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.vereis_rechten_beheren();
  -- Een persoonlijk recht dat een ander persoonlijk recht nog nodig heeft,
  -- blijft staan (tenzij de rol het vereiste recht geeft).
  if exists (
    select 1 from public.user_permissions up
    join public.permissions p on p.id = up.permission_id
    where up.user_id = p_user and p.vereist = p_recht
  ) and not exists (
    select 1 from public.user_roles ur
    join public.role_permissions rp on rp.role_id = ur.role_id
    where ur.user_id = p_user and rp.permission_id = p_recht
  ) then
    raise exception 'Deze persoon heeft nog rechten die dit recht vereisen'
      using errcode = 'RB007';
  end if;
  delete from public.user_permissions
  where user_id = p_user and permission_id = p_recht;
end;
$$;

-- Alle accounts met hun rol, voor de overzichten.
create function public.rechten_personen()
returns table (
  user_id uuid,
  weergavenaam text,
  email text,
  is_active boolean,
  role_id text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.vereis_rechten_beheren();
  return query
    select p.user_id, p.weergavenaam, u.email::text, p.is_active, ur.role_id
    from public.profiles p
    join auth.users u on u.id = p.user_id
    left join public.user_roles ur on ur.user_id = p.user_id
    order by p.weergavenaam;
end;
$$;

-- De wijzigingen in rechten en rollen uit de auditlog, nieuwste eerst.
create function public.rechten_historie()
returns table (
  id bigint,
  created_at timestamptz,
  actor_id uuid,
  action text,
  target_user_id uuid,
  details jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.vereis_rechten_beheren();
  return query
    select a.id, a.created_at, a.actor_id, a.action, a.target_user_id, a.details
    from public.audit_log a
    where a.action like 'rechten.%'
       or a.action in ('gebruiker.aangemaakt', 'gebruiker.rol_gewijzigd')
    order by a.created_at desc, a.id desc;
end;
$$;

-- De rechten die de ingelogde gebruiker nu echt heeft (precies wat
-- authorize() toelaat), met waar ze vandaan komen.
create function public.mijn_rechten()
returns table (
  permission_id text,
  via_rol boolean,
  persoonlijk boolean,
  geldig_tot date
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    exists (
      select 1 from public.role_permissions rp
      join public.user_roles ur on ur.role_id = rp.role_id
      where ur.user_id = auth.uid() and rp.permission_id = p.id
    ),
    up.user_id is not null,
    up.geldig_tot
  from public.permissions p
  left join public.user_permissions up
    on up.user_id = auth.uid()
   and up.permission_id = p.id
   and (up.geldig_tot is null or up.geldig_tot >= (now() at time zone 'Europe/Amsterdam')::date)
  where private.authorize(p.id)
  order by p.volgorde, p.id
$$;

-- -----------------------------------------------------------------------------
-- Uitvoerrechten
-- -----------------------------------------------------------------------------
revoke all on function private.bewaak_rol_rechten() from public;
revoke all on function private.bewaak_persoonlijke_rechten() from public;
revoke all on function private.audit_rechten() from public;
revoke all on function private.vereis_rechten_beheren() from public;
revoke all on function private.vereis_recht_bestaat(text) from public;
revoke all on function private.persoon_heeft_recht(uuid, text) from public;

revoke all on function public.rol_recht_zetten(text, text, boolean) from public, anon;
revoke all on function public.persoon_recht_geven(uuid, text, text, date) from public, anon;
revoke all on function public.persoon_recht_intrekken(uuid, text) from public, anon;
revoke all on function public.rechten_personen() from public, anon;
revoke all on function public.rechten_historie() from public, anon;
revoke all on function public.mijn_rechten() from public, anon;

grant execute on function public.rol_recht_zetten(text, text, boolean) to authenticated;
grant execute on function public.persoon_recht_geven(uuid, text, text, date) to authenticated;
grant execute on function public.persoon_recht_intrekken(uuid, text) to authenticated;
grant execute on function public.rechten_personen() to authenticated;
grant execute on function public.rechten_historie() to authenticated;
grant execute on function public.mijn_rechten() to authenticated;
