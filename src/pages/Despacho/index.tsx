// src/pages/Despacho/index.tsx
// Proceso de despacho de exportaciones (TCK-000757): COMEX registra los despachos; Seguridad y Almacén marcan
// llegada, ingreso, carga y salida. Vista calendario (semana) y lista (rango). Base para el Power BI de tiempos.
import { useEffect, useMemo, useState } from 'react';
import {
    Button,
    Card,
    CardBody,
    Chip,
    Input,
    Pagination,
    Select,
    SelectItem,
    Spinner,
    Table,
    TableBody,
    TableCell,
    TableColumn,
    TableHeader,
    TableRow,
} from '@heroui/react';
import {
    ArrowDownTrayIcon,
    ArrowLeftIcon,
    ArrowRightIcon,
    CalendarDaysIcon,
    CheckCircleIcon,
    ClockIcon,
    ListBulletIcon,
    MagnifyingGlassIcon,
    PlusIcon,
    TruckIcon,
} from '@heroicons/react/24/outline';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import Dashboard from '@/layouts/Dashboard';
import { DateInput } from '@/components/DateInput';
import { useAuth } from '@/store/authStore';
import {
    Despacho,
    ESTADO_DESPACHO,
    EstadoDespacho,
    estadoDespacho,
    formatMinutos,
    HITOS,
    puedeGestionarDespacho,
    subscribeDespachos,
    tiemposDespacho,
} from '@/services/despacho/despachosApi';
import DespachoFormModal from './DespachoFormModal';
import DespachoDetailModal from './DespachoDetailModal';
import DespachoCalendar from './DespachoCalendar';

const ROWS_PER_PAGE = 20;
const VISTA_KEY = 'despacho_vista';

type Vista = 'calendario' | 'lista';

const ymd = (date: Date) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const lunesDe = (date: Date) => {
    const lunes = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    lunes.setDate(lunes.getDate() - ((lunes.getDay() + 6) % 7));
    return lunes;
};

const sumarDias = (date: Date, dias: number) => {
    const d = new Date(date);
    d.setDate(d.getDate() + dias);
    return d;
};

const hora = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }) : '');

const placas = (d: Despacho) => d.unidades.map((u) => u.placaVehiculo).filter(Boolean);

const DespachoPage = () => {
    const { currentUser } = useAuth();
    const gestiona = puedeGestionarDespacho(currentUser?.role);
    const hoy = useMemo(() => ymd(new Date()), []);

    const [vista, setVista] = useState<Vista>(() => (localStorage.getItem(VISTA_KEY) as Vista) || 'calendario');
    const [semanaInicio, setSemanaInicio] = useState(() => lunesDe(new Date()));
    const [desde, setDesde] = useState(() => ymd(lunesDe(new Date())));
    const [hasta, setHasta] = useState(() => ymd(sumarDias(lunesDe(new Date()), 6)));
    const [despachos, setDespachos] = useState<Despacho[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [estado, setEstado] = useState<EstadoDespacho | 'TODOS' | 'ABIERTOS'>('TODOS');
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [form, setForm] = useState<{ open: boolean; despacho: Despacho | null }>({ open: false, despacho: null });
    const [detalleId, setDetalleId] = useState<string | null>(null);

    useEffect(() => localStorage.setItem(VISTA_KEY, vista), [vista]);

    // Calendario: la semana mostrada. Lista: el rango elegido.
    const rango = vista === 'calendario'
        ? { desde: ymd(semanaInicio), hasta: ymd(sumarDias(semanaInicio, 6)) }
        : { desde, hasta };
    const isValidRange = !!rango.desde && !!rango.hasta && rango.desde <= rango.hasta;

    useEffect(() => {
        if (!isValidRange) return;
        setIsLoading(true);
        setLoadError(null);
        return subscribeDespachos(
            rango.desde,
            rango.hasta,
            (data) => {
                setDespachos(data);
                setIsLoading(false);
            },
            (error) => {
                console.error('Error al cargar despachos:', error);
                setLoadError(error.message);
                setDespachos([]);
                setIsLoading(false);
            },
        );
    }, [rango.desde, rango.hasta, isValidRange]);

    // El detalle se arma con la versión en vivo del despacho: al marcar un hito se actualiza solo
    const detalle = useMemo(() => despachos.find((d) => d.id === detalleId) ?? null, [despachos, detalleId]);

    const filtrados = useMemo(() => {
        const term = search.trim().toLowerCase();
        return despachos.filter((d) => {
            const e = estadoDespacho(d);
            if (estado === 'ABIERTOS' && (e === 'DESPACHADO' || e === 'CANCELADO')) return false;
            if (estado !== 'TODOS' && estado !== 'ABIERTOS' && e !== estado) return false;
            if (!term) return true;
            return [
                `#${d.embarque}`,
                d.pais,
                d.transporte.razonSocial,
                d.transporte.numeroDocumento,
                ...d.unidades.flatMap((u) => [u.chofer, u.placaVehiculo, u.placaCarreta]),
            ].some((v) => v?.toLowerCase().includes(term));
        });
    }, [despachos, estado, search]);

    useEffect(() => setPage(1), [estado, search, rango.desde, rango.hasta, vista]);

    const pages = Math.max(1, Math.ceil(filtrados.length / ROWS_PER_PAGE));
    const pageItems = filtrados.slice((page - 1) * ROWS_PER_PAGE, page * ROWS_PER_PAGE);

    const activos = despachos.filter((d) => !d.cancelado);
    const stats = [
        { label: 'Despachos', value: activos.length, icon: <TruckIcon className="h-8 w-8 text-blue-500" /> },
        { label: 'Pendientes de llegada', value: activos.filter((d) => estadoDespacho(d) === 'PROGRAMADO').length, icon: <ClockIcon className="h-8 w-8 text-gray-400" /> },
        { label: 'En operación', value: activos.filter((d) => !['PROGRAMADO', 'DESPACHADO'].includes(estadoDespacho(d))).length, icon: <ClockIcon className="h-8 w-8 text-amber-500" /> },
        { label: 'Despachados', value: activos.filter((d) => estadoDespacho(d) === 'DESPACHADO').length, icon: <CheckCircleIcon className="h-8 w-8 text-green-500" /> },
    ];

    const exportarExcel = () => {
        const rows = filtrados.map((d) => {
            const t = tiemposDespacho(d);
            return {
                SEM: d.semana,
                'PAÍS': d.pais,
                'EMB #': d.embarque,
                'FECHA DE CARGA': d.fechaCarga.split('-').reverse().join('/'),
                'HORARIO DE CARGA': d.horaProgramada,
                'DOC. TRANSPORTE': d.transporte.numeroDocumento ? `${d.transporte.tipoDocumento} ${d.transporte.numeroDocumento}` : '',
                'EMPRESA DE TRANSPORTE': d.transporte.razonSocial,
                CHOFERES: d.unidades.map((u) => u.chofer).filter(Boolean).join(' / '),
                LICENCIAS: d.unidades.map((u) => u.licencia).filter(Boolean).join(' / '),
                'PLACAS VEHÍCULO': d.unidades.map((u) => u.placaVehiculo).filter(Boolean).join(' / '),
                'PLACAS CARRETA': d.unidades.map((u) => u.placaCarreta).filter(Boolean).join(' / '),
                ...Object.fromEntries(HITOS.map((h) => [h.label.toUpperCase(), hora(d.hitos[h.key]?.fecha)])),
                'RETRASO LLEGADA': formatMinutos(t.retrasoLlegada),
                'INICIO VS HORARIO': formatMinutos(t.retrasoInicio),
                ESPERA: formatMinutos(t.espera),
                'TIEMPO DE CARGA': formatMinutos(t.carga),
                PERMANENCIA: formatMinutos(t.permanencia),
                'MOTIVO DE DEMORA': d.motivoDemora ?? '',
                OBSERVACIONES: d.observaciones ?? '',
                ESTADO: ESTADO_DESPACHO[estadoDespacho(d)].label,
                'FECHA ORIGINAL': d.fechaCargaOriginal.split('-').reverse().join('/'),
                'HORARIO ORIGINAL': d.horaProgramadaOriginal,
                REPROGRAMACIONES: d.reprogramaciones.length,
                'MOTIVOS DE REPROGRAMACIÓN': d.reprogramaciones.map((r) => `${r.motivo} (${r.usuarioNombre})`).join(' / '),
                'MOTIVO DE CANCELACIÓN': d.cancelacion?.motivo ?? '',
                'CANCELADO POR': d.cancelacion?.usuarioNombre ?? '',
                'FECHA DE CANCELACIÓN': d.cancelacion?.fecha ? new Date(d.cancelacion.fecha).toLocaleString('es-PE') : '',
            };
        });
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Despachos');
        const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        saveAs(
            new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
            `Despachos_${rango.desde}_${rango.hasta}.xlsx`,
        );
    };

    const filtroEstado = (
        <Select
            size="sm"
            label="Estado"
            className="sm:w-44"
            selectedKeys={[estado]}
            onSelectionChange={(keys) => setEstado((Array.from(keys)[0] as typeof estado) ?? 'TODOS')}
        >
            {[
                <SelectItem key="TODOS">Todos</SelectItem>,
                <SelectItem key="ABIERTOS">Sin despachar</SelectItem>,
                ...(Object.keys(ESTADO_DESPACHO) as EstadoDespacho[]).map((e) => (
                    <SelectItem key={e}>{ESTADO_DESPACHO[e].label}</SelectItem>
                )),
            ]}
        </Select>
    );

    const botonExcel = (
        <Button
            size="sm"
            variant="flat"
            color="success"
            startContent={<ArrowDownTrayIcon className="h-4 w-4" />}
            isDisabled={filtrados.length === 0}
            onPress={exportarExcel}
        >
            Excel
        </Button>
    );

    return (
        <Dashboard>
            <div className="space-y-6">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                        <h1 className="text-2xl font-bold text-gray-900">Despacho de exportaciones</h1>
                        <p className="text-gray-600">Tiempos de la operación: llegada de la unidad, ingreso, carga y salida.</p>
                    </div>
                    <div className="flex gap-2">
                        <Button
                            variant="flat"
                            startContent={vista === 'calendario' ? <ListBulletIcon className="h-5 w-5" /> : <CalendarDaysIcon className="h-5 w-5" />}
                            onPress={() => setVista((v) => (v === 'calendario' ? 'lista' : 'calendario'))}
                        >
                            {vista === 'calendario' ? 'Ver como lista' : 'Ver como calendario'}
                        </Button>
                        {gestiona && (
                            <Button color="primary" startContent={<PlusIcon className="h-5 w-5" />} onPress={() => setForm({ open: true, despacho: null })}>
                                Nuevo despacho
                            </Button>
                        )}
                    </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {stats.map((stat) => (
                        <Card key={stat.label}>
                            <CardBody className="flex flex-row items-center gap-4">
                                {stat.icon}
                                <div>
                                    <p className="text-sm text-gray-500">{stat.label}</p>
                                    <p className="text-xl font-bold">{stat.value}</p>
                                </div>
                            </CardBody>
                        </Card>
                    ))}
                </div>

                <Card>
                    <CardBody className="p-4 space-y-4">
                        {vista === 'calendario' ? (
                            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                                <div className="flex items-center gap-1">
                                    <Button isIconOnly size="sm" variant="light" aria-label="Semana anterior" onPress={() => setSemanaInicio((s) => sumarDias(s, -7))}>
                                        <ArrowLeftIcon className="h-5 w-5" />
                                    </Button>
                                    <span className="min-w-[200px] text-center text-base font-bold text-gray-900">
                                        {semanaInicio.toLocaleDateString('es-PE', { day: 'numeric', month: 'short' })}
                                        {' – '}
                                        {sumarDias(semanaInicio, 6).toLocaleDateString('es-PE', { day: 'numeric', month: 'short', year: 'numeric' })}
                                    </span>
                                    <Button isIconOnly size="sm" variant="light" aria-label="Semana siguiente" onPress={() => setSemanaInicio((s) => sumarDias(s, 7))}>
                                        <ArrowRightIcon className="h-5 w-5" />
                                    </Button>
                                    <Button size="sm" variant="light" onPress={() => setSemanaInicio(lunesDe(new Date()))}>Hoy</Button>
                                </div>
                                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                    <Input
                                        isClearable
                                        size="sm"
                                        className="sm:w-64"
                                        placeholder="EMB, placa, chofer, transporte..."
                                        startContent={<MagnifyingGlassIcon className="h-4 w-4" />}
                                        value={search}
                                        onClear={() => setSearch('')}
                                        onValueChange={setSearch}
                                    />
                                    {filtroEstado}
                                    {botonExcel}
                                </div>
                            </div>
                        ) : (
                            <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                                <Input
                                    isClearable
                                    className="w-full lg:max-w-[32%]"
                                    placeholder="Buscar por EMB, país, placa, chofer o transporte..."
                                    startContent={<MagnifyingGlassIcon className="h-4 w-4" />}
                                    value={search}
                                    onClear={() => setSearch('')}
                                    onValueChange={setSearch}
                                />
                                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                    {filtroEstado}
                                    <DateInput label="Carga desde" value={desde} size="sm" onValueChange={setDesde} className="sm:w-40" />
                                    <DateInput label="Carga hasta" value={hasta} size="sm" onValueChange={setHasta} className="sm:w-40" />
                                    <Button size="sm" variant="flat" onPress={() => { setDesde(hoy); setHasta(hoy); }}>Hoy</Button>
                                    <Button
                                        size="sm"
                                        variant="flat"
                                        onPress={() => { const l = lunesDe(new Date()); setDesde(ymd(l)); setHasta(ymd(sumarDias(l, 6))); }}
                                    >
                                        Semana
                                    </Button>
                                    {botonExcel}
                                </div>
                            </div>
                        )}

                        {!isValidRange && (
                            <p className="text-sm text-red-600">La fecha "desde" debe ser menor o igual a "hasta".</p>
                        )}
                        {loadError && (
                            <div className="p-3 text-sm text-red-700 bg-red-50 rounded-lg border border-red-200">
                                No se pudieron cargar los despachos: {loadError}
                            </div>
                        )}

                        {isLoading ? (
                            <div className="flex flex-col items-center justify-center py-16 gap-3">
                                <Spinner color="primary" size="lg" />
                                <p className="text-sm text-gray-500">Cargando despachos...</p>
                            </div>
                        ) : vista === 'calendario' ? (
                            <DespachoCalendar semanaInicio={semanaInicio} despachos={filtrados} onSelect={(d) => setDetalleId(d.id)} />
                        ) : (
                            <Table
                                aria-label="Despachos de exportación"
                                bottomContent={pages > 1 && (
                                    <div className="flex justify-center">
                                        <Pagination showControls page={page} total={pages} onChange={setPage} />
                                    </div>
                                )}
                            >
                                <TableHeader>
                                    <TableColumn>SEM</TableColumn>
                                    <TableColumn>FECHA / HORARIO</TableColumn>
                                    <TableColumn>PAÍS · EMB #</TableColumn>
                                    <TableColumn>TRANSPORTE</TableColumn>
                                    <TableColumn>PLACAS</TableColumn>
                                    <TableColumn>LLEGADA</TableColumn>
                                    <TableColumn>CARGA</TableColumn>
                                    <TableColumn>SALIDA</TableColumn>
                                    <TableColumn>ESTADO</TableColumn>
                                    <TableColumn>ACCIÓN</TableColumn>
                                </TableHeader>
                                <TableBody emptyContent="No hay despachos para los filtros seleccionados">
                                    {pageItems.map((d) => {
                                        const e = estadoDespacho(d);
                                        const t = tiemposDespacho(d);
                                        return (
                                            <TableRow key={d.id}>
                                                <TableCell>{d.semana}</TableCell>
                                                <TableCell className="whitespace-nowrap">
                                                    {d.fechaCarga.split('-').reverse().join('/')} · {d.horaProgramada}
                                                </TableCell>
                                                <TableCell className="font-medium whitespace-nowrap">{d.pais} #{d.embarque}</TableCell>
                                                <TableCell>
                                                    <div className="truncate max-w-[220px]" title={d.transporte.razonSocial}>{d.transporte.razonSocial || '—'}</div>
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap">{placas(d).join(', ') || '—'}</TableCell>
                                                <TableCell className="whitespace-nowrap">
                                                    {hora(d.hitos.llegada?.fecha) || '—'}
                                                    {(t.retrasoLlegada ?? 0) > 0 && (
                                                        <span className="block text-[11px] text-red-600">+{formatMinutos(t.retrasoLlegada)}</span>
                                                    )}
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap">
                                                    {d.hitos.inicioCarga ? `${hora(d.hitos.inicioCarga.fecha)} – ${hora(d.hitos.finCarga?.fecha) || '…'}` : '—'}
                                                    {t.carga !== null && <span className="block text-[11px] text-gray-500">{formatMinutos(t.carga)}</span>}
                                                </TableCell>
                                                <TableCell className="whitespace-nowrap">{hora(d.hitos.salida?.fecha) || '—'}</TableCell>
                                                <TableCell>
                                                    <Chip size="sm" variant="flat" color={ESTADO_DESPACHO[e].color}>{ESTADO_DESPACHO[e].label}</Chip>
                                                </TableCell>
                                                <TableCell>
                                                    <Button size="sm" variant="flat" color="primary" onPress={() => setDetalleId(d.id)}>
                                                        {e === 'DESPACHADO' || e === 'CANCELADO' ? 'Ver' : 'Registrar'}
                                                    </Button>
                                                </TableCell>
                                            </TableRow>
                                        );
                                    })}
                                </TableBody>
                            </Table>
                        )}
                    </CardBody>
                </Card>
            </div>

            <DespachoFormModal
                isOpen={form.open}
                despacho={form.despacho}
                fechaInicial={hoy}
                onClose={() => setForm({ open: false, despacho: null })}
            />
            <DespachoDetailModal
                despacho={form.open ? null : detalle}
                onClose={() => setDetalleId(null)}
                onEditar={(d) => setForm({ open: true, despacho: d })}
            />
        </Dashboard>
    );
};

export default DespachoPage;
