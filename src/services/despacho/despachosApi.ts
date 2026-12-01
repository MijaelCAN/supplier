// src/services/despacho/despachosApi.ts
// Proceso de despacho de exportaciones (TCK-000757): tiempos de la operación desde que llega la unidad hasta que sale.
// PROVISIONAL: mientras SAP no tenga el UDO de despachos ni sus endpoints, se guarda en Firestore (despachosExportacion).
// La página solo usa las funciones de este archivo: al existir el API se cambia aquí y la pantalla no se toca.
import {
    collection,
    doc,
    onSnapshot,
    orderBy,
    query,
    runTransaction,
    serverTimestamp,
    Timestamp,
    updateDoc,
    where,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { useAuthStore } from '@/store/authStore';
import { UserRole } from '@/routes/menuTypes';
import { fetchSunatSupplierData } from '@/services/providers/providersApi';

const COLLECTION = 'despachosExportacion';
/** Último N.º de embarque usado por país: contadoresDespacho/{país normalizado} → { pais, ultimo } */
const CONTADORES = 'contadoresDespacho';

/**
 * Último EMB # que COMEX usó en su Excel por país, para seguir el correlativo. Solo se usa la primera vez,
 * cuando el país aún no tiene contador en Firestore. Un país que no está aquí empieza en 1.
 */
const ULTIMO_EMBARQUE_INICIAL: Record<string, number> = {
    // bolivia: 0,
    // 'ecuador guayaquil': 0,
    // 'ecuador quito': 0,
};

/** Hitos de la operación, en orden */
export type HitoKey = 'llegada' | 'ingreso' | 'inicioCarga' | 'finCarga' | 'salida';

export const HITOS: { key: HitoKey; label: string; roles: UserRole[] }[] = [
    { key: 'llegada', label: 'Llegada de la unidad', roles: [UserRole.SEGURIDAD] },
    { key: 'ingreso', label: 'Ingreso a planta', roles: [UserRole.SEGURIDAD] },
    { key: 'inicioCarga', label: 'Inicio de carga', roles: [UserRole.ALMACEN] },
    { key: 'finCarga', label: 'Fin de carga', roles: [UserRole.ALMACEN] },
    { key: 'salida', label: 'Salida de la unidad', roles: [UserRole.SEGURIDAD] },
];

export const puedeGestionarDespacho = (rol: UserRole | undefined) => rol === UserRole.ADMIN || rol === UserRole.COMEX;

/** "Marcar ahora": el área dueña del hito, COMEX y Admin */
export const puedeMarcarHito = (rol: UserRole | undefined, hito: HitoKey): boolean => {
    if (!rol) return false;
    if (puedeGestionarDespacho(rol)) return true;
    return HITOS.find((h) => h.key === hito)?.roles.includes(rol) ?? false;
};

/** Registrar en otro momento o corregir una hora: solo COMEX y Admin */
export const puedeEditarHoraHito = (rol: UserRole | undefined) => puedeGestionarDespacho(rol);

/** Catálogo de motivos de demora, sacado de las observaciones del Excel de COMEX. Para BI vale más que el texto libre. */
export const MOTIVOS_DEMORA = [
    'Retraso en ingreso de la unidad (APT)',
    'Transportista llegó tarde',
    'Unidad no pudo llegar a la hora',
    'Reprogramado por el transportista',
    'Carga no lista',
    'Balanza externa / doble carreta',
    'Refrigerio del personal',
    'Otro',
] as const;

/** Destinos frecuentes; con "Otro" se digita. Ecuador va por ciudad: cada destino lleva su propio correlativo de EMB #. */
export const PAISES_DESTINO = ['Bolivia', 'Ecuador Guayaquil', 'Ecuador Quito', 'Chile', 'Paraguay', 'Honduras', 'República Dominicana'] as const;
export const OTRO_DESTINO = 'Otro';

export type TipoDocumentoTransporte = 'RUC' | 'NIT' | 'RUT' | 'DNI' | 'OTRO';

export const TIPOS_DOCUMENTO: { key: TipoDocumentoTransporte; label: string }[] = [
    { key: 'RUC', label: 'RUC (Perú)' },
    { key: 'NIT', label: 'NIT' },
    { key: 'RUT', label: 'RUT' },
    { key: 'DNI', label: 'DNI' },
    { key: 'OTRO', label: 'Otro' },
];

export interface Transporte {
    tipoDocumento: TipoDocumentoTransporte;
    numeroDocumento: string;
    razonSocial: string;
}

export interface UnidadDespacho {
    chofer: string;
    licencia: string;
    placaVehiculo: string;
    placaCarreta: string;
}

export interface HitoRegistro {
    fecha: string;          // ISO
    usuario: string;
    usuarioNombre: string;
    rol: string;
    /** true si la hora la escribió COMEX (registro en otro momento o corrección) en vez de "Marcar ahora" */
    manual: boolean;
    motivoManual?: string;
}

export type EstadoDespacho = 'PROGRAMADO' | 'REPROGRAMADO' | 'EN_PATIO' | 'EN_PLANTA' | 'EN_CARGA' | 'CARGADO' | 'DESPACHADO' | 'CANCELADO';

export const ESTADO_DESPACHO: Record<EstadoDespacho, { label: string; color: 'default' | 'primary' | 'secondary' | 'warning' | 'success' | 'danger' }> = {
    PROGRAMADO: { label: 'Programado', color: 'default' },
    REPROGRAMADO: { label: 'Reprogramado', color: 'secondary' },
    EN_PATIO: { label: 'Unidad en patio', color: 'warning' },
    EN_PLANTA: { label: 'En planta', color: 'primary' },
    EN_CARGA: { label: 'En carga', color: 'warning' },
    CARGADO: { label: 'Cargado', color: 'primary' },
    DESPACHADO: { label: 'Despachado', color: 'success' },
    CANCELADO: { label: 'Cancelado', color: 'danger' },
};

/** Quién hizo una acción, cuándo y por qué (cancelación y reprogramación) */
export interface RegistroAccion {
    motivo: string;
    usuario: string;
    usuarioNombre: string;
    rol: string;
    fecha: string;          // ISO, cuándo se hizo
}

export interface Reprogramacion extends RegistroAccion {
    fechaAnterior: string;  // YYYY-MM-DD
    horaAnterior: string;   // HH:mm
    fechaNueva: string;
    horaNueva: string;
}

/**
 * Lo que COMEX registra o edita. País y EMB # no cambian después del alta; fecha y hora de carga solo cambian
 * con Reprogramar (queda quién, cuándo y por qué).
 */
export interface DespachoDatos {
    pais: string;
    fechaCarga: string;         // YYYY-MM-DD
    horaProgramada: string;     // HH:mm
    transporte: Transporte;
    unidades: UnidadDespacho[];
    motivoDemora?: string;
    observaciones?: string;
}

export interface Despacho extends DespachoDatos {
    id: string;
    /** Correlativo por país (EMB #) */
    embarque: number;
    semana: number;
    hitos: Partial<Record<HitoKey, HitoRegistro>>;
    /** Programación con la que se registró, antes de cualquier reprogramación */
    fechaCargaOriginal: string;
    horaProgramadaOriginal: string;
    reprogramaciones: Reprogramacion[];
    cancelado: boolean;
    cancelacion?: RegistroAccion | null;
    creadoPor: string;
    creadoPorNombre: string;
    creadoEn?: string;
    /** DocEntry del registro en SAP, cuando exista la integración */
    sapDocEntry?: number | null;
}

export const estadoDespacho = (d: Pick<Despacho, 'hitos' | 'cancelado' | 'reprogramaciones'>): EstadoDespacho => {
    if (d.cancelado) return 'CANCELADO';
    const h = d.hitos;
    if (h.salida) return 'DESPACHADO';
    if (h.finCarga) return 'CARGADO';
    if (h.inicioCarga) return 'EN_CARGA';
    if (h.ingreso) return 'EN_PLANTA';
    if (h.llegada) return 'EN_PATIO';
    return d.reprogramaciones.length > 0 ? 'REPROGRAMADO' : 'PROGRAMADO';
};

/** Se reprograma mientras la unidad no llega; se cancela mientras no sale */
export const puedeReprogramar = (d: Despacho) => !d.cancelado && !d.hitos.llegada;
export const puedeCancelar = (d: Despacho) => !d.cancelado && !d.hitos.salida;

/** Semana ISO de la fecha de carga (la columna SEM del Excel) */
export const semanaIso = (fechaYmd: string): number => {
    const [y, m, d] = fechaYmd.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    const day = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    return Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
};

/** Clave del contador: sin tildes, minúsculas, sin espacios dobles ("República Dominicana" → "republica dominicana") */
export const clavePais = (pais: string) =>
    pais.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Hora programada de carga como fecha local */
export const fechaProgramada = (d: Pick<Despacho, 'fechaCarga' | 'horaProgramada'>): Date | null => {
    if (!d.fechaCarga || !d.horaProgramada) return null;
    const f = new Date(`${d.fechaCarga}T${d.horaProgramada}:00`);
    return Number.isNaN(f.getTime()) ? null : f;
};

const minutosEntre = (desde?: string | Date | null, hasta?: string | Date | null): number | null => {
    if (!desde || !hasta) return null;
    const a = new Date(desde).getTime();
    const b = new Date(hasta).getTime();
    if (Number.isNaN(a) || Number.isNaN(b)) return null;
    return Math.round((b - a) / 60_000);
};

/** Tiempos de la operación en minutos. Los mide BI; aquí se muestran para que COMEX los vea al registrar. */
export const tiemposDespacho = (d: Despacho) => {
    const h = d.hitos;
    return {
        /** Llegada vs. horario programado (positivo = llegó tarde) */
        retrasoLlegada: minutosEntre(fechaProgramada(d), h.llegada?.fecha),
        /** Inicio de carga vs. horario programado (columna "inicio vs hora de carga" del Excel) */
        retrasoInicio: minutosEntre(fechaProgramada(d), h.inicioCarga?.fecha),
        /** Desde que llega hasta que empieza a cargar */
        espera: minutosEntre(h.llegada?.fecha, h.inicioCarga?.fecha),
        /** Tiempo de carga */
        carga: minutosEntre(h.inicioCarga?.fecha, h.finCarga?.fecha),
        /** Llegada → salida */
        permanencia: minutosEntre(h.llegada?.fecha, h.salida?.fecha),
    };
};

export const formatMinutos = (min: number | null): string => {
    if (min === null) return '—';
    const signo = min < 0 ? '-' : '';
    const abs = Math.abs(min);
    const horas = Math.floor(abs / 60);
    const mins = abs % 60;
    return horas > 0 ? `${signo}${horas} h ${mins} min` : `${signo}${mins} min`;
};

/** Razón social del RUC en SUNAT (mismo servicio que Registrar proveedor) */
export const buscarRazonSocialRuc = async (ruc: string): Promise<string> => {
    const res = await fetchSunatSupplierData(ruc);
    const nombre = res.data?.nombre_o_razon_social?.trim();
    if (!nombre) throw new Error('SUNAT no devolvió la razón social de ese RUC.');
    return nombre;
};

const toIso = (value: unknown): string | undefined => {
    if (value instanceof Timestamp) return value.toDate().toISOString();
    if (typeof value === 'string') return value;
    return undefined;
};

const mapHitos = (raw: unknown): Despacho['hitos'] => {
    const hitos: Despacho['hitos'] = {};
    if (!raw || typeof raw !== 'object') return hitos;
    for (const { key } of HITOS) {
        const h = (raw as Record<string, Record<string, unknown> | undefined>)[key];
        const fecha = toIso(h?.fecha);
        if (!h || !fecha) continue;
        hitos[key] = {
            fecha,
            usuario: String(h.usuario ?? ''),
            usuarioNombre: String(h.usuarioNombre ?? ''),
            rol: String(h.rol ?? ''),
            manual: Boolean(h.manual),
            ...(h.motivoManual ? { motivoManual: String(h.motivoManual) } : {}),
        };
    }
    return hitos;
};

const mapUnidades = (raw: unknown): UnidadDespacho[] =>
    Array.isArray(raw)
        ? raw.map((u) => ({
            chofer: String(u?.chofer ?? ''),
            licencia: String(u?.licencia ?? ''),
            placaVehiculo: String(u?.placaVehiculo ?? ''),
            placaCarreta: String(u?.placaCarreta ?? ''),
        }))
        : [];

const mapAccion = (raw: unknown): RegistroAccion | null => {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    return {
        motivo: String(r.motivo ?? ''),
        usuario: String(r.usuario ?? ''),
        usuarioNombre: String(r.usuarioNombre ?? ''),
        rol: String(r.rol ?? ''),
        fecha: toIso(r.fecha) ?? '',
    };
};

const mapReprogramaciones = (raw: unknown): Reprogramacion[] =>
    Array.isArray(raw)
        ? raw.map((r) => ({
            ...(mapAccion(r) as RegistroAccion),
            fechaAnterior: String(r?.fechaAnterior ?? ''),
            horaAnterior: String(r?.horaAnterior ?? ''),
            fechaNueva: String(r?.fechaNueva ?? ''),
            horaNueva: String(r?.horaNueva ?? ''),
        }))
        : [];

const usuarioActual = () => {
    const user = useAuthStore.getState().currentUser;
    return {
        usuario: user?.userCode || user?.username || '',
        usuarioNombre: user?.fullName || user?.username || '',
        rol: user?.role ?? '',
    };
};

const placa = (v: string) => v.trim().toUpperCase().replace(/\s+/g, '');

/** Campos editables, limpios. País, EMB # y programación van aparte (alta y Reprogramar). */
const limpiarDatos = (datos: DespachoDatos) => ({
    transporte: {
        tipoDocumento: datos.transporte.tipoDocumento,
        numeroDocumento: datos.transporte.numeroDocumento.trim(),
        razonSocial: datos.transporte.razonSocial.trim(),
    },
    unidades: datos.unidades
        .map((u) => ({
            chofer: u.chofer.trim(),
            licencia: u.licencia.trim().toUpperCase(),
            placaVehiculo: placa(u.placaVehiculo),
            placaCarreta: placa(u.placaCarreta),
        }))
        .filter((u) => u.chofer || u.licencia || u.placaVehiculo || u.placaCarreta),
    motivoDemora: datos.motivoDemora ?? '',
    observaciones: datos.observaciones?.trim() ?? '',
});

/**
 * Despachos con fecha de carga en el rango, en tiempo real: lo que marca Seguridad o Almacén aparece sin recargar.
 * Devuelve la función para dejar de escuchar.
 */
export const subscribeDespachos = (
    desde: string,
    hasta: string,
    onData: (despachos: Despacho[]) => void,
    onError: (error: Error) => void,
) => {
    const q = query(
        collection(db, COLLECTION),
        where('fechaCarga', '>=', desde),
        where('fechaCarga', '<=', hasta),
        orderBy('fechaCarga', 'asc'),
    );
    return onSnapshot(
        q,
        (snap) => {
            const despachos = snap.docs.map((d) => {
                const data = d.data();
                const t = data.transporte ?? {};
                return {
                    id: d.id,
                    pais: data.pais ?? '',
                    embarque: Number(data.embarque) || 0,
                    fechaCarga: data.fechaCarga ?? '',
                    horaProgramada: data.horaProgramada ?? '',
                    transporte: {
                        tipoDocumento: (t.tipoDocumento ?? 'RUC') as TipoDocumentoTransporte,
                        numeroDocumento: t.numeroDocumento ?? '',
                        razonSocial: t.razonSocial ?? '',
                    },
                    unidades: mapUnidades(data.unidades),
                    motivoDemora: data.motivoDemora ?? '',
                    observaciones: data.observaciones ?? '',
                    semana: data.semana ?? semanaIso(data.fechaCarga),
                    hitos: mapHitos(data.hitos),
                    fechaCargaOriginal: data.fechaCargaOriginal ?? data.fechaCarga ?? '',
                    horaProgramadaOriginal: data.horaProgramadaOriginal ?? data.horaProgramada ?? '',
                    reprogramaciones: mapReprogramaciones(data.reprogramaciones),
                    // Los registros de prueba de la primera versión usaban "anulado"
                    cancelado: Boolean(data.cancelado ?? data.anulado),
                    cancelacion: mapAccion(data.cancelacion),
                    creadoPor: data.creadoPor ?? '',
                    creadoPorNombre: data.creadoPorNombre ?? '',
                    creadoEn: toIso(data.creadoEn),
                    sapDocEntry: data.sapDocEntry ?? null,
                } satisfies Despacho;
            });
            // Mismo día: por hora programada
            despachos.sort((a, b) => `${a.fechaCarga} ${a.horaProgramada}`.localeCompare(`${b.fechaCarga} ${b.horaProgramada}`));
            onData(despachos);
        },
        (error) => onError(error),
    );
};

/**
 * Crea el despacho con el siguiente EMB # del país. El contador y el despacho se graban en la misma transacción,
 * así dos usuarios a la vez no sacan el mismo número. Devuelve el id y el número asignado.
 */
export const crearDespacho = async (datos: DespachoDatos): Promise<{ id: string; embarque: number }> => {
    const pais = datos.pais.trim();
    if (!pais) throw new Error('Indica el país de destino.');
    const clave = clavePais(pais);
    const u = usuarioActual();
    const contadorRef = doc(db, CONTADORES, clave);
    const despachoRef = doc(collection(db, COLLECTION));

    const embarque = await runTransaction(db, async (tx) => {
        const contador = await tx.get(contadorRef);
        const ultimo = contador.exists() ? Number(contador.data().ultimo) || 0 : ULTIMO_EMBARQUE_INICIAL[clave] ?? 0;
        const siguiente = ultimo + 1;
        tx.set(contadorRef, { pais, ultimo: siguiente, actualizadoEn: serverTimestamp() });
        tx.set(despachoRef, {
            ...limpiarDatos(datos),
            fechaCarga: datos.fechaCarga,
            horaProgramada: datos.horaProgramada,
            semana: semanaIso(datos.fechaCarga),
            fechaCargaOriginal: datos.fechaCarga,
            horaProgramadaOriginal: datos.horaProgramada,
            reprogramaciones: [],
            pais,
            paisClave: clave,
            embarque: siguiente,
            hitos: {},
            cancelado: false,
            cancelacion: null,
            creadoPor: u.usuario,
            creadoPorNombre: u.usuarioNombre,
            creadoEn: serverTimestamp(),
            actualizadoEn: serverTimestamp(),
            sapDocEntry: null,
        });
        return siguiente;
    });
    return { id: despachoRef.id, embarque };
};

export const actualizarDespacho = async (id: string, datos: DespachoDatos): Promise<void> => {
    await updateDoc(doc(db, COLLECTION, id), {
        ...limpiarDatos(datos),
        actualizadoEn: serverTimestamp(),
    });
};

/**
 * Marca un hito. Sin `fechaManual` usa la hora del servidor ("Marcar ahora"); con ella (solo COMEX/Admin) guarda
 * la hora indicada y exige el motivo, para que BI pueda distinguir unos de otros.
 */
export const marcarHito = async (
    id: string,
    hito: HitoKey,
    opciones?: { fechaManual?: Date; motivoManual?: string },
): Promise<void> => {
    const u = usuarioActual();
    const manual = !!opciones?.fechaManual;
    if (manual && !puedeEditarHoraHito(u.rol as UserRole)) {
        throw new Error('Solo COMEX puede registrar o corregir una hora.');
    }
    if (manual && !opciones?.motivoManual?.trim()) {
        throw new Error('Indica el motivo.');
    }
    await updateDoc(doc(db, COLLECTION, id), {
        [`hitos.${hito}`]: {
            fecha: manual ? Timestamp.fromDate(opciones!.fechaManual!) : serverTimestamp(),
            ...u,
            manual,
            ...(manual ? { motivoManual: opciones!.motivoManual!.trim() } : {}),
        },
        actualizadoEn: serverTimestamp(),
    });
};

/**
 * Reprograma la carga (solo COMEX/Admin, mientras la unidad no llega). Guarda la programación anterior y la nueva,
 * quién, cuándo y por qué. Lee el despacho en la transacción para no perder una reprogramación hecha a la vez.
 */
export const reprogramarDespacho = async (
    id: string,
    nueva: { fechaCarga: string; horaProgramada: string; motivo: string },
): Promise<void> => {
    const u = usuarioActual();
    if (!puedeGestionarDespacho(u.rol as UserRole)) throw new Error('Solo COMEX puede reprogramar.');
    if (!nueva.motivo.trim()) throw new Error('Indica el motivo de la reprogramación.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nueva.fechaCarga) || !/^\d{2}:\d{2}$/.test(nueva.horaProgramada)) {
        throw new Error('Indica la nueva fecha y hora de carga.');
    }
    const ref = doc(db, COLLECTION, id);
    await runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) throw new Error('El despacho ya no existe.');
        const data = snap.data();
        if (data.cancelado ?? data.anulado) throw new Error('El despacho está cancelado.');
        if (data.hitos?.llegada) throw new Error('La unidad ya llegó: no se puede reprogramar.');
        if (data.fechaCarga === nueva.fechaCarga && data.horaProgramada === nueva.horaProgramada) {
            throw new Error('La nueva fecha y hora son iguales a las actuales.');
        }
        const registro = {
            fechaAnterior: data.fechaCarga ?? '',
            horaAnterior: data.horaProgramada ?? '',
            fechaNueva: nueva.fechaCarga,
            horaNueva: nueva.horaProgramada,
            motivo: nueva.motivo.trim(),
            ...u,
            // serverTimestamp no se permite dentro de un arreglo
            fecha: Timestamp.now(),
        };
        tx.update(ref, {
            fechaCarga: nueva.fechaCarga,
            horaProgramada: nueva.horaProgramada,
            semana: semanaIso(nueva.fechaCarga),
            // Los registros anteriores a este campo toman su programación actual como original
            fechaCargaOriginal: data.fechaCargaOriginal ?? data.fechaCarga ?? '',
            horaProgramadaOriginal: data.horaProgramadaOriginal ?? data.horaProgramada ?? '',
            reprogramaciones: [...(Array.isArray(data.reprogramaciones) ? data.reprogramaciones : []), registro],
            actualizadoEn: serverTimestamp(),
        });
    });
};

/** Cancela el despacho (solo COMEX/Admin, mientras la unidad no sale): quién, cuándo y por qué */
export const cancelarDespacho = async (id: string, motivo: string): Promise<void> => {
    const u = usuarioActual();
    if (!puedeGestionarDespacho(u.rol as UserRole)) throw new Error('Solo COMEX puede cancelar.');
    if (!motivo.trim()) throw new Error('Indica el motivo de la cancelación.');
    await updateDoc(doc(db, COLLECTION, id), {
        cancelado: true,
        cancelacion: { motivo: motivo.trim(), ...u, fecha: serverTimestamp() },
        actualizadoEn: serverTimestamp(),
    });
};
