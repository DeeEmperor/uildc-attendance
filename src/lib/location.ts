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

function requestPosition(
  enableHighAccuracy: boolean,
  timeoutMs: number,
): Promise<GeoCoordinates> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
        })
      },
      (err) => {
        switch (err.code) {
          case err.PERMISSION_DENIED:
            reject(
              new LocationError(
                'PERMISSION_DENIED',
                'Location access is blocked for this browser.',
              ),
            )
            break
          case err.POSITION_UNAVAILABLE:
            reject(
              new LocationError(
                'POSITION_UNAVAILABLE',
                'Unable to determine your GPS location. Turn on device GPS or step near a window, then retry.',
              ),
            )
            break
          case err.TIMEOUT:
            reject(
              new LocationError(
                'TIMEOUT',
                'GPS took too long to respond. Make sure Location is turned on and tap Retry.',
              ),
            )
            break
          default:
            reject(
              new LocationError(
                'POSITION_UNAVAILABLE',
                'Could not read your location. Please try again or ask an executive for a manual check-in.',
              ),
            )
        }
      },
      {
        enableHighAccuracy,
        timeout: timeoutMs,
        maximumAge: 15000,
      },
    )
  })
}

export async function getCurrentLocation(
  timeoutMs = 10000,
): Promise<GeoCoordinates> {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    throw new LocationError(
      'UNSUPPORTED',
      'Location services are not supported by this browser. Ask an executive for a manual check-in.',
    )
  }

  try {
    return await requestPosition(true, timeoutMs)
  } catch (err) {
    // Fall back to standard network/Wi-Fi geolocation indoors when GPS satellite lock fails
    if (
      err instanceof LocationError &&
      (err.code === 'POSITION_UNAVAILABLE' || err.code === 'TIMEOUT')
    ) {
      return requestPosition(false, timeoutMs)
    }
    throw err
  }
}
