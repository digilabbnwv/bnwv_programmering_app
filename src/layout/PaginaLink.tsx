import type { ReactNode } from 'react'
import { useRechten } from '../auth/RechtenProvider'
import { Tekstlink } from '../components/Tekstlink'
import { paginaBij } from './paginas'

/**
 * Link naar een andere pagina van de app, alleen als je die pagina mag zien
 * (het recht uit paginas.ts); anders gewone tekst. Zo leidt een link nooit
 * naar "Geen toegang" (docs/designsystem/paginapatronen.md, Detail).
 */
export function PaginaLink({ to, licht, children }: { to: string; licht?: boolean; children: ReactNode }) {
  const { heeftRecht } = useRechten()
  const pagina = paginaBij(to.split('?')[0] ?? to)
  if (!pagina || !heeftRecht(pagina.recht)) return <>{children}</>
  return (
    <Tekstlink to={to} licht={licht}>
      {children}
    </Tekstlink>
  )
}
