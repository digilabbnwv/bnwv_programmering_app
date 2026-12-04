import { formatDatumTijd } from '../beheer/api'
import { beschrijfActie, type AuditRegel } from '../beheer/auditlog'

/**
 * Wijzigingen in rechten en rollen uit de auditlog, nieuwste eerst. Een
 * wijziging zonder naam (actor leeg) kwam niet uit de app maar uit een
 * migratie of het dashboard.
 */
export function Historie({
  regels,
  naam,
  rolNaam,
  rechtNaam,
  leeg = 'Er zijn nog geen wijzigingen vastgelegd.',
}: {
  regels: readonly AuditRegel[]
  naam: (id: string) => string
  rolNaam: (id: string) => string
  rechtNaam: (id: string) => string
  leeg?: string
}) {
  if (regels.length === 0) return <p className="text-neutral-700">{leeg}</p>
  return (
    <ol className="divide-y divide-neutral-100 rounded-card bg-neutral-0 shadow-card">
      {regels.map((r) => {
        const door = r.actor_id ? naam(r.actor_id) : 'Systeem (migratie of dashboard)'
        const betreft = r.target_user_id && r.target_user_id !== r.actor_id ? naam(r.target_user_id) : null
        return (
          <li key={r.id} className="px-4 py-3 md:flex md:items-baseline md:gap-6">
            <time dateTime={r.created_at} className="block shrink-0 text-ui-sm text-neutral-700 md:w-44">
              {formatDatumTijd(r.created_at)}
            </time>
            <p>
              <span className="font-semibold">{beschrijfActie(r, rolNaam, rechtNaam)}</span>{' '}
              <span className="block text-ui-sm text-neutral-700 md:inline md:before:content-['_·_']">
                door {door}
                {betreft && <> · betreft {betreft}</>}
              </span>
            </p>
          </li>
        )
      })}
    </ol>
  )
}
