export interface Document {
  rowNumber: number;
  expediente: string;
  administrado: string;
  unidadFiscalizable: string;
  sector: string;
  nroResolucion: string;
  /** UUID extraído del onclick mojarra.jsfcljs – se usa para el POST que descarga el PDF */
  pdfUuid: string | null;
  /** ID completo del componente del botón de descarga, ej. "listarDetalleInfraccionRAAForm:dt:0:j_idt63" */
  pdfBtnId: string | null;
  /** Se resuelve tras la descarga a partir del header Content-Disposition */
  pdfFilename: string | null;
}

export interface ScraperConfig {
  baseUrl: string;
  maxDocuments: number;
  delayBetweenRequests: number;
  maxRetries: number;
  initialBackoffMs: number;
  outputDir: string;
  pdfsDir: string;
}

export interface SessionData {
  cookies: string;
  viewState: string;
  jsessionId: string;
}

export interface PaginationInfo {
  currentPage: number;
  totalPages: number;
  totalRecords: number;
  rowsPerPage: number;
}

export interface DownloadResult {
  document: Document;
  success: boolean;
  filePath?: string;
  error?: string;
  skipped?: boolean;
}

export interface PdfDownloadOptions {
  /** ViewState actual al momento de la descarga */
  viewState: string;
  /** Cookies de sesión */
  cookies: string;
  /** Valor del JSESSIONID */
  jsessionId: string;
  /** URL base del sitio */
  baseUrl: string;
  /** Ruta del formulario (ej. /repdig/consulta/consultaTfa.xhtml) */
  formPath: string;
  /** Campos del formulario que deben enviarse junto con la descarga */
  formFields: Record<string, string>;
}
