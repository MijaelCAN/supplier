// src/pages/Despacho/DespachoFormModal.tsx
// Alta y edición del despacho (COMEX): destino, programación, empresa de transporte y unidades (chofer y placas).
// El EMB # lo asigna el sistema por país al registrar; país y EMB # no se editan después.
import { useEffect, useState } from 'react';
import {
    Button,
    Input,
    Modal,
    ModalBody,
    ModalContent,
    ModalFooter,
    ModalHeader,
    Select,
    SelectItem,
    Textarea,
} from '@heroui/react';
import { MagnifyingGlassIcon, PlusIcon, TrashIcon } from '@heroicons/react/24/outline';
import { DateInput } from '@/components/DateInput';
import {
    actualizarDespacho,
    buscarRazonSocialRuc,
    crearDespacho,
    Despacho,
    DespachoDatos,
    MOTIVOS_DEMORA,
    OTRO_DESTINO,
    PAISES_DESTINO,
    semanaIso,
    TIPOS_DOCUMENTO,
    TipoDocumentoTransporte,
    UnidadDespacho,
} from '@/services/despacho/despachosApi';

interface Props {
    isOpen: boolean;
    onClose: () => void;
    /** Con despacho: edición; sin él: alta */
    despacho?: Despacho | null;
    fechaInicial: string;
    onSaved?: (id: string, embarque: number) => void;
}

const unidadVacia = (): UnidadDespacho => ({ chofer: '', licencia: '', placaVehiculo: '', placaCarreta: '' });

const vacio = (fecha: string): DespachoDatos => ({
    pais: 'Bolivia',
    fechaCarga: fecha,
    horaProgramada: '08:00',
    transporte: { tipoDocumento: 'RUC', numeroDocumento: '', razonSocial: '' },
    unidades: [unidadVacia()],
    motivoDemora: '',
    observaciones: '',
});

const DespachoFormModal = ({ isOpen, onClose, despacho, fechaInicial, onSaved }: Props) => {
    const [datos, setDatos] = useState<DespachoDatos>(vacio(fechaInicial));
    /** País elegido en la lista; con "Otro" se usa `otroPais` */
    const [paisLista, setPaisLista] = useState<string>('Bolivia');
    const [otroPais, setOtroPais] = useState('');
    const [guardando, setGuardando] = useState(false);
    const [buscandoRuc, setBuscandoRuc] = useState(false);
    const [rucError, setRucError] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!isOpen) return;
        setError(null);
        setRucError(null);
        if (despacho) {
            setDatos({
                pais: despacho.pais,
                fechaCarga: despacho.fechaCarga,
                horaProgramada: despacho.horaProgramada,
                transporte: { ...despacho.transporte },
                unidades: despacho.unidades.length ? despacho.unidades.map((u) => ({ ...u })) : [unidadVacia()],
                motivoDemora: despacho.motivoDemora ?? '',
                observaciones: despacho.observaciones ?? '',
            });
        } else {
            setDatos(vacio(fechaInicial));
            setPaisLista('Bolivia');
            setOtroPais('');
        }
    }, [isOpen, despacho, fechaInicial]);

    const set = <K extends keyof DespachoDatos>(key: K, value: DespachoDatos[K]) => setDatos((prev) => ({ ...prev, [key]: value }));
    const setTransporte = (cambios: Partial<DespachoDatos['transporte']>) =>
        setDatos((prev) => ({ ...prev, transporte: { ...prev.transporte, ...cambios } }));
    const setUnidad = (i: number, cambios: Partial<UnidadDespacho>) =>
        setDatos((prev) => ({ ...prev, unidades: prev.unidades.map((u, idx) => (idx === i ? { ...u, ...cambios } : u)) }));

    const esRuc = datos.transporte.tipoDocumento === 'RUC';

    const consultarRuc = async (ruc: string) => {
        if (!/^\d{11}$/.test(ruc)) return;
        setBuscandoRuc(true);
        setRucError(null);
        try {
            const razonSocial = await buscarRazonSocialRuc(ruc);
            setTransporte({ razonSocial });
        } catch (e) {
            console.error('No se pudo consultar el RUC:', e);
            setRucError(e instanceof Error ? e.message : 'No se pudo consultar el RUC en SUNAT.');
        } finally {
            setBuscandoRuc(false);
        }
    };

    const paisFinal = despacho ? despacho.pais : paisLista === OTRO_DESTINO ? otroPais.trim() : paisLista;

    const validar = (): string | null => {
        if (!paisFinal) return 'Indica el país de destino.';
        if (!/^\d{4}-\d{2}-\d{2}$/.test(datos.fechaCarga)) return 'Ingresa la fecha de carga.';
        if (!/^\d{2}:\d{2}$/.test(datos.horaProgramada)) return 'Ingresa el horario de carga programado.';
        const t = datos.transporte;
        if (t.numeroDocumento.trim() || t.razonSocial.trim()) {
            if (esRuc && !/^\d{11}$/.test(t.numeroDocumento.trim())) return 'El RUC debe tener 11 dígitos.';
            if (t.tipoDocumento === 'DNI' && !/^\d{8}$/.test(t.numeroDocumento.trim())) return 'El DNI debe tener 8 dígitos.';
            if (!t.razonSocial.trim()) return 'Ingresa la razón social de la empresa de transporte.';
        }
        const incompleta = datos.unidades.findIndex((u) =>
            (u.chofer || u.licencia || u.placaCarreta) && !u.placaVehiculo.trim());
        if (incompleta >= 0) return `Unidad ${incompleta + 1}: ingresa la placa del vehículo.`;
        return null;
    };

    const guardar = async () => {
        const mensaje = validar();
        if (mensaje) {
            setError(mensaje);
            return;
        }
        setGuardando(true);
        setError(null);
        try {
            if (despacho) {
                await actualizarDespacho(despacho.id, datos);
                onSaved?.(despacho.id, despacho.embarque);
            } else {
                const res = await crearDespacho({ ...datos, pais: paisFinal });
                onSaved?.(res.id, res.embarque);
            }
            onClose();
        } catch (e) {
            console.error('No se pudo guardar el despacho:', e);
            setError(e instanceof Error ? e.message : 'No se pudo guardar el despacho.');
        } finally {
            setGuardando(false);
        }
    };

    const semana = /^\d{4}-\d{2}-\d{2}$/.test(datos.fechaCarga) ? semanaIso(datos.fechaCarga) : null;

    return (
        <Modal isOpen={isOpen} onOpenChange={(open) => !open && !guardando && onClose()} size="3xl" scrollBehavior="inside">
            <ModalContent>
                <ModalHeader className="flex flex-col gap-1">
                    {despacho ? `Editar despacho ${despacho.pais} EMB #${despacho.embarque}` : 'Nuevo despacho de exportación'}
                    <span className="text-sm font-normal text-gray-500">
                        {despacho
                            ? 'El país y el N.º de embarque no se cambian. La fecha y hora de carga se cambian con "Reprogramar" en el detalle.'
                            : 'El N.º de embarque se asigna solo, correlativo por país. Las horas de llegada, carga y salida se marcan en el detalle.'}
                    </span>
                </ModalHeader>
                <ModalBody className="space-y-5">
                    <section className="space-y-3">
                        <h3 className="text-sm font-semibold text-gray-700">Destino y programación</h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            {despacho ? (
                                <Input label="Destino" value={despacho.pais} isReadOnly/>
                            ) : (
                                <Select
                                    label="Destino"
                                    isRequired
                                    selectedKeys={[paisLista]}
                                    onSelectionChange={(keys) => setPaisLista((Array.from(keys)[0] as string) ?? 'Bolivia')}
                                >
                                    {[...PAISES_DESTINO, OTRO_DESTINO].map((p) => <SelectItem key={p}>{p}</SelectItem>)}
                                </Select>
                            )}
                            {!despacho && paisLista === OTRO_DESTINO ? (
                                <Input label="Otro destino" isRequired value={otroPais} onValueChange={setOtroPais} placeholder="País o ciudad de destino" />
                            ) : (
                                <Input
                                    label="N.º de embarque (EMB #)"
                                    isReadOnly
                                    value={despacho ? `#${despacho.embarque}` : 'Se asigna al registrar'}
                                />
                            )}
                            {despacho ? (
                                <>
                                    <Input label="Fecha de carga" isReadOnly value={`${despacho.fechaCarga.split('-').reverse().join('/')} · Sem ${despacho.semana}`} description="Para cambiarla usa Reprogramar" />
                                    <Input label="Horario de carga programado" isReadOnly value={despacho.horaProgramada} />
                                </>
                            ) : (
                                <>
                                    <DateInput
                                        label="Fecha de carga"
                                        isRequired
                                        value={datos.fechaCarga}
                                        immediateUpdate
                                        onValueChange={(v) => set('fechaCarga', v)}
                                        description={semana ? `Semana ${semana}` : undefined}
                                    />
                                    <Input
                                        type="time"
                                        label="Horario de carga programado"
                                        isRequired
                                        value={datos.horaProgramada}
                                        onValueChange={(v) => set('horaProgramada', v)}
                                    />
                                </>
                            )}
                        </div>
                    </section>

                    <section className="space-y-3">
                        <h3 className="text-sm font-semibold text-gray-700">Empresa de transporte</h3>
                        <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] gap-4">
                            <Select
                                label="Documento"
                                selectedKeys={[datos.transporte.tipoDocumento]}
                                onSelectionChange={(keys) => {
                                    setRucError(null);
                                    setTransporte({ tipoDocumento: (Array.from(keys)[0] as TipoDocumentoTransporte) ?? 'RUC' });
                                }}
                            >
                                {TIPOS_DOCUMENTO.map((t) => <SelectItem key={t.key}>{t.label}</SelectItem>)}
                            </Select>
                            <Input
                                label={`N.º de ${datos.transporte.tipoDocumento === 'OTRO' ? 'documento' : datos.transporte.tipoDocumento}`}
                                value={datos.transporte.numeroDocumento}
                                inputMode={esRuc || datos.transporte.tipoDocumento === 'DNI' ? 'numeric' : undefined}
                                maxLength={esRuc ? 11 : undefined}
                                description={esRuc ? 'Al completar los 11 dígitos se busca en SUNAT' : undefined}
                                errorMessage={rucError ?? undefined}
                                isInvalid={!!rucError}
                                onValueChange={(v) => {
                                    const valor = esRuc ? v.replace(/\D/g, '') : v;
                                    setTransporte({ numeroDocumento: valor });
                                    if (esRuc && valor.length === 11) consultarRuc(valor);
                                }}
                                endContent={esRuc && (
                                    <Button
                                        isIconOnly
                                        size="sm"
                                        variant="light"
                                        aria-label="Buscar en SUNAT"
                                        isLoading={buscandoRuc}
                                        isDisabled={!/^\d{11}$/.test(datos.transporte.numeroDocumento)}
                                        onPress={() => consultarRuc(datos.transporte.numeroDocumento)}
                                    >
                                        <MagnifyingGlassIcon className="h-4 w-4" />
                                    </Button>
                                )}
                            />
                            <Input
                                label="Razón social"
                                className="sm:col-span-2"
                                value={datos.transporte.razonSocial}
                                isReadOnly={esRuc && buscandoRuc}
                                description={esRuc ? 'La trae SUNAT; se puede corregir' : undefined}
                                onValueChange={(v) => setTransporte({ razonSocial: v })}
                            />
                        </div>
                    </section>

                    <section className="space-y-3">
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-semibold text-gray-700">Vehículos y choferes</h3>
                            <Button
                                size="sm"
                                variant="flat"
                                startContent={<PlusIcon className="h-4 w-4" />}
                                onPress={() => set('unidades', [...datos.unidades, unidadVacia()])}
                            >
                                Agregar unidad
                            </Button>
                        </div>
                        {datos.unidades.map((u, i) => (
                            <div key={i} className="rounded-lg border border-gray-200 p-3">
                                <div className="mb-2 flex items-center justify-between">
                                    <span className="text-xs font-medium text-gray-500">Unidad {i + 1}</span>
                                    {datos.unidades.length > 1 && (
                                        <Button
                                            isIconOnly
                                            size="sm"
                                            variant="light"
                                            color="danger"
                                            aria-label={`Quitar unidad ${i + 1}`}
                                            onPress={() => set('unidades', datos.unidades.filter((_, idx) => idx !== i))}
                                        >
                                            <TrashIcon className="h-4 w-4" />
                                        </Button>
                                    )}
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <Input size="sm" label="Chofer" value={u.chofer} onValueChange={(v) => setUnidad(i, { chofer: v })} />
                                    <Input size="sm" label="N.º de licencia" value={u.licencia} onValueChange={(v) => setUnidad(i, { licencia: v.toUpperCase() })} />
                                    <Input size="sm" label="Placa del vehículo" value={u.placaVehiculo} onValueChange={(v) => setUnidad(i, { placaVehiculo: v.toUpperCase() })} />
                                    <Input size="sm" label="Placa de la carreta" value={u.placaCarreta} onValueChange={(v) => setUnidad(i, { placaCarreta: v.toUpperCase() })} />
                                </div>
                            </div>
                        ))}
                        <p className="text-xs text-gray-500">Se puede completar cuando llega la unidad.</p>
                    </section>

                    <section className="grid grid-cols-1 gap-4">
                        <Select
                            label="Motivo de demora"
                            description="Solo si hubo demora"
                            selectedKeys={datos.motivoDemora ? [datos.motivoDemora] : []}
                            onSelectionChange={(keys) => set('motivoDemora', (Array.from(keys)[0] as string) ?? '')}
                        >
                            {MOTIVOS_DEMORA.map((m) => <SelectItem key={m}>{m}</SelectItem>)}
                        </Select>
                        <Textarea
                            label="Observaciones"
                            minRows={2}
                            value={datos.observaciones ?? ''}
                            onValueChange={(v) => set('observaciones', v)}
                        />
                    </section>

                    {error && (
                        <div className="p-3 text-sm text-red-700 bg-red-50 rounded-lg border border-red-200">{error}</div>
                    )}
                </ModalBody>
                <ModalFooter>
                    <Button variant="light" onPress={onClose} isDisabled={guardando}>Cancelar</Button>
                    <Button color="primary" onPress={guardar} isLoading={guardando}>
                        {despacho ? 'Guardar cambios' : 'Registrar despacho'}
                    </Button>
                </ModalFooter>
            </ModalContent>
        </Modal>
    );
};

export default DespachoFormModal;
