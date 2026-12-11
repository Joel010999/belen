import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Save, Package, Ruler, ClipboardList, Layers, Plus, Trash2, Users, Cpu, Check, FlaskConical, FileText, X } from 'lucide-react';
import api from '../services/api';
import { FormSection } from '../components/FormSection';
import { DateInputAR } from '../components/DateInputAR';
import { useAuth } from '../hooks/useAuth';
import { ELABORATED_PRODUCT_OPTIONS, LAMINA_MATERIAL_SUGGESTIONS, MATERIAL_TYPE_OPTIONS } from '../utils/technicalFormat';

const WORK_TYPE_OPTIONS = [
  'LAMINA',
  'LAMINADO',
  'BOLSA_POUCH',
  'BOLSA_CORTE_FONDO',
  'BOLSA_CORTE_LATERAL'
];

export const OrderForm: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const isEditing = !!id;
  const { user } = useAuth();

  const [loading, setLoading] = useState(false);
  const [clients, setClients] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [machines, setMachines] = useState<any[]>([]);
  const [operatorsList, setOperatorsList] = useState<any[]>([]);
  const [selectedOperatorIds, setSelectedOperatorIds] = useState<string[]>([]);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [formData, setFormData] = useState({
    orderNumber: '',
    clientId: '',
    deliveryDate: '',
    classification: '',
    workType: WORK_TYPE_OPTIONS[0],
    elaboratedProduct: '',
    hasSample: true,
    estimatedBagQty: '',
    products: [{ productId: '', plannedQty: '', materialType: '', elaboratedProduct: '' }],
    unit: 'Metros',
    creatorId: user?.id?.toString() || '1',
    machineIds: [] as string[],
    operatorsText: '',
    specifications: '',
    observations: '',
    technicalSpec: {
      materialMeasure: '',
      cut: '',
      lamina: '',
      meters: '',
      tube: '',
      colorCount: '0',
      pie: '',
      cabeza: '',
      designName: '',
      printingType: 'Directa',
      printingExitSense: '',
      printingCoilDiameter: '',
      printingRefiladoFinished: '',
      tacaRight: '',
      tacaLeft: '',
      clisheAlignment: '',
      techObservations: '',
      refiladoExitSense: '',
      refiladoDePie: false,
      refiladoDeCabeza: false,
      refiladoTacaRight: '',
      refiladoTacaLeft: '',
      refiladoAnchoEspira: '',
      refiladoCoilDiameter: '',
      refiladoMeters: '',
      laminationStructure: '',
      laminationAdhesive: '',
      laminationReticulant: '',
      laminationDiluent: '',
      laminationViscosity: '',
      laminationOvenTemp: '',
      laminationCalenderTemp: '',
      laminationAdhesiveLoad: '',
      laminationObservations: ''
    },
    colorOrders: [
      { sequence: 1, colorName: '', formula: '', lotNumber: '', changesToConsider: '' }
    ]
  });

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [clientsRes, productsRes, machinesRes, operatorsRes] = await Promise.all([
          api.get('/clients'),
          api.get('/products'),
          api.get('/machines'),
          api.get('/operators')
        ]);

        setClients(clientsRes.data);
        setProducts(productsRes.data);
        setMachines(machinesRes.data);
        const allOperators = Array.isArray(operatorsRes.data) ? operatorsRes.data : [];
        let visibleOperators = allOperators.filter((op: any) => op.active);

        if (isEditing) {
          const orderRes = await api.get(`/orders/${id}`);
          const order = orderRes.data;

          if (order.operators && order.operators.length > 0) {
            const assignedIds = order.operators.map((o: any) => o.operatorId.toString());
            setSelectedOperatorIds(assignedIds);
            const inactiveAssigned = allOperators.filter(
              (op: any) => !op.active && assignedIds.includes(op.id.toString())
            );
            if (inactiveAssigned.length > 0) {
              visibleOperators = [...visibleOperators, ...inactiveAssigned];
            }
          }
          setOperatorsList(visibleOperators);

          setFormData({
            orderNumber: order.orderNumber,
            clientId: order.clientId?.toString() || '',
            deliveryDate: order.deliveryDate ? new Date(order.deliveryDate).toISOString().split('T')[0] : '',
            classification: order.classification || '',
            workType: order.workType || WORK_TYPE_OPTIONS[0],
            elaboratedProduct: order.elaboratedProduct || order.products?.[0]?.elaboratedProduct || '',
            hasSample: Boolean(order.hasSample),
            estimatedBagQty: order.estimatedBagQty?.toString() || '',
            products: order.products?.length > 0
              ? order.products.map((p: any) => ({
                  productId: p.productId.toString(),
                  plannedQty: p.plannedQty,
                  materialType: p.materialType || '',
                  elaboratedProduct: p.elaboratedProduct || order.elaboratedProduct || ''
                }))
              : [{
                  productId: order.productId?.toString() || '',
                  plannedQty: order.plannedQty?.toString() || '',
                  materialType: '',
                  elaboratedProduct: order.elaboratedProduct || ''
                }],
            unit: order.unit || 'Metros',
            creatorId: order.creatorId?.toString() || user?.id?.toString() || '1',
            machineIds: order.processes?.some((p: any) => p.status === 'Planificada')
              ? order.processes.filter((p: any) => p.status === 'Planificada' && p.machineId).map((p: any) => p.machineId.toString())
              : (order.machineId ? [order.machineId.toString()] : []),
            operatorsText: order.operatorsText || '',
            specifications: order.specifications || '',
            observations: order.observations || '',
            technicalSpec: {
              materialMeasure: order.technicalSpec?.materialMeasure || '',
              cut: order.technicalSpec?.cut || '',
              lamina: order.technicalSpec?.lamina || '',
              meters: order.technicalSpec?.meters?.toString() || order.plannedQty?.toString() || '',
              tube: order.technicalSpec?.tube || '',
              colorCount: order.technicalSpec?.colorCount?.toString() || '0',
              pie: order.technicalSpec?.pie || '',
              cabeza: order.technicalSpec?.cabeza || '',
              designName: order.technicalSpec?.designName || '',
              printingType: order.technicalSpec?.printingType || 'Directa',
              printingExitSense: order.technicalSpec?.printingExitSense || '',
              printingCoilDiameter: order.technicalSpec?.printingCoilDiameter?.toString() || '',
              printingRefiladoFinished: order.technicalSpec?.printingRefiladoFinished || '',
              tacaRight: order.technicalSpec?.tacaRight || '',
              tacaLeft: order.technicalSpec?.tacaLeft || '',
              clisheAlignment: order.technicalSpec?.clisheAlignment || '',
              techObservations: order.technicalSpec?.techObservations || '',
              refiladoExitSense: order.technicalSpec?.refiladoExitSense || '',
              refiladoDePie: Boolean(order.technicalSpec?.refiladoDePie),
              refiladoDeCabeza: Boolean(order.technicalSpec?.refiladoDeCabeza),
              refiladoTacaRight: order.technicalSpec?.refiladoTacaRight || '',
              refiladoTacaLeft: order.technicalSpec?.refiladoTacaLeft || '',
              refiladoAnchoEspira: order.technicalSpec?.refiladoAnchoEspira?.toString() || '',
              refiladoCoilDiameter: order.technicalSpec?.refiladoCoilDiameter?.toString() || '',
              refiladoMeters: order.technicalSpec?.refiladoMeters?.toString() || '',
              laminationStructure: order.technicalSpec?.laminationStructure || '',
              laminationAdhesive: order.technicalSpec?.laminationAdhesive || '',
              laminationReticulant: order.technicalSpec?.laminationReticulant || '',
              laminationDiluent: order.technicalSpec?.laminationDiluent || '',
              laminationViscosity: order.technicalSpec?.laminationViscosity?.toString() || '',
              laminationOvenTemp: order.technicalSpec?.laminationOvenTemp?.toString() || '',
              laminationCalenderTemp: order.technicalSpec?.laminationCalenderTemp?.toString() || '',
              laminationAdhesiveLoad: order.technicalSpec?.laminationAdhesiveLoad?.toString() || '',
              laminationObservations: order.technicalSpec?.laminationObservations || ''
            },
            colorOrders: order.colorOrders?.length > 0
              ? [...order.colorOrders]
                  .sort((a: any, b: any) => (a.sequence ?? 0) - (b.sequence ?? 0))
                  .map((c: any, idx: number) => ({
                    sequence: c.sequence || idx + 1,
                    colorName: c.colorName || '',
                    formula: c.formula || '',
                    lotNumber: c.lotNumber || '',
                    changesToConsider: c.changesToConsider || '',
                    supplyId: c.supplyId ?? null
                  }))
              : [{ sequence: 1, colorName: '', formula: '', lotNumber: '', changesToConsider: '' }]
          });
        } else {
          setOperatorsList(visibleOperators);
        }
      } catch (err) {
        console.error('Error fetching data:', err);
        setError('No se pudieron cargar los datos de la orden');
      }
    };

    fetchData();
  }, [id, isEditing, user?.id]);

  const [clientTechnicalSheet, setClientTechnicalSheet] = useState('');
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [savingSheet, setSavingSheet] = useState(false);
  const [showSheetModal, setShowSheetModal] = useState(false);

  // Cargar ficha técnica cuando se selecciona un cliente
  useEffect(() => {
    if (!formData.clientId) {
      setClientTechnicalSheet('');
      return;
    }
    const loadSheet = async () => {
      setLoadingSheet(true);
      try {
        const res = await api.get(`/clients/${formData.clientId}/technical-sheet`);
        setClientTechnicalSheet(res.data?.content || '');
      } catch (err) {
        console.error('Error cargando ficha técnica del cliente:', err);
      } finally {
        setLoadingSheet(false);
      }
    };
    loadSheet();
  }, [formData.clientId]);

  const saveClientTechnicalSheet = async () => {
    if (!formData.clientId) return;
    setSavingSheet(true);
    try {
      await api.put(`/clients/${formData.clientId}/technical-sheet`, { content: clientTechnicalSheet });
      alert('Ficha técnica del cliente guardada correctamente.');
      setShowSheetModal(false);
    } catch (err) {
      console.error('Error guardando ficha técnica:', err);
      alert('Error al guardar la ficha técnica del cliente');
    } finally {
      setSavingSheet(false);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const target = e.target;
    const { name } = target;
    const value = target instanceof HTMLInputElement && target.type === 'checkbox' ? target.checked : target.value;

    if (name.includes('.')) {
      const [parent, child] = name.split('.');
      setFormData((prev) => ({
        ...prev,
        [parent]: {
          ...(prev as any)[parent],
          [child]: value
        }
      }));
      return;
    }

    setFormData((prev) => ({ ...prev, [name]: value as any }));
  };

  const handleProductChange = (index: number, field: string, value: string) => {
    const nextProducts = [...formData.products];
    (nextProducts[index] as any)[field] = value;

    setFormData((prev) => {
      const updated = { ...prev, products: nextProducts };
      // Sincronización automática de metros tanto al crear como al editar
      if (field === 'plannedQty') {
        const totalMeters = nextProducts.reduce((acc, p) => {
          const num = parseFloat(p.plannedQty.replace(/[^0-9.]/g, '')) || 0;
          return acc + num;
        }, 0);
        if (totalMeters > 0) {
          updated.technicalSpec = {
            ...updated.technicalSpec,
            meters: totalMeters.toString()
          };
        }
      }
      return updated;
    });
  };

  const addProductRow = () => {
    setFormData((prev) => ({
      ...prev,
      products: [...prev.products, { productId: '', plannedQty: '', materialType: '', elaboratedProduct: prev.elaboratedProduct || '' }]
    }));
  };

  const removeProductRow = (index: number) => {
    setFormData((prev) => {
      const remainingProducts = prev.products.filter((_, currentIndex) => currentIndex !== index);
      const totalMeters = remainingProducts.reduce((acc, p) => {
        const num = parseFloat(p.plannedQty?.replace(/[^0-9.]/g, '') || '') || 0;
        return acc + num;
      }, 0);
      return {
        ...prev,
        products: remainingProducts,
        technicalSpec: {
          ...prev.technicalSpec,
          meters: totalMeters > 0 ? totalMeters.toString() : ''
        }
      };
    });
  };

  const handleColorChange = (index: number, field: string, value: string) => {
    setFormData((prev) => {
      const nextColors = prev.colorOrders.map((color, currentIndex) =>
        currentIndex === index ? { ...color, [field]: value } : color
      );
      return { ...prev, colorOrders: nextColors };
    });
  };

  const addColorRow = () => {
    setFormData((prev) => ({
      ...prev,
      colorOrders: [
        ...prev.colorOrders,
        { sequence: prev.colorOrders.length + 1, colorName: '', formula: '', lotNumber: '', changesToConsider: '' }
      ]
    }));
  };

  const removeColorRow = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      colorOrders: prev.colorOrders
        .filter((_, currentIndex) => currentIndex !== index)
        .map((color, currentIndex) => ({
          ...color,
          sequence: currentIndex + 1
        }))
    }));
  };

  const toggleMachine = (machineId: string, checked: boolean) => {
    setFormData((prev) => ({
      ...prev,
      machineIds: checked
        ? [...prev.machineIds, machineId]
        : prev.machineIds.filter((idValue) => idValue !== machineId)
    }));
  };

  const togglePrintFormat = (format: 'Tubo' | 'Lámina') => {
    setFormData((prev) => ({
      ...prev,
      technicalSpec: {
        ...prev.technicalSpec,
        tube: prev.technicalSpec.tube === format ? '' : format
      }
    }));
  };

  const toggleExclusiveTechnicalMark = (
    field: 'pie' | 'cabeza',
    oppositeField: 'pie' | 'cabeza'
  ) => {
    setFormData((prev) => {
      const isSelected = Boolean(prev.technicalSpec[field]);

      return {
        ...prev,
        technicalSpec: {
          ...prev.technicalSpec,
          [field]: isSelected ? '' : 'X',
          [oppositeField]: ''
        }
      };
    });
  };

  const toggleIndependentTaca = (
    field: 'tacaRight' | 'tacaLeft' | 'refiladoTacaRight' | 'refiladoTacaLeft',
    markedValue: string
  ) => {
    setFormData((prev) => {
      const isSelected = Boolean(prev.technicalSpec[field]);
      return {
        ...prev,
        technicalSpec: {
          ...prev.technicalSpec,
          [field]: isSelected ? '' : markedValue
        }
      };
    });
  };

  const togglePrintingRefiladoFinished = (choice: 'De pie' | 'De cabeza') => {
    setFormData((prev) => ({
      ...prev,
      technicalSpec: {
        ...prev.technicalSpec,
        printingRefiladoFinished: prev.technicalSpec.printingRefiladoFinished === choice ? '' : choice
      }
    }));
  };

  const toggleRefiladoPosition = (choice: 'refiladoDePie' | 'refiladoDeCabeza') => {
    const opposite = choice === 'refiladoDePie' ? 'refiladoDeCabeza' : 'refiladoDePie';
    setFormData((prev) => {
      const nextVal = !prev.technicalSpec[choice];
      return {
        ...prev,
        technicalSpec: {
          ...prev.technicalSpec,
          [choice]: nextVal,
          [opposite]: false
        }
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setSuccess(false);
    setError(null);

    if (!formData.operatorsText.trim()) {
      setError('Debe registrar el personal u observacion de turno que acompana la orden.');
      setLoading(false);
      return;
    }

    if (formData.machineIds.length === 0) {
      setError('Debe asignar al menos una maquina planificada.');
      setLoading(false);
      return;
    }

    try {
      const payload = {
        ...formData,
        operatorIds: selectedOperatorIds.length > 0 ? selectedOperatorIds : undefined
      };

      if (isEditing) {
        await api.put(`/orders/${id}`, payload);
      } else {
        await api.post('/orders', payload);
      }

      setSuccess(true);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      setTimeout(() => {
        window.location.href = '/ordenes';
      }, 1400);
    } catch (err: any) {
      setError(err.response?.data?.error || 'Error al guardar la orden');
    } finally {
      setLoading(false);
    }
  };

  if (user?.role !== 'ADMIN') {
    return (
      <div className="card" style={{ maxWidth: '780px', margin: '2rem auto', textAlign: 'center' }}>
        <h1 style={{ fontSize: '2rem', fontWeight: 800, marginBottom: '0.75rem' }}>Edicion restringida</h1>
        <p style={{ color: 'var(--text-muted)' }}>
          La carga administrativa y tecnica de la orden queda reservada para administracion.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} style={{ width: '100%', paddingBottom: '4rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '2.5rem' }}>
        <div>
          <h1 style={{ fontSize: '2.5rem', fontWeight: 800, letterSpacing: '-0.04em' }}>
            {isEditing ? 'Editar Nota de Pedido' : 'Nueva Nota de Pedido'}
          </h1>
          <p style={{ color: 'var(--text-muted)' }}>
            Carga administrativa y tecnica de la orden segun el formulario real de planta.
          </p>
        </div>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={loading}
          style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '1rem 2.5rem', fontWeight: 700 }}
        >
          <Save size={20} />
          <span>{loading ? 'GUARDANDO...' : 'GUARDAR ORDEN'}</span>
        </button>
      </div>

      {success && (
        <div className="card" style={{ backgroundColor: 'rgba(34, 197, 94, 0.1)', borderColor: 'var(--success)', color: 'var(--success)', marginBottom: '2rem', textAlign: 'center' }}>
          Orden guardada correctamente.
        </div>
      )}

      {error && (
        <div className="card" style={{ backgroundColor: 'rgba(239, 68, 68, 0.1)', borderColor: 'var(--danger)', color: 'var(--danger)', marginBottom: '2rem', textAlign: 'center' }}>
          {error}
        </div>
      )}

      <FormSection title="Origen y Planificacion" icon={<Users size={24} />}>
        <div>
          <label className="label">Maquina(s) planificada(s)</label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '0.75rem', border: '1px solid var(--border)', borderRadius: '8px', backgroundColor: 'rgba(15, 23, 42, 0.5)' }}>
            {machines.map((machine) => (
              <label key={machine.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={formData.machineIds.includes(machine.id.toString())}
                  onChange={(e) => toggleMachine(machine.id.toString(), e.target.checked)}
                  style={{ width: '1.1rem', height: '1.1rem' }}
                />
                <span><Cpu size={16} style={{ display: 'inline', marginRight: '0.45rem' }} />{machine.name} ({machine.code})</span>
              </label>
            ))}
          </div>
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label className="label">Operador(es) de Turno (Padrón)</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem', padding: '0.6rem', border: '1px solid var(--border)', borderRadius: '8px', backgroundColor: 'rgba(15, 23, 42, 0.4)' }}>
            {operatorsList.map((op) => {
              const isSelected = selectedOperatorIds.includes(op.id.toString());
              const fullName = `${op.firstName} ${op.lastName}`;
              return (
                <button
                  key={op.id}
                  type="button"
                  onClick={() => {
                    setSelectedOperatorIds((prev) => {
                      const next = isSelected ? prev.filter((id) => id !== op.id.toString()) : [...prev, op.id.toString()];
                      // Auto-update operatorsText if it was empty or constructed from operators
                      const selectedOps = operatorsList.filter((o) => next.includes(o.id.toString()));
                      if (selectedOps.length > 0) {
                        const names = selectedOps.map((o) => `${o.firstName} ${o.lastName}`).join(', ');
                        setFormData((f) => ({ ...f, operatorsText: names }));
                      }
                      return next;
                    });
                  }}
                  style={{
                    padding: '0.35rem 0.75rem',
                    borderRadius: '6px',
                    fontSize: '0.85rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    border: isSelected ? '1px solid var(--primary)' : '1px solid var(--border)',
                    backgroundColor: isSelected ? 'rgba(59, 130, 246, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                    color: isSelected ? '#60a5fa' : 'var(--text-main)',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: isSelected ? '#60a5fa' : '#64748b' }}></span>
                  {fullName} {op.role ? `(${op.role})` : ''}{!op.active ? ' [Inactivo]' : ''}
                </button>
              );
            })}
            {operatorsList.length === 0 && (
              <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>No hay operarios activos registrados en el padrón.</span>
            )}
          </div>
          <label className="label">Texto Libre / Referencia de Turno</label>
          <input
            name="operatorsText"
            value={formData.operatorsText}
            onChange={handleInputChange}
            className="input"
            placeholder="Ej: Turno mañana - Juan Pérez / Roberto Gómez"
            required
          />
        </div>
      </FormSection>

      <FormSection title="Datos Generales" icon={<Package size={24} />}>
        <div>
          <label className="label">Numero de Orden</label>
          <input name="orderNumber" value={formData.orderNumber} onChange={handleInputChange} type="text" className="input" required />
        </div>
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label className="label" style={{ marginBottom: 0 }}>Cliente</label>
            {formData.clientId && (
              <button
                type="button"
                onClick={() => setShowSheetModal(true)}
                className="btn"
                style={{
                  padding: '0.2rem 0.5rem',
                  fontSize: '0.75rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  color: clientTechnicalSheet ? 'var(--accent)' : 'var(--text-muted)',
                  border: '1px solid var(--border)',
                  background: 'rgba(255,255,255,0.03)'
                }}
              >
                <FileText size={14} />
                <span>{clientTechnicalSheet ? 'Ver Ficha Técnica' : 'Crear Ficha Técnica'}</span>
              </button>
            )}
          </div>
          <select name="clientId" value={formData.clientId} onChange={handleInputChange} className="input" style={{ marginTop: '0.4rem' }} required>
            <option value="">Seleccione un cliente...</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>{client.name} ({client.code})</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Fecha de Entrega</label>
          <DateInputAR
            name="deliveryDate"
            value={formData.deliveryDate}
            onChange={(deliveryDate) => setFormData((prev) => ({ ...prev, deliveryDate }))}
            required
            ariaLabel="Fecha de Entrega"
          />
        </div>
        <div>
          <label className="label">Clasificacion</label>
          <input name="classification" value={formData.classification} onChange={handleInputChange} type="text" className="input" placeholder="Ej: Vestor" />
        </div>
        <div>
          <label className="label">Tipo de Trabajo</label>
          <select name="workType" value={formData.workType} onChange={handleInputChange} className="input">
            {WORK_TYPE_OPTIONS.map((option) => (
              <option key={option} value={option}>{option.replaceAll('_', ' ')}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Muestra Original</label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', height: '48px' }}>
            <input type="checkbox" name="hasSample" checked={formData.hasSample} onChange={handleInputChange} />
            <span>La orden viaja con muestra fisica</span>
          </label>
        </div>
        <div>
          <label className="label">Equivalencia Esperada: Bolsas</label>
          <input
            name="estimatedBagQty"
            value={formData.estimatedBagQty}
            onChange={handleInputChange}
            type="number"
            className="input"
            placeholder="Ej: 6000"
          />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <h4 style={{ marginBottom: '0.35rem', color: 'var(--text-main)', fontWeight: 800 }}>Producto Elaborado y Material a Utilizar</h4>
          <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
            Separa el producto elaborado que se fabrica o entrega (ej. Discos, Mangas) del material/sustrato utilizado (BOPP, COEX, Polipropileno).
          </p>
          {formData.products.map((productRow, index) => {
            const currentElab = productRow.elaboratedProduct || '';
            const isPreset = (ELABORATED_PRODUCT_OPTIONS as readonly string[]).includes(currentElab);
            const isCustomElab = Boolean(currentElab) && !isPreset;
            return (
              <div
                key={index}
                style={{
                  display: 'flex',
                  gap: '0.85rem',
                  alignItems: 'flex-end',
                  flexWrap: 'wrap',
                  marginBottom: '1rem',
                  padding: '1rem',
                  borderRadius: '10px',
                  border: '1px solid var(--border)',
                  backgroundColor: 'rgba(15, 23, 42, 0.35)'
                }}
              >
                <div style={{ flex: '1 1 260px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: '0.85rem' }}>
                  <div>
                    <label className="label">Producto Elaborado</label>
                    <select
                      data-testid={`product-elaborated-select-${index}`}
                      value={isPreset ? currentElab : isCustomElab ? '__OTHER__' : ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        const nextVal = val === '__OTHER__' ? (isCustomElab ? currentElab : 'Otro') : val;
                        handleProductChange(index, 'elaboratedProduct', nextVal);
                        if (index === 0) {
                          setFormData((prev) => ({ ...prev, elaboratedProduct: nextVal }));
                        }
                      }}
                      className="input"
                    >
                      <option value="">Sin especificar</option>
                      {ELABORATED_PRODUCT_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                      <option value="__OTHER__">Otro (especificar)...</option>
                    </select>
                    {isCustomElab && (
                      <input
                        data-testid={`product-elaborated-custom-${index}`}
                        type="text"
                        className="input"
                        style={{ marginTop: '0.45rem' }}
                        value={currentElab === 'Otro' ? '' : currentElab}
                        onChange={(e) => {
                          const v = e.target.value || 'Otro';
                          handleProductChange(index, 'elaboratedProduct', v);
                          if (index === 0) {
                            setFormData((prev) => ({ ...prev, elaboratedProduct: v }));
                          }
                        }}
                        placeholder="Especifique el producto elaborado..."
                      />
                    )}
                  </div>
                  <div>
                    <label className="label">Material / Sustrato (Catálogo)</label>
                    <select
                      data-testid={`product-material-catalog-${index}`}
                      value={productRow.productId}
                      onChange={(e) => handleProductChange(index, 'productId', e.target.value)}
                      className="input"
                      required
                    >
                      <option value="">Seleccione sustrato / medida...</option>
                      {products.map((product) => (
                        <option key={product.id} value={product.id}>{product.name} ({product.code})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="label">Material / Acabado</label>
                    <select
                      data-testid={`product-material-type-${index}`}
                      value={productRow.materialType || ''}
                      onChange={(e) => handleProductChange(index, 'materialType', e.target.value)}
                      className="input"
                    >
                      <option value="">Sin especificar</option>
                      {MATERIAL_TYPE_OPTIONS.map((mat) => (
                        <option key={mat} value={mat}>{mat}</option>
                      ))}
                      {productRow.materialType && !(MATERIAL_TYPE_OPTIONS as readonly string[]).includes(productRow.materialType) && (
                        <option value={productRow.materialType}>{productRow.materialType}</option>
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="label">Cantidad Planificada</label>
                    <input
                      value={productRow.plannedQty}
                      onChange={(e) => handleProductChange(index, 'plannedQty', e.target.value)}
                      type="text"
                      className="input"
                      placeholder="Ej: 1200 m / 6000 un"
                      required
                    />
                  </div>
                </div>
                {formData.products.length > 1 && (
                  <button type="button" onClick={() => removeProductRow(index)} className="btn" style={{ padding: '0.8rem', color: 'var(--danger)', background: 'rgba(239, 68, 68, 0.1)', flexShrink: 0 }}>
                    <Trash2 size={18} />
                  </button>
                )}
              </div>
            );
          })}
          <button type="button" onClick={addProductRow} className="btn" style={{ marginTop: '0.5rem', color: 'var(--primary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Plus size={18} /> Anadir otro item
          </button>
        </div>
      </FormSection>

      <FormSection title="Descripcion del Trabajo" icon={<ClipboardList size={24} />}>
        <div style={{ gridColumn: '1 / -1' }}>
          <label className="label">Descripcion / Especificaciones generales</label>
          <textarea
            name="specifications"
            value={formData.specifications}
            onChange={handleInputChange}
            className="input"
            style={{ height: '110px' }}
            placeholder="Ej: Bolsa 16 x 20 x 40 / 1200 mts = 6000 bolsas"
          />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label className="label">Observaciones administrativas</label>
          <textarea
            name="observations"
            value={formData.observations}
            onChange={handleInputChange}
            className="input"
            style={{ height: '90px' }}
            placeholder="Notas internas u observaciones adicionales"
          />
        </div>
      </FormSection>

      <FormSection title="Especificacion Tecnica" icon={<Ruler size={24} />}>
        <div>
          <label className="label">Medida Material</label>
          <input name="technicalSpec.materialMeasure" value={formData.technicalSpec.materialMeasure} onChange={handleInputChange} type="text" className="input" placeholder="Ej: 16/40" />
        </div>
        <div>
          <label className="label">Corte</label>
          <input name="technicalSpec.cut" value={formData.technicalSpec.cut} onChange={handleInputChange} type="text" className="input" placeholder="Ej: 40" />
        </div>
        <div>
          <label className="label">Lamina / Material</label>
          <input
            name="technicalSpec.lamina"
            list="lamina-material-options"
            value={formData.technicalSpec.lamina}
            onChange={handleInputChange}
            type="text"
            className="input"
            placeholder="Ej: Polipropileno, BOPP, COEX"
          />
          <datalist id="lamina-material-options">
            {LAMINA_MATERIAL_SUGGESTIONS.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
        </div>
        <div>
          <label className="label">Tipo de Material</label>
          <select
            data-testid="tech-material-type-select"
            value={formData.products[0]?.materialType || ''}
            onChange={(e) => handleProductChange(0, 'materialType', e.target.value)}
            className="input"
          >
            <option value="">Sin especificar</option>
            {MATERIAL_TYPE_OPTIONS.map((mat) => (
              <option key={mat} value={mat}>{mat}</option>
            ))}
            {formData.products[0]?.materialType && !(MATERIAL_TYPE_OPTIONS as readonly string[]).includes(formData.products[0].materialType) && (
              <option value={formData.products[0].materialType}>{formData.products[0].materialType}</option>
            )}
          </select>
        </div>
        <div>
          <label className="label">Metros Totales a Imprimir</label>
          <input name="technicalSpec.meters" value={formData.technicalSpec.meters} onChange={handleInputChange} type="number" className="input" placeholder="1200" />
        </div>
        <div>
          <fieldset className="technical-choice-group">
            <legend className="label">Impresión en</legend>
            <div className="technical-choice-options">
              {(['Tubo', 'Lámina'] as const).map((format) => {
                const selected = formData.technicalSpec.tube === format;

                return (
                  <label key={format} className={`technical-choice${selected ? ' technical-choice-selected' : ''}`}>
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => togglePrintFormat(format)}
                    />
                    <span className="technical-choice-indicator" aria-hidden="true">
                      {selected && <Check size={14} strokeWidth={3} />}
                    </span>
                    <span>{format}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </div>
        <div style={{ gridColumn: '1 / -1', marginTop: '0.5rem', borderTop: '1px solid var(--border)', paddingTop: '1.25rem' }}>
          <h4 style={{ fontSize: '1rem', fontWeight: 800, marginBottom: '0.35rem' }}>Sector Impresión (independiente de Refiladora)</h4>
          <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
            Estos datos aplican exclusivamente al sector Impresión y no sobreescriben la configuración de Refiladora.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '1rem' }}>
            <div>
              <label className="label">Tipo de Impresion</label>
              <select name="technicalSpec.printingType" value={formData.technicalSpec.printingType} onChange={handleInputChange} className="input">
                <option value="Directa">Directa</option>
                <option value="Retroverso">Retroverso</option>
              </select>
            </div>
            <div>
              <label className="label">Sentido de salida (Impresión)</label>
              <input
                name="technicalSpec.printingExitSense"
                data-testid="printing-exit-sense-input"
                value={formData.technicalSpec.printingExitSense}
                onChange={handleInputChange}
                type="text"
                className="input"
                placeholder="Ej: De pie / Cliente hacia arriba"
              />
            </div>
            <div>
              <label className="label">Diametro bobina impresion</label>
              <input name="technicalSpec.printingCoilDiameter" value={formData.technicalSpec.printingCoilDiameter} onChange={handleInputChange} type="number" className="input" placeholder="0" />
            </div>
            <div>
              <label className="label">Cantidad de Colores</label>
              <input name="technicalSpec.colorCount" value={formData.technicalSpec.colorCount} onChange={handleInputChange} type="number" className="input" />
            </div>
            <div>
              <fieldset className="technical-choice-group">
                <legend className="label">Posición de impresión</legend>
                <div className="technical-choice-options">
                  {([
                    { field: 'pie', label: 'Pie', oppositeField: 'cabeza' },
                    { field: 'cabeza', label: 'Cabeza', oppositeField: 'pie' }
                  ] as const).map(({ field, label, oppositeField }) => {
                    const selected = Boolean(formData.technicalSpec[field]);

                    return (
                      <label key={field} className={`technical-choice${selected ? ' technical-choice-selected' : ''}`}>
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleExclusiveTechnicalMark(field, oppositeField)}
                        />
                        <span className="technical-choice-indicator" aria-hidden="true">
                          {selected && <Check size={14} strokeWidth={3} />}
                        </span>
                        <span>{label}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            </div>
            <div>
              <fieldset className="technical-choice-group" data-testid="printing-taca-group">
                <legend className="label">Taca Impresión (Derecha / Izquierda / Ambas)</legend>
                <div className="technical-choice-options">
                  {([
                    { field: 'tacaRight', label: 'Derecha', markedValue: 'X' },
                    { field: 'tacaLeft', label: 'Izquierda', markedValue: 'X' }
                  ] as const).map(({ field, label, markedValue }) => {
                    const selected = Boolean(formData.technicalSpec[field]);

                    return (
                      <label key={field} data-testid={`printing-${field}-toggle`} className={`technical-choice${selected ? ' technical-choice-selected' : ''}`}>
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleIndependentTaca(field, markedValue)}
                        />
                        <span className="technical-choice-indicator" aria-hidden="true">
                          {selected && <Check size={14} strokeWidth={3} />}
                        </span>
                        <span>{label}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            </div>
            <div>
              <fieldset className="technical-choice-group" data-testid="printing-refilado-finished-group">
                <legend className="label">Trabajo terminado en Refiladora</legend>
                <div className="technical-choice-options">
                  {(['De pie', 'De cabeza'] as const).map((choice) => {
                    const selected = formData.technicalSpec.printingRefiladoFinished === choice;

                    return (
                      <label
                        key={choice}
                        data-testid={`printing-refilado-finished-${choice === 'De pie' ? 'pie' : 'cabeza'}`}
                        className={`technical-choice${selected ? ' technical-choice-selected' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => togglePrintingRefiladoFinished(choice)}
                        />
                        <span className="technical-choice-indicator" aria-hidden="true">
                          {selected && <Check size={14} strokeWidth={3} />}
                        </span>
                        <span>{choice}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            </div>
            <div>
              <label className="label">Clise Centrado Izq / Der</label>
              <input name="technicalSpec.clisheAlignment" value={formData.technicalSpec.clisheAlignment} onChange={handleInputChange} type="text" className="input" placeholder="Ej: Centrado" />
            </div>
          </div>
        </div>
        <div style={{ gridColumn: '1 / -1', marginTop: '0.5rem', borderTop: '1px solid var(--border)', paddingTop: '1.25rem' }}>
          <h4 style={{ fontSize: '1rem', fontWeight: 800, marginBottom: '0.35rem' }}>Refiladora corte (independiente de Impresión)</h4>
          <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
            Parámetros propios del sector Refiladora. Se guardan independientemente de los datos cargados en Impresión.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '1rem' }}>
            <div>
              <label className="label">Sentido de salida (Refiladora)</label>
              <input
                name="technicalSpec.refiladoExitSense"
                data-testid="refilado-exit-sense-input"
                value={formData.technicalSpec.refiladoExitSense}
                onChange={handleInputChange}
                type="text"
                className="input"
                placeholder="Ej: De pie / Bobinado exterior"
              />
            </div>
            <div>
              <fieldset className="technical-choice-group" data-testid="refilado-position-group">
                <legend className="label">Posición Refiladora</legend>
                <div className="technical-choice-options">
                  {([
                    { field: 'refiladoDePie', label: 'De pie' },
                    { field: 'refiladoDeCabeza', label: 'De cabeza' }
                  ] as const).map(({ field, label }) => {
                    const selected = Boolean(formData.technicalSpec[field]);
                    return (
                      <label key={field} data-testid={`refilado-${field}-toggle`} className={`technical-choice${selected ? ' technical-choice-selected' : ''}`}>
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleRefiladoPosition(field)}
                        />
                        <span className="technical-choice-indicator" aria-hidden="true">
                          {selected && <Check size={14} strokeWidth={3} />}
                        </span>
                        <span>{label}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            </div>
            <div>
              <fieldset className="technical-choice-group" data-testid="refilado-taca-group">
                <legend className="label">Taca Refiladora (Derecha / Izquierda / Ambas)</legend>
                <div className="technical-choice-options">
                  {([
                    { field: 'refiladoTacaRight', label: 'Derecha', markedValue: 'Derecha' },
                    { field: 'refiladoTacaLeft', label: 'Izquierda', markedValue: 'Izquierda' }
                  ] as const).map(({ field, label, markedValue }) => {
                    const selected = Boolean(formData.technicalSpec[field]);
                    return (
                      <label key={field} data-testid={`${field}-toggle`} className={`technical-choice${selected ? ' technical-choice-selected' : ''}`}>
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleIndependentTaca(field, markedValue)}
                        />
                        <span className="technical-choice-indicator" aria-hidden="true">
                          {selected && <Check size={14} strokeWidth={3} />}
                        </span>
                        <span>{label}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            </div>
            <div>
              <label className="label">Ancho de espira</label>
              <input name="technicalSpec.refiladoAnchoEspira" value={formData.technicalSpec.refiladoAnchoEspira} onChange={handleInputChange} type="number" className="input" />
            </div>
            <div>
              <label className="label">Diametro bobinas CMM</label>
              <input name="technicalSpec.refiladoCoilDiameter" value={formData.technicalSpec.refiladoCoilDiameter} onChange={handleInputChange} type="number" className="input" />
            </div>
            <div>
              <label className="label">Metros</label>
              <input name="technicalSpec.refiladoMeters" value={formData.technicalSpec.refiladoMeters} onChange={handleInputChange} type="number" className="input" />
            </div>
          </div>
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label className="label">Observaciones Tecnicas</label>
          <textarea
            name="technicalSpec.techObservations"
            value={formData.technicalSpec.techObservations}
            onChange={handleInputChange}
            className="input"
            style={{ height: '90px' }}
          />
        </div>
      </FormSection>

      <FormSection title="Laminacion" icon={<FlaskConical size={24} />}>
        <div>
          <label className="label">Material o Estructura</label>
          <input name="technicalSpec.laminationStructure" value={formData.technicalSpec.laminationStructure} onChange={handleInputChange} type="text" className="input" />
        </div>
        <div>
          <label className="label">Adhesivo</label>
          <input name="technicalSpec.laminationAdhesive" value={formData.technicalSpec.laminationAdhesive} onChange={handleInputChange} type="text" className="input" />
        </div>
        <div>
          <label className="label">Reticulante</label>
          <input name="technicalSpec.laminationReticulant" value={formData.technicalSpec.laminationReticulant} onChange={handleInputChange} type="text" className="input" />
        </div>
        <div>
          <label className="label">Diluyente</label>
          <input name="technicalSpec.laminationDiluent" value={formData.technicalSpec.laminationDiluent} onChange={handleInputChange} type="text" className="input" />
        </div>
        <div>
          <label className="label">Viscosidad</label>
          <input name="technicalSpec.laminationViscosity" value={formData.technicalSpec.laminationViscosity} onChange={handleInputChange} type="number" step="0.01" className="input" />
        </div>
        <div>
          <label className="label">Temperatura de túnel (°C)</label>
          <input name="technicalSpec.laminationOvenTemp" value={formData.technicalSpec.laminationOvenTemp} onChange={handleInputChange} type="number" step="0.1" className="input" />
        </div>
        <div>
          <label className="label">Temperatura de calandra (°C)</label>
          <input name="technicalSpec.laminationCalenderTemp" value={formData.technicalSpec.laminationCalenderTemp} onChange={handleInputChange} type="number" step="0.1" className="input" />
        </div>
        <div>
          <label className="label">Carga de adhesivo</label>
          <input name="technicalSpec.laminationAdhesiveLoad" value={formData.technicalSpec.laminationAdhesiveLoad} onChange={handleInputChange} type="number" step="0.001" className="input" />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label className="label">Observaciones de Laminación</label>
          <textarea
            name="technicalSpec.laminationObservations"
            value={formData.technicalSpec.laminationObservations}
            onChange={handleInputChange}
            className="input"
            style={{ height: '90px' }}
          />
        </div>
      </FormSection>

      <FormSection title="Secuencia de Colores" icon={<Layers size={24} />}>
        <div style={{ gridColumn: '1 / -1', minWidth: 0 }}>
          {formData.colorOrders.length > 0 ? (
            <div className="table-responsive" style={{ width: '100%', overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: '0 0.5rem' }}>
                <thead>
                  <tr>
                    <th className="label" style={{ textAlign: 'left', padding: '0.5rem' }}>#</th>
                    <th className="label" style={{ textAlign: 'left', padding: '0.5rem' }}>Color</th>
                    <th className="label" style={{ textAlign: 'left', padding: '0.5rem' }}>Formula</th>
                    <th className="label" style={{ textAlign: 'left', padding: '0.5rem' }}>Lote</th>
                    <th className="label" style={{ textAlign: 'left', padding: '0.5rem' }}>Cambios</th>
                    <th className="label" style={{ textAlign: 'left', padding: '0.5rem' }}>Accion</th>
                  </tr>
                </thead>
                <tbody>
                  {formData.colorOrders.map((color, index) => (
                    <tr key={index} style={{ backgroundColor: 'rgba(255,255,255,0.02)' }}>
                      <td data-label="#" style={{ padding: '1rem', color: 'var(--primary)', fontWeight: 800 }}>{color.sequence}°</td>
                      <td data-label="Color" style={{ padding: '0.5rem', minWidth: '140px' }}>
                        <input value={color.colorName} onChange={(e) => handleColorChange(index, 'colorName', e.target.value)} type="text" className="input" placeholder="Ej: Cyan / Blanco" />
                      </td>
                      <td data-label="Formula" style={{ padding: '0.5rem', minWidth: '140px' }}>
                        <input value={color.formula} onChange={(e) => handleColorChange(index, 'formula', e.target.value)} type="text" className="input" placeholder="Formula" />
                      </td>
                      <td data-label="Lote" style={{ padding: '0.5rem', minWidth: '120px' }}>
                        <input value={color.lotNumber || ''} onChange={(e) => handleColorChange(index, 'lotNumber', e.target.value)} type="text" className="input" placeholder="Lote" />
                      </td>
                      <td data-label="Cambios" style={{ padding: '0.5rem', minWidth: '150px' }}>
                        <input value={color.changesToConsider || ''} onChange={(e) => handleColorChange(index, 'changesToConsider', e.target.value)} type="text" className="input" placeholder="Cambios a considerar" />
                      </td>
                      <td data-label="Accion" style={{ padding: '0.5rem' }}>
                        <button
                          type="button"
                          onClick={() => removeColorRow(index)}
                          title="Eliminar fila de color"
                          aria-label={`Eliminar fila de color ${color.sequence}`}
                          style={{ color: 'var(--danger)', background: 'rgba(239, 68, 68, 0.1)', padding: '0.6rem', borderRadius: '8px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                        >
                          <Trash2 size={18} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ padding: '1rem', borderRadius: '8px', border: '1px dashed var(--border)', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
              No hay colores cargados en esta secuencia.
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-start', marginTop: '0.75rem' }}>
            <button
              type="button"
              onClick={addColorRow}
              className="btn btn-secondary"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                color: 'var(--accent)',
                borderColor: 'rgba(56, 189, 248, 0.4)'
              }}
            >
              <Plus size={18} />
              <span>Agregar color</span>
            </button>
          </div>
        </div>
      </FormSection>

      {showSheetModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.8)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: '1rem'
        }}>
          <div className="card" style={{
            width: '100%',
            maxWidth: '650px',
            backgroundColor: 'var(--card-bg, #1e293b)',
            border: '1px solid var(--border)',
            borderRadius: '12px',
            padding: '1.5rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <FileText size={20} color="var(--primary)" />
                <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>
                  Ficha Técnica de Cliente: {clients.find(c => c.id.toString() === formData.clientId)?.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSheetModal(false)}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>

            <div>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>
                Información técnica de preparación, ajustes de máquina, tintas, bobinado y configuraciones específicas guardadas permanentemente para este cliente.
              </p>
              {loadingSheet ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)' }}>Cargando ficha técnica...</div>
              ) : (
                <textarea
                  className="input"
                  style={{ minHeight: '220px', resize: 'vertical', width: '100%', fontFamily: 'monospace', fontSize: '0.875rem' }}
                  value={clientTechnicalSheet}
                  onChange={(e) => setClientTechnicalSheet(e.target.value)}
                  placeholder="Ej: Clisé código #402. Velocidad óptima 110 m/min. Ancho calandra 650 mm. Requiere secado con temperatura de túnel constante a 55°C..."
                />
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', borderTop: '1px solid var(--border)', paddingTop: '0.75rem' }}>
              <button
                type="button"
                className="btn"
                onClick={() => setShowSheetModal(false)}
                style={{ background: 'rgba(255,255,255,0.05)', color: 'var(--text-main)' }}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={saveClientTechnicalSheet}
                disabled={savingSheet || loadingSheet}
              >
                <span>{savingSheet ? 'Guardando...' : 'Guardar Ficha Técnica'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
};
