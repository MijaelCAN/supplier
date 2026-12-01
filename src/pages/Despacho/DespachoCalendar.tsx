// src/pages/Despacho/DespachoCalendar.tsx
// Vista calendario de la semana, como la Agenda de citas: una fila por hora y una columna por día; cada despacho va
// en la hora programada de carga. En mobile se ve un día a la vez.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@heroui/react';
import { ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { Despacho, ESTADO_DESPACHO, estadoDespacho, EstadoDespacho } from '@/services/despacho/despachosApi';

const HORA_INICIO = 6;
const HORA_FIN = 22;

const CARD_ESTADO: Record<EstadoDespacho, string> = {
    PROGRAMADO: 'border-l-gray-400 bg-gray-50',
    REPROGRAMADO: 'border-l-purple-500 bg-purple-50',
    EN_PATIO: 'border-l-amber-500 bg-amber-50',
    EN_PLANTA: 'border-l-blue-500 bg-blue-50',
    EN_CARGA: 'border-l-orange-500 bg-orange-50',
    CARGADO: 'border-l-indigo-500 bg-indigo-50',
    DESPACHADO: 'border-l-emerald-500 bg-emerald-50',
    CANCELADO: 'border-l-red-400 bg-red-50 opacity-60',
};

const ymd = (date: Date) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const useIsMobile = () => {
    const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.innerWidth < 768);
    useEffect(() => {
        const onResize = () => setMobile(window.innerWidth < 768);
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);
    return mobile;
};

interface Props {
    /** Lunes de la semana mostrada */
    semanaInicio: Date;
    despachos: Despacho[];
    onSelect: (despacho: Despacho) => void;
}

const DespachoCalendar = ({ semanaInicio, despachos, onSelect }: Props) => {
    const isMobile = useIsMobile();
    const scrollRef = useRef<HTMLDivElement>(null);

    const dias = useMemo(() => Array.from({ length: 7 }, (_, i) => {
        const d = new Date(semanaInicio);
        d.setDate(semanaInicio.getDate() + i);
        return d;
    }), [semanaInicio]);

    const hoyKey = ymd(new Date());
    const [diaMobile, setDiaMobile] = useState(0);
    useEffect(() => {
        const idxHoy = dias.findIndex((d) => ymd(d) === hoyKey);
        setDiaMobile(idxHoy >= 0 ? idxHoy : 0);
    }, [dias, hoyKey]);

    const visibles = isMobile ? [dias[diaMobile]] : dias;

    // Horas a mostrar: el rango habitual, ampliado si hay algún despacho fuera de él
    const horas = useMemo(() => {
        let min = HORA_INICIO;
        let max = HORA_FIN;
        despachos.forEach((d) => {
            const h = Number(d.horaProgramada.slice(0, 2));
            if (Number.isFinite(h)) {
                min = Math.min(min, h);
                max = Math.max(max, h);
            }
        });
        return Array.from({ length: max - min + 1 }, (_, i) => min + i);
    }, [despachos]);

    const porCelda = useMemo(() => {
        const map = new Map<string, Despacho[]>();
        despachos.forEach((d) => {
            const key = `${d.fechaCarga}|${Number(d.horaProgramada.slice(0, 2))}`;
            map.set(key, [...(map.get(key) ?? []), d]);
        });
        return map;
    }, [despachos]);

    // Al abrir, posicionar en las 07:00
    useEffect(() => {
        const fila = scrollRef.current?.querySelector('[data-hora="7"]') as HTMLElement | null;
        if (fila && scrollRef.current) scrollRef.current.scrollTop = fila.offsetTop;
    }, [semanaInicio]);

    const columnas = `${isMobile ? '52px' : '64px'} repeat(${visibles.length}, minmax(0, 1fr))`;

    return (
        <div className="flex flex-col rounded-lg border border-gray-200 overflow-hidden" style={{ height: 'calc(100vh - 330px)', minHeight: 420 }}>
            {isMobile ? (
                <div className="flex items-center gap-2 border-b border-gray-200 bg-white p-2">
                    <Button isIconOnly size="sm" variant="flat" aria-label="Día anterior" isDisabled={diaMobile === 0} onPress={() => setDiaMobile((i) => i - 1)}>
                        <ChevronLeftIcon className="h-5 w-5" />
                    </Button>
                    <div className={`flex-1 text-center text-sm font-bold capitalize ${ymd(visibles[0]) === hoyKey ? 'text-blue-600' : 'text-gray-900'}`}>
                        {visibles[0].toLocaleDateString('es-PE', { weekday: 'long', day: 'numeric', month: 'long' })}
                    </div>
                    <Button isIconOnly size="sm" variant="flat" aria-label="Día siguiente" isDisabled={diaMobile === 6} onPress={() => setDiaMobile((i) => i + 1)}>
                        <ChevronRightIcon className="h-5 w-5" />
                    </Button>
                </div>
            ) : (
                <div className="grid border-b border-gray-200 bg-white" style={{ gridTemplateColumns: columnas }}>
                    <div className="p-2 text-xs font-semibold text-gray-500 border-r border-gray-200">Hora</div>
                    {visibles.map((dia) => {
                        const key = ymd(dia);
                        const total = despachos.filter((d) => d.fechaCarga === key && !d.cancelado).length;
                        return (
                            <div key={key} className={`p-2 text-center border-r border-gray-200 last:border-r-0 ${key === hoyKey ? 'bg-blue-50' : ''}`}>
                                <div className={`text-sm font-semibold ${key === hoyKey ? 'text-blue-600' : 'text-gray-900'}`}>
                                    {dia.toLocaleDateString('es-PE', { weekday: 'short' }).toUpperCase()} {dia.getDate()}
                                </div>
                                <div className="text-[11px] text-gray-500">{total} {total === 1 ? 'despacho' : 'despachos'}</div>
                            </div>
                        );
                    })}
                </div>
            )}

            <div ref={scrollRef} className="relative flex-1 overflow-y-auto">
                {horas.map((hora) => (
                    <div key={hora} data-hora={hora} className="grid border-b border-gray-100" style={{ gridTemplateColumns: columnas }}>
                        <div className="sticky left-0 flex items-start justify-end border-r border-gray-200 bg-gray-50 p-2 text-xs font-medium text-gray-500">
                            {String(hora).padStart(2, '0')}:00
                        </div>
                        {visibles.map((dia) => {
                            const key = ymd(dia);
                            const items = porCelda.get(`${key}|${hora}`) ?? [];
                            return (
                                <div key={key} className={`min-h-[56px] border-r border-gray-100 last:border-r-0 p-1 space-y-1 ${key === hoyKey ? 'bg-blue-50/30' : ''}`}>
                                    {items.map((d) => {
                                        const estado = estadoDespacho(d);
                                        const placas = d.unidades.map((u) => u.placaVehiculo).filter(Boolean);
                                        return (
                                            <button
                                                key={d.id}
                                                type="button"
                                                onClick={() => onSelect(d)}
                                                title={`${d.pais} EMB #${d.embarque} · ${ESTADO_DESPACHO[estado].label}`}
                                                className={`w-full rounded-md border border-gray-200 border-l-4 px-2 py-1 text-left text-xs shadow-sm hover:shadow transition-shadow ${CARD_ESTADO[estado]}`}
                                            >
                                                <div className="flex items-center justify-between gap-1">
                                                    <span className={`font-semibold text-gray-900 truncate ${d.cancelado ? 'line-through' : ''}`}>
                                                        {d.horaProgramada} · {d.pais} #{d.embarque}
                                                    </span>
                                                </div>
                                                <div className="truncate text-gray-600">
                                                    {d.transporte.razonSocial || 'Sin transporte'}
                                                </div>
                                                <div className="flex items-center justify-between gap-1 text-[11px]">
                                                    <span className="truncate text-gray-500">
                                                        {placas.length ? placas.join(', ') : '—'}
                                                    </span>
                                                    <span className="whitespace-nowrap font-medium text-gray-700">{ESTADO_DESPACHO[estado].label}</span>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            );
                        })}
                    </div>
                ))}
            </div>
        </div>
    );
};

export default DespachoCalendar;
