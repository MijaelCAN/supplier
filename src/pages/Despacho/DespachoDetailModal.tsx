// src/pages/Despacho/DespachoDetailModal.tsx
// Detalle del despacho: datos del embarque, tiempos de la operación y la línea de hitos (llegada → salida).
// Seguridad y Almacén marcan sus hitos con "Marcar ahora"; COMEX/Admin marcan cualquiera, registran en otro
// momento, corrigen horas, editan, reprograman y cancelan (quién, cuándo y por qué).
import { useEffect, useState } from 'react';
import {
    Button,
    Chip,
    Input,
    Modal,
    ModalBody,
    ModalContent,
    ModalFooter,
    ModalHeader,
    Textarea,
} from '@heroui/react';
import { ArrowPathIcon, CheckIcon, ClockIcon, NoSymbolIcon, PencilSquareIcon } from '@heroicons/react/24/outline';
import { DateInput } from '@/components/DateInput';
import { useAuth } from '@/store/authStore';
import { AREA_POR_ROL } from '@/services/agenda/trazabilidadApi';
import {
    cancelarDespacho,
    Despacho,
    ESTADO_DESPACHO,
    estadoDespacho,
    formatMinutos,
    HITOS,
    HitoKey,
    marcarHito,
    puedeGestionarDespacho,
    puedeEditarHoraHito,
    puedeCancelar,
    puedeMarcarHito,
    puedeReprogramar,
    reprogramarDespacho,
    tiemposDespacho,
} from '@/services/despacho/despachosApi';

interface Props {
    despacho: Despacho | null;
    onClose: () => void;
    onEditar: (despacho: Despacho) => void;
}

const fechaCorta = (ymd: string) => ymd.split('-').reverse().join('/');

const formatFechaHora = (iso?: string) => {
    if (!iso) return '';
    const f = new Date(iso);
    return `${f.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric' })} ${f.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })}`;
};

/** Valor para <input type="datetime-local"> en hora local */
const toLocalInput = (date: Date) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const DespachoDetailModal = ({ despacho, onClose, onEditar }: Props) => {
    const { currentUser } = useAuth();
    const rol = currentUser?.role;
    const gestiona = puedeGestionarDespacho(rol);
    const editaHoras = puedeEditarHoraHito(rol);

    const [marcando, setMarcando] = useState<HitoKey | null>(null);
    const [manual, setManual] = useState<{ hito: HitoKey; fecha: string; motivo: string } | null>(null);
    const [cancelando, setCancelando] = useState<{ motivo: string } | null>(null);
    const [reprogramando, setReprogramando] = useState<{ fecha: string; hora: string; motivo: string } | null>(null);
    const [procesando, setProcesando] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        setManual(null);
        setCancelando(null);
        setReprogramando(null);
        setError(null);
    }, [despacho?.id]);

    if (!despacho) return null;

    const estado = estadoDespacho(despacho);
    const tiempos = tiemposDespacho(despacho);
    const anulado = despacho.cancelado;

    /** Una hora manual no puede quedar antes del hito anterior ni después del siguiente */
    const validarOrden = (hito: HitoKey, fecha: Date): string | null => {
        const i = HITOS.findIndex((h) => h.key === hito);
        const previo = HITOS.slice(0, i).reverse().find((h) => despacho.hitos[h.key]);
        const siguiente = HITOS.slice(i + 1).find((h) => despacho.hitos[h.key]);
        if (previo && fecha < new Date(despacho.hitos[previo.key]!.fecha)) return `La hora no puede ser anterior a "${previo.label}".`;
        if (siguiente && fecha > new Date(despacho.hitos[siguiente.key]!.fecha)) return `La hora no puede ser posterior a "${siguiente.label}".`;
        if (fecha.getTime() > Date.now() + 60_000) return 'La hora no puede ser futura.';
        return null;
    };

    const marcarAhora = async (hito: HitoKey) => {
        setMarcando(hito);
        setError(null);
        try {
            await marcarHito(despacho.id, hito);
        } catch (e) {
            console.error('No se pudo marcar el hito:', e);
            setError(e instanceof Error ? e.message : 'No se pudo marcar el hito.');
        } finally {
            setMarcando(null);
        }
    };

    const guardarManual = async () => {
        if (!manual) return;
        const fecha = new Date(manual.fecha);
        if (Number.isNaN(fecha.getTime())) {
            setError('Ingresa la fecha y hora.');
            return;
        }
        const ordenError = validarOrden(manual.hito, fecha);
        if (ordenError) {
            setError(ordenError);
            return;
        }
        setMarcando(manual.hito);
        setError(null);
        try {
            await marcarHito(despacho.id, manual.hito, { fechaManual: fecha, motivoManual: manual.motivo });
            setManual(null);
        } catch (e) {
            console.error('No se pudo registrar la hora:', e);
            setError(e instanceof Error ? e.message : 'No se pudo registrar la hora.');
        } finally {
            setMarcando(null);
        }
    };

    const confirmarCancelacion = async () => {
        if (!cancelando) return;
        setError(null);
        setProcesando(true);
        try {
            await cancelarDespacho(despacho.id, cancelando.motivo);
            setCancelando(null);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'No se pudo cancelar el despacho.');
        } finally {
            setProcesando(false);
        }
    };

    const confirmarReprogramacion = async () => {
        if (!reprogramando) return;
        setError(null);
        setProcesando(true);
        try {
            await reprogramarDespacho(despacho.id, {
                fechaCarga: reprogramando.fecha,
                horaProgramada: reprogramando.hora,
                motivo: reprogramando.motivo,
            });
            setReprogramando(null);
        } catch (e) {
            console.error('No se pudo reprogramar:', e);
            setError(e instanceof Error ? e.message : 'No se pudo reprogramar el despacho.');
        } finally {
            setProcesando(false);
        }
    };

    const historial = [
        ...despacho.reprogramaciones.map((r) => ({
            fecha: r.fecha,
            titulo: `Reprogramado: ${fechaCorta(r.fechaAnterior)} ${r.horaAnterior} → ${fechaCorta(r.fechaNueva)} ${r.horaNueva}`,
            motivo: r.motivo,
            quien: `${r.usuarioNombre}${r.rol ? ` (${AREA_POR_ROL[r.rol] ?? r.rol})` : ''}`,
            cancelacion: false,
        })),
        ...(despacho.cancelacion ? [{
            fecha: despacho.cancelacion.fecha,
            titulo: 'Cancelado',
            motivo: despacho.cancelacion.motivo,
            quien: `${despacho.cancelacion.usuarioNombre}${despacho.cancelacion.rol ? ` (${AREA_POR_ROL[despacho.cancelacion.rol] ?? despacho.cancelacion.rol})` : ''}`,
            cancelacion: true,
        }] : []),
    ].sort((a, b) => a.fecha.localeCompare(b.fecha));

    const datos: { label: string; value: string }[] = [
        { label: 'País', value: despacho.pais },
        { label: 'Fecha de carga', value: `${despacho.fechaCarga.split('-').reverse().join('/')} · Sem ${despacho.semana}` },
        { label: 'Horario programado', value: despacho.horaProgramada },
        ...(despacho.reprogramaciones.length > 0 ? [{
            label: 'Programación original',
            value: `${fechaCorta(despacho.fechaCargaOriginal)} ${despacho.horaProgramadaOriginal} · ${despacho.reprogramaciones.length} ${despacho.reprogramaciones.length === 1 ? 'reprogramación' : 'reprogramaciones'}`,
        }] : []),
        {
            label: 'Empresa de transporte',
            value: despacho.transporte.razonSocial
                ? `${despacho.transporte.razonSocial}${despacho.transporte.numeroDocumento ? ` · ${despacho.transporte.tipoDocumento === 'OTRO' ? 'Doc.' : despacho.transporte.tipoDocumento} ${despacho.transporte.numeroDocumento}` : ''}`
                : '—',
        },
    ];

    const resumen: { label: string; min: number | null; alerta?: boolean }[] = [
        { label: 'Retraso de llegada', min: tiempos.retrasoLlegada, alerta: (tiempos.retrasoLlegada ?? 0) > 0 },
        { label: 'Inicio vs. horario', min: tiempos.retrasoInicio, alerta: (tiempos.retrasoInicio ?? 0) > 0 },
        { label: 'Espera para cargar', min: tiempos.espera },
        { label: 'Tiempo de carga', min: tiempos.carga },
        { label: 'Permanencia total', min: tiempos.permanencia },
    ];

    return (
        <Modal isOpen={!!despacho} onOpenChange={(open) => !open && onClose()} size="3xl" scrollBehavior="inside">
            <ModalContent>
                <ModalHeader className="flex flex-wrap items-center gap-3">
                    <span>Despacho {despacho.pais} · EMB #{despacho.embarque}</span>
                    <Chip size="sm" variant="flat" color={ESTADO_DESPACHO[estado].color}>{ESTADO_DESPACHO[estado].label}</Chip>
                </ModalHeader>
                <ModalBody className="space-y-5">
                    {anulado && (
                        <div className="p-3 text-sm text-red-700 bg-red-50 rounded-lg border border-red-200">
                            <p className="font-semibold">Despacho cancelado</p>
                            {despacho.cancelacion && (
                                <p>
                                    {despacho.cancelacion.motivo} · {despacho.cancelacion.usuarioNombre}
                                    {despacho.cancelacion.fecha ? `, ${formatFechaHora(despacho.cancelacion.fecha)}` : ''}
                                </p>
                            )}
                        </div>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {datos.map((d) => (
                            <div key={d.label}>
                                <p className="text-xs text-gray-500">{d.label}</p>
                                <p className="text-sm font-medium text-gray-900">{d.value}</p>
                            </div>
                        ))}
                    </div>

                    <div>
                        <p className="mb-1 text-xs text-gray-500">Vehículos y choferes</p>
                        {despacho.unidades.length === 0 ? (
                            <p className="text-sm text-gray-400">Sin registrar</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="text-left text-xs text-gray-500">
                                            <th className="py-1 pr-3 font-medium">Chofer</th>
                                            <th className="py-1 pr-3 font-medium">Licencia</th>
                                            <th className="py-1 pr-3 font-medium">Placa vehículo</th>
                                            <th className="py-1 font-medium">Placa carreta</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {despacho.unidades.map((u, i) => (
                                            <tr key={i} className="border-t border-gray-100">
                                                <td className="py-1 pr-3">{u.chofer || '—'}</td>
                                                <td className="py-1 pr-3">{u.licencia || '—'}</td>
                                                <td className="py-1 pr-3 font-medium">{u.placaVehiculo || '—'}</td>
                                                <td className="py-1">{u.placaCarreta || '—'}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>

                    {(despacho.motivoDemora || despacho.observaciones) && (
                        <div className="text-sm space-y-1">
                            {despacho.motivoDemora && <p><span className="text-gray-500">Motivo de demora:</span> {despacho.motivoDemora}</p>}
                            {despacho.observaciones && <p><span className="text-gray-500">Observaciones:</span> {despacho.observaciones}</p>}
                        </div>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                        {resumen.map((r) => (
                            <div key={r.label} className="rounded-lg border border-gray-200 p-2">
                                <p className="text-[11px] text-gray-500">{r.label}</p>
                                <p className={`text-sm font-semibold ${r.alerta ? 'text-red-600' : 'text-gray-900'}`}>{formatMinutos(r.min)}</p>
                            </div>
                        ))}
                    </div>

                    <ol className="relative border-l-2 border-gray-200 ml-3 space-y-5">
                        {HITOS.map((h) => {
                            const registro = despacho.hitos[h.key];
                            // "Marcar ahora": el área dueña del hito, COMEX y Admin. Otra hora o corregir: solo COMEX/Admin.
                            const puedeMarcarAhora = !anulado && !registro && puedeMarcarHito(rol, h.key);
                            const puedeEditarHora = !anulado && editaHoras;
                            const enManual = manual?.hito === h.key;
                            return (
                                <li key={h.key} className="ml-6">
                                    <span className={`absolute -left-[13px] flex h-6 w-6 items-center justify-center rounded-full ${registro ? 'bg-emerald-500 text-white' : 'bg-white border-2 border-gray-300 text-gray-400'}`}>
                                        {registro ? <CheckIcon className="h-4 w-4" strokeWidth={2.5} /> : <ClockIcon className="h-3.5 w-3.5" />}
                                    </span>
                                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                                        <div>
                                            <p className={`text-sm font-semibold ${registro ? 'text-gray-900' : 'text-gray-500'}`}>{h.label}</p>
                                            {registro ? (
                                                <p className="text-xs text-gray-600">
                                                    {formatFechaHora(registro.fecha)} · {registro.usuarioNombre}
                                                    {registro.rol && ` (${AREA_POR_ROL[registro.rol] ?? registro.rol})`}
                                                    {registro.manual && (
                                                        <span className="ml-1 text-amber-700">· registrada a mano: {registro.motivoManual}</span>
                                                    )}
                                                </p>
                                            ) : (
                                                <p className="text-xs text-gray-400">
                                                    Pendiente · {h.roles.map((r) => AREA_POR_ROL[r] ?? r).join(', ')}
                                                </p>
                                            )}
                                        </div>
                                        {(puedeMarcarAhora || puedeEditarHora) && !enManual && (
                                            <div className="flex gap-2 shrink-0">
                                                {puedeMarcarAhora && (
                                                    <Button size="sm" color="primary" isLoading={marcando === h.key} onPress={() => marcarAhora(h.key)}>
                                                        Marcar ahora
                                                    </Button>
                                                )}
                                                {puedeEditarHora && <Button
                                                    size="sm"
                                                    variant="flat"
                                                    startContent={<PencilSquareIcon className="h-4 w-4" />}
                                                    onPress={() => {
                                                        setError(null);
                                                        setManual({ hito: h.key, fecha: toLocalInput(registro ? new Date(registro.fecha) : new Date()), motivo: '' });
                                                    }}
                                                >
                                                    {registro ? 'Corregir' : 'Registrar otra hora'}
                                                </Button>}
                                            </div>
                                        )}
                                    </div>
                                    {enManual && (
                                        <div className="mt-2 grid grid-cols-1 sm:grid-cols-[200px_1fr_auto] gap-2 items-start">
                                            <Input
                                                size="sm"
                                                type="datetime-local"
                                                label="Fecha y hora"
                                                value={manual.fecha}
                                                onValueChange={(v) => setManual({ ...manual, fecha: v })}
                                            />
                                            <Input
                                                size="sm"
                                                label={registro ? 'Motivo de la corrección' : 'Motivo (registro en otro momento)'}
                                                value={manual.motivo}
                                                onValueChange={(v) => setManual({ ...manual, motivo: v })}
                                            />
                                            <div className="flex gap-2">
                                                <Button size="sm" variant="light" onPress={() => setManual(null)}>Cancelar</Button>
                                                <Button size="sm" color="primary" isLoading={marcando === h.key} onPress={guardarManual}>Guardar</Button>
                                            </div>
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                    </ol>

                    {historial.length > 0 && (
                        <div>
                            <p className="mb-1 text-xs text-gray-500">Historial</p>
                            <ul className="space-y-1.5">
                                {historial.map((h, i) => (
                                    <li key={i} className={`rounded-md border px-3 py-2 text-sm ${h.cancelacion ? 'border-red-200 bg-red-50' : 'border-purple-200 bg-purple-50'}`}>
                                        <p className="font-medium text-gray-900">{h.titulo}</p>
                                        <p className="text-xs text-gray-600">
                                            {h.motivo} · {h.quien}{h.fecha ? `, ${formatFechaHora(h.fecha)}` : ''}
                                        </p>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {reprogramando && (
                        <div className="space-y-2 rounded-lg border border-purple-200 bg-purple-50 p-3">
                            <p className="text-sm text-purple-800">
                                Programación actual: {fechaCorta(despacho.fechaCarga)} {despacho.horaProgramada}. Queda registrado quién reprogramó, cuándo y por qué.
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <DateInput
                                    size="sm"
                                    label="Nueva fecha de carga"
                                    value={reprogramando.fecha}
                                    immediateUpdate
                                    onValueChange={(v) => setReprogramando({ ...reprogramando, fecha: v })}
                                />
                                <Input
                                    size="sm"
                                    type="time"
                                    label="Nuevo horario de carga"
                                    value={reprogramando.hora}
                                    onValueChange={(v) => setReprogramando({ ...reprogramando, hora: v })}
                                />
                            </div>
                            <Textarea
                                size="sm"
                                label="Motivo de la reprogramación"
                                minRows={2}
                                value={reprogramando.motivo}
                                onValueChange={(v) => setReprogramando({ ...reprogramando, motivo: v })}
                            />
                            <div className="flex justify-end gap-2">
                                <Button size="sm" variant="light" onPress={() => setReprogramando(null)} isDisabled={procesando}>Volver</Button>
                                <Button size="sm" color="secondary" onPress={confirmarReprogramacion} isLoading={procesando}>Reprogramar</Button>
                            </div>
                        </div>
                    )}

                    {cancelando && (
                        <div className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-3">
                            <p className="text-sm text-red-700">
                                El despacho quedará cancelado y no se podrá marcar ni editar. Queda registrado quién lo canceló, cuándo y por qué.
                            </p>
                            <Textarea
                                size="sm"
                                label="Motivo de la cancelación"
                                minRows={2}
                                value={cancelando.motivo}
                                onValueChange={(v) => setCancelando({ motivo: v })}
                            />
                            <div className="flex justify-end gap-2">
                                <Button size="sm" variant="light" onPress={() => setCancelando(null)} isDisabled={procesando}>Volver</Button>
                                <Button size="sm" color="danger" onPress={confirmarCancelacion} isLoading={procesando}>Cancelar despacho</Button>
                            </div>
                        </div>
                    )}

                    {error && (
                        <div className="p-3 text-sm text-red-700 bg-red-50 rounded-lg border border-red-200">{error}</div>
                    )}

                    <p className="text-xs text-gray-400">
                        Registrado por {despacho.creadoPorNombre}{despacho.creadoEn ? ` el ${formatFechaHora(despacho.creadoEn)}` : ''}
                    </p>
                </ModalBody>
                <ModalFooter className="justify-between">
                    <div className="flex gap-2">
                        {gestiona && puedeCancelar(despacho) && !cancelando && !reprogramando && (
                            <Button
                                variant="light"
                                color="danger"
                                startContent={<NoSymbolIcon className="h-4 w-4" />}
                                onPress={() => { setError(null); setCancelando({ motivo: '' }); }}
                            >
                                Cancelar despacho
                            </Button>
                        )}
                        {gestiona && puedeReprogramar(despacho) && !cancelando && !reprogramando && (
                            <Button
                                variant="flat"
                                color="secondary"
                                startContent={<ArrowPathIcon className="h-4 w-4" />}
                                onPress={() => {
                                    setError(null);
                                    setReprogramando({ fecha: despacho.fechaCarga, hora: despacho.horaProgramada, motivo: '' });
                                }}
                            >
                                Reprogramar
                            </Button>
                        )}
                    </div>
                    <div className="flex gap-2">
                        {gestiona && !anulado && (
                            <Button variant="flat" onPress={() => onEditar(despacho)}>Editar datos</Button>
                        )}
                        <Button color="primary" onPress={onClose}>Cerrar</Button>
                    </div>
                </ModalFooter>
            </ModalContent>
        </Modal>
    );
};

export default DespachoDetailModal;
