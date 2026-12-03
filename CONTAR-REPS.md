# Contar reps con la cámara (versión modificada de openGym)

Esta versión de openGym añade un contador de repeticiones con la cámara del celular.

## Cómo se usa

1. En un entrenamiento, toca el **icono de cámara** junto al nombre del ejercicio. Cuenta la
   siguiente serie que te falte. También está en el menú de cada serie (toca el número de la serie):
   **Contar reps con la cámara**.
2. Apoya el celular **de lado**, a 2 o 3 metros, de forma que se vea el brazo completo
   (hombro, codo y muñeca) o la pierna completa (cadera, rodilla y tobillo).
3. Toca **Empezar**. Hay una cuenta atrás de 5 segundos para ponerte en posición.
4. Cada repetición suena un pitido y el número grande sube. La barra verde de la derecha se llena
   cuando llegas al fondo de la repetición.
5. Al terminar, toca **Guardar N reps**: el número queda en la serie. La serie no se marca como
   hecha, para que la revises tú. Con **−** y **+** corriges una rep de más o de menos.

### Ajustes por ejercicio

- **Articulación a seguir**: codo (press de banca, extensión de tríceps, curl...) o rodilla
  (hack squat, sentadilla, prensa...). Se elige sola según el ejercicio, y puedes cambiarla.
- **Fondo de la repetición**: el ángulo que tienes que pasar para que cuente. Más a la izquierda
  pide más profundidad; más a la derecha cuenta más fácil. Debajo ves el ángulo de ahora mismo,
  útil para ajustarlo la primera vez.
- Lo que elijas se guarda para ese ejercicio en el celular.

Valores de partida: codo 100° (arriba 150°), rodilla 115° (arriba 155°).

### Privacidad

Todo pasa dentro del celular. No se graba video y ninguna imagen sale del teléfono. El modelo
de detección (MediaPipe Pose, licencia Apache 2.0) viene dentro de la app y funciona sin internet.

## Cómo generar el APK

### Opción fácil: GitHub Actions

1. Sube este código a un repositorio tuyo en GitHub (por ejemplo, un fork de
   `DuarteSantos8/openGym` con estos cambios).
2. En la pestaña **Actions**, abre **Build APK** y toca **Run workflow**.
3. Cuando termine (unos 15 minutos), descarga **openGym-reps-camera-apk** en *Artifacts*,
   descomprímelo e instala el `.apk` en el celular (Android pedirá permitir instalar apps de
   origen desconocido).

### Opción en un computador

Hace falta Node 22, Java 21 y Android Studio (o el Android SDK).

```bash
cd frontend
npm ci
npm run build:mobile
cd android
./gradlew :app:assembleSideloadDebug
# El APK queda en app/build/outputs/apk/sideload/debug/
```

El APK se instala **al lado** del openGym oficial (se llama "openGym Test"), no lo reemplaza.

## Pasar tus datos

1. En tu openGym actual: **Ajustes → Datos y copia de seguridad → Exportar copia**.
2. En la nueva: **Ajustes → Datos y copia de seguridad → Importar copia** y elige ese archivo.

Si usas un servidor propio, basta con conectar la nueva app al mismo servidor.

## Qué cambió en el código

- `frontend/src/lib/rep-counter.ts` (+ test): ángulos de las articulaciones y el conteo.
- `frontend/src/components/RepCam.jsx`: la pantalla de la cámara.
- `frontend/src/views/Workout.jsx`: el botón de cámara y la opción en el menú de la serie.
- `frontend/scripts/stage-pose.mjs`: copia el modelo de `@mediapipe/pose` a la app al compilar.
- Textos nuevos en `frontend/src/locales/` (en español traducidos; en los demás idiomas, en inglés).
- `.github/workflows/build-apk.yml`: genera el APK en GitHub.
