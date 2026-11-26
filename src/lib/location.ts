export interface GeoCoordinates {
  lat: number
  lng: number
  accuracy: number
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
                'Location access is blocked. Enable location for this browser and try again, or ask an executive for a manual check-in.',
              ),
            )
            break
          case err.POSITION_UNAVAILABLE:
            reject(
              new LocationError(
                'POSITION_UNAVAILABLE',
                'Unable to determine your GPS location. Step near a window or turn on device GPS, then retry.',
              ),
            )
            break
          case err.TIMEOUT:
            reject(
              new LocationError(
                'TIMEOUT',
                'GPS location timed out. Move to an area with clearer signal and tap retry.',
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
        maximumAge: 0,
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
