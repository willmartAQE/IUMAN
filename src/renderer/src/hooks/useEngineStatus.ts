import { useEffect } from 'react'
import { useAppStore } from '../store'

/**
 * Hook per sincronizzare lo stato dell'engine dal main process.
 */
export function useEngineStatus(): void {
  const { setEngineStatus, setSettings } = useAppStore()

  useEffect(() => {
    let mounted = true
    let pollInterval: NodeJS.Timeout | null = null

    // Carica le settings iniziali
    window.localgravity.getSettings().then((settings) => {
      if (mounted) {
        setSettings(settings)
      }
    })

    // Carica lo stato iniziale
    const fetchStatus = async (): Promise<void> => {
      try {
        const status = await window.localgravity.getEngineStatus()
        if (mounted) {
          setEngineStatus(status)
        }
      } catch (error) {
        console.error('Error fetching engine status:', error)
      }
    }

    fetchStatus()

    // Polling ogni 3 secondi per aggiornare lo stato
    pollInterval = setInterval(fetchStatus, 3000)

    return () => {
      mounted = false
      if (pollInterval) {
        clearInterval(pollInterval)
      }
    }
  }, [setEngineStatus, setSettings])
}
