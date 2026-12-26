<p align="center"><img src="build/icon.png" width="96" alt=""></p>
<h1 align="center">WaterMirror Capture</h1>
<p align="center">Captura la pantalla, grábala y explícala. Gratis, de código abierto y sin cuenta.<br><a href="README.en.md">English</a> · <a href="https://github.com/isramorante-balrog/WaterMirror-Capture/releases/latest">Descargar</a> · <a href="docs/RUNBOOK.md">Runbook</a> · <a href="SECURITY.md">Privacidad</a></p>

![Editor de WaterMirror Capture con flecha, pasos y datos tapados](docs/img/editor.png)

## Qué hace

| | |
|---|---|
| **Captura** | Región, ventana, pantalla completa, varias regiones, a mano alzada, tamaño fijo, con espera, por intervalos, repetir la última |
| **Páginas largas** | Desplazamiento automático hacia abajo o a la derecha, y panorámica moviendo tú la página |
| **Texto** | Copiar texto de la pantalla, buscarlo en tu biblioteca y editarlo dentro de la imagen. Español e inglés, sin internet |
| **Editor** | Flechas, globos, pasos numerados, formas, sellos, resaltador, lupa, foco, desenfoque, recorte, cortar una franja, borrar, rellenar y mover elementos |
| **Privacidad** | Encuentra correos, teléfonos, tarjetas, claves e IP y los tapa. *Simplificar* cambia el texto por barras para manuales |
| **Acabados** | Sombra, esquinas, borde, orillas rotas o difusas y fondos. Estilos guardados y paleta con los colores de tu marca |
| **Video** | Pantalla o región, micrófono, sonido del equipo, cámara encima o a pantalla completa, fondo borroso, clics resaltados y dibujar mientras grabas |
| **Editor de video** | Dividir, recortar, unir clips e imágenes, silenciar, narrar encima y exportar a MP4 o GIF |
| **Guías** | Una captura en cada clic, con su título. Salen en Word, PDF, web, Markdown o una sola imagen |
| **Plantillas y lotes** | Seis diseños para juntar capturas, y el mismo cambio en muchas imágenes a la vez |
| **Biblioteca** | Todo se guarda solo. Búsqueda, etiquetas, favoritos y filtro por programa |
| **Compartir** | PNG, JPG, WebP, PDF, proyecto editable, Word, PowerPoint, correo, impresora y tus carpetas de Drive, OneDrive o Dropbox |

No hay cuenta, telemetría, anuncios ni versión de pago. WaterMirror Capture consulta una vez al día si hay una versión nueva y te avisa con un botón para descargarla; se apaga en *Ajustes*.

![Seleccionar una región](docs/img/captura.png)

## Instalación

Descarga el archivo de tu sistema en [Releases](https://github.com/isramorante-balrog/WaterMirror-Capture/releases/latest).

| Sistema | Archivo |
|---|---|
| Windows 10 y 11 | `...-win-x64.exe` o `...-win-arm64.exe`. El `.zip` funciona sin instalar |
| macOS | `...-mac-arm64.dmg` (Apple Silicon) o `...-mac-x64.dmg` (Intel) |
| Ubuntu y Debian | `.deb` (recomendado) |
| Otras distribuciones | `.AppImage` |

Los instaladores **no están firmados** con un certificado comercial, así que el sistema avisará la primera vez. En Windows: *Más información* y luego *Ejecutar de todas formas*. En macOS: *Ajustes del Sistema*, *Privacidad y seguridad*, *Abrir de todos modos*. Antes de hacerlo, compara el archivo con `SHA256SUMS.txt`; el [runbook](docs/RUNBOOK.md) explica cómo.

## Atajos

| Tecla | Captura |
|---|---|
| `Impr Pant` | Todo en uno |
| `Ctrl+Mayús+1` a `3` | Región, ventana, pantalla completa |
| `Ctrl+Mayús+4` | Con desplazamiento |
| `Ctrl+Mayús+5` | Copiar texto |
| `Ctrl+Mayús+6` | Grabar video |

Se cambian en *Ajustes*. Si Windows 11 abre Recortes con `Impr Pant`, apágalo en *Configuración*, *Accesibilidad*, *Teclado*.

## Lo que todavía no hace

- No sube nada a internet: no hay enlaces para compartir, comentarios ni colecciones en equipo. Para eso guarda en tu carpeta de Drive, OneDrive o Dropbox.
- No genera subtítulos ni capítulos con IA.
- No instala una impresora virtual. Para capturar un documento, ábrelo como PDF.
- *Quitar fondo* funciona por color: va bien con fondos lisos, no con fotografías.
- *Correo*, *Word* y *PowerPoint* abren el programa y dejan la imagen en el portapapeles para pegarla.
- En Linux no graba el sonido del equipo. Con Wayland el sistema pide permiso y algunas capturas automáticas no están disponibles.
- Las pruebas corren en máquinas de GitHub. Si algo falla en tu equipo, [abre un reporte](https://github.com/isramorante-balrog/WaterMirror-Capture/issues).

## Desarrollo

```powershell
npm ci            # dependencias
npm start         # compilar y abrir
npm run check     # tipos, estilo y pruebas unitarias
npm run test:e2e  # la aplicación real: captura, edita, graba y exporta
npm run dist      # instaladores en release/
```

Electron, TypeScript y React, con [Mediabunny](https://github.com/Vanilagy/mediabunny), [Tesseract.js](https://github.com/naptha/tesseract.js), [MediaPipe](https://github.com/google-ai-edge/mediapipe) y [Koffi](https://koffi.dev). Consulta [CONTRIBUTING.md](CONTRIBUTING.md).

Licencia [MIT](LICENSE). Componentes de terceros en [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). WaterMirror Capture es un proyecto independiente con diseño y código propios. No tiene relación con TechSmith; Snagit es una marca de TechSmith Corporation.

Hasta la versión 1.1 se llamó Zarpa.
