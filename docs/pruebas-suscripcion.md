# Plan de pruebas de la suscripción (Play, cuentas de prueba)

Con `subscribeFirst: false` nada de esto afecta a nadie. Se prueba con una build de la pista de prueba interna y **cuentas de prueba de licencias** (Play Console > Configuración > Pruebas de licencias): las compras no cobran y las suscripciones se aceleran (7 días de prueba ≈ 3 minutos; cada renovación ≈ 5 minutos, máx. 6 renovaciones).

Reglas de oro: la prueba gratis es **una por persona**. La oferta de Play es solo para suscriptores nuevos; además el servidor guarda `trialUsedAt` en la familia y `trialsUsed/{uid}` en cada miembro cuando empieza una prueba.

| # | Caso | Resultado esperado |
|---|------|--------------------|
| 1 | Usuario nuevo inicia sesión, crea familia | Pantalla completa de suscripción con "Hoy no pagas nada", fecha del primer cobro, mensual preseleccionado |
| 2 | Compra mensual con prueba | La app se desbloquea en segundos (webhook); familia `plan: monthly`, `trialUsedAt` y `trialsUsed/{uid}` escritos |
| 3 | Cancela durante la prueba | Sigue usando hasta el fin de la prueba; luego `expired`, modo solo lectura |
| 4 | Desinstala, reinstala, vuelve a entrar | Familia y registros intactos; sigue bloqueada si venció, sin segunda prueba |
| 5 | Después de vencer pulsa "Ver planes" | Sin "7 días gratis": título "Suscríbete para usar Cobijito", botón "Suscribirme · precio" y aviso de cobro hoy |
| 6 | Misma cuenta crea una segunda familia | Pantalla sin prueba (lee `trialsUsed/{uid}`); Play tampoco ofrece la prueba |
| 7 | Mamá entra con código a la familia de papá | Hereda el plan de la familia; no ve la pantalla de compra |
| 8 | Usuario bloqueado | Registros guardados: puede verlos, exportarlos (CSV) y borrarlos; no puede anotar (reglas) |
| 9 | Restaurar compras en un teléfono nuevo | Plan vuelve por RevenueCat → webhook |
| 10 | Web / PWA con familia sin plan | Pantalla que explica que se suscribe desde la app Android/iPhone |
| 11 | Familia fundadora (`plan: free`) | Nunca ve la pantalla ni se bloquea |
| 12 | Falla de pago al renovar | Período de gracia de la tienda; al terminar, `expired` |
