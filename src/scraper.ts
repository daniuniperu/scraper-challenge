import * as fs from 'fs';
import * as path from 'path';
import { AxiosInstance } from 'axios';
import { createHttpClient, sleep, withRetry, extractCookies, mergeCookies } from './http-client';
import { parseViewState, parseJsessionId, parsePagination, parseDocuments, parsePartialResponse } from './parser';
import { downloadPdf, saveFailedDownloads } from './downloader';
import { logger } from './logger';
import { Document, ScraperConfig, SessionData, DownloadResult, PdfDownloadOptions } from './types';

const FORM_ID = 'listarDetalleInfraccionRAAForm';

// ─── Configuración por defecto ───────────────────────────────────────────────

export const DEFAULT_CONFIG: ScraperConfig = {
  // Sitio alternativo (sin VPN) – cambiar a la URL del PJ cuando se use VPN
  baseUrl: 'https://publico.oefa.gob.pe',
  maxDocuments: 10,              // Limitar a los primeros 10 documentos
  delayBetweenRequests: 1_500,   // ms de espera entre peticiones HTTP
  maxRetries: 5,
  initialBackoffMs: 2_000,
  outputDir: path.join(process.cwd(), 'output', 'data'),
  pdfsDir: path.join(process.cwd(), 'output', 'pdfs'),
};

// ─── Inicio de sesión ────────────────────────────────────────────────────────

async function initSession(client: AxiosInstance, config: ScraperConfig): Promise<SessionData> {
  logger.info('Iniciando sesión con el sitio objetivo...');

  const response = await withRetry(
    () => client.get('/repdig/consulta/consultaTfa.xhtml'),
    config.maxRetries,
    config.initialBackoffMs,
  );

  const html: string = response.data as string;
  const cookies = extractCookies(response);
  const viewState = parseViewState(html);
  const jsessionId = parseJsessionId(html);

  logger.info(`Sesión lista – JSESSIONID: ${jsessionId.substring(0, 8)}...`);
  logger.debug(`ViewState (primeros 40 chars): ${viewState.substring(0, 40)}...`);

  return { cookies, viewState, jsessionId };
}

// ─── Búsqueda / primera página ───────────────────────────────────────────────

/**
 * Envía el formulario de búsqueda (criterios vacíos → todos los registros)
 * mediante AJAX de PrimeFaces. Devuelve el fragmento HTML actualizado y el nuevo ViewState.
 */
async function submitSearch(
  client: AxiosInstance,
  session: SessionData,
  config: ScraperConfig,
): Promise<{ html: string; viewState: string; cookies: string }> {
  logger.info('Enviando formulario de búsqueda (criterios vacíos = todos los registros)...');

  const sessionUrl = `/repdig/consulta/consultaTfa.xhtml;jsessionid=${session.jsessionId}`;

  const params = new URLSearchParams({
    // Campo oculto estándar de JSF
    [FORM_ID]: FORM_ID,

    // Campos de búsqueda (vacíos para traer todos los registros)
    [`${FORM_ID}:txtNroexp`]: '',
    [`${FORM_ID}:j_idt21`]: '',
    [`${FORM_ID}:j_idt25`]: '',
    [`${FORM_ID}:idsector`]: '',
    [`${FORM_ID}:j_idt34`]: '',

    // Campos AJAX parciales de PrimeFaces
    'javax.faces.partial.ajax': 'true',
    'javax.faces.source': `${FORM_ID}:btnBuscar`,
    'javax.faces.partial.execute': '@all',
    'javax.faces.partial.render': `${FORM_ID}:pgLista ${FORM_ID}:txtNroexp`,
    [`${FORM_ID}:btnBuscar`]: `${FORM_ID}:btnBuscar`,

    // ViewState para protección CSRF
    'javax.faces.ViewState': session.viewState,
  });

  const response = await withRetry(
    () =>
      client.post(sessionUrl, params.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Cookie: session.cookies,
          'Faces-Request': 'partial/ajax',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: `${config.baseUrl}/repdig/consulta/consultaTfa.xhtml`,
          Origin: config.baseUrl,
        },
      }),
    config.maxRetries,
    config.initialBackoffMs,
  );

  const newCookies = mergeCookies(session.cookies, extractCookies(response));
  const { html, viewState } = parsePartialResponse(response.data as string);
  const newViewState = viewState ?? session.viewState;

  return { html, viewState: newViewState, cookies: newCookies };
}

// ─── Paginación ──────────────────────────────────────────────────────────────

/**
 * Obtiene una página de resultados mediante el paginador AJAX del DataTable de PrimeFaces.
 *
 * @param first  Índice base-cero de la primera fila de la página destino.
 */
async function fetchPage(
  client: AxiosInstance,
  session: SessionData,
  config: ScraperConfig,
  first: number,
  rows: number,
): Promise<{ html: string; viewState: string; cookies: string }> {
  logger.info(`Obteniendo página: first=${first}, rows=${rows}`);

  const sessionUrl = `/repdig/consulta/consultaTfa.xhtml;jsessionid=${session.jsessionId}`;

  const params = new URLSearchParams({
    [FORM_ID]: FORM_ID,

    // Filtros vacíos para mantener todos los registros
    [`${FORM_ID}:txtNroexp`]: '',
    [`${FORM_ID}:j_idt21`]: '',
    [`${FORM_ID}:j_idt25`]: '',
    [`${FORM_ID}:idsector`]: '',
    [`${FORM_ID}:j_idt34`]: '',

    // Estado de scroll del DataTable
    [`${FORM_ID}:dt_scrollState`]: '0,0',

    // Campos AJAX de paginación de PrimeFaces
    'javax.faces.partial.ajax': 'true',
    'javax.faces.source': `${FORM_ID}:dt`,
    'javax.faces.partial.execute': `${FORM_ID}:dt`,
    'javax.faces.partial.render': `${FORM_ID}:dt`,
    [`${FORM_ID}:dt_pagination`]: 'true',
    [`${FORM_ID}:dt_first`]: String(first),
    [`${FORM_ID}:dt_rows`]: String(rows),
    [`${FORM_ID}:dt_skipChildren`]: 'true',
    [`${FORM_ID}:dt_encodeFeature`]: 'true',

    'javax.faces.ViewState': session.viewState,
  });

  const response = await withRetry(
    () =>
      client.post(sessionUrl, params.toString(), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Cookie: session.cookies,
          'Faces-Request': 'partial/ajax',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: `${config.baseUrl}/repdig/consulta/consultaTfa.xhtml`,
          Origin: config.baseUrl,
        },
      }),
    config.maxRetries,
    config.initialBackoffMs,
  );

  const newCookies = mergeCookies(session.cookies, extractCookies(response));
  const { html, viewState } = parsePartialResponse(response.data as string);
  const newViewState = viewState ?? session.viewState;

  return { html, viewState: newViewState, cookies: newCookies };
}

// ─── Orquestación principal ──────────────────────────────────────────────────

export async function runScraper(config: ScraperConfig = DEFAULT_CONFIG): Promise<void> {
  logger.info('='.repeat(60));
  logger.info('OEFA Tribunal – Scraper iniciado');
  logger.info(`Objetivo: ${config.baseUrl}`);
  logger.info(`Máximo de documentos: ${config.maxDocuments}`);
  logger.info('='.repeat(60));

  // Crear directorios de salida si no existen
  fs.mkdirSync(config.outputDir, { recursive: true });
  fs.mkdirSync(config.pdfsDir, { recursive: true });

  const client = createHttpClient(config.baseUrl);

  // Paso 1: Iniciar sesión
  let session = await initSession(client, config);
  await sleep(config.delayBetweenRequests);

  // Paso 2: Enviar la búsqueda para obtener todos los registros
  const { html: firstHtml, viewState: vs1, cookies: c1 } = await submitSearch(client, session, config);
  session = { ...session, viewState: vs1, cookies: c1 };

  const pagination = parsePagination(firstHtml);
  logger.info(
    `Total registros: ${pagination.totalRecords} | Páginas: ${pagination.totalPages} | Filas/página: ${pagination.rowsPerPage}`,
  );

  if (pagination.totalRecords === 0) {
    logger.warn('Sin registros. El sitio puede requerir un término de búsqueda o conexión VPN.');
    return;
  }

  // Paso 3: Recopilar documentos página por página hasta alcanzar maxDocuments
  const allDocuments: Document[] = [];

  // Parsear resultados de la primera página
  const firstPageDocs = parseDocuments(firstHtml);
  allDocuments.push(...firstPageDocs);
  logger.info(`Página 1: ${firstPageDocs.length} registros extraídos`);

  // Iterar por las páginas restantes
  const rowsPerPage = pagination.rowsPerPage;
  let currentFirst = rowsPerPage;

  while (
    allDocuments.length < config.maxDocuments &&
    currentFirst < pagination.totalRecords
  ) {
    await sleep(config.delayBetweenRequests);

    const { html, viewState: newVs, cookies: newC } = await fetchPage(
      client,
      session,
      config,
      currentFirst,
      rowsPerPage,
    );
    session = { ...session, viewState: newVs, cookies: newC };

    const pageDocs = parseDocuments(html);
    allDocuments.push(...pageDocs);
    const pageNum = Math.floor(currentFirst / rowsPerPage) + 1;
    logger.info(`Página ${pageNum + 1}: ${pageDocs.length} registros extraídos (total hasta ahora: ${allDocuments.length})`);

    currentFirst += rowsPerPage;
  }

  // Recortar al límite solicitado
  const documents = allDocuments.slice(0, config.maxDocuments);
  logger.info(`\nSe recopilaron ${documents.length} documentos. Iniciando descarga de PDFs...`);

  // Guardar metadatos de los documentos en JSON
  const metaPath = path.join(config.outputDir, 'documents.json');
  fs.writeFileSync(metaPath, JSON.stringify(documents, null, 2), 'utf8');
  logger.info(`Metadatos guardados en ${metaPath}`);

  // Paso 4: Descargar PDFs
  const results: DownloadResult[] = [];

  // Campos del formulario que deben acompañar cada petición de descarga
  const pdfFormFields: Record<string, string> = {
    [FORM_ID]: FORM_ID,
    [`${FORM_ID}:txtNroexp`]: '',
    [`${FORM_ID}:j_idt21`]: '',
    [`${FORM_ID}:j_idt25`]: '',
    [`${FORM_ID}:idsector`]: '',
    [`${FORM_ID}:j_idt34`]: '',
    [`${FORM_ID}:dt_scrollState`]: '0,0',
  };

  for (const doc of documents) {
    await sleep(config.delayBetweenRequests);

    const pdfOpts: PdfDownloadOptions = {
      viewState: session.viewState,
      cookies: session.cookies,
      jsessionId: session.jsessionId,
      baseUrl: config.baseUrl,
      formPath: '/repdig/consulta/consultaTfa.xhtml',
      formFields: pdfFormFields,
    };

    const result = await downloadPdf(doc, config.pdfsDir, pdfOpts);
    results.push(result);

    if (result.success) {
      logger.success(`[${results.length}/${documents.length}] Descargado: ${doc.pdfFilename}`);
    } else if (result.skipped) {
      logger.info(`[${results.length}/${documents.length}] Omitido: ${doc.pdfFilename}`);
    } else {
      logger.error(`[${results.length}/${documents.length}] Fallido: ${doc.pdfFilename} – ${result.error}`);
    }
  }

  // Paso 5: Guardar resumen de resultados
  saveFailedDownloads(results, config.outputDir);

  const successCount = results.filter((r) => r.success).length;
  const failCount = results.filter((r) => !r.success && !r.skipped).length;
  const skipCount = results.filter((r) => r.skipped).length;

  logger.info('');
  logger.info('='.repeat(60));
  logger.info('SCRAPER FINALIZADO');
  logger.info(`  Documentos extraídos : ${documents.length}`);
  logger.info(`  PDFs descargados     : ${successCount}`);
  logger.info(`  PDFs omitidos        : ${skipCount}`);
  logger.info(`  PDFs fallidos        : ${failCount}`);
  logger.info(`  Directorio de datos  : ${config.outputDir}`);
  logger.info(`  Directorio de PDFs   : ${config.pdfsDir}`);
  logger.info(`  Archivo de log       : ${logger.logFilePath}`);
  logger.info('='.repeat(60));
}
