import axios from 'axios';

// Redacta parámetros sensibles en URLs o mensajes de error (api_key, token, etc.)
// para evitar fugas accidentales de credenciales en logcat / consola.
const SENSITIVE_PARAM_RE =
  /([?&](?:api_key|apikey|access_token|token|key|secret|password|authorization)=)[^&\s"'`]+/gi;
const BEARER_RE = /(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;

export function redactSensitiveText(text: string): string {
  return text
    .replace(SENSITIVE_PARAM_RE, '$1[REDACTED]')
    .replace(BEARER_RE, '$1[REDACTED]')
    .replace(JWT_RE, '[REDACTED_JWT]');
}

// Convierte cualquier error (incluidos AxiosError con config.params.api_key)
// en un resumen seguro sin cabeceras, parámetros ni payloads completos.
export function sanitizeErrorForLog(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const parts = [error.name || 'AxiosError'];
    if (error.code) parts.push(`code=${error.code}`);
    if (error.response?.status != null) parts.push(`status=${error.response.status}`);
    const message = error.message ? redactSensitiveText(error.message) : 'Request failed';
    return `${parts.join(' ')}: ${message}`;
  }
  if (error instanceof Error) {
    const message = error.message ? redactSensitiveText(error.message) : '';
    return message ? `${error.name}: ${message}` : error.name;
  }
  return redactSensitiveText(String(error));
}

// Crea un Error limpio a partir de un AxiosError u otro fallo para que ningún
// objeto con config.params.api_key escape de los servicios HTTP.
export function toSanitizedError(error: unknown, fallbackMessage: string): Error {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const code = error.code;
    const details = [code, status != null ? `HTTP ${status}` : null].filter(Boolean).join(', ');
    const safe = new Error(details ? `${fallbackMessage} (${details})` : fallbackMessage);
    safe.name = 'NetworkError';
    return safe;
  }
  if (error instanceof Error) {
    const safe = new Error(redactSensitiveText(error.message || fallbackMessage));
    safe.name = error.name;
    return safe;
  }
  return new Error(fallbackMessage);
}

// Solo escribe errores en builds de desarrollo (__DEV__): en producción evita
// filtrar trazas, usuarios o rutas en Android logcat / iOS Console.
export function logError(context: string, error: unknown): void {
  if (typeof __DEV__ === 'undefined' || !__DEV__) return;
  console.error(context, sanitizeErrorForLog(error));
}
