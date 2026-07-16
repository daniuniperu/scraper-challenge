import * as cheerio from 'cheerio';
import { Document, PaginationInfo } from './types';

const FORM_ID = 'listarDetalleInfraccionRAAForm';

/**
 * Extrae el javax.faces.ViewState del HTML de la página.
 */
export function parseViewState(html: string): string {
  const $ = cheerio.load(html);
  const viewState = $('input[name="javax.faces.ViewState"]').first().val();
  if (!viewState || typeof viewState !== 'string') {
    throw new Error('ViewState no encontrado en la página');
  }
  return viewState;
}

/**
 * Extrae el JSESSIONID de las cookies o de la URL (jsessionid en path).
 */
export function parseJsessionId(html: string): string {
  const match = html.match(/jsessionid=([A-F0-9]+)/i);
  return match ? match[1] : '';
}

/**
 * Lee la información de paginación desde el texto del paginador.
 * Formato esperado: "Página X de Y (Z registros)"
 */
export function parsePagination(html: string): PaginationInfo {
  const $ = cheerio.load(html);

  const paginatorText = $(`.ui-paginator-current`).first().text().trim();
  // "Página 1 de 5 (47 registros)"
  const match = paginatorText.match(/Página\s+(\d+)\s+de\s+(\d+)\s+\((\d+)\s+registros?\)/i);

  if (match) {
    return {
      currentPage: parseInt(match[1], 10),
      totalPages: parseInt(match[2], 10),
      totalRecords: parseInt(match[3], 10),
      rowsPerPage: 10,
    };
  }

  return { currentPage: 1, totalPages: 1, totalRecords: 0, rowsPerPage: 10 };
}

/**
 * Extrae las filas de documentos del cuerpo de la tabla.
 * Funciona tanto en páginas HTML completas como en respuestas AJAX parciales de PrimeFaces.
 */
export function parseDocuments(html: string): Document[] {
  const $ = cheerio.load(html);
  const documents: Document[] = [];

  // tbody con las filas de datos
  const tbody = $(`#${FORM_ID}\\:dt_data`);

  tbody.find('tr').each((_i, row) => {
    const cells = $(row).find('td');
    if (cells.length < 6) return; // ignorar fila de mensaje vacío

    const rowNumber = parseInt($(cells[0]).text().trim(), 10) || 0;
    const expediente = $(cells[1]).text().trim();
    const administrado = $(cells[2]).text().trim();
    const unidadFiscalizable = $(cells[3]).text().trim();
    const sector = $(cells[4]).text().trim();
    const nroResolucion = $(cells[5]).text().trim();

    // El enlace de descarga usa mojarra.jsfcljs() con param_uuid
    let pdfUuid: string | null = null;
    let pdfBtnId: string | null = null;

    const link = $(cells[6]).find('a').first();
    if (link.length) {
      const onclick = link.attr('onclick') ?? '';

      // Patrón: mojarra.jsfcljs(...,{'ComponentId':'ComponentId','param_uuid':'<uuid>'},...)
      const uuidMatch = onclick.match(/'param_uuid'\s*:\s*'([^']+)'/);
      if (uuidMatch) {
        pdfUuid = uuidMatch[1];
      }

      // Extraer el ID del componente del botón (primera clave del objeto de parámetros)
      const btnIdMatch = onclick.match(/'(listarDetalleInfraccionRAAForm:[^']+j_idt\d+)'\s*:/);
      if (btnIdMatch) {
        pdfBtnId = btnIdMatch[1];
      }
    }

    documents.push({
      rowNumber,
      expediente,
      administrado,
      unidadFiscalizable,
      sector,
      nroResolucion,
      pdfUuid,
      pdfBtnId,
      pdfFilename: null, // se resuelve tras la descarga mediante Content-Disposition
    });
  });

  return documents;
}

/**
 * Desenvuelve el cuerpo XML de una respuesta AJAX parcial de PrimeFaces
 * para que los parsers HTML puedan trabajar con él.
 *
 * Las respuestas parciales tienen este formato:
 *   <?xml version='1.0' encoding='UTF-8'?>
 *   <partial-response>
 *     <changes>
 *       <update id="someId"><![CDATA[ ...html... ]]></update>
 *       <update id="javax.faces.ViewState"><![CDATA[ ...state... ]]></update>
 *     </changes>
 *   </partial-response>
 */
export function parsePartialResponse(xml: string): {
  html: string;
  viewState: string | null;
} {
  // Recopilar todos los fragmentos HTML de los bloques <update>, excepto el del ViewState
  const htmlParts: string[] = [];
  let viewState: string | null = null;

  // Actualización del ViewState
  const vsMatch = xml.match(
    /<update\s+id="javax\.faces\.ViewState[^"]*"><!\[CDATA\[([\s\S]*?)\]\]><\/update>/,
  );
  if (vsMatch) {
    viewState = vsMatch[1].trim();
  }

  // Resto de actualizaciones (tabla, paginador, etc.)
  const updateRegex =
    /<update\s+id="(?!javax\.faces\.ViewState)[^"]*"><!\[CDATA\[([\s\S]*?)\]\]><\/update>/g;
  let m: RegExpExecArray | null;
  while ((m = updateRegex.exec(xml)) !== null) {
    htmlParts.push(m[1]);
  }

  return { html: htmlParts.join('\n'), viewState };
}
