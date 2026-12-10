export function validateLocalEndpoint(value: string): URL {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('URL du moteur invalide.')
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.localhost')
  if (!['http:', 'https:'].includes(url.protocol) || !isLoopback || url.username || url.password || url.search || url.hash) {
    throw new Error('Pour protéger votre code, l’endpoint doit rester sur cette machine (localhost / 127.0.0.1 / ::1).')
  }
  return url
}
