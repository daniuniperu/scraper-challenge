import { runScraper, DEFAULT_CONFIG } from './scraper';
import { logger } from './logger';

/**
 * Punto de entrada. Combina las variables de entorno con la configuración
 * por defecto y lanza el scraper.
 *
 * Variables de entorno soportadas:
 *   BASE_URL        – URL del sitio objetivo (ej. sitio del PJ con VPN)
 *   MAX_DOCUMENTS   – Máximo de documentos a extraer (por defecto: 10)
 *   REQUEST_DELAY   – Espera en ms entre peticiones HTTP (por defecto: 1500)
 */
async function main(): Promise<void> {
  const config = {
    ...DEFAULT_CONFIG,
    ...(process.env['BASE_URL'] ? { baseUrl: process.env['BASE_URL'] } : {}),
    ...(process.env['MAX_DOCUMENTS']
      ? { maxDocuments: parseInt(process.env['MAX_DOCUMENTS'], 10) }
      : {}),
    ...(process.env['REQUEST_DELAY']
      ? { delayBetweenRequests: parseInt(process.env['REQUEST_DELAY'], 10) }
      : {}),
  };

  try {
    await runScraper(config);
  } catch (err) {
    logger.error(`Error fatal: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

main();
