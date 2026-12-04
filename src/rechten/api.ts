import type { SupabaseClient } from '@supabase/supabase-js'
import type { AuditRegel } from '../beheer/auditlog'
import { foutmelding, type Resultaat } from '../werkbelasting/api'

/**
 * Rechtenbeheer (supabase/migrations/20261204120000_rechtenbeheer.sql). Welke
 * rechten en rollen er zijn, staat in de code; hier kies je welke rol welk
 * recht heeft en welke persoon een extra recht krijgt.
 */

/** Een rij uit public.permissions. */
export interface Recht {
  id: string
  omschrijving: string
  onderdeel: string
  uitleg: string
  alleen_via_rol: boolean
  volgorde: number
  /** Recht dat eerst nodig is, bijv. werkbelasting.bekijken voor scholen.beheren. */
  vereist: string | null
}

/** Een rij uit public.roles. */
export interface RolInfo {
  id: string
  naam: string
  omschrijving: string
  volgorde: number
}

/** Een rij uit public.role_permissions. Zonder toegekend_op: uit de inrichting. */
export interface RolRecht {
  role_id: string
  permission_id: string
  toegekend_door: string | null
  toegekend_op: string | null
}

/** Een rij uit public.user_permissions. */
export interface PersoonlijkRecht {
  user_id: string
  permission_id: string
  reden: string
  /** Tot en met deze dag (jjjj-mm-dd); null is zonder einddatum. */
  geldig_tot: string | null
  toegekend_door: string | null
  toegekend_op: string
}

/** Een rij uit public.rechten_personen(). */
export interface Persoon {
  user_id: string
  weergavenaam: string
  email: string
  is_active: boolean
  role_id: string | null
}

/** Een rij uit public.mijn_rechten(). */
export interface MijnRecht {
  permission_id: string
  via_rol: boolean
  persoonlijk: boolean
  geldig_tot: string | null
}

export interface RechtenGegevens {
  rechten: Recht[]
  rollen: RolInfo[]
  rolRechten: RolRecht[]
  persoonlijk: PersoonlijkRecht[]
  personen: Persoon[]
  historie: AuditRegel[]
}

/** Rechten die de beheerder altijd houdt (trigger bewaak_rol_rechten). */
export const VASTE_BEHEERDERSRECHTEN: readonly string[] = ['app.gebruiken', 'gebruikers.beheren', 'rechten.beheren']

export function isVastRecht(rol: string, recht: string): boolean {
  return rol === 'beheerder' && VASTE_BEHEERDERSRECHTEN.includes(recht)
}

const LADEN = 'Laden lukt nu niet. Probeer het later opnieuw.'

export async function haalRechten(client: SupabaseClient): Promise<Resultaat<Recht[]>> {
  const { data, error } = await client
    .from('permissions')
    .select('id, omschrijving, onderdeel, uitleg, alleen_via_rol, volgorde, vereist')
    .order('volgorde')
  if (error) return { ok: false, melding: LADEN }
  return { ok: true, data: (data ?? []) as Recht[] }
}

/** Alles voor de pagina Rollen en rechten (rechten.beheren). */
export async function haalRechtenGegevens(client: SupabaseClient): Promise<Resultaat<RechtenGegevens>> {
  const [rechten, rollen, rolRechten, persoonlijk, personen, historie] = await Promise.all([
    haalRechten(client),
    client.from('roles').select('id, naam, omschrijving, volgorde').order('volgorde'),
    client.from('role_permissions').select('role_id, permission_id, toegekend_door, toegekend_op'),
    client.from('user_permissions').select('user_id, permission_id, reden, geldig_tot, toegekend_door, toegekend_op'),
    client.rpc('rechten_personen'),
    client.rpc('rechten_historie'),
  ])
  if (!rechten.ok) return rechten
  if (rollen.error || rolRechten.error || persoonlijk.error || personen.error || historie.error) {
    return { ok: false, melding: LADEN }
  }
  return {
    ok: true,
    data: {
      rechten: rechten.data,
      rollen: (rollen.data ?? []) as RolInfo[],
      rolRechten: (rolRechten.data ?? []) as RolRecht[],
      persoonlijk: (persoonlijk.data ?? []) as PersoonlijkRecht[],
      personen: (personen.data ?? []) as Persoon[],
      historie: (historie.data ?? []) as AuditRegel[],
    },
  }
}

export async function haalMijnRechten(client: SupabaseClient): Promise<Resultaat<MijnRecht[]>> {
  const { data, error } = await client.rpc('mijn_rechten')
  if (error) return { ok: false, melding: LADEN }
  return { ok: true, data: (data ?? []) as MijnRecht[] }
}

const MELDINGEN: Record<string, string> = {
  '42501': 'Je hebt geen rechten om rechten te beheren.',
  RB001: 'Je kunt jezelf geen rechten geven, ook niet via je eigen rol. Vraag een andere beheerder.',
  RB002: 'Dit recht kan alleen via een rol worden gegeven.',
  RB003: 'De beheerder houdt altijd de rechten voor gebruikers- en rechtenbeheer.',
  RB004: 'Vul een reden in.',
  RB005: 'De einddatum ligt in het verleden.',
  RB006: 'Dit recht vereist een ander recht. Geef dat eerst.',
  RB007: 'Dit recht is nog nodig voor een ander recht. Haal dat eerst weg.',
  P0002: 'Deze persoon of dit recht bestaat niet meer. Ververs de pagina.',
}

async function voer(client: SupabaseClient, functie: string, args: Record<string, unknown>): Promise<Resultaat<null>> {
  const { error } = await client.rpc(functie, args)
  if (error) return { ok: false, melding: foutmelding(error.code, MELDINGEN) }
  return { ok: true, data: null }
}

export function zetRolRecht(client: SupabaseClient, rol: string, recht: string, aan: boolean) {
  return voer(client, 'rol_recht_zetten', { p_rol: rol, p_recht: recht, p_aan: aan })
}

export function geefPersoonRecht(
  client: SupabaseClient,
  userId: string,
  recht: string,
  reden: string,
  geldigTot: string | null,
) {
  return voer(client, 'persoon_recht_geven', {
    p_user: userId,
    p_recht: recht,
    p_reden: reden,
    p_geldig_tot: geldigTot,
  })
}

export function trekPersoonRechtIn(client: SupabaseClient, userId: string, recht: string) {
  return voer(client, 'persoon_recht_intrekken', { p_user: userId, p_recht: recht })
}
