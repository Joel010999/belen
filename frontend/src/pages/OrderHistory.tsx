import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Eye, Download, History, RotateCcw } from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { DateInputAR } from '../components/DateInputAR';
import { ReopenOrderModal } from '../components/ReopenOrderModal';
import { formatDateAR, parseDateOnlyToLocalDate } from '../utils/dateTime';
import { getOrderElaboratedProduct } from '../utils/technicalFormat';

export const OrderHistory: React.FC = () => {
  const [orders, setOrders] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterClient, setFilterClient] = useState('');
  const [filterProduct, setFilterProduct] = useState('');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [reopenTarget, setReopenTarget] = useState<any | null>(null);
  const [reopening, setReopening] = useState(false);
  const [reopenError, setReopenError] = useState<string | null>(null);
  const [reopenSuccess, setReopenSuccess] = useState<string | null>(null);
  const { user } = useAuth();

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    try {
      const res = await api.get('/orders');
      setOrders(res.data);
    } catch (err) {
      console.error('Error fetching orders:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleExport = async () => {
    try {
      const res = await api.get('/orders/export-csv', { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'ordenes_historico_silcar.csv');
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      alert('Error al exportar ordenes');
    }
  };

  const handleConfirmReopen = async (reason: string) => {
    if (!reopenTarget) return;
    setReopening(true);
    setReopenError(null);
    setReopenSuccess(null);
    try {
      await api.post(`/orders/${reopenTarget.id}/reopen`, { reason });
      const num = reopenTarget.orderNumber;
      setReopenTarget(null);
      await fetchData();
      setReopenSuccess(`Orden #${num} reabierta correctamente. Ya se encuentra nuevamente en estado En proceso.`);
    } catch (err: any) {
      setReopenError(err.response?.data?.error || 'No se pudo reabrir la orden');
    } finally {
      setReopening(false);
    }
  };

  const filteredOrders = orders.filter((order) => {
    const matchesSearch = order.orderNumber.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = filterStatus === 'ALL' || order.status === filterStatus;
    const matchesClient =
      filterClient === '' || order.client?.name.toLowerCase().includes(filterClient.toLowerCase());
    const productQuery = filterProduct.trim().toLowerCase();
    const elaboratedLabel = getOrderElaboratedProduct(order).toLowerCase();
    const materialTypesLabel = (order.products || [])
      .map((p: any) => `${p.product?.name || ''} ${p.materialType || ''} ${p.elaboratedProduct || ''}`)
      .join(' ')
      .toLowerCase();
    const matchesProduct =
      productQuery === '' ||
      elaboratedLabel.includes(productQuery) ||
      (order.product?.name || '').toLowerCase().includes(productQuery) ||
      materialTypesLabel.includes(productQuery) ||
      (order.technicalSpec?.lamina || '').toLowerCase().includes(productQuery);

    const orderDate = new Date(order.createdAt);
    const fromDate = parseDateOnlyToLocalDate(filterDateFrom);
    const toDate = parseDateOnlyToLocalDate(filterDateTo);
    if (toDate) toDate.setHours(23, 59, 59, 999);
    const matchesDateFrom = !fromDate || orderDate >= fromDate;
    const matchesDateTo = !toDate || orderDate <= toDate;

    return matchesSearch && matchesStatus && matchesClient && matchesProduct && matchesDateFrom && matchesDateTo;
  });

  const formatCurrency = (value: number) => new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0
  }).format(value || 0);

  const statusCounts = {
    ALL: orders.length,
    Finalizadas: orders.filter((o) => o.status === 'Finalizadas').length,
    'En proceso': orders.filter((o) => o.status === 'En proceso').length,
    'Órdenes por realizar': orders.filter((o) => o.status === 'Órdenes por realizar').length,
    Entregadas: orders.filter((o) => o.status === 'Entregadas').length,
  };

  const getStatusBadgeStyle = (status: string): React.CSSProperties => {
    if (status === 'Finalizadas') {
      return {
        backgroundColor: 'rgba(34, 197, 94, 0.16)',
        color: '#86efac',
        border: '1px solid rgba(34, 197, 94, 0.4)',
      };
    }
    if (status === 'En proceso') {
      return {
        backgroundColor: 'rgba(37, 99, 235, 0.18)',
        color: '#93c5fd',
        border: '1px solid rgba(59, 130, 246, 0.45)',
      };
    }
    if (status === 'Entregadas') {
      return {
        backgroundColor: 'rgba(139, 92, 246, 0.16)',
        color: '#c4b5fd',
        border: '1px solid rgba(139, 92, 246, 0.4)',
      };
    }
    return {
      backgroundColor: 'rgba(148, 163, 184, 0.14)',
      color: '#cbd5e1',
      border: '1px solid rgba(148, 163, 184, 0.35)',
    };
  };

  return (
    <div className="fade-in">
      <div
        className="header-actions-wrap"
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}
      >
        <div>
          <h1
            style={{
              fontSize: '2.5rem',
              fontWeight: 800,
              letterSpacing: '-0.04em',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem'
            }}
          >
            <History size={36} color="#8b5cf6" /> Historico de Ordenes
          </h1>
          <p style={{ color: 'var(--text-muted)' }}>Busqueda avanzada sobre todas las ordenes.</p>
        </div>
        <div style={{ display: 'flex', gap: '1rem' }}>
          <button
            onClick={handleExport}
            className="btn-secondary"
            style={{ minWidth: '220px' }}
          >
            <Download size={20} />
            Exportar Resultados
          </button>
        </div>
      </div>

      {reopenSuccess && (
        <div
          className="card"
          style={{
            marginBottom: '1.5rem',
            padding: '1rem 1.25rem',
            backgroundColor: 'rgba(34, 197, 94, 0.12)',
            borderColor: 'var(--success)',
            color: '#86efac',
            fontWeight: 700,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem'
          }}
        >
          <span>{reopenSuccess}</span>
          <button type="button" onClick={() => setReopenSuccess(null)} style={{ background: 'none', color: '#86efac', fontWeight: 700 }}>
            Cerrar
          </button>
        </div>
      )}

      <div className="card" style={{ marginBottom: '1.5rem', padding: '1.5rem' }}>
        <h4 style={{ marginBottom: '1rem', color: 'var(--text-muted)', fontSize: '0.9rem' }}>Filtros de Busqueda</h4>
        <div
          className="grid-filter"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem' }}
        >
          <div style={{ position: 'relative' }}>
            <Search
              size={18}
              style={{
                position: 'absolute',
                left: '15px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)'
              }}
            />
            <input
              type="text"
              placeholder="N de Orden..."
              className="input"
              style={{ width: '100%', paddingLeft: '45px' }}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <select className="input" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
            <option value="ALL">Todos los estados</option>
            <option value="Órdenes por realizar">Órdenes por realizar</option>
            <option value="En proceso">En proceso</option>
            <option value="Finalizadas">Finalizadas</option>
            <option value="Entregadas">Entregadas</option>
          </select>
          <input
            type="text"
            placeholder="Cliente..."
            className="input"
            value={filterClient}
            onChange={(e) => setFilterClient(e.target.value)}
          />
          <input
            type="text"
            placeholder="Producto o material..."
            className="input"
            value={filterProduct}
            onChange={(e) => setFilterProduct(e.target.value)}
          />
          <DateInputAR
            title="Fecha Desde"
            placeholder="Desde (DD/MM/AAAA)"
            value={filterDateFrom}
            onChange={setFilterDateFrom}
            ariaLabel="Fecha Desde"
          />
          <DateInputAR
            title="Fecha Hasta"
            placeholder="Hasta (DD/MM/AAAA)"
            value={filterDateTo}
            onChange={setFilterDateTo}
            ariaLabel="Fecha Hasta"
          />
        </div>

        {/* Accesos rápidos de estado para ubicar órdenes finalizadas / reabribles en 1 clic */}
        <div
          data-testid="history-status-pills"
          style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '1rem', paddingTop: '0.85rem', borderTop: '1px solid rgba(255,255,255,0.06)', alignItems: 'center' }}
        >
          <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginRight: '0.25rem' }}>
            Acceso rápido:
          </span>
          {([
            { value: 'ALL', label: `Todas (${statusCounts.ALL})` },
            { value: 'Finalizadas', label: `Finalizadas (${statusCounts.Finalizadas})` },
            { value: 'En proceso', label: `En proceso (${statusCounts['En proceso']})` },
            { value: 'Órdenes por realizar', label: `Por realizar (${statusCounts['Órdenes por realizar']})` },
            { value: 'Entregadas', label: `Entregadas (${statusCounts.Entregadas})` },
          ] as const).map((pill) => {
            const active = filterStatus === pill.value;
            return (
              <button
                key={pill.value}
                type="button"
                data-testid={`history-pill-${pill.value}`}
                onClick={() => setFilterStatus(pill.value)}
                style={{
                  padding: '0.35rem 0.75rem',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                  borderRadius: '999px',
                  border: active
                    ? '1px solid var(--primary)'
                    : pill.value === 'Finalizadas'
                      ? '1px solid rgba(245, 158, 11, 0.45)'
                      : '1px solid var(--border)',
                  backgroundColor: active
                    ? 'var(--primary)'
                    : pill.value === 'Finalizadas'
                      ? 'rgba(245, 158, 11, 0.12)'
                      : 'rgba(255,255,255,0.04)',
                  color: active ? '#ffffff' : pill.value === 'Finalizadas' ? '#fbbf24' : 'var(--text-main)',
                }}
              >
                {pill.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="card table-responsive" style={{ padding: 0, overflowX: 'auto' }}>
        {loading ? (
          <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>Cargando historico...</div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead style={{ backgroundColor: 'rgba(255,255,255,0.02)' }}>
              <tr
                style={{
                  textAlign: 'left',
                  borderBottom: '1px solid var(--border)',
                  color: 'var(--text-muted)',
                  fontSize: '0.75rem',
                  textTransform: 'uppercase'
                }}
              >
                <th style={{ padding: '1rem 0.9rem' }}>N Orden</th>
                <th style={{ padding: '1rem 0.75rem' }}>Estado</th>
                <th style={{ padding: '1rem 0.75rem' }}>Fecha Cierre</th>
                <th style={{ padding: '1rem 0.75rem' }}>Cliente</th>
                <th style={{ padding: '1rem 0.75rem' }}>Producto / Material</th>
                <th style={{ padding: '1rem 0.75rem' }}>KG Prod. (Ref / Conf)</th>
                <th style={{ padding: '1rem 0.75rem' }}>Kg Consumidos</th>
                <th style={{ padding: '1rem 0.75rem' }}>Costo Insumos</th>
                <th style={{ padding: '1rem 0.9rem' }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {filteredOrders.map((order) => {
                const totalKg = order.consumptions?.reduce((acc: number, c: any) => acc + (c.realQty || 0), 0) || 0;
                const refProc = (order.processes || [])
                  .filter((p: any) => p.type === 'REFILADO' && p.status !== 'Planificada')
                  .sort((a: any, b: any) => (b.id || 0) - (a.id || 0))[0];
                const confProc = (order.processes || [])
                  .filter((p: any) => p.type === 'CONFECCION' && p.status !== 'Planificada')
                  .sort((a: any, b: any) => (b.id || 0) - (a.id || 0))[0];
                const refKg = refProc?.refiladoData?.producedKg;
                const confKg = confProc?.confeccionData?.producedKg;
                const finishedStagesCount = new Set(
                  (order.processes || [])
                    .filter((p: any) => String(p.status || '').toLowerCase() === 'finalizado')
                    .map((p: any) => p.type)
                ).size;
                const totalCostArs = order.consumptions?.reduce((acc: number, c: any) => {
                  const unitPrice = c.unitPrice ?? c.supply?.price;
                  const subtotalUsd = c.calculatedCost ?? (unitPrice ? (c.realQty || 0) * unitPrice : 0);
                  const subtotalArs = c.calculatedCostArs ?? (c.exchangeRate && subtotalUsd ? subtotalUsd * c.exchangeRate : 0);
                  return acc + (subtotalArs || 0);
                }, 0) || 0;
                return (
                  <tr
                    key={order.id}
                    style={{ borderBottom: '1px solid var(--border)', transition: 'background 0.2s' }}
                    className="hover-row"
                  >
                    <td data-label="N Orden" style={{ padding: '0.9rem', fontWeight: 700, color: 'var(--primary)', whiteSpace: 'nowrap' }}>
                      {order.orderNumber}
                    </td>
                    <td data-label="Estado" style={{ padding: '0.85rem 0.75rem' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', alignItems: 'flex-start' }}>
                        <span
                          style={{
                            ...getStatusBadgeStyle(order.status),
                            display: 'inline-block',
                            padding: '0.22rem 0.6rem',
                            borderRadius: '999px',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {order.status}
                        </span>
                        {order.status !== 'Finalizadas' && order.status !== 'Entregadas' && finishedStagesCount > 0 && (
                          <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                            {finishedStagesCount} {finishedStagesCount === 1 ? 'etapa fin.' : 'etapas fin.'}
                          </span>
                        )}
                      </div>
                    </td>
                    <td data-label="Fecha Cierre" style={{ padding: '0.85rem 0.75rem', fontSize: '0.85rem', whiteSpace: 'nowrap' }}>
                      {formatDateAR(order.closedAt || order.updatedAt)}
                    </td>
                    <td data-label="Cliente" style={{ padding: '0.85rem 0.75rem', color: 'var(--text-muted)' }}>
                      {order.client?.name}
                    </td>
                    <td data-label="Producto / Material" style={{ padding: '0.85rem 0.75rem' }}>
                      {(() => {
                        const elaborated = getOrderElaboratedProduct(order);
                        const substrate = order.product?.name || order.products?.[0]?.product?.name || '';
                        const matTypes = Array.from(
                          new Set(
                            (order.products || [])
                              .map((p: any) => (p.materialType ? String(p.materialType).trim() : ''))
                              .filter(Boolean)
                          )
                        ).join(', ');
                        return (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                            {elaborated && (
                              <span style={{ fontWeight: 700, color: '#93c5fd', fontSize: '0.85rem' }}>
                                {elaborated}
                              </span>
                            )}
                            <span style={{ color: elaborated ? 'var(--text-muted)' : 'var(--text-main)', fontSize: elaborated ? '0.78rem' : '0.88rem' }}>
                              {substrate || '-'}
                            </span>
                            {matTypes && !substrate.toLowerCase().includes(matTypes.toLowerCase()) && (
                              <span style={{ fontSize: '0.72rem', color: 'var(--accent)', fontWeight: 600 }}>
                                {matTypes}
                              </span>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                    <td data-label="KG Prod. (Ref / Conf)" style={{ padding: '0.85rem 0.75rem', fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
                      {refKg == null && confKg == null ? (
                        <span style={{ color: 'var(--text-muted)' }}>-</span>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                          {refKg != null && <span>Ref: <strong style={{ color: '#6ee7b7' }}>{Number(refKg).toLocaleString('es-AR', { maximumFractionDigits: 2 })} kg</strong></span>}
                          {confKg != null && <span>Conf: <strong style={{ color: '#6ee7b7' }}>{Number(confKg).toLocaleString('es-AR', { maximumFractionDigits: 2 })} kg</strong></span>}
                        </div>
                      )}
                    </td>
                    <td data-label="Kg Consumidos" style={{ padding: '0.85rem 0.75rem', whiteSpace: 'nowrap' }}>{totalKg.toFixed(2)} kg</td>
                    <td data-label="Costo Insumos" style={{ padding: '0.85rem 0.75rem', fontWeight: 700, color: 'var(--primary)', whiteSpace: 'nowrap' }}>{formatCurrency(totalCostArs)}</td>
                    <td data-label="Acciones" style={{ padding: '0.85rem 0.9rem' }}>
                      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        <Link
                          to={`/ordenes/${order.id}`}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.3rem',
                            color: 'var(--text-main)',
                            background: 'rgba(255,255,255,0.06)',
                            border: '1px solid var(--border)',
                            borderRadius: '6px',
                            padding: '0.3rem 0.55rem',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            textDecoration: 'none',
                          }}
                          title="Ver detalle de orden y etapas"
                        >
                          <Eye size={14} />
                          <span>Detalle</span>
                        </Link>
                        {user?.role === 'ADMIN' && order.status === 'Finalizadas' && (
                          <button
                            type="button"
                            data-testid={`history-reopen-order-${order.id}`}
                            onClick={() => {
                              setReopenError(null);
                              setReopenTarget(order);
                            }}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.35rem',
                              padding: '0.3rem 0.65rem',
                              fontSize: '0.75rem',
                              fontWeight: 700,
                              borderRadius: '6px',
                              backgroundColor: 'rgba(245, 158, 11, 0.16)',
                              color: '#fbbf24',
                              border: '1px solid rgba(245, 158, 11, 0.45)',
                              whiteSpace: 'nowrap',
                            }}
                            title="Reabrir orden finalizada"
                          >
                            <RotateCcw size={14} />
                            <span>Reabrir orden</span>
                          </button>
                        )}
                        {user?.role === 'ADMIN' && order.status === 'Entregadas' && (
                          <span
                            title="Las órdenes entregadas no pueden reabrirse"
                            style={{ fontSize: '0.72rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}
                          >
                            Entregada
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredOrders.length === 0 && (
                <tr>
                  <td colSpan={9} style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                    No se encontraron ordenes con estos filtros.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      <ReopenOrderModal
        open={Boolean(reopenTarget)}
        orderNumber={reopenTarget?.orderNumber || ''}
        loading={reopening}
        error={reopenError}
        onCancel={() => {
          setReopenTarget(null);
          setReopenError(null);
        }}
        onConfirm={handleConfirmReopen}
      />
    </div>
  );
};
