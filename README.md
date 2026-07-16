# Scraper Challenge – OEFA / PJ Jurisprudencia

Scraper en TypeScript usando **axios** + **cheerio** (sin automatización de navegador).

---

## Instalación

```bash
git clone <repo-url>
cd scraper-challenge
npm install
```

**Requisitos:** Node.js ≥ 18, npm ≥ 9

---

## Uso

```bash
# Primeros 10 documentos (por defecto, sin VPN)
npm start

# Todos los documentos
MAX_DOCUMENTS=9999 npm start

# Sitio del Poder Judicial (requiere VPN a Perú)
npm run start:pj
```

### Variables de entorno

| Variable        | Por defecto                     | Descripción                              |
|-----------------|---------------------------------|------------------------------------------|
| `BASE_URL`      | `https://publico.oefa.gob.pe`   | URL del sitio objetivo                   |
| `MAX_DOCUMENTS` | `10`                            | Máximo de documentos a extraer           |
| `REQUEST_DELAY` | `1500`                          | Espera en ms entre peticiones HTTP       |

---

## Salida

```
output/
├── data/
│   ├── documents.json         # Metadatos de los documentos extraídos
│   └── failed_downloads.json  # PDFs que fallaron (si los hay)
└── pdfs/
    └── *.pdf
logs/
└── scraper_<timestamp>.log
```

---

## Cómo funciona

1. **Sesión** – GET inicial para obtener la cookie `JSESSIONID` y el campo oculto `javax.faces.ViewState`.
2. **Búsqueda** – POST AJAX (imitando el botón PrimeFaces) con filtros vacíos para obtener todos los registros.
3. **Paginación** – POSTs AJAX sucesivos al paginador del DataTable hasta alcanzar `MAX_DOCUMENTS`.
4. **Extracción** – cheerio parsea cada fila (expediente, administrado, unidad fiscalizable, sector, nro. resolución) y extrae el `param_uuid` del enlace de descarga.
5. **Descarga de PDFs** – POST al formulario con el UUID del documento; el servidor responde con el binario PDF.
6. **Errores 429** – reintentos con backoff exponencial (hasta 5 intentos, máximo 64 s de espera).
