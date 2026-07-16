import * as fs from 'fs';
import * as path from 'path';
import axios from 'axios';
import { Document, DownloadResult, PdfDownloadOptions } from './types';
import { logger } from './logger';
import { sleep } from './http-client';

const MAX_RETRIES = 5;
const INITIAL_BACKOFF_MS = 2_000;

/**
 * Descarga un PDF replicando el envío de formulario mojarra.jsfcljs().
 *
 * El sitio OEFA sirve los PDFs mediante un POST que incluye:
 *   - El ID del componente del botón de descarga (ej. "…:dt:0:j_idt63")
 *   - Un "param_uuid" que identifica el documento
 *   - El javax.faces.ViewState actual
 *
 * El servidor responde con application/octet-stream y el header
 * Content-Disposition: attachment; filename="…"
 */
export async function downloadPdf(
  document: Document,
  outputDir: string,
  opts: PdfDownloadOptions,
): Promise<DownloadResult> {
  if (!document.pdfUuid || !document.pdfBtnId) {
    logger.warn(`[Fila ${document.rowNumber}] UUID de PDF no encontrado, omitiendo.`);
    return { document, success: false, skipped: true, error: 'Sin UUID de PDF' };
  }

  const url = `${opts.baseUrl}${opts.formPath};jsessionid=${opts.jsessionId}`;

  const params = new URLSearchParams({
    ...opts.formFields,
    [document.pdfBtnId]: document.pdfBtnId,
    param_uuid: document.pdfUuid,
    'javax.faces.ViewState': opts.viewState,
  });

  let attempt = 0;
  let backoff = INITIAL_BACKOFF_MS;

  while (attempt <= MAX_RETRIES) {
    try {
      logger.info(
        `[Fila ${document.rowNumber}] Descargando PDF (uuid: ${document.pdfUuid.substring(0, 8)}…, intento ${attempt + 1})`,
      );

      const response = await axios.post(url, params.toString(), {
        responseType: 'arraybuffer',
        timeout: 60_000,
        maxRedirects: 10,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Cookie: opts.cookies,
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Referer: `${opts.baseUrl}${opts.formPath}`,
          Origin: opts.baseUrl,
        },
      });

      // Resolver el nombre del archivo desde Content-Disposition,
      // o construirlo a partir del expediente y nro. resolución como respaldo
      const disposition: string = response.headers['content-disposition'] ?? '';
      const cdFilename = disposition.match(/filename="?([^";\r\n]+)"?/i)?.[1]?.trim();

      const safe = (s: string) =>
        s.replace(/[^a-zA-Z0-9_\-.\s]/g, '_').replace(/\s+/g, '_').replace(/_+/g, '_');

      const filename = cdFilename
        ? safe(cdFilename)
        : `${safe(document.expediente)}_${safe(document.nroResolucion)}.pdf`;

      // Guardar el nombre resuelto en el objeto del documento
      document.pdfFilename = filename;

      const filePath = path.join(outputDir, filename);

      // Omitir si el archivo ya fue descargado previamente
      if (fs.existsSync(filePath)) {
        logger.info(`[Fila ${document.rowNumber}] Ya existe, omitiendo: ${filename}`);
        return { document, success: true, filePath, skipped: true };
      }

      fs.writeFileSync(filePath, Buffer.from(response.data as ArrayBuffer));
      const kb = Math.round((response.data as ArrayBuffer).byteLength / 1024);
      logger.success(`[Fila ${document.rowNumber}] Guardado ${filename} (${kb} KB)`);

      return { document, success: true, filePath };
    } catch (err: unknown) {
      const status = (err as { response?: { status?: number } })?.response?.status;

      if (status === 429) {
        attempt++;
        if (attempt > MAX_RETRIES) {
          logger.error(
            `[Fila ${document.rowNumber}] 429 persistió tras ${MAX_RETRIES} reintentos. Abandonando.`,
          );
          return {
            document,
            success: false,
            error: `429 Too Many Requests tras ${MAX_RETRIES} reintentos`,
          };
        }
        logger.warn(
          `[Fila ${document.rowNumber}] 429 – reintento ${attempt}/${MAX_RETRIES} en ${backoff}ms`,
        );
        await sleep(backoff);
        backoff = Math.min(backoff * 2, 64_000);
        continue;
      }

      const message = err instanceof Error ? err.message : String(err);
      logger.error(`[Fila ${document.rowNumber}] Descarga fallida: ${message}`);
      return { document, success: false, error: message };
    }
  }

  return { document, success: false, error: 'Se agotaron los reintentos' };
}

/**
 * Persiste la lista de descargas fallidas para poder reintentarlas posteriormente.
 */
export function saveFailedDownloads(results: DownloadResult[], outputDir: string): void {
  const failed = results.filter((r) => !r.success && !r.skipped);
  if (failed.length === 0) return;

  const filePath = path.join(outputDir, 'failed_downloads.json');
  fs.writeFileSync(filePath, JSON.stringify(failed, null, 2), 'utf8');
  logger.warn(`Se escribieron ${failed.length} descargas fallidas en ${filePath}`);
}
