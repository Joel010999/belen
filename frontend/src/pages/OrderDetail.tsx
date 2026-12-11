import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useParams, Link } from 'react-router-dom';
import { formatTacaSelection, getOrderElaboratedProduct } from '../utils/technicalFormat';
import api from '../services/api';
import { useAuth } from '../hooks/useAuth';
import {
  ClipboardList as Clipboard,
  Ruler,
  Layers,
  ArrowLeft,
  FileText,
  Cpu,
  Edit,
  ShieldCheck,
  CheckSquare,
  FlaskConical,
  Truck,
  Plus,
  Trash2,
  RotateCcw,
  History,
  Droplet,
  Scale,
  Sliders
} from 'lucide-react';
import { FormSection } from '../components/FormSection';
import { ReopenOrderModal } from '../components/ReopenOrderModal';
import { ReopenStageModal } from '../components/ReopenStageModal';
import {
  formatDateAR,
  formatDateOnlyAR,
  formatDateTimeAR,
  formatLogTime24h
} from '../utils/dateTime';

const STAGES = [
  { value: 'IMPRESION', label: 'Impresion', field: 'approvedPrinting' },
  { value: 'LAMINACION', label: 'Laminacion', field: 'approvedLamination' },
  { value: 'REFILADO', label: 'Refilado', field: 'approvedRefilado' },
  { value: 'CONFECCION', label: 'Confeccion', field: 'approvedConfeccion' }
];

const CONTROL_CHECKLIST_ITEMS = [
  { time: 'Campo', controlName: 'Nombre encargado', checked: false, value: '' },
  { time: 'Control', controlName: 'Texto', checked: false, value: '' },
  { time: 'Control', controlName: 'Corte', checked: false, value: '' },
  { time: 'Control', controlName: 'Tono', checked: false, value: '' },
  { time: 'Control', controlName: 'Ancho material', checked: false, value: '' },
  { time: 'Campo', controlName: 'Observacion', checked: false, value: '' },
  { time: 'Campo', controlName: 'Producto', checked: false, value: '' },
  { time: 'Campo', controlName: 'Nombre', checked: false, value: '' }
];

const LAMINATION_CHECKLIST_ITEMS = [
  { time: 'Campo', controlName: 'Nombre encargado', checked: false, value: '' },
  { time: 'Campo', controlName: 'Carga', checked: false, value: '' },
  { time: 'Control', controlName: 'Ancho', checked: false, value: '' },
  { time: 'Control', controlName: 'Tipo material', checked: false, value: '' },
  { time: 'Control', controlName: 'Sin agujas', checked: false, value: '' }
];

const REFILADO_CHECKLIST_ITEMS = [
  { time: 'Campo', controlName: 'Nombre control', checked: false, value: '' },
  { time: 'Control', controlName: 'Taca der-izq', checked: false, value: '' },
  { time: 'Control', controlName: 'Ancho espira', checked: false, value: '' },
  { time: 'Control', controlName: 'Sentido de salida', checked: false, value: '' }
];

const CONFECCION_CHECKLIST_ITEMS = [
  { time: 'Campo', controlName: 'Supervisor', checked: false, value: '' },
  { time: 'Control', controlName: 'Sellado central', checked: false, value: '' },
  { time: 'Control', controlName: 'Sellado base', checked: false, value: '' },
  { time: 'Control', controlName: 'Imagen centrada', checked: false, value: '' },
  { time: 'Control', controlName: 'Temp de maq', checked: false, value: '' },
  { time: 'Control', controlName: 'Teflon en condiciones', checked: false, value: '' }
];

const CHECKLIST_BOOLEAN_FIELDS = new Set([
  'Texto',
  'Corte',
  'Tono',
  'Ancho material',
  'Ancho',
  'Tipo material',
  'Sin agujas',
  'Taca der-izq',
  'Ancho espira',
  'Sentido de salida',
  'Sellado central',
  'Sellado base',
  'Imagen centrada',
  'Temp de maq',
  'Teflon en condiciones'
]);

const CHECKLIST_TEMPLATES: Record<string, typeof CONTROL_CHECKLIST_ITEMS> = {
  IMPRESION: CONTROL_CHECKLIST_ITEMS,
  LAMINACION: LAMINATION_CHECKLIST_ITEMS,
  REFILADO: REFILADO_CHECKLIST_ITEMS,
  CONFECCION: CONFECCION_CHECKLIST_ITEMS
};

const getChecklistTemplate = (stage: string) => (
  CHECKLIST_TEMPLATES[stage] || CONTROL_CHECKLIST_ITEMS
).map((item) => ({ ...item }));

const getStageLabel = (stage: string) => STAGES.find((item) => item.value === stage)?.label || stage;

const getLogDurationMinutes = (log: any) => {
  const start = new Date(log.startTime).getTime();
  const end = new Date(log.endTime).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  return Math.round((end - start) / 60000);
};

const formatDuration = (minutes: number) => {
  if (!minutes) return '0 min';
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours && remainingMinutes) return `${hours} h ${remainingMinutes} min`;
  if (hours) return `${hours} h`;
  return `${remainingMinutes} min`;
};

const formatLogDate = (value: string) => formatDateOnlyAR(value);

const formatLogTime = (value: string) => formatLogTime24h(value);

const createFinishedControlItem = () => ({
  productNameObserved: '',
  orderNumberOk: false,
  labelOk: false,
  receiptOk: false,
  observations: ''
});

export const OrderDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [showChecklistModal, setShowChecklistModal] = useState(false);
  const [showQualityModal, setShowQualityModal] = useState(false);
  const [checklistStage, setChecklistStage] = useState('IMPRESION');
  const [checklistItems, setChecklistItems] = useState(getChecklistTemplate('IMPRESION'));
  const [qualityStage, setQualityStage] = useState('IMPRESION');
  const [qualityStatus, setQualityStatus] = useState('APROBADO');
  const [qualityObservations, setQualityObservations] = useState('');
  const [savingChecklist, setSavingChecklist] = useState(false);
  const [savingQuality, setSavingQuality] = useState(false);
  const [savingInspection, setSavingInspection] = useState(false);
  const [finishedControlForm, setFinishedControlForm] = useState({
    inspectorName: '',
    items: [createFinishedControlItem()]
  });
  const [clientTechnicalSheet, setClientTechnicalSheet] = useState('');
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [savingSheet, setSavingSheet] = useState(false);
  const [showSheetModal, setShowSheetModal] = useState(false);
  const [showReopenModal, setShowReopenModal] = useState(false);
  const [reopeningOrder, setReopeningOrder] = useState(false);
  const [reopenError, setReopenError] = useState<string | null>(null);
  const [reopenSuccess, setReopenSuccess] = useState<string | null>(null);
  const [reopenStageTarget, setReopenStageTarget] = useState<{ value: string; label: string } | null>(null);
  const [reopeningStage, setReopeningStage] = useState(false);
  const [reopenStageError, setReopenStageError] = useState<string | null>(null);
  const { user } = useAuth();

  useEffect(() => {
    const fetchData = async () => {
      try {
        const orderRes = await api.get(`/orders/${id}`);
        setOrder(orderRes.data);
        if (orderRes.data?.clientId) {
          try {
            const sheetRes = await api.get(`/clients/${orderRes.data.clientId}/technical-sheet`);
            setClientTechnicalSheet(sheetRes.data?.content || '');
          } catch (e) {
            console.error('Error fetching client technical sheet:', e);
          }
        }
      } catch (err) {
        console.error('Error fetching order data:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [id]);

  const saveClientTechnicalSheet = async () => {
    if (!order?.clientId) return;
    setSavingSheet(true);
    try {
      await api.put(`/clients/${order.clientId}/technical-sheet`, { content: clientTechnicalSheet });
      alert('Ficha técnica del cliente guardada correctamente.');
      setShowSheetModal(false);
    } catch (err) {
      console.error('Error guardando ficha técnica:', err);
      alert('Error al guardar la ficha técnica del cliente');
    } finally {
      setSavingSheet(false);
    }
  };

  const refreshOrder = async () => {
    try {
      const orderRes = await api.get(`/orders/${id}`);
      setOrder(orderRes.data);
    } catch (err) {
      console.error('Error refreshing order data:', err);
    }
  };

  const loadChecklistStage = (stage: string) => {
    setChecklistStage(stage);
    const existingChecklist = order?.checklists?.find((item: any) => item.stage === stage);
    if (existingChecklist) {
      setChecklistItems(
        existingChecklist.items.map((item: any) => ({
          time: item.time || '',
          controlName: item.controlName || '',
          checked: Boolean(item.checked),
          value: item.value || ''
        }))
      );
      return;
    }

    const template = getChecklistTemplate(stage).map(item => {
      const copy = { ...item };
      // Reutilizar datos ya definidos en la orden
      if (stage === 'LAMINACION') {
        if (copy.controlName === 'Carga' && order?.technicalSpec?.laminationAdhesiveLoad) {
          copy.value = `${order.technicalSpec.laminationAdhesiveLoad} g/m²`;
        }
        if (copy.controlName === 'Tipo material') {
          const mat = order?.products?.map((p: any) => p.materialType).filter(Boolean).join(', ') || order?.technicalSpec?.laminationStructure || order?.technicalSpec?.lamina;
          if (mat) copy.value = mat;
        }
        if (copy.controlName === 'Ancho' && order?.technicalSpec?.materialMeasure) {
          copy.value = order.technicalSpec.materialMeasure;
        }
      } else if (stage === 'REFILADO') {
        if (copy.controlName === 'Sentido de salida' && order?.technicalSpec?.refiladoExitSense) {
          copy.value = order.technicalSpec.refiladoExitSense;
        }
        if (copy.controlName === 'Taca der-izq') {
          const taca = formatTacaSelection(order?.technicalSpec?.refiladoTacaRight, order?.technicalSpec?.refiladoTacaLeft, '');
          if (taca) copy.value = taca;
        }
        if (copy.controlName === 'Ancho espira' && order?.technicalSpec?.refiladoAnchoEspira) {
          copy.value = order.technicalSpec.refiladoAnchoEspira.toString();
        }
      }
      return copy;
    });

    setChecklistItems(template);
  };

  const loadQualityStage = (stage: string) => {
    setQualityStage(stage);
    const existingControl = order?.qualityControls?.find((item: any) => item.stage === stage);
    if (!existingControl) {
      setQualityStatus('APROBADO');
      setQualityObservations('');
      return;
    }

    try {
      const parsed = JSON.parse(existingControl.data);
      setQualityStatus(parsed.status || 'APROBADO');
      setQualityObservations(parsed.observations || '');
    } catch {
      setQualityStatus('APROBADO');
      setQualityObservations(existingControl.data || '');
    }
  };

  const openChecklistModal = (stage: string) => {
    loadChecklistStage(stage);
    setShowChecklistModal(true);
  };

  const openQualityModal = (stage: string) => {
    loadQualityStage(stage);
    setShowQualityModal(true);
  };

  const handleFinalize = async () => {
    if (!window.confirm('Marcar esta orden como producto terminado? Esta accion suma el producto terminado al inventario y registra la fecha de cierre.')) return;
    try {
      await api.post(`/orders/${order.id}/finalize`);
      refreshOrder();
    } catch (e: any) {
      alert(e.response?.data?.error || 'Error al finalizar orden');
    }
  };

  const handleMarkDelivered = async () => {
    if (!window.confirm('Marcar esta orden como producto entregado?')) return;
    try {
      await api.patch(`/orders/${order.id}/status`, { status: 'Entregadas' });
      refreshOrder();
    } catch (e: any) {
      alert(e.response?.data?.error || 'Error al marcar como entregada');
    }
  };

  const handleConfirmReopen = async (reason: string) => {
    if (!order?.id) return;
    setReopeningOrder(true);
    setReopenError(null);
    setReopenSuccess(null);
    try {
      await api.post(`/orders/${order.id}/reopen`, { reason });
      await refreshOrder();
      setShowReopenModal(false);
      setReopenSuccess(`Orden #${order.orderNumber} reabierta correctamente. Ya se encuentra habilitada para continuar trabajando.`);
    } catch (e: any) {
      setReopenError(e.response?.data?.error || 'No se pudo reabrir la orden');
    } finally {
      setReopeningOrder(false);
    }
  };

  const handleConfirmReopenStage = async (reason: string) => {
    if (!order?.id || !reopenStageTarget) return;
    setReopeningStage(true);
    setReopenStageError(null);
    setReopenSuccess(null);
    try {
      await api.post(`/orders/${order.id}/stages/${reopenStageTarget.value}/reopen`, { reason });
      const stageLabel = reopenStageTarget.label;
      setReopenStageTarget(null);
      await refreshOrder();
      setReopenSuccess(`Etapa ${stageLabel} de la orden #${order.orderNumber} reabierta correctamente. Puede corregirla en Operación en Planta.`);
    } catch (e: any) {
      setReopenStageError(e.response?.data?.error || 'No se pudo reabrir la etapa');
    } finally {
      setReopeningStage(false);
    }
  };

  const saveChecklist = async () => {
    setSavingChecklist(true);
    try {
      await api.post(`/orders/${order.id}/checklists`, {
        stage: checklistStage,
        items: checklistItems
      });
      await refreshOrder();
      setShowChecklistModal(false);
    } catch (e: any) {
      alert(e.response?.data?.error || 'No se pudo guardar el checklist');
    } finally {
      setSavingChecklist(false);
    }
  };

  const saveQualityControl = async () => {
    setSavingQuality(true);
    try {
      await api.post(`/orders/${order.id}/quality-controls`, {
        stage: qualityStage,
        controlData: {
          status: qualityStatus,
          observations: qualityObservations
        }
      });
      await refreshOrder();
      setShowQualityModal(false);
    } catch (e: any) {
      alert(e.response?.data?.error || 'No se pudo guardar el control de calidad');
    } finally {
      setSavingQuality(false);
    }
  };

  const handleFinishedControlFieldChange = (field: string, value: string) => {
    setFinishedControlForm((prev) => ({ ...prev, [field]: value }));
  };

  const updateFinishedControlItem = (index: number, field: string, value: string | boolean) => {
    setFinishedControlForm((prev) => ({
      ...prev,
      items: prev.items.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value } : item)
    }));
  };

  const addFinishedControlItem = () => {
    setFinishedControlForm((prev) => ({
      ...prev,
      items: [...prev.items, createFinishedControlItem()]
    }));
  };

  const removeFinishedControlItem = (index: number) => {
    setFinishedControlForm((prev) => ({
      ...prev,
      items: prev.items.length === 1 ? [createFinishedControlItem()] : prev.items.filter((_, itemIndex) => itemIndex !== index)
    }));
  };

  const saveFinalInspection = async () => {
    setSavingInspection(true);
    try {
      const itemsToSave = finishedControlForm.items.filter((item) => (
        item.productNameObserved.trim() || item.orderNumberOk || item.labelOk || item.receiptOk || item.observations.trim()
      ));

      if (!finishedControlForm.inspectorName.trim() || itemsToSave.length === 0) {
        alert('Carga nombre de encargado y al menos un producto para controlar.');
        return;
      }

      await Promise.all(itemsToSave.map((item) => api.post(`/orders/${order.id}/final-inspections`, {
        inspectorName: finishedControlForm.inspectorName,
        productNameObserved: item.productNameObserved,
        orderNumberOk: item.orderNumberOk,
        labelOk: item.labelOk,
        receiptOk: item.receiptOk,
        observations: item.observations
      })));
      setFinishedControlForm({
        inspectorName: '',
        items: [createFinishedControlItem()]
      });
      await refreshOrder();
    } catch (e: any) {
      alert(e.response?.data?.error || 'No se pudo guardar la inspeccion final');
    } finally {
      setSavingInspection(false);
    }
  };

  if (loading) return <div style={{ padding: '3rem', textAlign: 'center' }}>Cargando orden...</div>;
  if (!order) return <div style={{ padding: '3rem', textAlign: 'center' }}>Orden no encontrada.</div>;

  const machineStage = user?.machine?.type ? String(user.machine.type).toUpperCase() : null;
  const visibleStages = user?.role === 'MACHINE' && machineStage
    ? STAGES.filter((stage) => stage.value === machineStage)
    : STAGES;

  return (
    <div style={{ width: '100%', paddingBottom: '4rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', marginBottom: '2rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <Link to="/ordenes" style={{ color: 'var(--text-muted)' }}><ArrowLeft size={24} /></Link>
          <div>
            <h1 style={{ fontSize: '2rem', fontWeight: 800 }}>Orden #{order.orderNumber}</h1>
            <div style={{ display: 'flex', gap: '1rem', marginTop: '0.5rem' }}>
              <span className={`status-badge status-${order.status.toLowerCase()}`}>{order.status.replace('_', ' ')}</span>
              <span style={{ color: 'var(--text-muted)' }}>Cliente: <b>{order.client?.name}</b></span>
              {order.workType && <span style={{ color: 'var(--text-muted)' }}>Tipo: <b>{String(order.workType).replaceAll('_', ' ')}</b></span>}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
          {user?.role === 'ADMIN' && order.status !== 'Finalizadas' && order.status !== 'Entregadas' && (
            <button
              onClick={handleFinalize}
              className="btn"
              style={{
                display: 'flex', alignItems: 'center', gap: '0.75rem',
                padding: '1rem 2rem', fontSize: '1rem', fontWeight: 700,
                backgroundColor: '#10b981', color: 'white', border: 'none', cursor: 'pointer', borderRadius: '8px'
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <ShieldCheck size={20} />
                <span>PRODUCTO TERMINADO</span>
              </span>
            </button>
          )}
          {user?.role === 'ADMIN' && order.status === 'Finalizadas' && (
            <>
              <button
                type="button"
                onClick={() => {
                  setReopenError(null);
                  setShowReopenModal(true);
                }}
                className="btn"
                style={{
                  display: 'flex', alignItems: 'center', gap: '0.75rem',
                  padding: '1rem 1.75rem', fontSize: '1rem', fontWeight: 800,
                  backgroundColor: 'rgba(245, 158, 11, 0.16)', color: '#fbbf24',
                  border: '1px solid #f59e0b', cursor: 'pointer', borderRadius: '8px'
                }}
              >
                <RotateCcw size={20} />
                <span>Reabrir orden</span>
              </button>
              <button
                onClick={handleMarkDelivered}
                className="btn"
                style={{
                  display: 'flex', alignItems: 'center', gap: '0.75rem',
                  padding: '1rem 2rem', fontSize: '1rem', fontWeight: 700,
                  backgroundColor: '#f59e0b', color: '#111827', border: 'none', cursor: 'pointer', borderRadius: '8px'
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <Truck size={20} />
                  <span>PRODUCTO ENTREGADO</span>
                </span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowSheetModal(true)}
            className="btn"
            style={{
              display: 'flex', alignItems: 'center', gap: '0.75rem',
              padding: '1rem 1.5rem', fontSize: '1rem', fontWeight: 700,
              backgroundColor: 'rgba(255,255,255,0.05)', color: clientTechnicalSheet ? 'var(--accent)' : 'var(--text-main)',
              border: '1px solid var(--border)', cursor: 'pointer', borderRadius: '8px'
            }}
          >
            <FileText size={20} />
            <span>FICHA TÉCNICA CLIENTE</span>
          </button>
          {user?.role === 'ADMIN' && (
            <Link
              to={`/ordenes/editar/${order.id}`}
              className="btn btn-primary"
              style={{
                display: 'flex', alignItems: 'center', gap: '0.75rem',
                padding: '1rem 2rem', fontSize: '1rem', fontWeight: 700,
                textDecoration: 'none',
                boxShadow: '0 10px 15px -3px rgba(37, 99, 235, 0.4)'
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <Edit size={20} />
                <span>EDITAR ORDEN</span>
              </span>
            </Link>
          )}
        </div>
      </div>

      {reopenSuccess && (
        <div
          className="card"
          style={{
            marginBottom: '1.5rem',
            backgroundColor: 'rgba(34, 197, 94, 0.12)',
            borderColor: 'var(--success)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1rem'
          }}
        >
          <span style={{ color: '#86efac', fontWeight: 700 }}>{reopenSuccess}</span>
          <Link
            to="/produccion"
            className="btn btn-primary"
            style={{ textDecoration: 'none', fontWeight: 700, padding: '0.6rem 1.1rem' }}
          >
            Continuar en Operación en Planta
          </Link>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: '2rem', alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <FormSection title="Origen de la Orden" icon={<Cpu size={24} />}>
            <DataField label="Maquina de Creacion" value={order.machine ? `${order.machine.name} (${order.machine.code})` : 'Administracion'} />
            <DataField label="Clasificacion" value={order.classification} />
            <DataField label="Muestra Original" value={order.hasSample ? 'Si' : 'No'} />
            <DataField label="Trabajo" value={order.workType ? String(order.workType).replaceAll('_', ' ') : '-'} />
            <div style={{ gridColumn: '1 / -1' }}>
              <p style={{ fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '0.25rem' }}>Operadores de Turno (Creacion)</p>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {order.operatorsText ? (
                  <span className="status-badge" style={{ backgroundColor: 'rgba(255,255,255,0.05)', color: 'var(--text-main)', border: '1px solid var(--border)' }}>
                    {order.operatorsText}
                  </span>
                ) : (
                  order.operators?.map((op: any) => (
                    <span key={op.id} className="status-badge" style={{ backgroundColor: 'rgba(255,255,255,0.05)', color: 'var(--text-main)', border: '1px solid var(--border)' }}>
                      {op.operator.firstName} {op.operator.lastName}
                    </span>
                  ))
                )}
                {!order.operatorsText && (!order.operators || order.operators.length === 0) && <span style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>No registrados</span>}
              </div>
            </div>
          </FormSection>

          <FormSection title="Especificacion Tecnica" icon={<Ruler size={24} />}>
            <DataField label="Medida Material" value={order?.technicalSpec?.materialMeasure} />
            <DataField label="Corte" value={order?.technicalSpec?.cut} />
            <DataField label="Lamina / Material" value={order?.technicalSpec?.lamina} />
            <DataField label="Tipo de Material" value={order?.products?.map((p: any) => p.materialType).filter(Boolean).join(', ') || order?.products?.[0]?.materialType || 'Sin especificar'} />
            <DataField label="Metros Previstos" value={order?.technicalSpec?.meters ? `${order.technicalSpec.meters} m` : '-'} />
            <DataField label="Impresión en" value={order?.technicalSpec?.tube} />
            <DataField label="Tipo Impresion" value={order?.technicalSpec?.printingType} />
            <DataField label="Sentido salida impresion" value={order?.technicalSpec?.printingExitSense} />
            <DataField label="Diametro bobina impresion" value={order?.technicalSpec?.printingCoilDiameter ? `${order.technicalSpec.printingCoilDiameter} mm` : '-'} />
            <DataField label="Trabajo terminado en Refiladora" value={order?.technicalSpec?.printingRefiladoFinished || 'Sin definir'} />
            <DataField label="Pie" value={order?.technicalSpec?.pie ? 'Marcado' : 'Sin marcar'} />
            <DataField label="Cabeza" value={order?.technicalSpec?.cabeza ? 'Marcado' : 'Sin marcar'} />
            <DataField label="Taca Impresion" value={formatTacaSelection(order?.technicalSpec?.tacaRight, order?.technicalSpec?.tacaLeft, 'Sin marcar')} />
            <DataField label="Taca Derecha" value={order?.technicalSpec?.tacaRight ? 'Marcado' : 'Sin marcar'} />
            <DataField label="Taca Izquierda" value={order?.technicalSpec?.tacaLeft ? 'Marcado' : 'Sin marcar'} />
            <DataField label="Clise Centrado" value={order?.technicalSpec?.clisheAlignment} />
            <div style={{ gridColumn: '1 / -1', borderTop: '1px solid var(--border)', paddingTop: '1rem', marginTop: '0.5rem' }}>
              <p style={{ fontSize: '0.75rem', fontWeight: 900, color: 'var(--primary)', textTransform: 'uppercase', marginBottom: '0.75rem' }}>Refiladora corte</p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.85rem' }}>
                <DataField label="Sentido salida" value={order?.technicalSpec?.refiladoExitSense} />
                <DataField label="De pie" value={order?.technicalSpec?.refiladoDePie ? 'Si' : 'No'} />
                <DataField label="De cabeza" value={order?.technicalSpec?.refiladoDeCabeza ? 'Si' : 'No'} />
                <DataField label="Taca Refiladora" value={formatTacaSelection(order?.technicalSpec?.refiladoTacaRight, order?.technicalSpec?.refiladoTacaLeft, 'Sin marcar')} />
                <DataField label="Taca derecha" value={order?.technicalSpec?.refiladoTacaRight} />
                <DataField label="Taca izquierda" value={order?.technicalSpec?.refiladoTacaLeft} />
                <DataField label="Ancho espira" value={order?.technicalSpec?.refiladoAnchoEspira != null ? `${order.technicalSpec.refiladoAnchoEspira} mm` : '-'} />
                <DataField label="Diametro" value={order?.technicalSpec?.refiladoCoilDiameter != null ? `${order.technicalSpec.refiladoCoilDiameter} mm` : '-'} />
                <DataField label="Metros" value={order?.technicalSpec?.refiladoMeters != null ? `${order.technicalSpec.refiladoMeters} m` : '-'} />
              </div>
            </div>
            <div style={{ gridColumn: '1 / -1', marginTop: '1rem' }}>
              <p style={{ fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '0.25rem' }}>Especificaciones / Observaciones</p>
              <p style={{ fontSize: '0.875rem', fontWeight: 500, whiteSpace: 'pre-line' }}>{order.specifications || order.observations || '-'}</p>
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <p style={{ fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '0.25rem' }}>Observaciones Tecnicas</p>
              <p style={{ fontSize: '0.875rem', fontWeight: 500, whiteSpace: 'pre-line' }}>{order?.technicalSpec?.techObservations || '-'}</p>
            </div>
          </FormSection>

          <FormSection title="Laminacion" icon={<FlaskConical size={24} />}>
            <div style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.85rem' }}>
              <DataField label="Material o Estructura" value={order?.technicalSpec?.laminationStructure} />
              <DataField label="Adhesivo" value={order?.technicalSpec?.laminationAdhesive} />
              <DataField label="Reticulante" value={order?.technicalSpec?.laminationReticulant} />
              <DataField label="Diluyente" value={order?.technicalSpec?.laminationDiluent} />
              <DataField label="Viscosidad" value={order?.technicalSpec?.laminationViscosity != null ? `${order.technicalSpec.laminationViscosity} s` : '-'} />
              <DataField label="Temp. Tunel (°C)" value={order?.technicalSpec?.laminationOvenTemp != null ? `${order.technicalSpec.laminationOvenTemp} °C` : '-'} />
              <DataField label="Temp. Calandra (°C)" value={order?.technicalSpec?.laminationCalenderTemp != null ? `${order.technicalSpec.laminationCalenderTemp} °C` : '-'} />
              <DataField label="Carga de Adhesivo" value={order?.technicalSpec?.laminationAdhesiveLoad != null ? `${order.technicalSpec.laminationAdhesiveLoad} g/m²` : '-'} />
            </div>
            <div style={{ gridColumn: '1 / -1', marginTop: '0.5rem' }}>
              <p style={{ fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '0.25rem' }}>Observaciones Laminacion</p>
              <p style={{ fontSize: '0.875rem', fontWeight: 500, whiteSpace: 'pre-line' }}>{order?.technicalSpec?.laminationObservations || '-'}</p>
            </div>
          </FormSection>

          <FormSection title="Aprobaciones y Control" icon={<ShieldCheck size={24} />}>
            <div style={{ gridColumn: '1 / -1', marginBottom: '0.25rem' }}>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                Cada etapa se completa por separado. Primero revisas la etapa, luego guardas checklist y control de calidad solo si hace falta.
              </p>
            </div>
            <div style={{ gridColumn: '1 / -1', display: 'grid', gap: '1rem' }}>
              {visibleStages.map((stage) => (
                <StageCard
                  key={stage.value}
                  order={order}
                  stage={stage}
                  onOpenChecklist={() => openChecklistModal(stage.value)}
                  onOpenQuality={() => openQualityModal(stage.value)}
                  onReopenStage={() => {
                    setReopenStageError(null);
                    setReopenStageTarget({ value: stage.value, label: stage.label });
                  }}
                  onRefresh={refreshOrder}
                />
              ))}
            </div>
          </FormSection>

          <FormSection title="Control de Producto Terminado" icon={<ShieldCheck size={24} />}>
            <div style={{ gridColumn: '1 / -1' }}>
              {order.finalInspections?.length > 0 ? (
                order.finalInspections.map((inspection: any) => (
                  <div key={inspection.id} className="card" style={{ marginBottom: '0.75rem', backgroundColor: 'rgba(255,255,255,0.02)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                      <strong>{inspection.inspectorName || inspection.inspectorUser?.name || 'Encargado sin nombre'}</strong>
                      <span style={{ color: 'var(--text-muted)' }}>{formatDateTimeAR(inspection.date)}</span>
                    </div>
                    <p style={{ marginTop: '0.4rem', color: 'var(--text-muted)' }}>
                      Producto: {inspection.productNameObserved || '-'} | N de orden: {inspection.orderNumberOk ? 'OK' : 'NO'} | Etiqueta: {inspection.labelOk ? 'OK' : 'NO'} | Comprobante: {inspection.receiptOk ? 'OK' : 'NO'}
                    </p>
                    {(inspection.textOk || inspection.cutOk || inspection.toneOk || inspection.materialWidthOk || inspection.signatureName || inspection.signedOff) && (
                      <p style={{ marginTop: '0.35rem', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                        Control anterior: Texto {inspection.textOk ? 'OK' : 'NO'} / Corte {inspection.cutOk ? 'OK' : 'NO'} / Tono {inspection.toneOk ? 'OK' : 'NO'} / Ancho Mat. {inspection.materialWidthOk ? 'OK' : 'NO'}
                      </p>
                    )}
                    <p style={{ marginTop: '0.4rem' }}>{inspection.observations || 'Sin observaciones'}</p>
                  </div>
                ))
              ) : (
                <p style={{ color: 'var(--text-muted)' }}>Todavia no hay controles de producto terminado cargados.</p>
              )}
            </div>

            {user?.role === 'ADMIN' && (
              <>
                <div style={{ gridColumn: '1 / -1' }}>
                  <label className="label">Nombre encargado</label>
                  <input
                    className="input"
                    value={finishedControlForm.inspectorName}
                    onChange={(e) => handleFinishedControlFieldChange('inspectorName', e.target.value)}
                    placeholder="Encargado del control antes de salida"
                  />
                </div>
                <div style={{ gridColumn: '1 / -1', display: 'grid', gap: '0.85rem' }}>
                  {finishedControlForm.items.map((item, index) => (
                    <div key={index} style={{ border: '1px solid var(--border)', borderRadius: '14px', padding: '1rem', backgroundColor: 'rgba(255,255,255,0.025)', display: 'grid', gap: '0.85rem' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 1fr) auto', gap: '0.85rem', alignItems: 'end' }}>
                        <div>
                          <label className="label">Producto</label>
                          <input
                            className="input"
                            value={item.productNameObserved}
                            onChange={(e) => updateFinishedControlItem(index, 'productNameObserved', e.target.value)}
                            placeholder={`Producto ${index + 1}`}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => removeFinishedControlItem(index)}
                          title="Quitar producto"
                          style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer', padding: '0.65rem' }}
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                      <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                        {[
                          ['orderNumberOk', 'N de orden'],
                          ['labelOk', 'Etiqueta'],
                          ['receiptOk', 'Comprobante']
                        ].map(([field, label]) => (
                          <label key={field} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700 }}>
                            <input
                              type="checkbox"
                              checked={(item as any)[field]}
                              onChange={(e) => updateFinishedControlItem(index, field, e.target.checked)}
                            />
                            <span>{label}</span>
                          </label>
                        ))}
                      </div>
                      <div>
                        <label className="label">Observacion</label>
                        <textarea
                          className="input"
                          style={{ minHeight: '80px', resize: 'vertical' }}
                          value={item.observations}
                          onChange={(e) => updateFinishedControlItem(index, 'observations', e.target.value)}
                          placeholder="Observacion opcional del producto"
                        />
                      </div>
                    </div>
                  ))}
                  <button type="button" className="btn" onClick={addFinishedControlItem} style={{ justifySelf: 'start', display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--primary)' }}>
                    <Plus size={16} />
                    Agregar producto
                  </button>
                </div>
                <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end' }}>
                  <button className="btn btn-primary" onClick={saveFinalInspection} disabled={savingInspection}>
                    <span>{savingInspection ? 'Guardando...' : 'Guardar control'}</span>
                  </button>
                </div>
              </>
            )}
          </FormSection>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div className="card">
            <h4 style={{ marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <FileText size={18} color="var(--primary)" />
              Resumen de Lote
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <p style={{ fontSize: '0.875rem' }}>Fecha Alta: <b>{formatDateAR(order.createdAt)}</b></p>
              {order.deliveryDate && (
                <p style={{ fontSize: '0.875rem' }}>Fecha Entrega: <b>{formatDateOnlyAR(order.deliveryDate)}</b></p>
              )}
              {order.estimatedBagQty && (
                <p style={{ fontSize: '0.875rem' }}>Bolsas estimadas: <b>{order.estimatedBagQty.toLocaleString()}</b></p>
              )}
              <div style={{ marginTop: '0.5rem', borderTop: '1px solid var(--border)', paddingTop: '0.5rem' }} data-testid="detail-lot-summary-items">
                {(!order.products || order.products.length <= 1) && (
                  <p style={{ fontSize: '0.875rem', marginBottom: '0.35rem' }} data-testid="detail-elaborated-product">
                    Producto Elaborado: <b style={{ color: 'var(--accent)' }}>{getOrderElaboratedProduct(order) || 'Sin especificar'}</b>
                  </p>
                )}
                {order.products?.length > 0 ? order.products.map((p: any, idx: number) => (
                  <div key={idx} style={{ marginBottom: '0.5rem', paddingTop: idx > 0 ? '0.4rem' : 0, borderTop: idx > 0 ? '1px solid rgba(255,255,255,0.06)' : 'none' }}>
                    {order.products.length > 1 && (
                      <p style={{ fontSize: '0.875rem' }}>
                        Producto Elaborado {idx + 1}: <b style={{ color: 'var(--accent)' }}>{p.elaboratedProduct || order.elaboratedProduct || 'Sin especificar'}</b>
                      </p>
                    )}
                    <p style={{ fontSize: '0.875rem' }}>Material / Sustrato {order.products.length > 1 ? idx + 1 : ''}: <b>{p.product?.name || '-'}</b></p>
                    <p style={{ fontSize: '0.875rem' }}>Material / Acabado: <b>{p.materialType || 'Sin especificar'}</b></p>
                    <p style={{ fontSize: '0.875rem' }}>Objetivo: <b>{p.plannedQty}</b></p>
                  </div>
                )) : (
                  <div>
                    <p style={{ fontSize: '0.875rem' }}>Material / Sustrato: <b>{order.product?.name || '-'}</b></p>
                    <p style={{ fontSize: '0.875rem' }}>Material / Acabado: <b>{order.products?.[0]?.materialType || 'Sin especificar'}</b></p>
                    <p style={{ fontSize: '0.875rem' }}>Objetivo: <b>{order.plannedQty}</b></p>
                  </div>
                )}
              </div>
            </div>
          </div>

          <FormSection title="Secuencia de Colores" icon={<Layers size={24} />}>
            <div style={{ gridColumn: '1 / -1' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                    <th style={{ padding: '0.5rem' }}>#</th>
                    <th>Color</th>
                    <th>Formula</th>
                    <th>N Lote</th>
                    <th>Cambios</th>
                  </tr>
                </thead>
                <tbody>
                  {order.colorOrders?.map((color: any) => (
                    <tr key={color.id} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '0.6rem 0.5rem', fontWeight: 800, color: 'var(--primary)' }}>{color.sequence}°</td>
                      <td>{color.colorName}</td>
                      <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{color.formula || '-'}</td>
                      <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{color.lotNumber || '-'}</td>
                      <td style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{color.changesToConsider || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </FormSection>

          {((order.reopenHistory && order.reopenHistory.length > 0) || (order.stageReopenHistory && order.stageReopenHistory.length > 0)) && (
            <div className="card" data-testid="order-reopen-history-card" style={{ borderLeft: '4px solid #f59e0b' }}>
              <h4 style={{ marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <History size={18} color="#fbbf24" />
                Historial de Reaperturas ({(order.reopenHistory?.length || 0) + (order.stageReopenHistory?.length || 0)})
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {(order.stageReopenHistory || []).map((entry: any) => (
                  <div
                    key={`stage-${entry.id}`}
                    style={{
                      padding: '0.85rem',
                      backgroundColor: 'rgba(245, 158, 11, 0.08)',
                      border: '1px solid rgba(245, 158, 11, 0.28)',
                      borderRadius: '8px',
                      fontSize: '0.85rem'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.35rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '0.12rem 0.5rem', borderRadius: '999px', backgroundColor: 'rgba(245, 158, 11, 0.2)', color: '#fbbf24' }}>
                          ETAPA: {entry.stageLabel || entry.stage}
                        </span>
                        <strong style={{ color: 'var(--text-main)' }}>{entry.adminName}</strong>
                      </div>
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>{formatDateTimeAR(entry.date)}</span>
                    </div>
                    <p style={{ margin: '0 0 0.3rem 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      Etapa: <b>{entry.previousProcessStatus}</b> → <b style={{ color: '#86efac' }}>{entry.newProcessStatus}</b>
                    </p>
                    <p style={{ margin: 0, color: 'var(--text-main)' }}>
                      Motivo: {entry.reason}
                    </p>
                  </div>
                ))}
                {(order.reopenHistory || []).map((entry: any) => (
                  <div
                    key={`order-${entry.id}`}
                    style={{
                      padding: '0.85rem',
                      backgroundColor: 'rgba(245, 158, 11, 0.08)',
                      border: '1px solid rgba(245, 158, 11, 0.25)',
                      borderRadius: '8px',
                      fontSize: '0.85rem'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.35rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '0.12rem 0.5rem', borderRadius: '999px', backgroundColor: 'rgba(59, 130, 246, 0.2)', color: '#93c5fd' }}>
                          ORDEN COMPLETA
                        </span>
                        <strong style={{ color: '#fbbf24' }}>{entry.adminName}</strong>
                      </div>
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>{formatDateTimeAR(entry.date)}</span>
                    </div>
                    <p style={{ margin: '0 0 0.35rem 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      Estado: <b>{entry.previousStatus}</b> → <b style={{ color: '#86efac' }}>{entry.newStatus}</b>
                    </p>
                    <p style={{ margin: 0, color: 'var(--text-main)' }}>
                      Motivo: {entry.reason}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {order.processes && order.processes.length > 0 && (
            <div className="card" data-testid="order-production-activity">
              <h4 style={{ marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Clipboard size={18} color="var(--primary)" />
                Actividad de Producción
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {order.processes
                  ?.filter((p: any) => {
                    if (p.status === 'Planificada') {
                      const hasOperationalProcess = order.processes.some(
                        (other: any) => other.type === p.type && (other.status !== 'Planificada' || (other.timeLogs && other.timeLogs.length > 0) || (other.scrapKg && other.scrapKg > 0))
                      );
                      if (hasOperationalProcess) return false;
                    }
                    return true;
                  })
                  .map((p: any) => {
                    const lots = p.type !== 'CONFECCION' && Array.isArray(p.materialLots) ? p.materialLots : [];
                    const outputBobbins = Array.isArray(p.refiladoData?.outputBobbins) ? p.refiladoData.outputBobbins : [];
                    const inks = Array.isArray(p.inkUsages) ? p.inkUsages : [];
                    const hasBobinas = lots.length > 0 || outputBobbins.length > 0;
                    const hasInks = inks.length > 0;
                    const hasRefiladoKg = p.refiladoData?.producedKg !== null && p.refiladoData?.producedKg !== undefined;
                    const hasConfeccionKg = p.confeccionData?.producedKg !== null && p.confeccionData?.producedKg !== undefined;
                    const hasProductionKg = hasRefiladoKg || hasConfeccionKg;
                    const totalLotsKg = lots.reduce((acc: number, l: any) => acc + (Number(l.kg) || 0), 0);
                    const totalOutputBobbinsKg = outputBobbins.reduce((acc: number, b: any) => acc + (Number(b.kg) || 0), 0);

                    return (
                    <div key={p.id} data-testid={`process-card-${p.type}`} style={{ padding: '0.9rem', backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid var(--border)', borderRadius: '10px', fontSize: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', fontWeight: 700 }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          {p.type}
                          <span style={{
                            fontSize: '0.7rem',
                            padding: '0.15rem 0.5rem',
                            borderRadius: '4px',
                            fontWeight: 700,
                            backgroundColor: p.status === 'finalizado' ? 'rgba(34, 197, 94, 0.15)' : p.status === 'en_proceso' ? 'rgba(37, 99, 235, 0.15)' : 'rgba(255, 255, 255, 0.08)',
                            color: p.status === 'finalizado' ? 'var(--success)' : p.status === 'en_proceso' ? 'var(--primary)' : 'var(--text-muted)'
                          }}>
                            {p.status === 'en_proceso' ? 'En Proceso' : p.status === 'finalizado' ? 'Finalizado' : 'Planificada'}
                          </span>
                        </span>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          Maq: <b style={{ color: 'var(--text-main)' }}>{p.machine?.name || 'Sin asignar'}</b> • Op: <b style={{ color: 'var(--text-main)' }}>{p.operator ? `${p.operator.firstName} ${p.operator.lastName || ''}`.trim() : 'Sin asignar'}</b>
                        </span>
                      </div>

                      {/* 1. SECCIÓN INDEPENDIENTE: BOBINAS */}
                      {hasBobinas && (
                        <div data-testid={`detail-bobinas-${p.type}`} style={{ padding: '0.65rem 0.75rem', borderRadius: '8px', backgroundColor: 'rgba(56, 189, 248, 0.06)', border: '1px solid rgba(56, 189, 248, 0.25)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem', flexWrap: 'wrap', gap: '0.35rem' }}>
                            <span style={{ fontSize: '0.72rem', fontWeight: 900, color: '#7dd3fc', display: 'flex', alignItems: 'center', gap: '0.35rem', letterSpacing: '0.03em' }}>
                              <Layers size={13} /> BOBINAS
                            </span>
                            <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 700 }}>
                              {lots.length > 0 && `Material: ${lots.length} (${totalLotsKg.toFixed(2)} kg)`}
                              {lots.length > 0 && outputBobbins.length > 0 && ' | '}
                              {outputBobbins.length > 0 && `Salida CMM: ${outputBobbins.length} (${totalOutputBobbinsKg.toFixed(2)} kg)`}
                            </span>
                          </div>
                          {lots.map((l: any) => (
                            <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', gap: '0.75rem', padding: '0.15rem 0' }}>
                              <span><strong>{l.lotNumber || 'S/N'}</strong>{l.observations ? ` (${l.observations})` : ''}</span>
                              <span><strong>{Number(l.kg || 0).toFixed(2)} kg</strong>{l.totalUsedMeters ? ` • ${l.totalUsedMeters} m` : ''}</span>
                            </div>
                          ))}
                          {outputBobbins.map((bobbin: any) => (
                            <div key={bobbin.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', gap: '0.75rem', padding: '0.15rem 0' }}>
                              <span>Salida: <strong>{bobbin.label}</strong> {bobbin.productName ? `- ${bobbin.productName}` : ''}</span>
                              <span><strong>{Number(bobbin.kg || 0).toFixed(2)} kg</strong></span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* 2. SECCIÓN INDEPENDIENTE: TINTAS */}
                      {hasInks && (
                        <div data-testid={`detail-tintas-${p.type}`} style={{ padding: '0.65rem 0.75rem', borderRadius: '8px', backgroundColor: 'rgba(168, 85, 247, 0.08)', border: '1px solid rgba(168, 85, 247, 0.3)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                            <span style={{ fontSize: '0.72rem', fontWeight: 900, color: '#d8b4fe', display: 'flex', alignItems: 'center', gap: '0.35rem', letterSpacing: '0.03em' }}>
                              <Droplet size={13} /> TINTAS ({inks.length})
                            </span>
                          </div>
                          {inks.map((ink: any) => (
                            <div key={ink.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', gap: '0.75rem', padding: '0.18rem 0', flexWrap: 'wrap' }}>
                              <span>
                                <strong style={{ color: '#e9d5ff' }}>{ink.brand}</strong> — {ink.inkType}
                                {ink.lotNumber ? ` (Lote: ${ink.lotNumber})` : ''}
                              </span>
                              <span><strong>{ink.quantity} {ink.unit}</strong></span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* 3. SECCIÓN INDEPENDIENTE: KG DE PRODUCCIÓN */}
                      {hasProductionKg && (
                        <div data-testid={`detail-kg-produccion-${p.type}`} style={{ padding: '0.65rem 0.75rem', borderRadius: '8px', backgroundColor: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                            <span style={{ fontSize: '0.72rem', fontWeight: 900, color: '#6ee7b7', display: 'flex', alignItems: 'center', gap: '0.35rem', letterSpacing: '0.03em' }}>
                              <Scale size={13} /> KG DE PRODUCCIÓN
                            </span>
                            {hasRefiladoKg && (
                              <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#a7f3d0' }}>
                                Refiladora: {Number(p.refiladoData.producedKg).toLocaleString('es-AR', { maximumFractionDigits: 2 })} kg
                              </span>
                            )}
                            {hasConfeccionKg && (
                              <span style={{ fontSize: '0.82rem', fontWeight: 800, color: '#a7f3d0' }}>
                                Confección: {Number(p.confeccionData.producedKg).toLocaleString('es-AR', { maximumFractionDigits: 2 })} kg
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                      {/* 4. SECCIÓN INDEPENDIENTE: MÉTRICAS */}
                      <div data-testid={`detail-metricas-${p.type}`} style={{ padding: '0.65rem 0.75rem', borderRadius: '8px', backgroundColor: 'rgba(59, 130, 246, 0.05)', border: '1px solid rgba(59, 130, 246, 0.22)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                          <span style={{ fontSize: '0.72rem', fontWeight: 900, color: '#93c5fd', display: 'flex', alignItems: 'center', gap: '0.35rem', letterSpacing: '0.03em' }}>
                            <Sliders size={13} /> MÉTRICAS
                          </span>
                          <span style={{ fontSize: '0.72rem', color: 'var(--danger)', fontWeight: 700 }}>
                            Scrap: {p.scrapKg || 0} kg
                          </span>
                        </div>

                        {p.metricEntries && p.metricEntries.length > 0 && (
                          <div style={{ marginBottom: '0.35rem' }}>
                            {p.metricEntries.map((entry: any) => (
                              <div key={entry.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.73rem', gap: '1rem' }}>
                                <span>{entry.description || 'Tramo'}</span>
                                <span>{entry.meters || 0} m / {entry.scrapKg || 0} kg scrap</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {p.scrapEntries && p.scrapEntries.length > 0 && (
                          <div style={{ marginTop: '0.35rem', paddingTop: '0.35rem', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
                            <p style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--danger)', marginBottom: '0.2rem' }}>Desglose de Scrap:</p>
                            {p.scrapEntries.map((entry: any) => (
                              <div key={entry.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', gap: '1rem' }}>
                                <span>{entry.description || 'Scrap'}</span>
                                <span style={{ color: 'var(--danger)', fontWeight: 600 }}>{entry.kg || 0} kg</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {p.refiladoData && (
                          <div style={{ marginTop: '0.35rem', paddingTop: '0.35rem', borderTop: '1px solid rgba(255,255,255,0.05)', display: 'grid', gap: '0.18rem', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                            <span>Sentido salida: {p.refiladoData.exitSense || '-'} | Ancho espira: {p.refiladoData.anchoEspira ?? '-'}</span>
                            <span>Diámetro bobina: {p.refiladoData.coilDiameter ?? '-'} | Metros: {p.refiladoData.processedMeters ?? '-'}</span>
                            <span>Taca der-izq: {p.refiladoData.tacaDerIzq || formatTacaSelection(p.refiladoData.tacaRight, p.refiladoData.tacaLeft)} | Ancho salida: {p.refiladoData.finalAnchoEspira ?? '-'}</span>
                          </div>
                        )}

                        {p.confeccionData?.outputs && p.confeccionData.outputs.length > 0 && (
                          <div style={{ marginTop: '0.35rem', paddingTop: '0.35rem', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
                            {p.confeccionData.outputs.map((output: any) => (
                              <div key={output.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.73rem', gap: '1rem' }}>
                                <span>{output.productName}</span>
                                <span><strong>{Number(output.bagQty || 0).toLocaleString('es-AR')} bolsas</strong></span>
                              </div>
                            ))}
                          </div>
                        )}

                        {p.timeLogs && p.timeLogs.length > 0 && (
                          <div style={{ marginTop: '0.4rem', paddingTop: '0.4rem', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
                            <p style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--primary)', marginBottom: '0.2rem' }}>
                              Horas trabajadas: {formatDuration(p.timeLogs.reduce((acc: number, log: any) => acc + getLogDurationMinutes(log), 0))}
                            </p>
                            {p.timeLogs.map((log: any) => (
                              <div key={log.id} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.75rem', fontSize: '0.7rem', color: 'var(--text-muted)', padding: '0.15rem 0' }}>
                                <span>
                                  {log.operator ? `${log.operator.firstName} ${log.operator.lastName}` : 'Sin operario'} - {log.description || 'Sin descripcion'}
                                </span>
                                <span>
                                  {formatLogDate(log.date)} {formatLogTime(log.startTime)}-{formatLogTime(log.endTime)} ({formatDuration(getLogDurationMinutes(log))})
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    );
                  })}
              </div>
            </div>
          )}
        </div>
      </div>
      {showChecklistModal && (
        <ModalShell title={`Checklist de ${getStageLabel(checklistStage)}`} onClose={() => setShowChecklistModal(false)}>
          <div style={{ display: 'grid', gap: '0.85rem' }}>
            {checklistItems.map((item, index) => (
              <div key={`${item.controlName}-${index}`} style={{ display: 'grid', gridTemplateColumns: CHECKLIST_BOOLEAN_FIELDS.has(item.controlName) ? 'minmax(180px, 1fr) auto' : 'minmax(180px, 1fr) 2fr', gap: '0.85rem', alignItems: 'center', padding: '0.85rem 0', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                <div>
                  <p style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: 'var(--text-muted)', fontWeight: 700 }}>{item.time}</p>
                  <p style={{ fontSize: '1rem', fontWeight: 800 }}>{item.controlName}</p>
                </div>
                {CHECKLIST_BOOLEAN_FIELDS.has(item.controlName) ? (
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', justifySelf: 'end' }}>
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={(e) => updateChecklistItem(setChecklistItems, checklistItems, index, 'checked', e.target.checked)}
                    />
                    Conforme
                  </label>
                ) : (
                  <input
                    className="input"
                    value={item.value}
                    onChange={(e) => updateChecklistItem(setChecklistItems, checklistItems, index, 'value', e.target.value)}
                    placeholder={item.controlName}
                  />
                )}
              </div>
            ))}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem' }}>
              <button className="btn" onClick={() => setShowChecklistModal(false)}>Cancelar</button>
              <button className="btn btn-primary" onClick={saveChecklist} disabled={savingChecklist}>
                <span>{savingChecklist ? 'Guardando...' : 'Guardar Checklist'}</span>
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {showQualityModal && (
        <ModalShell title={`Control de Calidad de ${getStageLabel(qualityStage)}`} onClose={() => setShowQualityModal(false)}>
          <div style={{ display: 'grid', gap: '1rem' }}>
            <div>
              <label className="label">Resultado</label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem' }}>
                {['APROBADO', 'OBSERVADO', 'RECHAZADO'].map((option) => (
                  <button
                    key={option}
                    type="button"
                    className="btn"
                    onClick={() => setQualityStatus(option)}
                    style={{
                      padding: '0.9rem 1rem',
                      border: qualityStatus === option ? '1px solid var(--primary)' : '1px solid var(--border)',
                      backgroundColor: qualityStatus === option ? 'rgba(37, 99, 235, 0.18)' : 'rgba(255,255,255,0.02)',
                      color: qualityStatus === option ? 'var(--text-main)' : 'var(--text-muted)'
                    }}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="label">Observaciones</label>
              <textarea
                className="input"
                style={{ minHeight: '140px', resize: 'vertical' }}
                value={qualityObservations}
                onChange={(e) => setQualityObservations(e.target.value)}
                placeholder="Detalle del control realizado, desvio encontrado o aprobacion final"
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem' }}>
              <button className="btn" onClick={() => setShowQualityModal(false)}>Cancelar</button>
              <button className="btn btn-primary" onClick={saveQualityControl} disabled={savingQuality}>
                <span>{savingQuality ? 'Guardando...' : 'Guardar Control'}</span>
              </button>
            </div>
          </div>
        </ModalShell>
      )}

      {showSheetModal && (
        <ModalShell title={`Ficha Técnica de Cliente: ${order?.client?.name || 'Cliente'}`} onClose={() => setShowSheetModal(false)}>
          <div style={{ display: 'grid', gap: '1rem' }}>
            <p style={{ fontSize: '0.875rem', color: 'var(--text-muted)' }}>
              Información técnica de preparación, ajustes de máquina, clisés, tintas y configuraciones permanentes para este cliente.
            </p>
            {user?.role === 'ADMIN' ? (
              <textarea
                className="input"
                style={{ minHeight: '220px', resize: 'vertical', width: '100%', fontFamily: 'monospace', fontSize: '0.875rem' }}
                value={clientTechnicalSheet}
                onChange={(e) => setClientTechnicalSheet(e.target.value)}
                placeholder="Ej: Clisé código #402. Velocidad óptima 110 m/min. Ancho calandra 650 mm..."
              />
            ) : (
              <div style={{
                padding: '1rem',
                backgroundColor: 'rgba(255,255,255,0.03)',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                minHeight: '160px',
                whiteSpace: 'pre-wrap',
                fontFamily: 'monospace',
                fontSize: '0.875rem'
              }}>
                {clientTechnicalSheet || 'No hay ficha técnica registrada para este cliente.'}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem' }}>
              <button className="btn" onClick={() => setShowSheetModal(false)}>Cerrar</button>
              {user?.role === 'ADMIN' && (
                <button className="btn btn-primary" onClick={saveClientTechnicalSheet} disabled={savingSheet}>
                  <span>{savingSheet ? 'Guardando...' : 'Guardar Ficha Técnica'}</span>
                </button>
              )}
            </div>
          </div>
        </ModalShell>
      )}
      <ReopenOrderModal
        open={showReopenModal}
        orderNumber={order.orderNumber}
        loading={reopeningOrder}
        error={reopenError}
        onCancel={() => {
          setShowReopenModal(false);
          setReopenError(null);
        }}
        onConfirm={handleConfirmReopen}
      />

      <ReopenStageModal
        open={Boolean(reopenStageTarget)}
        orderNumber={order.orderNumber}
        stageLabel={reopenStageTarget?.label || ''}
        loading={reopeningStage}
        error={reopenStageError}
        onCancel={() => {
          setReopenStageTarget(null);
          setReopenStageError(null);
        }}
        onConfirm={handleConfirmReopenStage}
      />
    </div>
  );
};

const DataField = ({ label, value }: { label: string, value: string }) => (
  <div>
    <p style={{ fontSize: '0.65rem', fontWeight: 800, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: '0.25rem' }}>{label}</p>
    <p style={{ fontSize: '1rem', fontWeight: 600 }}>{value || '-'}</p>
  </div>
);

const ModalShell = ({ title, children, onClose }: { title: string, children: React.ReactNode, onClose: () => void }) => {
  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(2, 6, 23, 0.82)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1400,
        padding: '1rem',
      }}
    >
      <div
        className="card"
        style={{
          width: 'min(860px, 100%)',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          padding: 0,
          overflow: 'hidden',
          backgroundColor: 'var(--bg-card)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '1.15rem 1.5rem',
            borderBottom: '1px solid var(--border)',
            flexShrink: 0,
          }}
        >
          <h3 style={{ fontSize: '1.25rem', fontWeight: 800, margin: 0 }}>{title}</h3>
          <button
            type="button"
            className="btn"
            onClick={onClose}
            style={{
              backgroundColor: 'rgba(255,255,255,0.08)',
              color: 'var(--text-main)',
              border: '1px solid var(--border)',
              fontWeight: 700,
            }}
          >
            Cerrar
          </button>
        </div>
        <div style={{ padding: '1.25rem 1.5rem', overflowY: 'auto', flex: 1 }}>
          {children}
        </div>
      </div>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};

const StageCard = ({
  order,
  stage,
  onOpenChecklist,
  onOpenQuality,
  onReopenStage,
  onRefresh
}: {
  order: any,
  stage: { value: string; label: string; field: string };
  onOpenChecklist: () => void;
  onOpenQuality: () => void;
  onReopenStage: () => void;
  onRefresh: () => Promise<void>;
}) => {
  const { user } = useAuth();
  const approved = Boolean(order?.[stage.field]);
  const latestOperational = (order?.processes || [])
    .filter((p: any) => p.type === stage.value && p.status !== 'Planificada')
    .sort((a: any, b: any) => (b.id || 0) - (a.id || 0))[0];
  const isStageFinished = approved || latestOperational?.status === 'finalizado';
  const canReopenStage = Boolean(
    user?.role === 'ADMIN' &&
    isStageFinished &&
    order?.status !== 'Finalizadas' &&
    order?.status !== 'Entregadas'
  );
  const checklistSaved = order?.checklists?.some((item: any) => item.stage === stage.value);
  
  // Extract quality status for this stage
  const qualityRecord = order?.qualityControls?.find((item: any) => item.stage === stage.value);
  let qualityStatus = 'NO_CARGADO';
  if (qualityRecord) {
    try {
      const parsed = JSON.parse(qualityRecord.data);
      qualityStatus = parsed.status || 'APROBADO';
    } catch {
      qualityStatus = 'APROBADO';
    }
  }

  const qualityOk = qualityStatus === 'APROBADO';
  const qualityObserved = qualityStatus === 'OBSERVADO';
  const qualityRejected = qualityStatus === 'RECHAZADO';
  const canEditPlant = user?.role === 'ADMIN' || user?.role === 'MACHINE' || user?.role === 'ENCARGADO_PLANTA';

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: '14px', padding: '1rem 1.1rem', backgroundColor: 'rgba(255,255,255,0.02)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', marginBottom: '0.85rem' }}>
        <div>
          <h4 style={{ fontSize: '1rem', fontWeight: 800 }}>{stage.label}</h4>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginTop: '0.15rem' }}>
            Marca la etapa como aprobada y carga solo lo necesario.
          </p>
        </div>
        <ApprovalToggle orderId={order.id} field={stage.field} checked={approved} qualityRejected={qualityRejected} />
      </div>

      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
        <MiniStatus label="Aprobación" ok={approved} />
        <MiniStatus label="Checklist" ok={checklistSaved} />
        <MiniStatus
          label={
            qualityStatus === 'NO_CARGADO'
              ? 'Calidad (Pendiente)'
              : `Calidad: ${qualityStatus}`
          }
          variant={
            qualityRejected
              ? 'danger'
              : qualityObserved
                ? 'warning'
                : qualityOk
                  ? 'success'
                  : 'neutral'
          }
          ok={qualityOk}
        />
      </div>

      {canEditPlant && (
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button className="btn" onClick={onOpenChecklist} style={{ border: '1px solid var(--border)', color: 'var(--text-main)', backgroundColor: 'rgba(255,255,255,0.03)' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <CheckSquare size={16} />
              <span>{checklistSaved ? 'Editar checklist' : 'Cargar checklist'}</span>
            </span>
          </button>
          <button className="btn" onClick={onOpenQuality} style={{ border: '1px solid var(--border)', color: 'var(--text-main)', backgroundColor: 'rgba(255,255,255,0.03)' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <FlaskConical size={16} />
              <span>{qualityRecord ? 'Editar calidad' : 'Cargar calidad'}</span>
            </span>
          </button>
          {canReopenStage && (
            <button
              type="button"
              data-testid={`detail-reopen-stage-${stage.value}`}
              className="btn"
              onClick={onReopenStage}
              style={{
                border: '1px solid rgba(245, 158, 11, 0.5)',
                color: '#fbbf24',
                backgroundColor: 'rgba(245, 158, 11, 0.14)',
                fontWeight: 700
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <RotateCcw size={15} />
                <span>Reabrir etapa</span>
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

const ApprovalToggle = ({
  orderId,
  field,
  checked,
  disabled,
  qualityRejected
}: {
  orderId: number;
  field: string;
  checked: boolean;
  disabled?: boolean;
  qualityRejected?: boolean;
}) => {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [value, setValue] = useState(checked);
  const isDisabled = disabled || user?.role !== 'ADMIN' || qualityRejected;

  useEffect(() => {
    setValue(checked);
  }, [checked]);

  const toggle = async () => {
    if (qualityRejected) {
      alert('No se puede aprobar una etapa con control de calidad RECHAZADO.');
      return;
    }
    setLoading(true);
    try {
      await api.put(`/orders/${orderId}`, { [field]: !value });
      setValue(!value);
    } catch (e) {
      console.error(e);
      alert('No se pudo guardar la aprobacion');
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      className="btn"
      onClick={toggle}
      disabled={loading || isDisabled}
      title={qualityRejected ? 'Etapa con Calidad RECHAZADA - No puede aprobarse' : ''}
      style={{
        minWidth: '150px',
        border: qualityRejected
          ? '1px solid rgba(239, 68, 68, 0.4)'
          : value
            ? '1px solid rgba(34, 197, 94, 0.4)'
            : '1px solid var(--border)',
        backgroundColor: qualityRejected
          ? 'rgba(239, 68, 68, 0.12)'
          : value
            ? 'rgba(34, 197, 94, 0.16)'
            : 'rgba(255,255,255,0.03)',
        color: qualityRejected ? '#fca5a5' : value ? '#86efac' : 'var(--text-main)',
        opacity: isDisabled ? 0.6 : 1,
        cursor: isDisabled ? 'not-allowed' : 'pointer'
      }}
    >
      <span>
        {loading
          ? 'Guardando...'
          : qualityRejected
            ? 'Rechazado en Calidad'
            : value
              ? 'Etapa aprobada'
              : 'Marcar aprobada'}
      </span>
    </button>
  );
};

const MiniStatus = ({
  label,
  ok,
  variant
}: {
  label: string;
  ok?: boolean;
  variant?: 'success' | 'warning' | 'danger' | 'neutral';
}) => {
  let resolvedVariant = variant;
  if (!resolvedVariant) {
    resolvedVariant = ok ? 'success' : 'neutral';
  }

  const styles = {
    success: {
      bg: 'rgba(34, 197, 94, 0.12)',
      border: 'rgba(34, 197, 94, 0.3)',
      text: '#86efac',
      dot: '#22c55e'
    },
    warning: {
      bg: 'rgba(245, 158, 11, 0.12)',
      border: 'rgba(245, 158, 11, 0.3)',
      text: '#fde047',
      dot: '#eab308'
    },
    danger: {
      bg: 'rgba(239, 68, 68, 0.12)',
      border: 'rgba(239, 68, 68, 0.3)',
      text: '#fca5a5',
      dot: '#ef4444'
    },
    neutral: {
      bg: 'rgba(255, 255, 255, 0.03)',
      border: 'var(--border)',
      text: 'var(--text-muted)',
      dot: '#64748b'
    }
  }[resolvedVariant];

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.45rem',
        padding: '0.35rem 0.7rem',
        borderRadius: '999px',
        border: `1px solid ${styles.border}`,
        backgroundColor: styles.bg,
        color: styles.text,
        fontSize: '0.78rem',
        fontWeight: 700
      }}
    >
      <span style={{ width: '8px', height: '8px', borderRadius: '999px', backgroundColor: styles.dot }} />
      {label}
    </span>
  );
};

const updateChecklistItem = (
  setChecklistItems: React.Dispatch<React.SetStateAction<any[]>>,
  checklistItems: any[],
  index: number,
  field: string,
  value: any
) => {
  const updated = [...checklistItems];
  updated[index] = {
    ...updated[index],
    [field]: value
  };
  setChecklistItems(updated);
};
