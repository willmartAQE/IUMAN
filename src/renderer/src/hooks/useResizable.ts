import { useState, useCallback, useRef, useEffect } from 'react'

interface UseResizableProps {
  initialWidth: number
  minWidth: number
  maxWidth: number
  storageKey?: string
}

interface UseResizableReturn {
  width: number
  handleRef: React.RefObject<HTMLDivElement>
  isResizing: boolean
}

/**
 * Hook per gestire il resize di un pannello tramite drag.
 */
export function useResizable({
  initialWidth,
  minWidth,
  maxWidth,
  storageKey
}: UseResizableProps): UseResizableReturn {
  const [width, setWidth] = useState(() => {
    if (!storageKey) return initialWidth
    const saved = Number(localStorage.getItem(storageKey))
    return Number.isFinite(saved) && saved >= minWidth && saved <= maxWidth ? saved : initialWidth
  })
  const [isResizing, setIsResizing] = useState(false)
  const handleRef = useRef<HTMLDivElement>(null)
  const startXRef = useRef(0)
  const startWidthRef = useRef(0)

  const onMouseDown = useCallback(
    (e: MouseEvent) => {
      e.preventDefault()
      setIsResizing(true)
      startXRef.current = e.clientX
      startWidthRef.current = width
    },
    [width]
  )

  const onMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!isResizing) return
      const delta = e.clientX - startXRef.current
      const newWidth = Math.min(maxWidth, Math.max(minWidth, startWidthRef.current + delta))
      setWidth(newWidth)
    },
    [isResizing, minWidth, maxWidth]
  )

  const onMouseUp = useCallback(() => {
    setIsResizing(false)
  }, [])

  useEffect(() => {
    const handle = handleRef.current
    if (!handle) return

    handle.addEventListener('mousedown', onMouseDown)
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)

    return () => {
      handle.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }
  }, [onMouseDown, onMouseMove, onMouseUp])

  useEffect(() => {
    if (storageKey) localStorage.setItem(storageKey, String(width))
  }, [storageKey, width])

  return { width, handleRef, isResizing }
}
