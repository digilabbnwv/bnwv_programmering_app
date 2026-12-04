import { describe, expect, it } from 'vitest'
import type { AuditRegel } from '../beheer/auditlog'
import type { Persoon, PersoonlijkRecht, Recht, RolRecht } from './api'
import {
  geldigheid,
  historieVanPersoon,
  historieVanRecht,
  historieVanRol,
  houdersVanRecht,
  isVerlopen,
  perOnderdeel,
  rechtenVanPersoon,
  vandaag,
} from './overzicht'

const recht = (id: string, onderdeel = 'Algemeen'): Recht => ({
  id,
  omschrijving: id,
  onderdeel,
  uitleg: '',
  alleen_via_rol: false,
  volgorde: 0,
  vereist: null,
})

const RECHTEN = [recht('app.gebruiken'), recht('werkbelasting.bekijken', 'Werkbelasting'), recht('projectplan.bekijken', 'Projectplanner')]

const ROL_RECHTEN: RolRecht[] = [
  { role_id: 'medewerker', permission_id: 'app.gebruiken', toegekend_door: null, toegekend_op: null },
  { role_id: 'teamleider', permission_id: 'app.gebruiken', toegekend_door: null, toegekend_op: null },
  { role_id: 'teamleider', permission_id: 'werkbelasting.bekijken', toegekend_door: null, toegekend_op: null },
]

const persoonlijk = (user_id: string, permission_id: string, geldig_tot: string | null = null): PersoonlijkRecht => ({
  user_id,
  permission_id,
  reden: 'Test',
  geldig_tot,
  toegekend_door: 'admin',
  toegekend_op: '2026-12-01T10:00:00Z',
})

const persoon = (user_id: string, weergavenaam: string, role_id: string): Persoon => ({
  user_id,
  weergavenaam,
  email: `${user_id}@test.nl`,
  is_active: true,
  role_id,
})

describe('vandaag en isVerlopen', () => {
  it('geeft de Nederlandse datum, ook vlak na middernacht', () => {
    expect(vandaag(new Date('2026-12-04T23:30:00Z'))).toBe('2026-12-05')
  })

  it('telt de einddatum zelf nog mee', () => {
    expect(isVerlopen('2026-12-04', '2026-12-04')).toBe(false)
    expect(isVerlopen('2026-12-03', '2026-12-04')).toBe(true)
    expect(isVerlopen(null, '2026-12-04')).toBe(false)
  })
})

describe('rechtenVanPersoon', () => {
  it('combineert de rol en persoonlijke rechten', () => {
    const r = rechtenVanPersoon(persoon('piet', 'Piet', 'medewerker'), RECHTEN, ROL_RECHTEN, [persoonlijk('piet', 'projectplan.bekijken')], '2026-12-04')
    expect(r.map((x) => [x.recht.id, x.viaRol, x.persoonlijk !== null, x.actief])).toEqual([
      ['app.gebruiken', true, false, true],
      ['projectplan.bekijken', false, true, true],
    ])
  })

  it('toont een verlopen persoonlijk recht, maar niet als actief', () => {
    const [r] = rechtenVanPersoon(
      persoon('piet', 'Piet', 'medewerker'),
      [recht('projectplan.bekijken')],
      ROL_RECHTEN,
      [persoonlijk('piet', 'projectplan.bekijken', '2026-12-01')],
      '2026-12-04',
    )
    expect(r).toMatchObject({ verlopen: true, actief: false })
  })

  it('meldt een vereist recht dat ontbreekt', () => {
    const scholen = { ...recht('scholen.beheren'), vereist: 'werkbelasting.bekijken' }
    const [zonder] = rechtenVanPersoon(persoon('piet', 'Piet', 'medewerker'), [scholen], ROL_RECHTEN, [persoonlijk('piet', 'scholen.beheren')], '2026-12-04')
    expect(zonder?.mistVereist).toBe('werkbelasting.bekijken')
    const [met] = rechtenVanPersoon(persoon('tineke', 'Tineke', 'teamleider'), [scholen], ROL_RECHTEN, [persoonlijk('tineke', 'scholen.beheren')], '2026-12-04')
    expect(met?.mistVereist).toBeNull()
  })

  it('negeert persoonlijke rechten van anderen', () => {
    const r = rechtenVanPersoon(persoon('piet', 'Piet', 'medewerker'), RECHTEN, ROL_RECHTEN, [persoonlijk('anna', 'projectplan.bekijken')], '2026-12-04')
    expect(r.map((x) => x.recht.id)).toEqual(['app.gebruiken'])
  })
})

describe('houdersVanRecht', () => {
  it('noemt de rollen en de personen via rol of persoonlijk, op naam', () => {
    const personen = [persoon('t', 'Tineke', 'teamleider'), persoon('a', 'Anna', 'medewerker'), persoon('b', 'Bart', 'medewerker')]
    const h = houdersVanRecht('werkbelasting.bekijken', personen, ROL_RECHTEN, [persoonlijk('a', 'werkbelasting.bekijken')], '2026-12-04')
    expect(h.rollen).toEqual(['teamleider'])
    expect(h.personen.map((x) => [x.persoon.weergavenaam, x.viaRol, x.persoonlijk !== null])).toEqual([
      ['Anna', false, true],
      ['Tineke', true, false],
    ])
  })
})

describe('perOnderdeel', () => {
  it('groepeert in de volgorde van binnenkomst', () => {
    expect(perOnderdeel(RECHTEN, (r) => r.onderdeel).map(([o, items]) => [o, items.length])).toEqual([
      ['Algemeen', 1],
      ['Werkbelasting', 1],
      ['Projectplanner', 1],
    ])
  })
})

describe('historie', () => {
  const regel = (action: string, details: Record<string, unknown>, target_user_id: string | null = null): AuditRegel => ({
    id: Math.random(),
    created_at: '2026-12-04T10:00:00Z',
    actor_id: 'admin',
    action,
    target_user_id,
    details,
  })
  const historie = [
    regel('rechten.rol_recht_gegeven', { rol: 'teamleider', recht: 'projectplan.bekijken' }),
    regel('rechten.persoon_recht_gegeven', { recht: 'projectplan.bekijken', reden: 'x' }, 'piet'),
    regel('gebruiker.rol_gewijzigd', { van: 'medewerker', naar: 'teamleider' }, 'piet'),
    regel('auth.ingelogd', { methode: 'totp' }, 'piet'),
  ]

  it('filtert per rol, recht en persoon', () => {
    expect(historieVanRol(historie, 'teamleider').map((r) => r.action)).toEqual([
      'rechten.rol_recht_gegeven',
      'gebruiker.rol_gewijzigd',
    ])
    expect(historieVanRecht(historie, 'projectplan.bekijken')).toHaveLength(2)
    expect(historieVanPersoon(historie, 'piet')).toHaveLength(3)
  })
})

describe('geldigheid', () => {
  it('zegt in gewone taal hoe lang een recht geldt', () => {
    expect(geldigheid(null, '2026-12-04')).toBe('Zonder einddatum')
    expect(geldigheid('2026-12-31', '2026-12-04')).toMatch(/^Tot en met 31 dec/)
    expect(geldigheid('2026-12-01', '2026-12-04')).toMatch(/^Verlopen na 1 dec/)
  })
})
