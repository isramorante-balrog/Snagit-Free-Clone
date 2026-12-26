# Runbook de WaterMirror Capture

Todos los comandos son para **PowerShell 7 (`pwsh`)** y funcionan en Windows, macOS y Linux salvo que se indique. Ejecuta las fases en orden. Cada paso que publica o borra algo va solo y después de una verificación.

| Fase | Para qué | ¿Cambia algo fuera de tu equipo? |
|---|---|---|
| [1](#fase-1-descargar-verificar-e-instalar) | Descargar, verificar e instalar | No |
| [2](#fase-2-primer-uso) | Primera captura, captura desde la terminal y grabación | No |
| [3](#fase-3-respaldar-y-mover-la-biblioteca) | Respaldar y mover la biblioteca | No |
| [4](#fase-4-preparar-el-código) | Preparar el código | No |
| [5](#fase-5-comprobar-sin-publicar) | Comprobar y empaquetar sin publicar | No |
| [6](#fase-6-publicar-una-versión) | Publicar una versión | **Sí** |
| [7](#fase-7-retirar-una-versión) | Retirar una versión | **Sí, borra** |

Para usar la aplicación bastan las fases 1 a 3.

## Fase 1. Descargar, verificar e instalar

Necesitas [GitHub CLI](https://cli.github.com) con sesión iniciada. También puedes bajar los archivos desde la página de Releases y seguir en 1.3.

**1.1 Sesión en GitHub**

```powershell
gh auth status
```

Resultado esperado: `✓ Logged in to github.com account <tu usuario>`. Si no aparece, ejecuta `gh auth login`.

**1.2 Descargar**

```powershell
$Repo   = 'isramorante-balrog/WaterMirror-Capture'
$Tag    = 'v1.2.0'
$Folder = Join-Path $HOME 'Downloads' "watermirror-$Tag"
New-Item -ItemType Directory -Path $Folder -Force | Out-Null
gh release download $Tag --repo $Repo --pattern '*win-x64.exe' --pattern 'SHA256SUMS.txt' --dir $Folder
Get-ChildItem $Folder
```

| Parámetro | Significado |
|---|---|
| `$Tag` | Versión que quieres instalar |
| `--repo` | Repositorio de origen |
| `--pattern` | Archivos a bajar. En macOS usa `'*mac-arm64.dmg'` o `'*mac-x64.dmg'`; en Linux `'*.deb'` o `'*.AppImage'` |
| `--dir` | Carpeta de destino |

Resultado esperado: el instalador y `SHA256SUMS.txt`.

**1.3 Verificar**

```powershell
$File     = Get-ChildItem $Folder -File | Where-Object Name -ne 'SHA256SUMS.txt' | Select-Object -First 1
$Expected = (Select-String -Path "$Folder/SHA256SUMS.txt" -SimpleMatch $File.Name).Line.Split(' ')[0]
$Actual   = (Get-FileHash $File.FullName -Algorithm SHA256).Hash
$Actual -eq $Expected
```

Resultado esperado: `True`.

> **STOP & VERIFY:** confirma que la salida es `True` antes de ejecutar el instalador. Si es `False`, borra el archivo y descárgalo otra vez.

**1.4 Instalar**

| Sistema | Comando | Aviso esperado |
|---|---|---|
| Windows | `Start-Process $File.FullName` | SmartScreen: *Más información*, *Ejecutar de todas formas* |
| macOS | `open $File.FullName` y arrastra la app a Aplicaciones | Gatekeeper: *Ajustes del Sistema*, *Privacidad y seguridad*, *Abrir de todos modos* |
| Ubuntu y Debian | `sudo apt install $File.FullName` | Ninguno |
| Otro Linux | `chmod +x $File.FullName`, y luego `& $File.FullName` | Requiere FUSE 2 (`libfuse2`) |

Los avisos aparecen porque los instaladores no están firmados. Éxito: la aplicación abre en *Capturar* y aparece su icono en la bandeja del sistema.

## Fase 2. Primer uso

**2.1 Permisos.** En macOS abre *Ajustes del Sistema*, *Privacidad y seguridad*, y activa WaterMirror Capture en *Grabación de pantalla* y en *Accesibilidad*. Windows no pide nada. En Windows 11, si `Impr Pant` abre Recortes, apágalo en *Configuración*, *Accesibilidad*, *Teclado*.

**2.2 Captura desde la terminal** (Windows)

```powershell
$App = (Get-ChildItem "$env:LOCALAPPDATA\Programs\*\WaterMirror Capture.exe" | Select-Object -First 1).FullName
& $App --capture=full --delay=3 --after=library
```

| Parámetro | Significado | Valores |
|---|---|---|
| `--capture` | Tipo de captura | `all`, `region`, `window`, `full`, `last`, `multi`, `freehand`, `scroll`, `panoramic`, `text`, `color`, `timelapse`, `steps`, `video` |
| `--delay` | Segundos de espera | Un número. Sin él, captura al momento |
| `--after` | Qué hacer con el resultado | `editor`, `clipboard`, `file`, `library` |

Resultado esperado: a los tres segundos aparece una captura nueva en *Biblioteca*. Sirve también en el Programador de tareas.

**2.3 Grabar.** Pulsa `Ctrl+Mayús+6`, arrastra la región y pulsa *Continuar*. Revisa la vista previa.

> **STOP & VERIFY:** confirma que la barra del micrófono se mueve al hablar y que la vista previa muestra lo que quieres grabar antes de pulsar *Grabar*.

Éxito: al pulsar *Terminar* el video se abre en el editor. Si el equipo se apaga a medias, WaterMirror Capture recupera la grabación la próxima vez que abre.

**2.4 Compartir una imagen con datos privados.** Usa *Texto*, *Ocultar datos sensibles*, y revisa el resultado.

> **STOP & VERIFY:** confirma a simple vista que todos los datos quedaron tapados antes de compartir. La detección es automática y puede dejar pasar alguno. Comparte la imagen, no el proyecto `.zarpa`, que conserva el original.

| Problema | Qué revisar |
|---|---|
| Un atajo no responde | Otro programa lo usa. *Ajustes* lo marca y permite cambiarlo |
| La captura sale negra | El programa capturado protege su contenido (video con DRM, banca) |
| No aparece *Sonido del equipo* | No está disponible en Linux |
| El desplazamiento se detiene pronto | Usa *Panorámica* y mueve tú la página |

**2.5 Actualizar.** WaterMirror Capture consulta GitHub al abrir y luego una vez al día. Si hay versión nueva aparece *Actualizar* en la barra lateral, que abre la página de descarga. No instala nada por su cuenta. Para comprobarlo a mano:

```powershell
(Get-Item $App).VersionInfo.ProductVersion
(Invoke-RestMethod 'https://api.github.com/repos/isramorante-balrog/WaterMirror-Capture/releases/latest').tag_name
```

La primera línea muestra la versión instalada y la segunda la publicada. Resultado esperado: el mismo número.

> **STOP & VERIFY:** si son distintas, confirma la huella del instalador nuevo (paso 1.3) antes de ejecutarlo. Se instala encima y conserva la biblioteca y los ajustes.

## Fase 3. Respaldar y mover la biblioteca

La ruta aparece en *Ajustes*, *Archivos*, *Carpeta de la biblioteca*. Cierra WaterMirror Capture desde su icono en la bandeja (*Salir*) antes de empezar.

**3.1 Respaldar**

```powershell
$Library = Read-Host 'Carpeta de la biblioteca'
$Backup  = Join-Path $HOME "watermirror-respaldo-$(Get-Date -Format yyyyMMdd-HHmm)"
Copy-Item -Path $Library -Destination $Backup -Recurse
```

| Parámetro | Significado |
|---|---|
| `-Path` | Carpeta que se copia. No se modifica |
| `-Destination` | Carpeta nueva con la fecha. Cámbiala por una ruta de otro disco si lo prefieres |
| `-Recurse` | Incluye las subcarpetas, una por captura |

**3.2 Comprobar**

```powershell
(Get-ChildItem $Library -Recurse -File | Measure-Object Length -Sum) | Select-Object Count, Sum
(Get-ChildItem $Backup  -Recurse -File | Measure-Object Length -Sum) | Select-Object Count, Sum
```

Resultado esperado: las dos líneas son iguales, en número de archivos y en bytes.

> **STOP & VERIFY:** confirma que ambas líneas coinciden antes de borrar capturas o desinstalar.

**3.3 Usarla en otro lugar.** Copia el respaldo donde quieras y elige esa carpeta en *Ajustes*, *Archivos*. Éxito: las capturas aparecen en *Biblioteca*.

## Fase 4. Preparar el código

```powershell
git clone https://github.com/isramorante-balrog/WaterMirror-Capture.git
Set-Location WaterMirror-Capture
node --version
npm ci
```

Resultado esperado: `v24` o superior, y `added ... packages` sin `npm error`. `npm ci` instala exactamente lo que indica `package-lock.json`.

```powershell
npm start
```

Compila y abre la aplicación. Para no tocar tu biblioteca real, define antes una carpeta de datos aparte:

```powershell
$env:ZARPA_DATA_DIR = Join-Path ([IO.Path]::GetTempPath()) 'zarpa-dev'
```

## Fase 5. Comprobar sin publicar

**5.1 Tipos, estilo y pruebas unitarias**

```powershell
npm run check
$LASTEXITCODE
```

Resultado esperado: `Test Files 1 passed`, `Tests 12 passed` y `0`.

**5.2 Aplicación real**

```powershell
npm run build
npm run test:e2e
$LASTEXITCODE
```

Abre la aplicación, captura, edita, graba y exporta por su cuenta durante un minuto. No muevas el ratón mientras tanto. Usa una carpeta temporal, no tu biblioteca. En Linux sin pantalla hacen falta `xvfb-run`, `openbox` y `xcompmgr`, como en `.github/workflows/ci.yml`.

Resultado esperado: 26 líneas que empiezan con `ok`, ninguna con `FAIL`, y `0`.

```text
ok   scrolling capture (5903 ms)
ok   recognize text and hide the email (6642 ms)
all steps passed
ok   record the real screen (6135 ms)
passed
```

> **STOP & VERIFY:** confirma que ambos `$LASTEXITCODE` son `0` antes de empaquetar.

**5.3 Empaquetar en tu equipo**

```powershell
npm run dist
$Exe = Get-Item 'release/win-unpacked/WaterMirror Capture.exe'
npm run test:packaged -- $Exe.FullName
```

`npm run dist` usa `--publish never`, así que nunca sube nada. El argumento de `test:packaged` es el ejecutable: en Linux `release/linux-unpacked/zarpa`; en macOS `release/mac-arm64/WaterMirror Capture.app/Contents/MacOS/WaterMirror Capture`.

Resultado esperado: tres líneas `ok` y `version 1.2.0`.

**5.4 Ensayo en los tres sistemas**

```powershell
$Repo = 'isramorante-balrog/WaterMirror-Capture'
gh workflow run release.yml --repo $Repo --ref main
Start-Sleep -Seconds 10
$RunId = gh run list --repo $Repo --workflow release.yml --limit 1 --json databaseId --jq '.[0].databaseId'
gh run watch $RunId --repo $Repo --exit-status
```

| Parámetro | Significado |
|---|---|
| `--ref` | Rama que se construye. Desde una rama se construye y prueba, pero no se publica |
| `--workflow`, `--limit` | Localizan la ejecución que acabas de lanzar |
| `--exit-status` | Devuelve error si la ejecución falla |

Resultado esperado: dos trabajos `build` y uno `mac` en verde, y los dos `publish` omitidos.

## Fase 6. Publicar una versión

**6.1 Subir el número de versión**

```powershell
$Version = '1.2.0'
npm version $Version --no-git-tag-version
git add package.json package-lock.json
git commit -m "Version $Version"
git push origin main
```

`--no-git-tag-version` cambia los archivos sin crear la etiqueta, para que publicar siga siendo un paso aparte.

> **STOP & VERIFY:** confirma que el flujo *CI* de ese commit está en verde (`gh run list --repo $Repo --limit 3`) y que `$Version` coincide con `package.json` antes de crear la etiqueta.

**6.2 Publicar**

```powershell
git tag "v$Version"
git push origin "v$Version"
```

También puedes hacerlo desde la web: *Releases*, *Draft a new release*, escribe la etiqueta y pulsa *Publish release*. En ambos casos GitHub tarda unos 10 minutos en construir, probar y adjuntar los instaladores; si una prueba falla no adjunta ninguno.

Windows y Linux se publican primero. Los archivos de macOS se añaden solos cuando GitHub asigna una máquina, que a veces tarda horas. Si ese trabajo se cancela por espera, relánzalo:

```powershell
$RunId = gh run list --repo $Repo --workflow release.yml --branch "v$Version" --limit 1 --json databaseId --jq '.[0].databaseId'
gh run rerun $RunId --failed --repo $Repo
```

`--branch` busca la ejecución de esa etiqueta y `--failed` repite solo los trabajos que no terminaron.

**6.3 Verificar**

```powershell
gh release view "v$Version" --repo $Repo --json tagName,isDraft,assets --jq '{tag:.tagName, draft:.isDraft, files:[.assets[].name]}'
```

Resultado esperado, con siete instaladores y la lista de huellas. Los dos `mac` pueden llegar más tarde:

```json
{
  "tag": "v1.2.0",
  "draft": false,
  "files": [
    "WaterMirror-Capture-1.2.0-linux-amd64.deb",
    "WaterMirror-Capture-1.2.0-linux-x86_64.AppImage",
    "WaterMirror-Capture-1.2.0-mac-arm64.dmg",
    "WaterMirror-Capture-1.2.0-mac-x64.dmg",
    "WaterMirror-Capture-1.2.0-win-arm64.exe",
    "WaterMirror-Capture-1.2.0-win-x64.exe",
    "WaterMirror-Capture-1.2.0-win-x64.zip",
    "SHA256SUMS.txt"
  ]
}
```

## Fase 7. Retirar una versión

Primero ocúltala, que se puede deshacer:

```powershell
gh release edit "v$Version" --repo $Repo --draft=true
```

`--draft=true` la quita de la vista pública sin borrar nada; `--draft=false` la devuelve.

> **STOP & VERIFY:** confirma con `gh release view "v$Version" --repo $Repo` que es la versión correcta y que tienes copia de sus archivos antes de borrarla. Este paso no se puede deshacer.

```powershell
gh release delete "v$Version" --repo $Repo --cleanup-tag
```

`--cleanup-tag` borra también la etiqueta. El comando pide confirmación; no agregues `--yes`.

## Mapa de módulos

| Módulo | Función | Cómo comprobarlo |
|---|---|---|
| `src/main/capture.ts` | Todas las capturas | `npm run test:e2e`, pasos *region*, *window*, *scrolling*, *time-lapse* |
| `src/main/record.ts`, `src/renderer/engine/recorder.ts` | Grabación | `node test/e2e/screen.mjs` |
| `src/main/native/` | Puntero, ventanas, clics y desplazamiento | `npm run test:e2e`, primera línea: `native: ok` |
| `src/main/library.ts`, `share.ts` | Biblioteca, exportar y enviar | Pasos *library search*, *export*, *batch* |
| `src/renderer/editor/` | Editor de imágenes | Pasos *annotate*, *crop* |
| `src/renderer/engine/ocr.ts`, `src/shared/redact.ts` | Texto y datos sensibles | Pasos *recognize text*, *grab text*; `npm test` |
| `src/shared/stitch.ts` | Unir capturas con desplazamiento | `npm test` |
| `src/renderer/views/VideoEditor.tsx`, `engine/media.ts` | Editor de video, MP4 y GIF | Pasos *split, trim and export*, *gif* |
| `electron-builder.yml`, `scripts/archs.mjs` | Instaladores | `npm run test:packaged` |
