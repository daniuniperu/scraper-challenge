import axios, { AxiosInstance, AxiosResponse } from 'axios';
import { logger } from './logger';

/**
 * Crea una instancia de axios configurada con manejo manual de cookies.
 * Los sitios JSF / PrimeFaces dependen del JSESSIONID y del javax.faces.ViewState,
 * por lo que ambos se mantienen y reenvían manualmente en cada petición.
 */
export function createHttpClient(baseUrl: string): AxiosInstance {
  const client = axios.create({
    baseURL: baseUrl,
    timeout: 30_000,
    maxRedirects: 5,
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Accept:
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'es-PE,es;q=0.9,en;q=0.8',
      'Accept-Encoding': 'gzip, deflate, br',
      Connection: 'keep-alive',
    },
  });

  return client;
}

/**
 * Espera la cantidad de milisegundos indicada.
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Ejecuta una función asíncrona con reintentos y backoff exponencial ante errores 429.
 *
 * @param fn          Función asíncrona que realiza la petición.
 * @param maxRetries  Número máximo de reintentos.
 * @param initialMs   Tiempo de espera inicial en milisegundos.
 * @returns           La respuesta exitosa.
 * @throws            Lanza el error al agotar todos los reintentos.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries: number = 5,
  initialMs: number = 2_000,
): Promise<T> {
  let attempt = 0;
  let delay = initialMs;

  while (true) {
    try {
      return await fn();
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;

      if (status === 429) {
        attempt++;
        if (attempt > maxRetries) {
          logger.error(`Límite de tasa (429) persistió tras ${maxRetries} reintentos. Abandonando.`);
          throw err;
        }
        logger.warn(`429 Too Many Requests – reintento ${attempt}/${maxRetries} en ${delay}ms`);
        await sleep(delay);
        delay = Math.min(delay * 2, 60_000); // máximo 60 s
        continue;
      }

      // Cualquier otro error se propaga de inmediato
      throw err;
    }
  }
}

/**
 * Extrae las cookies del header Set-Cookie de una respuesta
 * para reenviarlas en las siguientes peticiones.
 */
export function extractCookies(response: AxiosResponse): string {
  const raw = response.headers['set-cookie'];
  if (!raw) return '';
  return raw
    .map((c: string) => c.split(';')[0])
    .join('; ');
}

/**
 * Combina nuevas cookies con las existentes.
 * Los valores más recientes sobreescriben los anteriores para la misma clave.
 */
export function mergeCookies(existing: string, incoming: string): string {
  const map = new Map<string, string>();

  const parse = (s: string) =>
    s.split(';').forEach((pair) => {
      const [k, v] = pair.trim().split('=');
      if (k) map.set(k.trim(), v?.trim() ?? '');
    });

  parse(existing);
  parse(incoming);

  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}
