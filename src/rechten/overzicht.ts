import type { AuditRegel } from '../beheer/auditlog'
import type { Persoon, PersoonlijkRecht, Recht, RolRecht } from './api'

/**
 * De overzichten van Rollen en rechten, uit de ruwe tabellen: wie heeft welk
 * recht en waarom. Zelfde regels als private.authorize(): een recht via de rol,
 * of een persoonlijk recht dat nog niet verlopen is.
 */

/** Vandaag in Nederland als jjjj-mm-dd, zoals de database de einddatum vergelijkt. */
export function vandaag(nu: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(nu)
}

/** Is een persoonlijk recht verlopen? De einddatum telt nog mee. */
export function isVerlopen(geldigTot: string | null, dag: string): boolean {
  return geldigTot !== null && geldigTot < dag
}

export interface RechtVanPersoon {
  recht: Recht
  viaRol: boolean
  persoonlijk: PersoonlijkRecht | null
  /** Het persoonlijke recht is verlopen; zonder rol heeft de persoon het recht dan niet. */
  verlopen: boolean
  /** Heeft de persoon het recht nu echt (via de rol of een geldig persoonlijk recht)? */
  actief: boolean
  /** Het vereiste recht dat de persoon mist (bijv. na een rolwijziging), of null. */
  mistVereist: string | null
}

/**
 * Alle rechten van een persoon: via de rol en persoonlijk, ook verlopen
 * persoonlijke rechten (voor de audit). Op volgorde van de rechten.
 */
export function rechtenVanPersoon(
  persoon: Pick<Persoon, 'user_id' | 'role_id'>,
  rechten: readonly Recht[],
  rolRechten: readonly RolRecht[],
  persoonlijk: readonly PersoonlijkRecht[],
  dag: string,
): RechtVanPersoon[] {
  const heeft = (rechtId: string) =>
    rolRechten.some((rr) => rr.role_id === persoon.role_id && rr.permission_id === rechtId) ||
    persoonlijk.some((p) => p.user_id === persoon.user_id && p.permission_id === rechtId && !isVerlopen(p.geldig_tot, dag))
  return rechten.flatMap((recht) => {
    const viaRol = rolRechten.some((rr) => rr.role_id === persoon.role_id && rr.permission_id === recht.id)
    const eigen = persoonlijk.find((p) => p.user_id === persoon.user_id && p.permission_id === recht.id) ?? null
    if (!viaRol && !eigen) return []
    const verlopen = eigen ? isVerlopen(eigen.geldig_tot, dag) : false
    const actief = viaRol || (eigen !== null && !verlopen)
    const mistVereist = actief && recht.vereist && !heeft(recht.vereist) ? recht.vereist : null
    return [{ recht, viaRol, persoonlijk: eigen, verlopen, actief, mistVereist }]
  })
}

export interface HouderVanRecht {
  persoon: Persoon
  viaRol: boolean
  persoonlijk: PersoonlijkRecht | null
  verlopen: boolean
}

/** De rollen en personen met een recht; personen op naam. */
export function houdersVanRecht(
  rechtId: string,
  personen: readonly Persoon[],
  rolRechten: readonly RolRecht[],
  persoonlijk: readonly PersoonlijkRecht[],
  dag: string,
): { rollen: string[]; personen: HouderVanRecht[] } {
  const rollen = rolRechten.filter((rr) => rr.permission_id === rechtId).map((rr) => rr.role_id)
  const houders = personen.flatMap((persoon) => {
    const viaRol = persoon.role_id !== null && rollen.includes(persoon.role_id)
    const eigen = persoonlijk.find((p) => p.user_id === persoon.user_id && p.permission_id === rechtId) ?? null
    if (!viaRol && !eigen) return []
    return [{ persoon, viaRol, persoonlijk: eigen, verlopen: eigen ? isVerlopen(eigen.geldig_tot, dag) : false }]
  })
  houders.sort((a, b) => a.persoon.weergavenaam.localeCompare(b.persoon.weergavenaam, 'nl'))
  return { rollen, personen: houders }
}

/** Rechten gegroepeerd per onderdeel, in de volgorde van de rechten. */
export function perOnderdeel<T>(items: readonly T[], onderdeel: (item: T) => string): [string, T[]][] {
  const groepen = new Map<string, T[]>()
  for (const item of items) {
    const sleutel = onderdeel(item)
    groepen.set(sleutel, [...(groepen.get(sleutel) ?? []), item])
  }
  return [...groepen]
}

const tekst = (waarde: unknown) => (typeof waarde === 'string' ? waarde : '')

/** De regels uit de historie die over een rol gaan: rechten van de rol en wie de rol kreeg of verloor. */
export function historieVanRol(historie: readonly AuditRegel[], rol: string): AuditRegel[] {
  return historie.filter((r) => {
    const d = r.details
    if (r.action.startsWith('rechten.rol_')) return tekst(d.rol) === rol
    if (r.action === 'gebruiker.rol_gewijzigd') return tekst(d.van) === rol || tekst(d.naar) === rol
    if (r.action === 'gebruiker.aangemaakt') return tekst(d.rol) === rol
    return false
  })
}

/** De regels uit de historie die over een recht gaan. */
export function historieVanRecht(historie: readonly AuditRegel[], recht: string): AuditRegel[] {
  return historie.filter((r) => r.action.startsWith('rechten.') && tekst(r.details.recht) === recht)
}

/** De regels uit de historie die over een persoon gaan: persoonlijke rechten en rolwijzigingen. */
export function historieVanPersoon(historie: readonly AuditRegel[], userId: string): AuditRegel[] {
  return historie.filter((r) => r.target_user_id === userId)
}

const datum = new Intl.DateTimeFormat('nl-NL', { dateStyle: 'medium' })

/** "12 dec 2026" uit jjjj-mm-dd. */
export function formatDatum(waarde: string): string {
  const [j = 0, m = 1, d = 1] = waarde.split('-').map(Number)
  return datum.format(new Date(j, m - 1, d))
}

/** Hoe lang een persoonlijk recht geldt, in gewone taal. */
export function geldigheid(geldigTot: string | null, dag: string): string {
  if (geldigTot === null) return 'Zonder einddatum'
  return isVerlopen(geldigTot, dag) ? `Verlopen na ${formatDatum(geldigTot)}` : `Tot en met ${formatDatum(geldigTot)}`
}
