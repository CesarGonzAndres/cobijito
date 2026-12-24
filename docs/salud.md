# Salud (crecimiento, vacunas, temperatura, medicinas, informe PDF)

- **Dónde**: pestaña "Salud" (`public/healthview.js`). Datos por niño en `families/{fid}/babies/{bid}/health/{id}` con `kind` = weight | length | head | temp | vaccine | med (reglas: `validHealth` en `firestore.rules`).
- **Encendida** (`appConfig.health = true`, reglas publicadas el 2026-12-24); antes estaba apagada. Para verla antes: abrir la app con `?health=1` (se recuerda en ese aparato; `?health=0` la quita).
- **Orden para encenderla para todos**: 1) desplegar `firestore.rules` (sin esto, guardar da "permission denied"); 2) poner `health: true` en `public/app-config.js` y mezclar.
- **Percentiles**: curvas OMS 0 a 24 meses (`public/who-data.js`, valores LMS de las tablas oficiales de la OMS; `public/who.js` calcula z y percentil). Solo referencia, nunca diagnóstico. Pasados los 24 meses no se muestra percentil.
- **Informe PDF** (`public/report.js` + `public/pdf.js`, sin librerías): una página con crecimiento, últimos 14 días, vacunas, medicinas y temperaturas. A4 (Letter en inglés).
  - Web/PWA: comparte el archivo con la hoja de compartir o lo descarga.
  - App nativa: usa `@capacitor/filesystem` (escribe en caché) + `@capacitor/share`. **Requiere una build nueva** (`cap sync`); en builds anteriores el botón cae a descarga/compartir normal.
- Al borrar un niño o salir la última persona de la familia, también se borra su `health`.
