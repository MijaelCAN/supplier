# SAP — Despacho de exportaciones (TCK-000757 / OBS-034)

Tablas, campos y endpoints que necesita el portal para guardar en SAP el Proceso de despacho.
Hoy el portal lo guarda en Firestore (`despachosExportacion`) de forma provisional.
Los nombres de tablas son una propuesta: se ajustan a la convención de SAP Vistony.

## Resumen

| Tabla | Tipo | Para qué |
|---|---|---|
| `@VIS_DESPEXP` | UDO tipo Documento (cabecera) | Un registro por despacho, con la hora de cada hito (lo que lee BI) |
| `@VIS_DESPEXP_UNI` | Líneas del UDO | Vehículos y choferes del despacho (varias unidades) |
| `@VIS_DESPEXP_LOG` | Líneas del UDO | Quién marcó cada hito, cuándo, si fue a mano y por qué (auditoría, incluye correcciones) |
| `@VIS_DESPEXP_REPR` | Líneas del UDO | Cada reprogramación: fecha y hora anterior y nueva, quién, cuándo y por qué |
| `@VIS_DESPEXP_CORR` | Tabla sin objeto | Último EMB # por país (correlativo) |
| `@VIS_MOTDEMORA` | Tabla sin objeto | Catálogo de motivos de demora |

Como UDO tipo Documento, SAP ya da `DocEntry`, `CreateDate`, `CreateTime`, `UpdateDate`, `UserSign`, `Canceled` y `Status`.

## 1. `@VIS_DESPEXP`: cabecera

| Campo | Tipo SAP | Tamaño | Obligatorio | Descripción |
|---|---|---|---|---|
| `U_Pais` | Alfanumérico | 50 | Sí | Destino (lista o digitado si es "Otro"). Ecuador va por ciudad: `Ecuador Guayaquil` y `Ecuador Quito` son destinos separados con su propio correlativo |
| `U_Embarque` | Numérico (entero) | 11 | Sí | EMB #, correlativo por país. Lo asigna el backend. Único por `U_Pais` + `U_Embarque` |
| `U_FechaCarga` | Fecha | — | Sí | Fecha de carga programada vigente (cambia al reprogramar) |
| `U_HoraProg` | Hora | — | Sí | Horario de carga programado vigente (cambia al reprogramar) |
| `U_FechaCargaOrig` | Fecha | — | Sí | Fecha de carga con la que se registró (no cambia) |
| `U_HoraProgOrig` | Hora | — | Sí | Horario con el que se registró (no cambia) |
| `U_NumReprog` | Numérico | 3 | Sí | Cantidad de reprogramaciones. Por defecto 0 |
| `U_Semana` | Numérico | 2 | Sí | Semana ISO de la fecha de carga (columna SEM del Excel) |
| `U_TipoDocTrans` | Alfanumérico (valores válidos) | 5 | No | `RUC`, `NIT`, `RUT`, `DNI`, `OTRO` |
| `U_NumDocTrans` | Alfanumérico | 20 | No | N.º de documento de la empresa de transporte |
| `U_RazonSocTrans` | Alfanumérico | 254 | No | Razón social del transporte (SUNAT si es RUC) |
| `U_MotivoDemora` | Alfanumérico | 100 | No | Código o texto del catálogo `@VIS_MOTDEMORA` |
| `U_Observaciones` | Texto | — | No | Observaciones |
| `U_FLlegada` / `U_HLlegada` | Fecha / Hora | — | No | Llegada de la unidad |
| `U_FIngreso` / `U_HIngreso` | Fecha / Hora | — | No | Ingreso a planta |
| `U_FIniCarga` / `U_HIniCarga` | Fecha / Hora | — | No | Inicio de carga |
| `U_FFinCarga` / `U_HFinCarga` | Fecha / Hora | — | No | Fin de carga |
| `U_FSalida` / `U_HSalida` | Fecha / Hora | — | No | Salida de la unidad |
| `U_Cancelado` | Alfanumérico (Y/N) | 1 | Sí | Por defecto `N` |
| `U_MotivoCancel` | Alfanumérico | 254 | No | Por qué se canceló (obligatorio al cancelar) |
| `U_CanceladoPor` | Alfanumérico | 20 | No | Código de usuario del portal que canceló |
| `U_CanceladoPorNom` | Alfanumérico | 100 | No | Nombre de quien canceló |
| `U_FCancel` / `U_HCancel` | Fecha / Hora | — | No | Cuándo se canceló |
| `U_CreadoPor` | Alfanumérico | 20 | Sí | Código de usuario del portal (no es el usuario SAP) |
| `U_CreadoPorNom` | Alfanumérico | 100 | Sí | Nombre del usuario que registró |

Los hitos van como columnas en la cabecera para que BI los lea directo, sin pivotear. El tipo Hora de SAP guarda horas y minutos, y para estos tiempos alcanza.

## 2. `@VIS_DESPEXP_UNI`: vehículos y choferes (líneas)

| Campo | Tipo SAP | Tamaño | Descripción |
|---|---|---|---|
| `U_Chofer` | Alfanumérico | 100 | Nombre del chofer |
| `U_Licencia` | Alfanumérico | 20 | N.º de licencia |
| `U_PlacaVeh` | Alfanumérico | 15 | Placa del vehículo |
| `U_PlacaCarreta` | Alfanumérico | 15 | Placa de la carreta |

## 3. `@VIS_DESPEXP_LOG`: registro de hitos (líneas)

Una línea cada vez que se marca o corrige un hito. La cabecera guarda el último valor.

| Campo | Tipo SAP | Tamaño | Descripción |
|---|---|---|---|
| `U_Hito` | Alfanumérico (valores válidos) | 15 | `LLEGADA`, `INGRESO`, `INICIO_CARGA`, `FIN_CARGA`, `SALIDA` |
| `U_Fecha` / `U_Hora` | Fecha / Hora | — | Hora del hito |
| `U_Manual` | Alfanumérico (Y/N) | 1 | `N` = "Marcar ahora" (hora del servidor); `Y` = la escribió COMEX |
| `U_Motivo` | Alfanumérico | 254 | Obligatorio si `U_Manual = Y` |
| `U_Usuario` | Alfanumérico | 20 | Código de usuario del portal |
| `U_UsuarioNom` | Alfanumérico | 100 | Nombre |
| `U_Rol` | Alfanumérico | 20 | `comex`, `seguridad`, `almacen`, `admin` |
| `U_FRegistro` / `U_HRegistro` | Fecha / Hora | — | Cuándo se grabó (distinto de la hora del hito si fue a mano) |

## 4. `@VIS_DESPEXP_REPR`: reprogramaciones (líneas)

Una línea por reprogramación. La cabecera queda con la última programación (`U_FechaCarga`, `U_HoraProg`) y la original (`U_FechaCargaOrig`, `U_HoraProgOrig`).

| Campo | Tipo SAP | Tamaño | Descripción |
|---|---|---|---|
| `U_FechaAnt` / `U_HoraAnt` | Fecha / Hora | — | Programación antes del cambio |
| `U_FechaNueva` / `U_HoraNueva` | Fecha / Hora | — | Nueva programación |
| `U_Motivo` | Alfanumérico | 254 | Por qué se reprogramó (obligatorio) |
| `U_Usuario` | Alfanumérico | 20 | Código de usuario del portal |
| `U_UsuarioNom` | Alfanumérico | 100 | Nombre |
| `U_Rol` | Alfanumérico | 20 | Rol en el portal |
| `U_FRegistro` / `U_HRegistro` | Fecha / Hora | — | Cuándo se reprogramó |

## 5. `@VIS_DESPEXP_CORR`: correlativo por país (sin objeto)

| Campo | Tipo | Descripción |
|---|---|---|
| `Code` | — | Destino normalizado: sin tildes, en minúsculas (`bolivia`, `ecuador guayaquil`, `ecuador quito`, `republica dominicana`) |
| `Name` | — | País como se muestra |
| `U_Ultimo` | Numérico | Último EMB # usado |

Al crear un despacho, el backend lee y actualiza `U_Ultimo` en la **misma transacción** que crea el documento. Así dos usuarios a la vez no sacan el mismo número. Se carga al inicio con el último EMB # de cada país del Excel de COMEX.

## 6. `@VIS_MOTDEMORA`: motivos de demora (sin objeto)

`Code` / `Name`. Carga inicial:

1. Retraso en ingreso de la unidad (APT)
2. Transportista llegó tarde
3. Unidad no pudo llegar a la hora
4. Reprogramado por el transportista
5. Carga no lista
6. Balanza externa / doble carreta
7. Refrigerio del personal
8. Otro

## Endpoints

Todos con el token de sesión del portal y la misma respuesta de siempre: `{ status_code, success, message, data }`.

| Método | Ruta (propuesta) | Qué hace |
|---|---|---|
| `GET` | `/api/Despacho?desde=YYYYMMDD&hasta=YYYYMMDD` | Despachos con fecha de carga en el rango: cabecera, unidades y hitos (con usuario, manual y motivo del último registro de cada uno) |
| `POST` | `/api/Despacho` | Crea el despacho. Asigna `U_Embarque` del correlativo del país. Devuelve `DocEntry` y `U_Embarque` |
| `PATCH` | `/api/Despacho/{DocEntry}` | Actualiza transporte, motivo y observaciones; reemplaza las unidades. **No** cambia país, EMB #, fecha ni hora de carga |
| `POST` | `/api/Despacho/{DocEntry}/Reprogramar` | `{ fechaCarga, horaProg, motivo, usuario, usuarioNombre, rol }`. Agrega una línea en `@VIS_DESPEXP_REPR` con la programación anterior, actualiza `U_FechaCarga`, `U_HoraProg`, `U_Semana` y suma `U_NumReprog` |
| `POST` | `/api/Despacho/{DocEntry}/Hito` | `{ hito, manual, fecha?, hora?, motivo?, usuario, usuarioNombre, rol }`. Sin `manual`, usa la hora del servidor. Actualiza la cabecera y agrega una línea en el log |
| `POST` | `/api/Despacho/{DocEntry}/Cancelar` | `{ motivo, usuario, usuarioNombre, rol }`. Llena `U_Cancelado = Y` y los campos de cancelación con la hora del servidor |
| `GET` | `/api/Despacho/MotivosDemora` | Catálogo de motivos |

### Reglas que el backend debería validar

- Una hora manual (`manual = Y`) solo la registran `comex` o `admin`, y exige motivo.
- Una hora no puede quedar antes del hito anterior ni después del siguiente, ni ser futura.
- Un despacho cancelado no acepta hitos, cambios ni reprogramaciones.
- Reprogramar y cancelar: solo `comex` o `admin`, con motivo obligatorio.
- Solo se reprograma mientras no se haya marcado la llegada; solo se cancela mientras no se haya marcado la salida.
- `U_Pais` + `U_Embarque` es único.

## Pendiente de COMEX

- El último EMB # de cada país en el Excel, para la carga inicial de `@VIS_DESPEXP_CORR`.
