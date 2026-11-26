export interface GeoCoordinates {
  lat: number
  lng: number
  accuracy: number
}

export type MobilePlatform = 'ios' | 'android' | 'desktop'

export type LocationPermissionState =
  | 'granted'
  | 'prompt'
  | 'denied'
  | 'unknown'

export interface BestLocationOptions {
  /** Stop sampling early once accuracy is at or below this threshold (meters). */
  targetAccuracy?: number
  /** Maximum time to collect and refine GPS samples before returning the best fix (ms). */
  maxWaitMs?: number
  /** Optional progress callback fired whenever a better reading arrives. */
  onReading?: (coords: GeoCoordinates) => void
}

export class LocationError extends Error {
  code: 'UNSUPPORTED' | 'PERMISSION_DENIED' | 'POSITION_UNAVAILABLE' | 'TIMEOUT'

  constructor(
    code: 'UNSUPPORTED' | 'PERMISSION_DENIED' | 'POSITION_UNAVAILABLE' | 'TIMEOUT',
    message: string,
  ) {
    super(message)
    this.name = 'LocationError'
    this.code = code
  }
}

export function detectMobilePlatform(): MobilePlatform {
  if (typeof navigator === 'undefined') return 'desktop'
  const ua = navigator.userAgent || ''
  if (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  ) {
    return 'ios'
  }
  if (/Android/i.test(ua)) {
    return 'android'
  }
  return 'desktop'
}

export function isInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  return /FBAN|FBAV|Instagram|Line\/|MicroMessenger|Twitter|Snapchat|TikTok/i.test(
    ua,
  )
}

export async function getLocationPermissionState(): Promise<LocationPermissionState> {
  if (
    typeof navigator === 'undefined' ||
    !('permissions' in navigator) ||
    typeof navigator.permissions.query !== 'function'
  ) {
    return 'unknown'
  }
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' })
    if (
      status.state === 'granted' ||
      status.state === 'prompt' ||
      status.state === 'denied'
    ) {
      return status.state
    }
    return 'unknown'
  } catch {
    return 'unknown'
  }
}

function mapGeoError(err: GeolocationPositionError): LocationError {
  switch (err.code) {
    case err.PERMISSION_DENIED:
      return new LocationError(
        'PERMISSION_DENIED',
        'Location access is blocked for this browser.',
      )
    case err.POSITION_UNAVAILABLE:
      return new LocationError(
        'POSITION_UNAVAILABLE',
        'Unable to determine your GPS location. Turn on device GPS or step near a window, then retry.',
      )
    case err.TIMEOUT:
      return new LocationError(
        'TIMEOUT',
        'GPS took too long to respond. Make sure Location is turned on and tap Retry.',
      )
    default:
      return new LocationError(
        'POSITION_UNAVAILABLE',
        'Could not read your location. Please try again or ask an executive for a manual check-in.',
      )
  }
}

function sampleWatchPosition(
  enableHighAccuracy: boolean,
  targetAccuracy: number,
  maxWaitMs: number,
  onReading?: (coords: GeoCoordinates) => void,
): Promise<GeoCoordinates> {
  return new Promise((resolve, reject) => {
    let best: GeoCoordinates | null = null
    let settled = false

    const cleanup = (watchId: number, timerId: ReturnType<typeof setTimeout>) => {
      navigator.geolocation.clearWatch(watchId)
      clearTimeout(timerId)
    }

    const finishSuccess = (
      coords: GeoCoordinates,
      watchId: number,
      timerId: ReturnType<typeof setTimeout>,
    ) => {
      if (settled) return
      settled = true
      cleanup(watchId, timerId)
      resolve(coords)
    }

    const finishError = (
      err: LocationError,
      watchId: number,
      timerId: ReturnType<typeof setTimeout>,
    ) => {
      if (settled) return
      settled = true
      cleanup(watchId, timerId)
      reject(err)
    }

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const reading: GeoCoordinates = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
        }

        if (!best || reading.accuracy < best.accuracy) {
          best = reading
          onReading?.(reading)
        }

        if (reading.accuracy <= targetAccuracy) {
          finishSuccess(reading, watchId, timerId)
        }
      },
      (geoErr) => {
        // If we already captured at least one fix before a later error, return the best fix
        if (best && geoErr.code !== geoErr.PERMISSION_DENIED) {
          finishSuccess(best, watchId, timerId)
          return
        }
        finishError(mapGeoError(geoErr), watchId, timerId)
      },
      {
        enableHighAccuracy,
        timeout: maxWaitMs,
        maximumAge: 0,
      },
    )

    const timerId = setTimeout(() => {
      if (best) {
        finishSuccess(best, watchId, timerId)
      } else {
        finishError(
          new LocationError(
            'TIMEOUT',
            'GPS took too long to lock. Step near a window or tap Retry.',
          ),
          watchId,
          timerId,
        )
      }
    }, maxWaitMs)
  })
}

/**
 * Samples high-accuracy GPS via watchPosition instead of accepting the first rough
 * cell-tower estimate, returning early as soon as accuracy <= targetAccuracy.
 */
export async function getCurrentLocation(
  optionsOrTimeout: number | BestLocationOptions = {},
): Promise<GeoCoordinates> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    throw new LocationError(
      'UNSUPPORTED',
      'Location services are not supported by this browser. Ask an executive for a manual check-in.',
    )
  }

  const opts: BestLocationOptions =
    typeof optionsOrTimeout === 'number'
      ? { maxWaitMs: optionsOrTimeout }
      : optionsOrTimeout

  const targetAccuracy = opts.targetAccuracy ?? 25
  const maxWaitMs = opts.maxWaitMs ?? 6000

  try {
    return await sampleWatchPosition(
      true,
      targetAccuracy,
      maxWaitMs,
      opts.onReading,
    )
  } catch (err) {
    // Fall back to standard Wi-Fi/network geolocation if GPS satellite lock fails
    if (
      err instanceof LocationError &&
      (err.code === 'POSITION_UNAVAILABLE' || err.code === 'TIMEOUT')
    ) {
      return sampleWatchPosition(false, targetAccuracy, 5000, opts.onReading)
    }
    throw err
  }
}

/**
 * Continuously refines GPS in the background until accuracy reaches targetAccuracy
 * or the returned stop function is called.
 */
export function startLocationRefinement(
  onReading: (coords: GeoCoordinates) => void,
  onError: (err: LocationError) => void,
  targetAccuracy = 18,
): () => void {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return () => {}
  }

  let bestAccuracy = Number.POSITIVE_INFINITY
  let active = true

  const watchId = navigator.geolocation.watchPosition(
    (position) => {
      if (!active) return
      const reading: GeoCoordinates = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: position.coords.accuracy,
      }
      if (reading.accuracy < bestAccuracy) {
        bestAccuracy = reading.accuracy
        onReading(reading)
      }
      if (reading.accuracy <= targetAccuracy) {
        active = false
        navigator.geolocation.clearWatch(watchId)
      }
    },
    (geoErr) => {
      if (!active) return
      // Only surface error if we have not yet obtained any fix at all
      if (bestAccuracy === Number.POSITIVE_INFINITY) {
        active = false
        navigator.geolocation.clearWatch(watchId)
        onError(mapGeoError(geoErr))
      }
    },
    {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0,
    },
  )

  return () => {
    active = false
    navigator.geolocation.clearWatch(watchId)
  }
}
