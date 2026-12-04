import { useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '../components/Button'
import { Dialoog } from '../components/Dialoog'
import { Melding } from '../components/Melding'
import type { Resultaat } from './api'
import { InfoPopover, LetOpIcoon } from '../components/InfoPopover'
import { formatMoment, type DuoTelling } from './duo'

/**
 * Dialoog met een formulier. onOpslaan controleert de invoer (geeft dan een
 * melding terug) of slaat op. Bij succes sluit de dialoog en volgt onGelukt.
 */
export function FormulierDialoog({
  titel,
  opslaanLabel = 'Opslaan',
  bezigLabel = 'Bezig met opslaan…',
  onOpslaan,
  onSluiten,
  onGelukt,
  children,
}: {
  titel: string
  opslaanLabel?: string
  bezigLabel?: string
  onOpslaan: () => Promise<Resultaat<unknown>> | Resultaat<unknown>
  onSluiten: () => void
  onGelukt: () => void
  children: ReactNode
}) {
  const [fout, setFout] = useState<string | null>(null)
  const [bezig, setBezig] = useState(false)

  async function opVersturen(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBezig(true)
    setFout(null)
    const res = await onOpslaan()
    setBezig(false)
    if (!res.ok) {
      setFout(res.melding)
      return
    }
    onGelukt()
    onSluiten()
  }

  return (
    <Dialoog titel={titel} onSluiten={onSluiten}>
      <form onSubmit={opVersturen} noValidate className="space-y-5">
        {fout && <Melding soort="fout">{fout}</Melding>}
        {children}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={bezig}>
            {bezig ? bezigLabel : opslaanLabel}
          </Button>
          <Button variant="secundair" onClick={onSluiten}>
            Annuleren
          </Button>
        </div>
      </form>
    </Dialoog>
  )
}

/** Vraagt om bevestiging voordat iets verwijderd wordt. */
export function VerwijderDialoog({
  wat,
  toelichting,
  onVerwijderen,
  onSluiten,
  onGelukt,
}: {
  wat: string
  toelichting?: string
  onVerwijderen: () => Promise<Resultaat<unknown>>
  onSluiten: () => void
  onGelukt: () => void
}) {
  return (
    <FormulierDialoog
      titel={`${wat} verwijderen`}
      opslaanLabel="Verwijderen"
      onOpslaan={onVerwijderen}
      onSluiten={onSluiten}
      onGelukt={onGelukt}
    >
      <p>Weet je het zeker? Dit kan niet ongedaan worden gemaakt.</p>
      {toelichting && <p className="text-ui-sm text-neutral-700">{toelichting}</p>}
    </FormulierDialoog>
  )
}

/** Fout bij ongeldige invoer, zonder de database aan te roepen. */
export function ongeldig(melding: string): Resultaat<never> {
  return { ok: false, melding }
}

/** Label bij een leerlingaantal dat van het vorige jaar is overgenomen en nog niet is bijgewerkt. */
export function Overgenomen({ jaar }: { jaar: number }) {
  return (
    <span className="inline-block rounded-pill bg-neutral-100 px-2 py-0.5 text-ui-xs font-semibold text-neutral-700">
      overgenomen<span className="sr-only"> van {jaar}, nog niet bijgewerkt</span>
    </span>
  )
}

/**
 * Leerlingaantal in een tabelcel. Het getal blijft rechts uitgelijnd; een label
 * "overgenomen" en het uitroepteken bij een afwijking van DUO staan ervóór.
 */
export function Leerlingaantal({
  aantal,
  overgenomenVan,
  afwijking,
}: {
  aantal: number
  /** Het jaar waarvan het aantal is overgenomen, als het nog niet is bijgewerkt. */
  overgenomenVan?: number
  afwijking: (DuoTelling & { aantal: number }) | null
}) {
  return (
    <span className="inline-flex items-center justify-end gap-2">
      {afwijking && <DuoAfwijking aantal={aantal} telling={afwijking} />}
      {overgenomenVan !== undefined && <Overgenomen jaar={overgenomenVan} />}
      <span>{aantal}</span>
    </span>
  )
}

/**
 * Uitroepteken vóór een leerlingaantal dat afwijkt van de telling van DUO, met
 * de telling en de achtergrond in een popover. Het getal zelf blijft dat van de app.
 */
export function DuoAfwijking({ aantal, telling }: { aantal: number; telling: DuoTelling & { aantal: number } }) {
  const verschil = telling.aantal - aantal
  return (
    <InfoPopover label={`Wijkt af van DUO: ${telling.aantal} leerlingen`} icoon={<LetOpIcoon />}>
      <p className="mb-2 font-semibold">Wijkt af van DUO</p>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
        <dt>DUO, telling 1 oktober {telling.peiljaar}</dt>
        <dd className="text-right tabular-nums">{telling.aantal}</dd>
        <dt>In de app</dt>
        <dd className="text-right tabular-nums">{aantal}</dd>
        <dt>Verschil</dt>
        <dd className="text-right tabular-nums">
          {verschil > 0 ? '+' : ''}
          {verschil}
        </dd>
      </dl>
      <p className="mt-3 text-neutral-700">
        Vestiging {telling.vestigingscode}
        {telling.type_po && ` (${telling.type_po})`}, opgehaald op {formatMoment(telling.opgehaald_op)}.
      </p>
      <p className="mt-2 text-neutral-700">
        Het aantal in de app is met de hand ingevuld en blijft staan. Wil je dat van DUO, pas het dan aan bij de school.
      </p>
    </InfoPopover>
  )
}
