-- Rechtenbeheer: rechten per rol en per persoon, de regels (niet jezelf,
-- gevoelige rechten alleen via een rol, de beheerder houdt zijn vaste rechten),
-- einddatum, de auditlog en de overzichtsfuncties.
begin;
select plan(36);

select tests.create_user('admin1@test.nl', 'beheerder');
select tests.create_user('admin2@test.nl', 'beheerder');
select tests.create_user('tl@test.nl',     'teamleider');
select tests.create_user('med@test.nl',    'medewerker');
select tests.create_user('med2@test.nl',   'medewerker');

-- ---------------------------------------------------------------------------
-- Zonder rechten.beheren: niets
-- ---------------------------------------------------------------------------
select tests.authenticate_as('tl@test.nl');
select throws_ok(
  format($$ select public.persoon_recht_geven(%L, 'organisatie.beheren', 'Test') $$, tests.user_id('med@test.nl')),
  '42501', null, 'teamleider: kan geen persoonlijke rechten geven');
select throws_ok(
  $$ select public.rol_recht_zetten('medewerker', 'projectplan.bekijken', true) $$,
  '42501', null, 'teamleider: kan geen rechten aan een rol geven');
select throws_ok($$ select * from public.rechten_personen() $$, '42501', null,
  'teamleider: ziet het overzicht van personen niet');
select throws_ok($$ select * from public.rechten_historie() $$, '42501', null,
  'teamleider: ziet de historie van rechten niet');
select throws_ok(
  format($$ insert into public.user_permissions (user_id, permission_id, reden) values (%L, 'organisatie.beheren', 'x') $$,
         tests.user_id('tl@test.nl')),
  '42501', null, 'teamleider: kan niet direct in user_permissions schrijven');
reset role;

select tests.authenticate_as('admin1@test.nl', 'aal1');
select throws_ok(
  format($$ select public.persoon_recht_geven(%L, 'organisatie.beheren', 'Test') $$, tests.user_id('med@test.nl')),
  '42501', null, 'beheerder zonder 2FA: kan geen rechten geven');
reset role;

-- ---------------------------------------------------------------------------
-- Persoonlijk recht geven
-- ---------------------------------------------------------------------------
select tests.authenticate_as('med@test.nl');
select ok(not private.authorize('projectplan.bekijken'), 'medewerker: heeft projectplan.bekijken eerst niet');
reset role;

select tests.authenticate_as('admin1@test.nl');
select lives_ok(
  format($$ select public.persoon_recht_geven(%L, 'projectplan.bekijken', 'Vervangt de teamleider', null) $$,
         tests.user_id('med@test.nl')),
  'beheerder: geeft een persoonlijk recht');
select is(
  (select details from public.audit_log where actor_id is not null and action = 'rechten.persoon_recht_gegeven'),
  '{"recht": "projectplan.bekijken", "reden": "Vervangt de teamleider", "geldig_tot": null}'::jsonb,
  'het persoonlijke recht staat in de auditlog, met reden');
select is(
  (select array[actor_id, target_user_id] from public.audit_log where actor_id is not null and action = 'rechten.persoon_recht_gegeven'),
  array[tests.user_id('admin1@test.nl'), tests.user_id('med@test.nl')],
  'de auditlog noemt wie het gaf en aan wie');

select throws_ok(
  format($$ select public.persoon_recht_geven(%L, 'organisatie.beheren', 'Mag ik zelf') $$, tests.user_id('admin1@test.nl')),
  'RB001', 'Je kunt jezelf geen rechten geven', 'niemand kan zichzelf een persoonlijk recht geven');
select throws_ok(
  format($$ select public.persoon_recht_geven(%L, 'auditlog.lezen', 'Controle') $$, tests.user_id('med@test.nl')),
  'RB002', 'Dit recht kan alleen via een rol worden gegeven', 'gevoelige rechten gaan alleen via een rol');
select throws_ok(
  format($$ select public.persoon_recht_geven(%L, 'organisatie.beheren', '   ') $$, tests.user_id('med@test.nl')),
  'RB004', null, 'een reden is verplicht');
select throws_ok(
  format($$ select public.persoon_recht_geven(%L, 'organisatie.beheren', 'Te laat', current_date - 2) $$,
         tests.user_id('med@test.nl')),
  'RB005', null, 'een einddatum in het verleden wordt geweigerd');
select throws_ok(
  format($$ select public.persoon_recht_geven(%L, 'alles.mogen', 'x') $$, tests.user_id('med@test.nl')),
  'P0002', null, 'een onbekend recht wordt geweigerd');
reset role;

select tests.authenticate_as('med@test.nl');
select ok(private.authorize('projectplan.bekijken'), 'medewerker: heeft het persoonlijke recht direct');
select results_eq(
  $$ select permission_id, via_rol, persoonlijk from public.mijn_rechten() order by permission_id $$,
  $$ values ('app.gebruiken', true, false), ('projectplan.bekijken', false, true) $$,
  'mijn_rechten: rechten met herkomst');
select is((select count(*) from public.user_permissions), 1::bigint, 'medewerker: ziet het eigen persoonlijke recht');
reset role;

select tests.authenticate_as('med2@test.nl');
select is((select count(*) from public.user_permissions), 0::bigint, 'een ander ziet persoonlijke rechten van anderen niet');
reset role;

-- ---------------------------------------------------------------------------
-- Einddatum
-- ---------------------------------------------------------------------------
select tests.authenticate_as('admin1@test.nl');
select lives_ok(
  format($$ select public.persoon_recht_geven(%L, 'projectplan.bekijken', 'Tijdelijk', current_date + 7) $$,
         tests.user_id('med@test.nl')),
  'beheerder: zet een einddatum op een bestaand persoonlijk recht');
select ok(
  exists (select 1 from public.audit_log where actor_id is not null and action = 'rechten.persoon_recht_gewijzigd'),
  'de wijziging staat in de auditlog');
reset role;

update public.user_permissions set geldig_tot = current_date - 1
 where user_id = tests.user_id('med@test.nl');

select tests.authenticate_as('med@test.nl');
select ok(not private.authorize('projectplan.bekijken'), 'een verlopen persoonlijk recht werkt niet meer');
select is((select count(*) from public.mijn_rechten() where permission_id = 'projectplan.bekijken'), 0::bigint,
  'mijn_rechten: een verlopen recht staat er niet in');
reset role;

-- ---------------------------------------------------------------------------
-- Intrekken
-- ---------------------------------------------------------------------------
select tests.authenticate_as('admin1@test.nl');
select lives_ok(
  format($$ select public.persoon_recht_intrekken(%L, 'projectplan.bekijken') $$, tests.user_id('med@test.nl')),
  'beheerder: trekt een persoonlijk recht in');
select is((select count(*) from public.user_permissions), 0::bigint, 'het persoonlijke recht is weg');
select is(
  (select details from public.audit_log where actor_id is not null and action = 'rechten.persoon_recht_ingetrokken'),
  '{"recht": "projectplan.bekijken"}'::jsonb, 'het intrekken staat in de auditlog');
reset role;

-- ---------------------------------------------------------------------------
-- Rechten per rol
-- ---------------------------------------------------------------------------
select tests.authenticate_as('admin1@test.nl');
select lives_ok(
  $$ select public.rol_recht_zetten('medewerker', 'projectplan.bekijken', true) $$,
  'beheerder: geeft een rol een recht');
select is(
  (select details from public.audit_log where actor_id is not null and action = 'rechten.rol_recht_gegeven'),
  '{"rol": "medewerker", "recht": "projectplan.bekijken"}'::jsonb, 'het staat in de auditlog');
select is(
  (select toegekend_door from public.role_permissions where role_id = 'medewerker' and permission_id = 'projectplan.bekijken'),
  tests.user_id('admin1@test.nl'), 'de rol onthoudt wie het recht gaf');
select throws_ok(
  $$ select public.rol_recht_zetten('beheerder', 'werkbelasting.bekijken', true) $$,
  'RB001', 'Je kunt je eigen rol geen rechten geven', 'niemand geeft de eigen rol rechten');
select throws_ok(
  $$ select public.rol_recht_zetten('beheerder', 'rechten.beheren', false) $$,
  'RB003', null, 'de beheerder houdt rechten.beheren');
select lives_ok(
  $$ select public.rol_recht_zetten('beheerder', 'staffel.beheren', false) $$,
  'beheerder: kan de eigen rol wel een recht afnemen');
reset role;

select tests.authenticate_as('med2@test.nl');
select ok(private.authorize('projectplan.bekijken'), 'medewerker: heeft het nieuwe recht van de rol direct');
reset role;

select throws_ok(
  $$ delete from public.role_permissions where role_id = 'beheerder' and permission_id = 'gebruikers.beheren' $$,
  'RB003', null, 'ook buiten de functies om houdt de beheerder gebruikers.beheren');

-- ---------------------------------------------------------------------------
-- Overzichten
-- ---------------------------------------------------------------------------
select tests.authenticate_as('admin2@test.nl');
select is((select count(*) from public.rechten_personen()), 5::bigint, 'beheerder: ziet alle accounts met hun rol');
select ok(
  (select count(*) from public.rechten_historie() where action like 'rechten.%' and actor_id is not null) >= 6,
  'beheerder: ziet de historie van rechten');
reset role;

select * from finish();
rollback;
