# Cobijito: ambientes y publicación por etiqueta

## Ambientes
| Ambiente | Qué es | Cómo se llega | Datos |
|---|---|---|---|
| **Pruebas** | GitHub Pages `/staging/` (copia de `main`) | Cada push a `main` | Proyecto Firebase de pruebas, separado |
| **Pistas de prueba** | Google Play (pista interna) y TestFlight | Etiqueta `vX.Y.Z` | Producción hasta que exista el proyecto de pruebas nativo (ver abajo) |
| **Producción** | Google Play producción y App Store | Misma etiqueta + aprobación manual de Cesar | Proyecto Firebase de producción (`baby-tracker-fcf81`) |

La web de siempre (`https://cesargonzandres.github.io/baby-tracker/`, raíz) **no cambia**: sigue con los datos reales de Cesar y su esposa.
La copia de pruebas solo aparece en `/staging/` cuando existe la variable `FIREBASE_STAGING_CONFIG` (paso 2 abajo); sin ella el despliegue es idéntico al de hoy.
Nota: raíz y `/staging/` comparten el mismo dominio, así que el navegador comparte `localStorage` (ajustes locales). Los datos de Firestore no se mezclan (proyectos distintos).

## Cómo se publica una versión
1. Todo cambio entra a `main` por PR (las pruebas deben estar en verde).
2. Cesar aprueba y crea la etiqueta: `git tag v1.2.0 && git push origin v1.2.0` (o en GitHub > Releases > Draft a new release, con la etiqueta nueva sobre `main`).
3. `.github/workflows/release.yml` corre solo:
   1. **guard**: la etiqueta debe tener forma `vX.Y.Z` y su commit debe estar en `main`.
   2. **checks**: las mismas pruebas del PR (idiomas, funciones, reglas de Firestore, app en navegador).
   3. **android-apk**: APK de prueba instalable (siempre; no usa secretos).
   4. **android-aab** y **play-internal**: AAB firmado y subida a la pista interna de Google Play. *Inactivo hasta `PLAY_ENABLED=true`.*
   5. **ios-testflight**: archiva, firma y sube a TestFlight. *Inactivo hasta `IOS_ENABLED=true`.*
   6. **play-production** e **ios-production**: se detienen esperando que Cesar apruebe en GitHub (entorno `production`). Al aprobar: Google Play sube a producción con despliegue gradual del 5% (luego se sube en Play Console, ver `docs/runbook.md`) e iOS envía la compilación de TestFlight a revisión (liberación por fases se configura en App Store Connect).
- El número de versión sale de la etiqueta (`v1.2.0` = 1.2.0). El número de compilación (`versionCode` / build de iOS / `appBuild`) es el número de ejecución del workflow: siempre sube, no hay que tocarlo a mano.
- Rehacer una versión: nunca reutilizar una etiqueta; subir a `v1.2.1`.

## Lo que debe hacer Cesar (yo no puedo crear cuentas, aceptar términos ni activar cobros)
### Ahora (no cuesta nada)
1. **Entorno `production`** (obligatorio para que existan las aprobaciones): GitHub > repo > Settings > Environments > New environment `production` > *Required reviewers*: Cesar. Marcar *Prevent self-review* solo si hay otro revisor.
2. **Proyecto Firebase de pruebas** (plan Spark, gratis; no activar Blaze):
   - console.firebase.google.com > Add project, por ejemplo `cobijito-staging` (el ID debe ser único; el mío no puedo reservarlo).
   - Build > Firestore Database > Create, región `southamerica-west1`, modo producción.
   - Build > Authentication > Get started > activar Google y, en Settings > Authorized domains, agregar `cesargonzandres.github.io`.
   - Project settings > Your apps > Web (`</>`) > registrar; copiar el objeto `firebaseConfig`.
   - Publicar las reglas: `npx firebase-tools deploy --only firestore:rules,firestore:indexes --project <id-de-pruebas>`.
   - GitHub > Settings > Secrets and variables > Actions > pestaña **Variables** > New: `FIREBASE_STAGING_CONFIG` con el `firebaseConfig` como JSON (`{"apiKey":"...","authDomain":"...","projectId":"...","appId":"..."}`).
   - Próximo push a `main`: la copia queda en `https://cesargonzandres.github.io/baby-tracker/staging/`.
3. **Protección de etiquetas** para que nadie más publique: Settings > Rules > Rulesets > New tag ruleset, patrón `v*`, restringir creación (y bloquear borrar/actualizar) a Cesar.
### Cuando las cuentas de tienda estén verificadas
4. Seguir `docs/native-setup.md` (cuentas, apps en Firebase, llave de firma Android).
5. **Google Play**: Play Console > Setup > API access > crear cuenta de servicio con permiso de lanzamientos; guardar su JSON en el secreto `PLAY_SERVICE_ACCOUNT_JSON`. La primera versión del AAB hay que subirla a mano una vez en Play Console (Google lo exige para crear la app). Secretos: `GOOGLE_SERVICES_JSON`, `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Al terminar: variable `PLAY_ENABLED` = `true`.
6. **Apple**: certificado de distribución (`.p12`) y perfil de aprovisionamiento App Store para `app.cobijito`; llave de App Store Connect API (rol App Manager). Secretos: `GOOGLE_SERVICE_INFO_PLIST`, `IOS_DIST_CERT_P12_BASE64`, `IOS_DIST_CERT_PASSWORD`, `IOS_PROVISION_PROFILE_BASE64`, `IOS_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`. Al terminar: variable `IOS_ENABLED` = `true`.
7. (Recomendado) Un segundo proyecto Firebase de pruebas para las apps nativas, para que las pistas de prueba no escriban en datos reales; requiere builds por ambiente y se agrega cuando existan las cuentas.

## Advertencias
- Los pasos de tiendas (4 a 6 del flujo) **no se han podido probar** sin cuentas ni secretos; están escritos según la documentación de cada herramienta y se afinan en la primera ejecución real con las variables activadas. El resto (guard, pruebas, APK, copia de pruebas) corre desde ya.
- Los workflows de tiendas solo leen secretos al correr sobre una etiqueta, nunca en PRs.
- Antes de lanzar a producción por primera vez, las reglas de Firestore y funciones se despliegan a mano (ver `docs/runbook.md`); este flujo no toca Firebase de producción.
