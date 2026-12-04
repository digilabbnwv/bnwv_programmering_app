import { useCallback } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { useRechten } from '../auth/RechtenProvider'
import { Laadstatus } from '../components/Melding'
import { Sectie } from '../components/Sectie'
import { Pagina } from '../layout/Pagina'
import { haalMijnRechten, haalRechten, type MijnRecht, type Recht } from '../rechten/api'
import { geldigheid, perOnderdeel, vandaag } from '../rechten/overzicht'
import { alles, useGegevens } from '../werkbelasting/useGegevens'

/**
 * Mijn rechten (iedereen): wat je mag, in gewone taal, en waar het vandaan komt.
 * De lijst komt uit mijn_rechten(), dus precies wat de database toelaat.
 */
export function MijnRechtenPage() {
  const { client } = useAuth()
  const { rolNaam } = useRechten()
  const laden = useCallback(
    async () => alles<[Recht[], MijnRecht[]]>(await Promise.all([haalRechten(client), haalMijnRechten(client)])),
    [client],
  )
  const { data, fout } = useGegevens(laden)
  const titel = 'Mijn rechten'
  const intro = rolNaam
    ? `Wat je in deze app mag. Je hebt de rol ${rolNaam}; sommige rechten heb je misschien persoonlijk gekregen.`
    : 'Wat je in deze app mag.'

  if (!data) {
    return (
      <Pagina titel={titel} intro={intro}>
        <Laadstatus fout={fout} />
      </Pagina>
    )
  }

  const [rechten, mijn] = data
  const dag = vandaag()
  const regels = mijn.flatMap((m) => {
    const recht = rechten.find((r) => r.id === m.permission_id)
    return recht ? [{ recht, mijn: m }] : []
  })

  return (
    <Pagina titel={titel} intro={intro}>
      {regels.length === 0 && <p>Je hebt op dit moment geen rechten.</p>}
      {perOnderdeel(regels, (r) => r.recht.onderdeel).map(([onderdeel, items]) => (
        <Sectie key={onderdeel} titel={onderdeel}>
          <ul className="divide-y divide-neutral-100 rounded-card bg-neutral-0 shadow-card">
            {items.map(({ recht, mijn: m }) => (
              <li key={recht.id} className="px-5 py-4">
                <p className="font-semibold">{recht.omschrijving}</p>
                <p className="mt-1 max-w-prose text-neutral-700">{recht.uitleg}</p>
                <p className="mt-2 text-ui-sm">
                  {m.via_rol && rolNaam && <span className="block">Via je rol {rolNaam}</span>}
                  {m.persoonlijk && (
                    <span className="block">Persoonlijk gekregen, {geldigheid(m.geldig_tot, dag).toLowerCase()}</span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </Sectie>
      ))}
      <p className="mt-10 max-w-prose text-ui-sm text-neutral-700">
        Mis je iets, of heb je meer rechten dan je nodig hebt? Vraag het aan een beheerder.
      </p>
    </Pagina>
  )
}
