import { useCallback, useId, useState, type ReactNode } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { formatDatumTijd } from '../beheer/api'
import { Button } from '../components/Button'
import { Filterbalk } from '../components/Filterbalk'
import { Laadstatus, Melding } from '../components/Melding'
import { Gegevens, Sectie } from '../components/Sectie'
import { SelectField } from '../components/SelectField'
import { StatusLabel } from '../components/StatusLabel'
import { Tabel } from '../components/Tabel'
import { TextArea } from '../components/TextArea'
import { TextField } from '../components/TextField'
import { Tekstlink } from '../components/Tekstlink'
import { Pagina } from '../layout/Pagina'
import { PAGINAS } from '../layout/paginas'
import { Tabbladen, useTabblad } from '../layout/Tabbladen'
import {
  geefPersoonRecht,
  haalRechtenGegevens,
  isVastRecht,
  trekPersoonRechtIn,
  zetRolRecht,
  type Persoon,
  type PersoonlijkRecht,
  type Recht,
  type RechtenGegevens,
} from '../rechten/api'
import { Historie } from '../rechten/Historie'
import {
  geldigheid,
  historieVanPersoon,
  historieVanRecht,
  historieVanRol,
  houdersVanRecht,
  perOnderdeel,
  rechtenVanPersoon,
  vandaag,
} from '../rechten/overzicht'
import { useGegevens } from '../werkbelasting/useGegevens'
import { FormulierDialoog, ongeldig } from '../werkbelasting/onderdelen'

const PAD = PAGINAS.rechten.pad

/** Gedeelde hulpjes voor de drie tabbladen. */
interface Context {
  g: RechtenGegevens
  /** De ingelogde beheerder. */
  ikId: string | null
  ikRol: string | null
  dag: string
  naam: (userId: string) => string
  rolNaam: (rolId: string) => string
  rechtNaam: (rechtId: string) => string
  herlaad: () => void
}

/**
 * Rollen en rechten (rechten.beheren): per rol welke rechten hij heeft, per
 * persoon de rechten via de rol en persoonlijk, en per recht wie het heeft.
 * Elk tabblad toont ook de wijzigingen uit de auditlog.
 */
export function RechtenPage() {
  const { client, claims } = useAuth()
  const tab = useTabblad(PAGINAS.rechten.tabbladen)
  const laden = useCallback(() => haalRechtenGegevens(client), [client])
  const { data, fout, herlaad } = useGegevens(laden)

  if (tab === null) return <Navigate to={PAD} replace />

  const titel = 'Rollen en rechten'
  const intro =
    'Welke rol en welke persoon wat mag. Rechten geef je bij voorkeur aan een rol; een persoonlijk recht komt daar bovenop, met een reden en eventueel een einddatum.'

  if (!data) {
    return (
      <Pagina titel={titel} intro={intro}>
        <Laadstatus fout={fout} />
      </Pagina>
    )
  }

  const ikId = claims?.sub ?? null
  const ctx: Context = {
    g: data,
    ikId,
    ikRol: data.personen.find((p) => p.user_id === ikId)?.role_id ?? null,
    dag: vandaag(),
    naam: (id) => data.personen.find((p) => p.user_id === id)?.weergavenaam ?? 'Onbekende gebruiker',
    rolNaam: (id) => data.rollen.find((r) => r.id === id)?.naam ?? id,
    rechtNaam: (id) => data.rechten.find((r) => r.id === id)?.omschrijving ?? id,
    herlaad,
  }

  return (
    <Pagina titel={titel} intro={intro}>
      <Tabbladen tabbladen={PAGINAS.rechten.tabbladen} actief={tab} />
      {tab === '' && <PerRol ctx={ctx} />}
      {tab === 'personen' && <PerPersoon ctx={ctx} />}
      {tab === 'rechten' && <PerRecht ctx={ctx} />}
    </Pagina>
  )
}

// -----------------------------------------------------------------------------
// Hulpjes
// -----------------------------------------------------------------------------

/** Keuze uit het adres (?rol=, ?persoon=, ?recht=), zodat links en de terugknop werken. */
function useKeuze(sleutel: string, standaard: string | undefined): [string | undefined, (waarde: string) => void] {
  const [zoek, setZoek] = useSearchParams()
  const zet = (waarde: string) =>
    setZoek(
      (oud) => {
        const nieuw = new URLSearchParams(oud)
        nieuw.set(sleutel, waarde)
        return nieuw
      },
      { replace: true },
    )
  return [zoek.get(sleutel) ?? standaard, zet]
}

const naarRol = (rol: string) => ({ pathname: PAD, search: `?rol=${encodeURIComponent(rol)}` })
const naarPersoon = (userId: string) => ({ pathname: `${PAD}/personen`, search: `?persoon=${encodeURIComponent(userId)}` })
const naarRecht = (recht: string) => ({ pathname: `${PAD}/rechten`, search: `?recht=${encodeURIComponent(recht)}` })

function Toegekend({ door, op, ctx }: { door: string | null; op: string | null; ctx: Context }) {
  if (!op) return <>Bij de inrichting</>
  return (
    <>
      {door ? ctx.naam(door) : 'Systeem'}, {formatDatumTijd(op)}
    </>
  )
}

// -----------------------------------------------------------------------------
// Per rol
// -----------------------------------------------------------------------------

function PerRol({ ctx }: { ctx: Context }) {
  const { client } = useAuth()
  const { g } = ctx
  const [keuze, kies] = useKeuze('rol', g.rollen[0]?.id)
  const rol = g.rollen.find((r) => r.id === keuze) ?? g.rollen[0]
  const [bezig, setBezig] = useState<string | null>(null)
  const [fout, setFout] = useState<string | null>(null)

  if (!rol) return <p>Er zijn geen rollen.</p>
  const eigenRol = rol.id === ctx.ikRol
  const leden = g.personen.filter((p) => p.role_id === rol.id)

  async function zet(recht: Recht, aan: boolean) {
    if (!rol) return
    setBezig(recht.id)
    setFout(null)
    const res = await zetRolRecht(client, rol.id, recht.id, aan)
    setBezig(null)
    if (!res.ok) setFout(res.melding)
    ctx.herlaad()
  }

  return (
    <>
      <Filterbalk>
        <SelectField
          label="Rol"
          className="w-full max-w-sm"
          value={rol.id}
          onChange={(e) => {
            setFout(null)
            kies(e.target.value)
          }}
          opties={g.rollen.map((r) => ({ waarde: r.id, label: r.naam }))}
        />
      </Filterbalk>

      {rol.omschrijving && <p className="mb-8 max-w-prose">{rol.omschrijving}</p>}

      <Sectie titel="Rechten van deze rol">
        {eigenRol && (
          <div className="mb-4">
            <Melding soort="info">
              Dit is je eigen rol. Je kunt er rechten af halen, maar geen rechten aan toevoegen: niemand geeft zichzelf
              rechten. Vraag dat aan een andere beheerder.
            </Melding>
          </div>
        )}
        {fout && (
          <div className="mb-4">
            <Melding soort="fout">{fout}</Melding>
          </div>
        )}
        <div className="space-y-6">
          {perOnderdeel(g.rechten, (r) => r.onderdeel).map(([onderdeel, rechten]) => (
            <fieldset key={onderdeel} className="rounded-card bg-neutral-0 p-5 shadow-card">
              <legend className="float-left mb-3 w-full font-bold">{onderdeel}</legend>
              <ul className="clear-both space-y-4">
                {rechten.map((recht) => {
                  const koppeling = g.rolRechten.find((rr) => rr.role_id === rol.id && rr.permission_id === recht.id)
                  const rolHeeft = (id: string) => g.rolRechten.some((rr) => rr.role_id === rol.id && rr.permission_id === id)
                  const afhankelijk = g.rechten.filter((r) => r.vereist === recht.id && rolHeeft(r.id))
                  const reden = isVastRecht(rol.id, recht.id)
                    ? 'Vast voor de beheerder.'
                    : eigenRol && !koppeling
                      ? 'Niet aan je eigen rol toe te voegen.'
                      : !koppeling && recht.vereist && !rolHeeft(recht.vereist)
                        ? `Geef de rol eerst: ${ctx.rechtNaam(recht.vereist)}.`
                        : koppeling && afhankelijk.length > 0
                          ? `Nodig voor: ${afhankelijk.map((r) => r.omschrijving).join(', ')}.`
                          : null
                  return (
                    <li key={recht.id}>
                      <RechtVinkje
                        recht={recht}
                        aan={!!koppeling}
                        uit={!!reden || bezig !== null}
                        onWissel={(aan) => void zet(recht, aan)}
                        rechtNaam={ctx.rechtNaam}
                        extra={
                          <>
                            {reden && <span className="block">{reden}</span>}
                            {koppeling && (
                              <span className="block">
                                Gegeven: <Toegekend door={koppeling.toegekend_door} op={koppeling.toegekend_op} ctx={ctx} />
                              </span>
                            )}
                          </>
                        }
                      />
                    </li>
                  )
                })}
              </ul>
            </fieldset>
          ))}
        </div>
      </Sectie>

      <Sectie titel={`Personen met de rol ${rol.naam}`}>
        <Tabel<Persoon>
          bijschrift={`Personen met de rol ${rol.naam}`}
          rijen={leden}
          sleutel={(p) => p.user_id}
          leeg="Niemand heeft deze rol."
          kolommen={[
            { kop: 'Naam', inhoud: (p) => <Tekstlink licht to={naarPersoon(p.user_id)}>{p.weergavenaam}</Tekstlink>, sorteer: (p) => p.weergavenaam },
            { kop: 'E-mailadres', inhoud: (p) => p.email },
            { kop: 'Status', inhoud: (p) => (p.is_active ? 'Actief' : 'Inactief') },
          ]}
        />
      </Sectie>

      <Sectie titel="Wijzigingen">
        <Historie regels={historieVanRol(g.historie, rol.id)} naam={ctx.naam} rolNaam={ctx.rolNaam} rechtNaam={ctx.rechtNaam} />
      </Sectie>
    </>
  )
}

/** Vinkje voor een recht met de uitleg eronder, gekoppeld via aria-describedby. */
function RechtVinkje({
  recht,
  aan,
  uit,
  onWissel,
  extra,
  rechtNaam,
}: {
  recht: Recht
  aan: boolean
  uit: boolean
  onWissel: (aan: boolean) => void
  extra?: ReactNode
  rechtNaam: (id: string) => string
}) {
  const id = useId()
  return (
    <div className="flex items-start gap-3">
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 size-5 shrink-0 accent-anthracite"
        checked={aan}
        disabled={uit}
        aria-describedby={`${id}-uitleg`}
        onChange={(e) => onWissel(e.target.checked)}
      />
      <div>
        <label htmlFor={id} className="font-semibold">
          {recht.omschrijving}
        </label>
        <p id={`${id}-uitleg`} className="mt-1 max-w-prose text-ui-sm text-neutral-700">
          {recht.uitleg}
          {recht.alleen_via_rol && <span className="block">Alleen via een rol te geven.</span>}
          {recht.vereist && <span className="block">Vereist: {rechtNaam(recht.vereist)}.</span>}
          {extra}
        </p>
      </div>
    </div>
  )
}

// -----------------------------------------------------------------------------
// Per persoon
// -----------------------------------------------------------------------------

type PersoonDialoog = { soort: 'geven'; bestaand: PersoonlijkRecht | null } | { soort: 'intrekken'; bestaand: PersoonlijkRecht }

function PerPersoon({ ctx }: { ctx: Context }) {
  const { g, dag } = ctx
  const [keuze, kies] = useKeuze('persoon', g.personen[0]?.user_id)
  const persoon = g.personen.find((p) => p.user_id === keuze) ?? g.personen[0]
  const [dialoog, setDialoog] = useState<PersoonDialoog | null>(null)

  if (!persoon) return <p>Er zijn nog geen accounts.</p>
  const zelf = persoon.user_id === ctx.ikId
  const rechten = rechtenVanPersoon(persoon, g.rechten, g.rolRechten, g.persoonlijk, dag)

  return (
    <>
      <Filterbalk>
        <SelectField
          label="Persoon"
          className="w-full max-w-sm"
          value={persoon.user_id}
          onChange={(e) => kies(e.target.value)}
          opties={g.personen.map((p) => ({ waarde: p.user_id, label: p.is_active ? p.weergavenaam : `${p.weergavenaam} (inactief)` }))}
        />
      </Filterbalk>

      <Gegevens
        regels={[
          ['E-mailadres', persoon.email],
          ['Rol', persoon.role_id ? <Tekstlink to={naarRol(persoon.role_id)}>{ctx.rolNaam(persoon.role_id)}</Tekstlink> : 'Geen rol'],
          [
            'Status',
            persoon.is_active ? 'Actief' : <StatusLabel soort="let-op">Inactief: heeft nu geen enkel recht</StatusLabel>,
          ],
        ]}
      />

      <Sectie
        titel="Rechten"
        acties={
          !zelf && (
            <Button variant="secundair" onClick={() => setDialoog({ soort: 'geven', bestaand: null })}>
              Persoonlijk recht geven
            </Button>
          )
        }
      >
        {zelf && (
          <div className="mb-4">
            <Melding soort="info">Dit ben je zelf. Je kunt jezelf geen rechten geven; vraag dat aan een andere beheerder.</Melding>
          </div>
        )}
        <Tabel
          bijschrift={`Rechten van ${persoon.weergavenaam}`}
          rijen={rechten}
          sleutel={(r) => r.recht.id}
          leeg="Deze persoon heeft geen rechten."
          kolommen={[
            {
              kop: 'Recht',
              inhoud: (r) => (
                <>
                  <Tekstlink licht to={naarRecht(r.recht.id)}>{r.recht.omschrijving}</Tekstlink>
                  <span className="mt-1 block max-w-prose text-ui-sm text-neutral-700">{r.recht.uitleg}</span>
                  {r.mistVereist && (
                    <span className="mt-2 block">
                      <StatusLabel soort="let-op">Werkt niet volledig zonder {ctx.rechtNaam(r.mistVereist)}</StatusLabel>
                    </span>
                  )}
                </>
              ),
            },
            { kop: 'Onderdeel', inhoud: (r) => r.recht.onderdeel, sorteer: (r) => r.recht.onderdeel },
            {
              kop: 'Herkomst',
              inhoud: (r) => (
                <>
                  {r.viaRol && persoon.role_id && <span className="block">Via de rol {ctx.rolNaam(persoon.role_id)}</span>}
                  {r.persoonlijk && (
                    <span className="block">
                      Persoonlijk, {geldigheid(r.persoonlijk.geldig_tot, dag).toLowerCase()}
                      {r.verlopen && (
                        <>
                          {' '}
                          <StatusLabel soort="let-op">Verlopen</StatusLabel>
                        </>
                      )}
                    </span>
                  )}
                </>
              ),
            },
            {
              kop: 'Gegeven',
              inhoud: (r) =>
                r.persoonlijk ? (
                  <span className="text-ui-sm">
                    <Toegekend door={r.persoonlijk.toegekend_door} op={r.persoonlijk.toegekend_op} ctx={ctx} />
                    <span className="block text-neutral-700">Reden: {r.persoonlijk.reden}</span>
                  </span>
                ) : (
                  ''
                ),
            },
          ]}
          acties={
            zelf
              ? undefined
              : (r) =>
                  r.persoonlijk && (
                    <>
                      <Button variant="link" onClick={() => setDialoog({ soort: 'geven', bestaand: r.persoonlijk })}>
                        Wijzigen<span className="sr-only"> {r.recht.omschrijving}</span>
                      </Button>
                      <Button variant="link" onClick={() => r.persoonlijk && setDialoog({ soort: 'intrekken', bestaand: r.persoonlijk })}>
                        Intrekken<span className="sr-only"> {r.recht.omschrijving}</span>
                      </Button>
                    </>
                  )
          }
        />
      </Sectie>

      <Sectie titel="Wijzigingen">
        <Historie
          regels={historieVanPersoon(g.historie, persoon.user_id)}
          naam={ctx.naam}
          rolNaam={ctx.rolNaam}
          rechtNaam={ctx.rechtNaam}
        />
      </Sectie>

      {dialoog?.soort === 'geven' && (
        <RechtGevenDialoog persoon={persoon} bestaand={dialoog.bestaand} ctx={ctx} onSluiten={() => setDialoog(null)} />
      )}
      {dialoog?.soort === 'intrekken' && (
        <IntrekkenDialoog persoon={persoon} bestaand={dialoog.bestaand} ctx={ctx} onSluiten={() => setDialoog(null)} />
      )}
    </>
  )
}

function RechtGevenDialoog({
  persoon,
  bestaand,
  ctx,
  onSluiten,
}: {
  persoon: Persoon
  bestaand: PersoonlijkRecht | null
  ctx: Context
  onSluiten: () => void
}) {
  const { client } = useAuth()
  const { g, dag } = ctx
  const heeft = rechtenVanPersoon(persoon, g.rechten, g.rolRechten, g.persoonlijk, dag)
  // Te geven: niet alleen via een rol, en nog niet via de rol of persoonlijk.
  const heeftActief = (id: string) => heeft.some((h) => h.recht.id === id && h.actief)
  const keuzes = g.rechten.filter(
    (r) =>
      !r.alleen_via_rol &&
      !heeft.some((h) => h.recht.id === r.id && (h.viaRol || h.persoonlijk)) &&
      (!r.vereist || heeftActief(r.vereist)),
  )
  const [recht, setRecht] = useState(bestaand?.permission_id ?? keuzes[0]?.id ?? '')
  const [reden, setReden] = useState(bestaand?.reden ?? '')
  const [tot, setTot] = useState(bestaand?.geldig_tot ?? '')

  return (
    <FormulierDialoog
      titel={bestaand ? 'Persoonlijk recht wijzigen' : 'Persoonlijk recht geven'}
      opslaanLabel={bestaand ? 'Opslaan' : 'Recht geven'}
      onSluiten={onSluiten}
      onGelukt={ctx.herlaad}
      onOpslaan={() => {
        if (!recht) return ongeldig('Kies een recht.')
        if (!reden.trim()) return ongeldig('Vul een reden in.')
        if (tot && tot < dag) return ongeldig('De einddatum ligt in het verleden.')
        return geefPersoonRecht(client, persoon.user_id, recht, reden.trim(), tot || null)
      }}
    >
      <p>
        Voor <strong>{persoon.weergavenaam}</strong>
        {persoon.role_id && <>, bovenop de rol {ctx.rolNaam(persoon.role_id)}</>}.
      </p>
      {bestaand ? (
        <p>
          Recht: <strong>{ctx.rechtNaam(bestaand.permission_id)}</strong>
        </p>
      ) : keuzes.length === 0 ? (
        <Melding soort="info">Deze persoon heeft al alle rechten die je persoonlijk kunt geven.</Melding>
      ) : (
        <>
          <SelectField
            label="Recht"
            value={recht}
            onChange={(e) => setRecht(e.target.value)}
            opties={keuzes.map((r) => ({ waarde: r.id, label: `${r.onderdeel}: ${r.omschrijving}` }))}
          />
          <p className="text-ui-sm text-neutral-700">{g.rechten.find((r) => r.id === recht)?.uitleg}</p>
          <p className="text-ui-sm text-neutral-700">
            Een recht dat een ander recht vereist (bijvoorbeeld Scholen beheren vereist Werkbelasting van het hele team
            bekijken), staat hier pas tussen als de persoon dat andere recht heeft.
          </p>
        </>
      )}
      <TextArea
        label="Reden"
        hint="Waarom krijgt deze persoon dit recht? Dit komt in de auditlog."
        value={reden}
        maxLength={500}
        onChange={(e) => setReden(e.target.value)}
      />
      <TextField
        label="Geldig tot en met (optioneel)"
        hint="Leeg laten: zonder einddatum. Na deze dag werkt het recht niet meer."
        type="date"
        min={dag}
        value={tot}
        onChange={(e) => setTot(e.target.value)}
      />
    </FormulierDialoog>
  )
}

function IntrekkenDialoog({
  persoon,
  bestaand,
  ctx,
  onSluiten,
}: {
  persoon: Persoon
  bestaand: PersoonlijkRecht
  ctx: Context
  onSluiten: () => void
}) {
  const { client } = useAuth()
  return (
    <FormulierDialoog
      titel="Persoonlijk recht intrekken"
      opslaanLabel="Intrekken"
      bezigLabel="Bezig met intrekken…"
      onSluiten={onSluiten}
      onGelukt={ctx.herlaad}
      onOpslaan={() => trekPersoonRechtIn(client, persoon.user_id, bestaand.permission_id)}
    >
      <p>
        <strong>{persoon.weergavenaam}</strong> verliest het persoonlijke recht{' '}
        <strong>{ctx.rechtNaam(bestaand.permission_id)}</strong>. Heeft de rol dit recht ook, dan blijft het via de rol
        bestaan. Het intrekken komt in de auditlog.
      </p>
    </FormulierDialoog>
  )
}

// -----------------------------------------------------------------------------
// Per recht
// -----------------------------------------------------------------------------

function PerRecht({ ctx }: { ctx: Context }) {
  const { g, dag } = ctx
  const [keuze, kies] = useKeuze('recht', g.rechten[0]?.id)
  const recht = g.rechten.find((r) => r.id === keuze) ?? g.rechten[0]

  if (!recht) return <p>Er zijn geen rechten.</p>
  const { rollen, personen } = houdersVanRecht(recht.id, g.personen, g.rolRechten, g.persoonlijk, dag)

  return (
    <>
      <Filterbalk>
        <SelectField
          label="Recht"
          className="w-full max-w-xl"
          value={recht.id}
          onChange={(e) => kies(e.target.value)}
          opties={g.rechten.map((r) => ({ waarde: r.id, label: `${r.onderdeel}: ${r.omschrijving}` }))}
        />
      </Filterbalk>

      <div className="mb-8 max-w-prose space-y-2">
        <p>{recht.uitleg}</p>
        <p className="text-ui-sm text-neutral-700">
          Technische naam: <code>{recht.id}</code>
          {recht.alleen_via_rol && ' · Alleen via een rol te geven'}
          {recht.vereist && ` · Vereist: ${ctx.rechtNaam(recht.vereist)}`}
        </p>
      </div>

      <Sectie titel="Rollen met dit recht">
        {rollen.length === 0 ? (
          <p className="text-neutral-700">Geen enkele rol heeft dit recht.</p>
        ) : (
          <ul className="flex flex-wrap gap-x-6 gap-y-2">
            {g.rollen
              .filter((r) => rollen.includes(r.id))
              .map((r) => (
                <li key={r.id}>
                  <Tekstlink to={naarRol(r.id)}>{r.naam}</Tekstlink>
                </li>
              ))}
          </ul>
        )}
      </Sectie>

      <Sectie titel="Personen met dit recht">
        <Tabel
          bijschrift={`Personen met het recht ${recht.omschrijving}`}
          rijen={personen}
          sleutel={(h) => h.persoon.user_id}
          leeg="Niemand heeft dit recht."
          kolommen={[
            {
              kop: 'Naam',
              inhoud: (h) => <Tekstlink licht to={naarPersoon(h.persoon.user_id)}>{h.persoon.weergavenaam}</Tekstlink>,
              sorteer: (h) => h.persoon.weergavenaam,
            },
            { kop: 'Rol', inhoud: (h) => (h.persoon.role_id ? ctx.rolNaam(h.persoon.role_id) : 'Geen rol') },
            {
              kop: 'Herkomst',
              inhoud: (h) => (
                <>
                  {h.viaRol && <span className="block">Via de rol</span>}
                  {h.persoonlijk && (
                    <span className="block">
                      Persoonlijk, {geldigheid(h.persoonlijk.geldig_tot, dag).toLowerCase()}
                      <span className="block text-ui-sm text-neutral-700">Reden: {h.persoonlijk.reden}</span>
                    </span>
                  )}
                </>
              ),
            },
            {
              kop: 'Status',
              inhoud: (h) =>
                !h.persoon.is_active ? 'Inactief' : h.verlopen && !h.viaRol ? 'Verlopen' : 'Actief',
            },
          ]}
        />
      </Sectie>

      <Sectie titel="Wijzigingen">
        <Historie regels={historieVanRecht(g.historie, recht.id)} naam={ctx.naam} rolNaam={ctx.rolNaam} rechtNaam={ctx.rechtNaam} />
      </Sectie>
    </>
  )
}
