import { TitleBar } from './TitleBar'
import { PanelLeft } from './panels/PanelLeft'
import { PanelCenter } from './panels/PanelCenter'
import { PanelRight } from './panels/PanelRight'
import { useResizable } from '../hooks/useResizable'

/**
 * Layout principale a 3 pannelli ridimensionabili.
 *
 * Struttura:
 * ┌─────────────────────────────────────────────┐
 * │              TitleBar (macOS)                │
 * ├──────────┬──────────────────┬───────────────┤
 * │          │                  │               │
 * │  Panel   │    Panel         │   Panel       │
 * │  Left    │    Center        │   Right       │
 * │  (file   │    (chat +       │   (terminal + │
 * │  tree +  │     artifacts)   │    browser)   │
 * │  editor) │                  │               │
 * │          │                  │               │
 * ├──────────┴──────────────────┴───────────────┤
 */
export function Layout(): JSX.Element {
  const leftPanel = useResizable({
    initialWidth: 280,
    minWidth: 200,
    maxWidth: 500
  })

  const rightPanel = useResizable({
    initialWidth: 360,
    minWidth: 280,
    maxWidth: 600
  })

  return (
    <div className="flex flex-col h-screen w-screen bg-lg-bg overflow-hidden">
      {/* Barra titolo personalizzata */}
      <TitleBar />

      {/* Area contenuti: 3 pannelli */}
      <div className="flex flex-1 overflow-hidden">
        {/* Pannello sinistro */}
        <div
          className="flex-shrink-0 overflow-hidden"
          style={{ width: leftPanel.width }}
        >
          <PanelLeft />
        </div>

        {/* Resize handle sinistro */}
        <div
          ref={leftPanel.handleRef}
          className="resize-handle"
          title="Trascina per ridimensionare"
        />

        {/* Pannello centrale (flessibile) */}
        <div className="flex-1 overflow-hidden min-w-[300px]">
          <PanelCenter />
        </div>

        {/* Resize handle destro */}
        <div
          ref={rightPanel.handleRef}
          className="resize-handle"
          title="Trascina per ridimensionare"
        />

        {/* Pannello destro */}
        <div
          className="flex-shrink-0 overflow-hidden"
          style={{ width: rightPanel.width }}
        >
          <PanelRight />
        </div>
      </div>
    </div>
  )
}
