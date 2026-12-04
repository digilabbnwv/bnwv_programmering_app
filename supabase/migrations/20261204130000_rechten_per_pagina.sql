-- =============================================================================
-- Rechten per pagina: werkbelasting.beheren en projectplan.beheren worden
-- gesplitst in een beheerrecht per pagina.
--
-- Bekijken blijft per domein, want daar schermt het echt gegevens af:
--   * werkbelasting.bekijken: de gegevens van alle medewerkers;
--   * projectplan.bekijken: jaarplannen, projecten, budgetten en inzet.
-- Scholen, programma's, staffel, projectgroepen, taken en de organisatie zijn
-- voor iedereen leesbaar (nodig voor de eigen werkurenverdeling), dus een
-- bekijkrecht per pagina zou alleen een menu-item verbergen.
--
-- Beheren per pagina:
--   medewerkers.beheren     Medewerkers: gegevens, contracten, extra uren,
--                           toelichting, werkurenverdeling vaststellen/heropenen
--   scholen.beheren         Scholen: scholen, leerlingaantallen, DUO,
--                           medewerkers aan scholen koppelen
--   programmas.beheren      Programma's en hun uitvoerders
--   projectgroepen.beheren  Projectgroepen en hun deelnemers
--   taken.beheren           Overige taken en hun uitvoerders
--   staffel.beheren         Jaar en staffel
--   jaarplan.beheren        Jaarplan en projecten (ook definitief maken)
--   organisatie.beheren     Afdelingen, functies en takken
--
-- De beheerpagina's van de werkbelasting tonen ook wie waar werkt; die
-- rechten vereisen daarom werkbelasting.bekijken. jaarplan.beheren vereist
-- projectplan.bekijken.
--
-- Rollen houden wat ze konden: wie werkbelasting.beheren had, krijgt alle
-- nieuwe werkbelastingrechten; wie projectplan.beheren had, krijgt
-- jaarplan.beheren en organisatie.beheren. Persoonlijke rechten gaan op
-- dezelfde manier mee. De auditlog legt dat allemaal vast (actor leeg).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Nieuwe rechten
-- -----------------------------------------------------------------------------
insert into public.permissions (id, omschrijving, onderdeel, volgorde, vereist, uitleg) values
  ('medewerkers.beheren', 'Medewerkers beheren', 'Werkbelasting', 22, 'werkbelasting.bekijken',
   'Je kunt medewerkers toevoegen, wijzigen en verwijderen, contracten en extra uren bijhouden, een toelichting schrijven en de werkurenverdeling vaststellen en heropenen.'),
  ('scholen.beheren', 'Scholen beheren', 'Inzet', 50, 'werkbelasting.bekijken',
   'Je kunt scholen toevoegen, wijzigen en verwijderen, leerlingaantallen invullen of uit DUO halen, en medewerkers aan scholen koppelen.'),
  ('programmas.beheren', 'Programma’s beheren', 'Inzet', 51, 'werkbelasting.bekijken',
   'Je kunt programma’s toevoegen, wijzigen en verwijderen, en bepalen wie een programma uitvoert.'),
  ('projectgroepen.beheren', 'Projectgroepen beheren', 'Inzet', 52, 'werkbelasting.bekijken',
   'Je kunt projectgroepen toevoegen, wijzigen en verwijderen, en bepalen wie erin zit en hoeveel uur.'),
  ('taken.beheren', 'Overige taken beheren', 'Inzet', 53, 'werkbelasting.bekijken',
   'Je kunt overige taken toevoegen, wijzigen en verwijderen, en bepalen wie ze uitvoert.'),
  ('staffel.beheren', 'Jaar en staffel beheren', 'Inrichting', 60, null,
   'Je kunt per jaar het aantal werkweken en het percentage voor de Mijmer instellen, en de staffel (uren per school naar leerlingaantal) wijzigen.'),
  ('organisatie.beheren', 'Organisatie beheren', 'Inrichting', 61, null,
   'Je kunt afdelingen, functies en takken toevoegen, wijzigen en verwijderen.'),
  ('jaarplan.beheren', 'Jaarplan beheren', 'Projectplanner', 31, 'projectplan.bekijken',
   'Je kunt jaarplannen en projecten maken en wijzigen, de Excel importeren, een jaarplan definitief maken of heropenen, en projecten aan projectgroepen koppelen.');

-- Uitleg van de bekijkrechten aanscherpen: wat je ziet, niet wat je beheert.
update public.permissions set
  omschrijving = 'Werkbelasting van het hele team bekijken',
  uitleg = 'Je ziet het teamoverzicht en de gegevens van alle medewerkers: contracten, scholen, programma’s, projectgroepen, taken, extra uren en werkurenverdeling. Wijzigen gaat met de beheerrechten per pagina.'
where id = 'werkbelasting.bekijken';
update public.permissions set
  omschrijving = 'Projectplanner bekijken',
  uitleg = 'Je ziet het dashboard van de projectplanner en het jaarplan met alle projecten, budgetten en inzet. Wijzigen gaat met Jaarplan beheren.'
where id = 'projectplan.bekijken';

-- -----------------------------------------------------------------------------
-- Rollen en personen houden wat ze konden
-- -----------------------------------------------------------------------------
create view private.rechten_splitsing (oud, nieuw) as values
  ('werkbelasting.beheren', 'medewerkers.beheren'),
  ('werkbelasting.beheren', 'scholen.beheren'),
  ('werkbelasting.beheren', 'programmas.beheren'),
  ('werkbelasting.beheren', 'projectgroepen.beheren'),
  ('werkbelasting.beheren', 'taken.beheren'),
  ('werkbelasting.beheren', 'staffel.beheren'),
  ('projectplan.beheren',   'jaarplan.beheren'),
  ('projectplan.beheren',   'organisatie.beheren');

insert into public.role_permissions (role_id, permission_id, toegekend_door, toegekend_op)
select rp.role_id, s.nieuw, rp.toegekend_door, rp.toegekend_op
from public.role_permissions rp
join private.rechten_splitsing s on s.oud = rp.permission_id
on conflict do nothing;

insert into public.user_permissions (user_id, permission_id, reden, geldig_tot, toegekend_door, toegekend_op)
select up.user_id, s.nieuw, up.reden, up.geldig_tot, up.toegekend_door, up.toegekend_op
from public.user_permissions up
join private.rechten_splitsing s on s.oud = up.permission_id
on conflict do nothing;

drop view private.rechten_splitsing;

-- Systeem onderaan, na de onderdelen van de app.
update public.permissions set volgorde = volgorde + 50 where onderdeel = 'Systeem';

-- -----------------------------------------------------------------------------
-- Controle per functie
-- -----------------------------------------------------------------------------
create function private.vereis_recht(p_recht text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.authorize(p_recht) then
    raise exception 'Geen recht: %', p_recht
      using errcode = 'insufficient_privilege';
  end if;
end;
$$;

revoke all on function private.vereis_recht(text) from public;

-- Elke schrijffunctie riep vereis_werkbelasting_beheren() of
-- vereis_projectplan_beheren() aan. Die aanroep wordt vervangen door de
-- controle op het recht van de pagina; de rest van de functie blijft gelijk.
-- create or replace houdt de uitvoerrechten.
do $$
declare
  v_koppeling record;
  v_functie record;
  v_definitie text;
  v_nieuw text;
  v_aantal integer;
begin
  for v_koppeling in
    select * from (values
      ('werkjaar_opslaan',              'staffel.beheren'),
      ('staffel_schijf_opslaan',        'staffel.beheren'),
      ('programma_opslaan',             'programmas.beheren'),
      ('programma_uitvoerder_opslaan',  'programmas.beheren'),
      ('programma_overdragen',          'programmas.beheren'),
      ('school_opslaan',                'scholen.beheren'),
      ('school_jaargegevens_opslaan',   'scholen.beheren'),
      ('school_jaargegevens_overnemen', 'scholen.beheren'),
      ('school_toewijzen',              'scholen.beheren'),
      ('toewijzing_wijzigen',           'scholen.beheren'),
      ('duo_brin_voorstellen',          'scholen.beheren'),
      ('school_brin_koppelen',          'scholen.beheren'),
      ('medewerker_opslaan',            'medewerkers.beheren'),
      ('contract_opslaan',              'medewerkers.beheren'),
      ('extra_uren_opslaan',            'medewerkers.beheren'),
      ('toelichting_opslaan',           'medewerkers.beheren'),
      ('werkbelasting_vaststellen',     'medewerkers.beheren'),
      ('werkbelasting_heropenen',       'medewerkers.beheren'),
      ('projectgroep_opslaan',          'projectgroepen.beheren'),
      ('deelnemer_opslaan',             'projectgroepen.beheren'),
      ('taak_opslaan',                  'taken.beheren'),
      ('uitvoerder_opslaan',            'taken.beheren'),
      ('taak_overdragen',               'taken.beheren'),
      ('afdeling_opslaan',              'organisatie.beheren'),
      ('functie_opslaan',               'organisatie.beheren'),
      ('tak_opslaan',                   'organisatie.beheren'),
      ('organisatie_verwijderen',       'organisatie.beheren'),
      ('jaarplan_opslaan',              'jaarplan.beheren'),
      ('project_opslaan',               'jaarplan.beheren'),
      ('projectjaar_opslaan',           'jaarplan.beheren'),
      ('inzet_opslaan',                 'jaarplan.beheren'),
      ('projectplan_verwijderen',       'jaarplan.beheren'),
      ('jaarplan_verwijderen',          'jaarplan.beheren'),
      ('jaarplan_importeren',           'jaarplan.beheren'),
      ('jaarplan_definitief',           'jaarplan.beheren'),
      ('jaarplan_heropenen',            'jaarplan.beheren'),
      ('project_naar_projectgroep',     'jaarplan.beheren'),
      -- Verwijderen in de werkbelasting: het recht hangt af van de tabel. Een
      -- onbekende tabel valt door naar app.gebruiken en geeft daarna de
      -- bestaande fout "Onbekende tabel".
      ('werkbelasting_verwijderen', $r$case p_tabel
      when 'medewerkers' then 'medewerkers.beheren'
      when 'contracten' then 'medewerkers.beheren'
      when 'extra_uren' then 'medewerkers.beheren'
      when 'scholen' then 'scholen.beheren'
      when 'school_toewijzingen' then 'scholen.beheren'
      when 'programmas' then 'programmas.beheren'
      when 'programma_uitvoerders' then 'programmas.beheren'
      when 'projectgroepen' then 'projectgroepen.beheren'
      when 'projectgroep_deelnemers' then 'projectgroepen.beheren'
      when 'taken' then 'taken.beheren'
      when 'taak_uitvoerders' then 'taken.beheren'
      when 'staffel_schijven' then 'staffel.beheren'
      else 'app.gebruiken'
    end$r$)
    ) as k (functie, recht)
  loop
    v_aantal := 0;
    for v_functie in
      select p.oid from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = v_koppeling.functie
    loop
      v_definitie := pg_get_functiondef(v_functie.oid);
      v_nieuw := regexp_replace(
        v_definitie,
        'private\.vereis_(werkbelasting|projectplan)_beheren\(\)',
        'private.vereis_recht(' ||
          case when v_koppeling.recht like 'case%' then v_koppeling.recht else quote_literal(v_koppeling.recht) end
          || ')',
        'g'
      );
      if v_nieuw = v_definitie then
        raise exception 'Functie % roept de oude controle niet aan', v_koppeling.functie;
      end if;
      execute v_nieuw;
      v_aantal := v_aantal + 1;
    end loop;
    if v_aantal = 0 then
      raise exception 'Functie % niet gevonden', v_koppeling.functie;
    end if;
  end loop;

  -- Niets mag de oude controles nog gebruiken.
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.proname not in ('vereis_werkbelasting_beheren', 'vereis_projectplan_beheren')
      and p.prosrc ~ 'vereis_(werkbelasting|projectplan)_beheren'
  ) then
    raise exception 'Er gebruikt nog een functie de oude controle';
  end if;
end;
$$;

drop function private.vereis_werkbelasting_beheren();
drop function private.vereis_projectplan_beheren();

-- -----------------------------------------------------------------------------
-- De oude rechten verdwijnen. Koppelingen aan rollen en personen gaan mee
-- (cascade) en komen als ingetrokken in de auditlog.
-- -----------------------------------------------------------------------------
delete from public.permissions where id in ('werkbelasting.beheren', 'projectplan.beheren');
