// A dashboard's canvas and its items (moved from Simple Viz): the one renderer both apps draw dashboards with.

import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent as RPointerEvent, type RefObject } from 'react'
import { Lock } from 'lucide-react'
import { clampItem, layoutContainer, snap } from '../dashboard'
import { GRID, type DashItem, type Dashboard } from '../types/dashboards'
import { cx } from './context'
import { setDash, useDash } from './store'
import { ButtonTile, ChartTile, FilterTile, ParamTile, TextTile } from './Tile'

/** Items with their positions resolved (children of layout containers are laid out by the container). */
export function resolved(items: DashItem[]): DashItem[] {
  const out = items.filter((i) => !i.parent || !items.some((c) => c.id === i.parent))
  for (const c of items.filter((i) => i.kind === 'container')) out.push(...layoutContainer(c, items.filter((i) => i.parent === c.id)))
  return out
}

export interface CanvasEdits {
  /** Items moved, resized or nudged. */
  items(fn: (items: DashItem[]) => DashItem[]): void
  remove(sel: DashItem[]): void
  duplicate(sel: DashItem[]): void
  /** Something dragged in from the app (a chart from its list), dropped at this point of the dashboard. */
  drop?(e: DragEvent, at: { x: number; y: number }): void
}

/**
 * A dashboard drawn at its size (scaled to fit), with every item. In edit mode items are selected, moved, resized and
 * nudged with the keyboard; the app keeps the changes (edits). In view mode tiles filter, highlight and drill.
 */
export function Canvas({ d, edit, canvasRef, edits }: { d: Dashboard; edit: boolean; canvasRef: RefObject<HTMLDivElement | null>; edits?: CanvasEdits }) {
  const host = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 1000, h: 700 })
  const selected = useDash((s) => s.selected)
  const [drag, setDrag] = useState<{ ids: string[]; dx: number; dy: number; resize?: string; id?: string } | null>(null)
  useEffect(() => {
    const el = host.current!
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const scale = d.size.mode === 'fixed' && !edit ? 1 : Math.min(1, (box.w - 32) / d.size.w, edit ? (box.h - 32) / d.size.h : Infinity)
  const items = resolved(d.items)
  const show = (i: DashItem) => {
    if (!drag || !drag.ids.includes(i.id)) return i
    if (drag.resize) {
      const r = drag.resize
      let { x, y, w, h } = i
      if (r.includes('e')) w += drag.dx
      if (r.includes('s')) h += drag.dy
      if (r.includes('w')) (x += drag.dx), (w -= drag.dx)
      if (r.includes('n')) (y += drag.dy), (h -= drag.dy)
      return clampItem({ ...i, x: snap(x), y: snap(y), w: snap(w), h: snap(h) }, d.size.w, d.size.h)
    }
    return clampItem({ ...i, x: snap(i.x + drag.dx), y: snap(i.y + drag.dy) }, d.size.w, d.size.h)
  }

  const start = (e: RPointerEvent, it: DashItem, resize?: string) => {
    if (!edit || e.button !== 0) return
    e.stopPropagation()
    const multi = e.shiftKey || e.metaKey || e.ctrlKey
    let sel = selected.includes(it.id) ? selected : multi ? [...selected, it.id] : [it.id]
    if (!resize && it.group) sel = [...new Set([...sel, ...d.items.filter((x) => x.group === it.group).map((x) => x.id)])]
    setDash({ selected: sel })
    if (it.locked || (it.parent && !resize)) return
    const x0 = e.clientX
    const y0 = e.clientY
    const ids = resize ? [it.id] : sel.filter((id) => !d.items.find((x) => x.id === id)?.locked)
    const move = (ev: PointerEvent) => setDrag({ ids, dx: (ev.clientX - x0) / scale, dy: (ev.clientY - y0) / scale, resize, id: it.id })
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setDrag(null)
      const dx = (ev.clientX - x0) / scale
      const dy = (ev.clientY - y0) / scale
      if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return
      const final = { ids, dx, dy, resize }
      edits?.items((all) =>
        all.map((i) => {
          if (!final.ids.includes(i.id)) return i
          if (resize) {
            let { x, y, w, h } = i
            if (resize.includes('e')) w += dx
            if (resize.includes('s')) h += dy
            if (resize.includes('w')) (x += dx), (w -= dx)
            if (resize.includes('n')) (y += dy), (h -= dy)
            return clampItem({ ...i, x: snap(x), y: snap(y), w: snap(w), h: snap(h) }, d.size.w, d.size.h)
          }
          return clampItem({ ...i, x: snap(i.x + dx), y: snap(i.y + dy) }, d.size.w, d.size.h)
        })
      )
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  // Keyboard: arrows move (Shift: farther), Delete removes, Ctrl/⌘+D duplicates, Escape clears the selection.
  const onKey = (e: KeyboardEvent) => {
    if (!edit || !selected.length) return
    const sel = d.items.filter((i) => selected.includes(i.id))
    const step = e.shiftKey ? GRID * 5 : GRID
    const delta: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (delta[e.key]) {
      e.preventDefault()
      const [dx, dy] = delta[e.key]
      edits?.items((all) => all.map((i) => (selected.includes(i.id) && !i.locked ? clampItem({ ...i, x: i.x + dx, y: i.y + dy }, d.size.w, d.size.h) : i)))
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault()
      edits?.remove(sel)
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
      e.preventDefault()
      edits?.duplicate(sel)
    } else if (e.key === 'Escape') setDash({ selected: [] })
  }

  const dropped = (e: DragEvent) => {
    if (!edit || !edits?.drop) return
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    edits.drop(e, { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale })
  }

  return (
    <div ref={host} className="relative min-h-0 flex-1 overflow-auto bg-workspace p-4" onPointerDown={() => edit && setDash({ selected: [] })}>
      <div style={{ width: d.size.w * scale, height: d.size.h * scale }} className="mx-auto" data-layout-width={d.size.w}>
        <div
          ref={canvasRef}
          tabIndex={edit ? 0 : -1}
          onKeyDown={onKey}
          onDragOver={(e) => edit && edits?.drop && e.preventDefault()}
          onDrop={dropped}
          aria-label={`Dashboard ${d.name}${edit ? ', editing' : ''}`}
          className={cx('relative origin-top-left rounded-xl bg-bg shadow-[0_0_0_1px_var(--border),0_8px_30px_-12px_rgb(0_0_0/0.25)] outline-none', edit && 'bg-[radial-gradient(var(--border)_1px,transparent_1px)] [background-size:16px_16px]')}
          style={{ width: d.size.w, height: d.size.h, transform: `scale(${scale})`, background: !edit ? d.background : undefined }}
          data-testid="dashboard-canvas"
          data-scale={scale}
        >
          {items.map((raw) => {
            const it = show(raw)
            const isSel = edit && selected.includes(it.id)
            return (
              <div
                key={it.id}
                onPointerDown={(e) => start(e, raw)}
                className={cx('absolute overflow-hidden rounded-xl', it.kind === 'chart' || it.kind === 'filter' || it.kind === 'param' ? 'bg-panel shadow-[0_0_0_1px_var(--border),0_1px_2px_rgb(0_0_0/0.04)]' : '', it.kind === 'container' && edit && 'border-2 border-dashed border-border-strong', isSel && 'ring-2 ring-accent', edit && !it.locked && 'cursor-move')}
                style={{ left: it.x, top: it.y, width: it.w, height: it.h, background: it.kind === 'shape' ? it.shape?.fill : undefined, borderRadius: it.kind === 'shape' ? it.shape?.radius : undefined, zIndex: isSel ? 3 : it.kind === 'shape' || it.kind === 'container' ? 0 : 1 }}
                data-testid={`item-${it.kind}`}
                data-item={it.id}
              >
                <div className={cx('h-full', edit && it.kind !== 'filter' && 'pointer-events-none')}>
                  <ItemBody d={d} it={it} interactive={!edit} />
                </div>
                {edit && it.locked && <Lock className="absolute right-1.5 top-1.5 size-3.5 text-text-3" aria-label="Locked" />}
                {isSel && !it.locked && selected.length === 1 && (
                  <>
                    {['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map((h) => (
                      <span
                        key={h}
                        onPointerDown={(e) => start(e, raw, h)}
                        data-testid={`handle-${h}`}
                        className="absolute size-3 rounded-sm border border-accent bg-elev"
                        style={{ cursor: `${h}-resize`, left: h.includes('w') ? -2 : h.includes('e') ? 'calc(100% - 10px)' : 'calc(50% - 6px)', top: h.includes('n') ? -2 : h.includes('s') ? 'calc(100% - 10px)' : 'calc(50% - 6px)' }}
                      />
                    ))}
                  </>
                )}
              </div>
            )
          })}
          {!d.items.length && <div className="absolute inset-0 flex items-center justify-center text-[13px] text-text-3">{edit ? 'Drag charts here from the left, or click them to add.' : 'This dashboard is empty.'}</div>}
        </div>
      </div>
    </div>
  )
}

export function ItemBody({ d, it, interactive }: { d: Dashboard; it: DashItem; interactive: boolean }) {
  switch (it.kind) {
    case 'chart':
      return <ChartTile d={d} item={it} interactive={interactive} />
    case 'text':
      return <TextTile d={d} item={it} />
    case 'filter':
      return <FilterTile d={d} item={it} />
    case 'button':
      return <ButtonTile d={d} item={it} interactive={interactive} />
    case 'param':
      return <ParamTile item={it} />
    case 'image':
      return it.image ? <img src={it.image} alt="" className="h-full w-full object-contain" /> : null
    default:
      return null
  }
}
