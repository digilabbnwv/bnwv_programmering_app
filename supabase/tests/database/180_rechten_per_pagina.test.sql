-- Rechten per pagina: de oude beheerrechten zijn weg, elke schrijffunctie
-- vraagt het recht van zijn pagina, en vereiste rechten worden bewaakt.
begin;
select plan(16);

select tests.create_user('admin@test.nl', 'beheerder');
select tests.create_user('mt@test.nl',    'mt');
select tests.create_user('tl@test.nl',    'teamleider');
select tests.create_user('med@test.nl',   'medewerker');

-- ---------------------------------------------------------------------------
-- Catalogus
-- ---------------------------------------------------------------------------
select is(
  (select count(*) from public.permissions where id in ('werkbelasting.beheren', 'projectplan.beheren')),
  0::bigint, 'de oude beheerrechten bestaan niet meer');
select is(
  (select count(*) from pg_proc where proname in ('vereis_werkbelasting_beheren', 'vereis_projectplan_beheren')),
  0::bigint, 'de oude controles bestaan niet meer');
select ok(
  not exists (select 1 from public.permissions where uitleg = ''),
  'elk recht heeft uitleg in gewone taal');

-- ---------------------------------------------------------------------------
-- Elke rol kan nog wat hij kon
-- ---------------------------------------------------------------------------
select tests.authenticate_as('mt@test.nl');
select throws_ok(
  $$ select public.werkjaar_opslaan(2031::smallint, 40, 5) $$,
  '42501', null, 'mt: kan jaar en staffel niet wijzigen (had nooit werkbelasting.beheren)');
select lives_ok(
  $$ select public.jaarplan_opslaan(2031::smallint, 'wensen', false) $$,
  'mt: kan nog steeds een jaarplan maken (jaarplan.beheren)');
reset role;

select tests.authenticate_as('tl@test.nl');
select lives_ok(
  $$ select public.werkjaar_opslaan(2031::smallint, 40, 5) $$,
  'teamleider: kan nog steeds jaar en staffel wijzigen (staffel.beheren)');
select throws_ok(
  $$ select public.jaarplan_opslaan(2032::smallint, 'wensen', false) $$,
  '42501', null, 'teamleider: kan nog steeds geen jaarplan maken');
reset role;

-- ---------------------------------------------------------------------------
-- Vereiste rechten
-- ---------------------------------------------------------------------------
select tests.authenticate_as('admin@test.nl');
select throws_ok(
  format($$ select public.persoon_recht_geven(%L, 'scholen.beheren', 'Helpt met scholen') $$, tests.user_id('med@test.nl')),
  'RB006', null, 'scholen.beheren vereist eerst werkbelasting.bekijken');
select lives_ok(
  format($$ select public.persoon_recht_geven(%L, 'werkbelasting.bekijken', 'Helpt met scholen') $$, tests.user_id('med@test.nl')),
  'eerst het vereiste recht geven');
select lives_ok(
  format($$ select public.persoon_recht_geven(%L, 'scholen.beheren', 'Helpt met scholen') $$, tests.user_id('med@test.nl')),
  'daarna kan scholen.beheren wel');
select throws_ok(
  format($$ select public.persoon_recht_intrekken(%L, 'werkbelasting.bekijken') $$, tests.user_id('med@test.nl')),
  'RB007', null, 'het vereiste recht kan niet weg zolang scholen.beheren er is');
select throws_ok(
  $$ select public.rol_recht_zetten('medewerker', 'taken.beheren', true) $$,
  'RB006', null, 'ook een rol krijgt taken.beheren pas met werkbelasting.bekijken');
select throws_ok(
  $$ select public.rol_recht_zetten('teamleider', 'werkbelasting.bekijken', false) $$,
  'RB007', null, 'de teamleider houdt werkbelasting.bekijken zolang de beheerrechten er zijn');
reset role;

-- ---------------------------------------------------------------------------
-- Verwijderen: het recht hangt af van de tabel
-- ---------------------------------------------------------------------------
select tests.authenticate_as('med@test.nl');
select throws_ok(
  $$ select public.werkbelasting_verwijderen('taken', gen_random_uuid()) $$,
  '42501', null, 'met alleen scholen.beheren: geen taken verwijderen');
select throws_ok(
  $$ select public.werkbelasting_verwijderen('scholen', gen_random_uuid()) $$,
  'P0002', null, 'met scholen.beheren: scholen verwijderen mag (deze bestaat alleen niet)');
select throws_ok(
  $$ select public.werkbelasting_verwijderen('audit_log', gen_random_uuid()) $$,
  '22023', null, 'een onbekende tabel geeft nog steeds de fout voor een onbekende tabel');
reset role;

select * from finish();
rollback;
