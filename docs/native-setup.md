# Cobijito: pasos para publicar en Google Play y App Store

> El flujo de versiones por etiqueta (pruebas, firma, subida y aprobación) está en [`docs/releases.md`](releases.md); aquí quedan las cuentas y claves que lo alimentan.

La app (`public/`) se empaqueta con Capacitor: `android/` e `ios/` son los proyectos nativos. Los compila GitHub Actions
(`.github/workflows/android.yml`, `ios.yml` y, para versiones firmadas, `release.yml`), no hace falta Mac ni Android Studio.

## Lo que debe crear Cesar (yo no puedo aceptar términos ni pagar)
1. **Google Play Console** (US$25, una vez): https://play.google.com/console . Cuenta personal nueva = prueba cerrada con 12 testers durante 14 días antes de producción.
2. **Apple Developer Program** (US$99/año): https://developer.apple.com/programs/ .
3. En **Firebase** (proyecto baby-tracker-fcf81) agregar dos apps:
   - Android, paquete `app.cobijito`, con las huellas SHA-1 y SHA-256 de la firma. Descargar `google-services.json`.
   - iOS, bundle id `app.cobijito`. Descargar `GoogleService-Info.plist`.
   - En Authentication activar el proveedor **Apple** además de Google.
4. En GitHub, repo > Settings > Secrets > Actions, guardar:
   - `GOOGLE_SERVICES_JSON` (contenido del archivo), `GOOGLE_SERVICE_INFO_PLIST`.
   - `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` (firma para el AAB de Google Play; se genera una vez con `keytool`, y **hay que guardar una copia segura**: si se pierde no se puede actualizar la app).
5. iOS: certificados y perfiles de aprovisionamiento desde la cuenta de Apple, y llave de App Store Connect API para subir a TestFlight (se agrega al workflow cuando existan).

## Qué ya funciona sin nada de lo anterior
- Cada PR compila un **APK de prueba** (artefacto `cobijito-debug-apk`) que se puede instalar en un Android para probar.
- iOS compila para simulador sin firmar, solo para detectar errores.

## Pendientes conocidos
- Iconos y pantalla de inicio de Android/iOS son los de Capacitor; falta generarlos con el logo definitivo.
- El inicio de sesión nativo (Google/Apple) está programado pero **sin probar** hasta tener los archivos de Firebase.
- Firebase se carga desde internet (CDN): sin conexión en el primer arranque no abre. Mejora: incluir los módulos dentro de la app.
- Compras integradas (RevenueCat): la familia nueva queda `pending` y la app muestra una pantalla de suscripción (7 días gratis en la tienda, luego cobro automático) hasta que el webhook confirma la compra. Ya no hay prueba dentro de la app.

## Cobros y servidor (Fase 3)
1. RevenueCat: crear proyecto, conectar App Store Connect y Google Play, crear los productos `mensual` ($4.99) y `anual` ($29.99) con **oferta introductoria de prueba gratis de 7 días en cada tienda** (es la tienda quien la da y cobra; el webhook entrega acceso desde el inicio de la prueba), y un *offering* actual con los dos paquetes. Copiar las claves públicas del SDK a `public/app-config.js` (`revenueCatKeys`).
2. Firebase: plan Blaze con alerta de gasto; `cd functions && npm i`; `firebase functions:secrets:set REVENUECAT_WEBHOOK_AUTH`; `firebase deploy --only functions,firestore:rules`.
3. RevenueCat > Integrations > Webhooks: URL de la función `revenuecatWebhook` (región southamerica-west1) y el mismo valor del secreto en el encabezado Authorization.
4. Poner `useServerFunctions: true` en `public/app-config.js` cuando las funciones estén publicadas.
5. Familias fundadoras (Cesar y Maybel): en la consola de Firestore, `families/{id}` > campo `plan` = `free`, para que nunca se bloqueen. Hacerlo ANTES de publicar: las familias nuevas arrancan en `pending`.
6. Subir `appBuild` en cada versión de tienda; `config/app` con `{minBuild: N}` obliga a actualizar a las versiones más viejas.
7. Firebase Authentication: habilitar los proveedores Correo/contraseña y Apple.

## Widget de iOS (WidgetKit)
- Extensión `ios/App/CobijitoWidget/` (SwiftUI, iOS 17+, tamaño pequeño): nombre del bebé y hora del último sueño, toma y pañal. La app web le pasa los mismos datos que al widget de Android (`WidgetBridge.update`) por un App Group, y `WidgetBridge.swift` pide a iOS redibujarlo.
- Para firmar hace falta en la cuenta de Apple (Cesar): crear el App Group `group.app.cobijito` (el id está en el ajuste de build `APP_GROUP_ID`, un solo lugar) y un App ID con ese grupo para `app.cobijito` y `app.cobijito.widget` (más su perfil de aprovisionamiento).
- El CI de simulador solo comprueba que compila y que el `.appex` queda incrustado.
