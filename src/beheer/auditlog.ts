/** Een rij uit public.audit_log. */
export interface AuditRegel {
  id: number
  created_at: string
  actor_id: string | null
  action: string
  target_user_id: string | null
  details: Record<string, unknown>
}

const ACTIES: Record<string, string> = {
  'auth.ingelogd': 'Ingelogd',
  'auth.wachtwoord_gewijzigd': 'Eigen wachtwoord gekozen',
  'gebruiker.aangemaakt': 'Gebruiker aangemaakt',
  'gebruiker.rol_gewijzigd': 'Rol gewijzigd',
  'gebruiker.geactiveerd': 'Account geactiveerd',
  'gebruiker.gedeactiveerd': 'Account gedeactiveerd',
  'gebruiker.wachtwoord_gereset': 'Wachtwoord gereset',
  'gebruiker.2fa_gereset': 'Tweestapsverificatie gereset',
  'rechten.rol_recht_gegeven': 'Recht aan rol gegeven',
  'rechten.rol_recht_ingetrokken': 'Recht van rol ingetrokken',
  'rechten.persoon_recht_gegeven': 'Persoonlijk recht gegeven',
  'rechten.persoon_recht_gewijzigd': 'Persoonlijk recht gewijzigd',
  'rechten.persoon_recht_ingetrokken': 'Persoonlijk recht ingetrokken',
}

const METHODES: Record<string, string> = {
  password: 'met wachtwoord',
  totp: 'met code uit de app',
}

const tekst = (waarde: unknown) => (typeof waarde === 'string' ? waarde : '')

/** "tot en met 31-12-2026" of "zonder einddatum", uit jjjj-mm-dd. */
function totEnMet(waarde: unknown): string {
  const [j, m, d] = tekst(waarde).split('-')
  return j && m && d ? `tot en met ${d}-${m}-${j}` : 'zonder einddatum'
}

/**
 * Leesbare omschrijving van een regel, bijv. "Rol gewijzigd: Medewerker → Teamleider".
 * rechtNaam maakt van een recht (bijv. projectplan.bekijken) een leesbare naam.
 */
export function beschrijfActie(
  regel: Pick<AuditRegel, 'action' | 'details'>,
  rolNaam: (id: string) => string,
  rechtNaam: (id: string) => string = (id) => id,
): string {
  const label = ACTIES[regel.action] ?? regel.action
  const d = regel.details
  switch (regel.action) {
    case 'rechten.rol_recht_gegeven':
    case 'rechten.rol_recht_ingetrokken':
      return tekst(d.rol) && tekst(d.recht) ? `${label}: ${rechtNaam(tekst(d.recht))} (${rolNaam(tekst(d.rol))})` : label
    case 'rechten.persoon_recht_gegeven':
    case 'rechten.persoon_recht_gewijzigd': {
      if (!tekst(d.recht)) return label
      const reden = tekst(d.reden) ? `, reden: ${tekst(d.reden)}` : ''
      return `${label}: ${rechtNaam(tekst(d.recht))}, ${totEnMet(d.geldig_tot)}${reden}`
    }
    case 'rechten.persoon_recht_ingetrokken':
      return tekst(d.recht) ? `${label}: ${rechtNaam(tekst(d.recht))}` : label
    case 'auth.ingelogd': {
      const methode = METHODES[tekst(d.methode)]
      return methode ? `${label} ${methode}` : label
    }
    case 'gebruiker.aangemaakt':
      return tekst(d.rol) ? `${label} als ${rolNaam(tekst(d.rol))}` : label
    case 'gebruiker.rol_gewijzigd':
      return tekst(d.van) && tekst(d.naar)
        ? `${label}: ${rolNaam(tekst(d.van))} → ${rolNaam(tekst(d.naar))}`
        : label
    default:
      return label
  }
}
