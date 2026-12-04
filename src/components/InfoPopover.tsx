import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'

/**
 * Klein icoon met een uitleg die verschijnt bij aanwijzen met de muis, bij
 * focus met het toetsenbord of na een tik (touch). Het paneel staat in de top
 * layer (popover-API), zodat een tabel met overflow het niet afsnijdt.
 * Escape, scrollen of ergens anders tikken sluit het.
 */
export function InfoPopover({ label, icoon, children }: { label: string; icoon: ReactNode; children: ReactNode }) {
  const id = useId()
  const knop = useRef<HTMLButtonElement>(null)
  const paneel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  // Vastgezet met een klik of tik: blijft open als de muis weggaat.
  const [vast, setVast] = useState(false)

  function toon() {
    const k = knop.current
    const p = paneel.current
    if (!k || !p) return
    if (!p.matches(':popover-open')) p.showPopover()
    const r = k.getBoundingClientRect()
    const rand = 8
    const left = Math.min(Math.max(rand, r.left - 12), window.innerWidth - p.offsetWidth - rand)
    const onder = r.bottom + rand
    const top = onder + p.offsetHeight > window.innerHeight - rand ? r.top - p.offsetHeight - rand : onder
    p.style.left = `${Math.max(rand, left)}px`
    p.style.top = `${Math.max(rand, top)}px`
    setOpen(true)
  }

  const verberg = useCallback(() => {
    const p = paneel.current
    if (p?.matches(':popover-open')) p.hidePopover()
    setOpen(false)
    setVast(false)
  }, [])

  useEffect(() => {
    if (!open) return
    const buiten = (e: PointerEvent) => {
      const doel = e.target as Node
      if (!knop.current?.contains(doel) && !paneel.current?.contains(doel)) verberg()
    }
    // Het paneel staat vast op het scherm; bij scrollen zou het loskomen van het icoon.
    window.addEventListener('scroll', verberg, true)
    window.addEventListener('resize', verberg)
    document.addEventListener('pointerdown', buiten)
    return () => {
      window.removeEventListener('scroll', verberg, true)
      window.removeEventListener('resize', verberg)
      document.removeEventListener('pointerdown', buiten)
    }
  }, [open, verberg])

  return (
    <>
      <button
        ref={knop}
        type="button"
        aria-label={label}
        aria-describedby={id}
        onMouseEnter={toon}
        onMouseLeave={() => !vast && verberg()}
        onFocus={toon}
        onBlur={verberg}
        onClick={() => {
          if (open && vast) verberg()
          else {
            toon()
            setVast(true)
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            e.stopPropagation()
            verberg()
          }
        }}
        className="inline-flex cursor-pointer rounded-pill align-middle focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        {icoon}
      </button>
      <div
        ref={paneel}
        id={id}
        role="tooltip"
        popover="manual"
        className="fixed inset-auto m-0 w-72 max-w-[calc(100vw-1rem)] rounded-card border border-neutral-200 bg-neutral-0 p-4 text-left text-ui-sm font-normal text-anthracite shadow-raised"
      >
        {children}
      </div>
    </>
  )
}

/** Uitroepteken in een oranje cirkel: hier wijkt iets af. */
export function LetOpIcoon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" className="text-orange-hover">
      <circle cx="10" cy="10" r="10" fill="currentColor" />
      <path d="M10 4.5v7" stroke="white" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="10" cy="15" r="1.3" fill="white" />
    </svg>
  )
}
