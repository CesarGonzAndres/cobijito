# Turnos de noche y relevo

Los dos papás reparten la noche en cuatro tramos de dos horas. Quien cubre el tramo tiene el turno. Al pasar el turno (con un toque, o solo
a la hora acordada), el otro ve en tres líneas la última comida, el último pañal y si duerme.

- `public/shifts.js`: quién tiene el turno (puro, con pruebas). `public/shiftview.js`: pantallas. `public/quilt.js`: la manta de la noche en Resumen.
- Dato: `families/{fid}/night/shifts` = `{ on, from, slots, last }`. No toca los registros del bebé. Cuidadores: ni leen ni escriben.
- La manta sale de lo ya anotado: no guarda nada y no depende del interruptor.

## Encenderlo
1. Publicar `firestore.rules` (bloque `night`). Solo agrega; lo demás queda igual.
2. Probar en un teléfono abriendo la app con `?relevo=1` (se apaga con `?relevo=0`).
3. `handover: true` en `public/app-config.js`.

Sin el paso 1, con el interruptor apagado, nadie ve nada nuevo. Para apagarlo: `handover: false`.

## Avisos
- App instalada desde la tienda: suena a la hora en que te toca, aunque esté cerrada (alarma del teléfono).
- Si te pasan el turno antes de hora y tu app está cerrada, el teléfono no se entera hasta abrirla o hasta la hora acordada. Avisar en ese momento
  necesita un servidor de notificaciones (Firebase Cloud Messaging con una función; en iPhone, además, la clave de Apple).
- Web: solo avisa con la app abierta o en segundo plano.
