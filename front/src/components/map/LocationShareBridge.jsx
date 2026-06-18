import { useEffect } from 'react'
import { useLocationStore } from '../../stores/locationStore'

export function LocationShareBridge() {
  const resumeLiveSharing = useLocationStore((s) => s.resumeLiveSharing)

  useEffect(() => {
    void resumeLiveSharing()
  }, [resumeLiveSharing])

  return null
}
