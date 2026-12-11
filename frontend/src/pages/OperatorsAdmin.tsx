import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Edit2, UserCheck } from 'lucide-react';
import api from '../services/api';

interface Operator {
  id: number;
  legajo: string;
  firstName: string;
  lastName: string;
  role: string;
  active: boolean;
}

export const OperatorsAdmin: React.FC = () => {
  const [operators, setOperators] = useState<Operator[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingOperator, setEditingOperator] = useState<Operator | null>(null);
  const [formData, setFormData] = useState({
    legajo: '',
    firstName: '',
    lastName: '',
    role: 'PLANTA',
    active: true
  });
  const [error, setError] = useState<string | null>(null);

  const fetchOperators = async () => {
    try {
      setLoading(true);
      const res = await api.get('/operators');
      setOperators(res.data);
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Error al cargar operarios');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOperators();
  }, []);

  const handleOpenCreate = () => {
    setEditingOperator(null);
    setFormData({
      legajo: '',
      firstName: '',
      lastName: '',
      role: 'PLANTA',
      active: true
    });
    setError(null);
    setShowModal(true);
  };

  const handleOpenEdit = (op: Operator) => {
    setEditingOperator(op);
    setFormData({
      legajo: op.legajo,
      firstName: op.firstName,
      lastName: op.lastName,
      role: op.role,
      active: op.active
    });
    setError(null);
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      if (editingOperator) {
        await api.put(`/operators/${editingOperator.id}`, formData);
      } else {
        await api.post('/operators', formData);
      }
      setShowModal(false);
      fetchOperators();
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Error al guardar operario');
    }
  };

  const handleToggleActive = async (op: Operator) => {
    try {
      await api.put(`/operators/${op.id}`, { active: !op.active });
      fetchOperators();
    } catch (err: any) {
      alert(err?.response?.data?.error || 'Error al cambiar estado del operario');
    }
  };

  return (
    <div style={{ width: '100%', maxWidth: '1200px', margin: '0 auto' }}>
      <div className="header-actions-wrap" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '2rem' }}>
        <div>
          <h1 style={{ fontSize: '2.5rem', fontWeight: 800, letterSpacing: '-0.04em' }}>Gestión de Operarios</h1>
          <p style={{ color: 'var(--text-muted)' }}>Administración de personal de planta, legajos y especialidades técnicas.</p>
        </div>
        <button
          onClick={handleOpenCreate}
          className="btn btn-primary"
          style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.75rem 1.25rem' }}
        >
          <Plus size={18} />
          Nuevo Operario
        </button>
      </div>

      {error && (
        <div style={{ backgroundColor: 'rgba(239, 68, 68, 0.1)', color: 'var(--danger)', border: '1px solid var(--danger)', padding: '1rem', borderRadius: '8px', marginBottom: '1.5rem' }}>
          {error}
        </div>
      )}

      <div className="card table-responsive" style={{ padding: 0, overflowX: 'auto' }}>
        {loading ? (
          <div style={{ padding: '3rem', textAlign: 'center' }}>Cargando operarios...</div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ textAlign: 'left', backgroundColor: 'rgba(255,255,255,0.02)', borderBottom: '2px solid var(--border)', color: 'var(--text-muted)', fontSize: '0.75rem', fontWeight: 800, textTransform: 'uppercase' }}>
                <th style={{ padding: '1rem 1.25rem' }}>Legajo</th>
                <th style={{ padding: '1rem 0.75rem' }}>Nombre Completo</th>
                <th style={{ padding: '1rem 0.75rem' }}>Especialidad / Rol</th>
                <th style={{ padding: '1rem 0.75rem' }}>Estado</th>
                <th style={{ padding: '1rem 1.25rem', textAlign: 'right' }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {operators.map((op) => (
                <tr key={op.id} style={{ borderBottom: '1px solid var(--border)', transition: 'background 0.2s', opacity: op.active ? 1 : 0.6 }}>
                  <td data-label="Legajo" style={{ padding: '1rem 1.25rem', fontWeight: 800, color: 'var(--primary)' }}>{op.legajo}</td>
                  <td data-label="Nombre Completo" style={{ padding: '1rem 0.75rem', fontWeight: 600 }}>{op.lastName}, {op.firstName}</td>
                  <td data-label="Especialidad / Rol" style={{ padding: '1rem 0.75rem' }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: 800, padding: '0.25rem 0.6rem', borderRadius: '4px', backgroundColor: 'rgba(255,255,255,0.05)' }}>
                      {op.role}
                    </span>
                  </td>
                  <td data-label="Estado" style={{ padding: '1rem 0.75rem' }}>
                    <span style={{
                      fontSize: '0.75rem',
                      fontWeight: 700,
                      padding: '0.25rem 0.6rem',
                      borderRadius: '4px',
                      backgroundColor: op.active ? 'rgba(34, 197, 94, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                      color: op.active ? 'var(--success)' : 'var(--danger)'
                    }}>
                      {op.active ? 'Activo' : 'Inactivo'}
                    </span>
                  </td>
                  <td data-label="Acciones" style={{ padding: '1rem 1.25rem', textAlign: 'right' }}>
                    <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                      <button
                        onClick={() => handleOpenEdit(op)}
                        className="btn"
                        style={{ padding: '0.4rem 0.75rem', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                      >
                        <Edit2 size={14} /> Editar
                      </button>
                      <button
                        onClick={() => handleToggleActive(op)}
                        className="btn"
                        style={{
                          padding: '0.4rem 0.75rem',
                          fontSize: '0.8rem',
                          backgroundColor: op.active ? 'rgba(239, 68, 68, 0.1)' : 'rgba(34, 197, 94, 0.1)',
                          color: op.active ? 'var(--danger)' : 'var(--success)'
                        }}
                      >
                        {op.active ? 'Desactivar' : 'Activar'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {operators.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>
                    No hay operarios registrados en el sistema.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {showModal && createPortal(
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0,0,0,0.7)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 1300,
          padding: '1rem'
        }}>
          <div className="card" style={{ width: '100%', maxWidth: '480px', backgroundColor: 'var(--surface)', border: '1px solid var(--border)' }}>
            <h3 style={{ marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <UserCheck size={20} color="var(--primary)" />
              {editingOperator ? 'Editar Operario' : 'Nuevo Operario'}
            </h3>
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label className="label">Legajo / Código</label>
                <input
                  type="text"
                  className="input"
                  value={formData.legajo}
                  onChange={(e) => setFormData({ ...formData, legajo: e.target.value })}
                  placeholder="Ej: OP-01"
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div>
                  <label className="label">Nombre *</label>
                  <input
                    type="text"
                    className="input"
                    value={formData.firstName}
                    onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                    required
                  />
                </div>
                <div>
                  <label className="label">Apellido *</label>
                  <input
                    type="text"
                    className="input"
                    value={formData.lastName}
                    onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                    required
                  />
                </div>
              </div>
              <div>
                <label className="label">Especialidad / Etapa Principal</label>
                <select
                  className="input"
                  value={formData.role}
                  onChange={(e) => setFormData({ ...formData, role: e.target.value })}
                >
                  <option value="PLANTA">Planta General</option>
                  <option value="IMPRESION">Impresión</option>
                  <option value="LAMINACION">Laminación</option>
                  <option value="REFILADO">Refilado</option>
                  <option value="CONFECCION">Confección</option>
                </select>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.5rem' }}>
                <input
                  type="checkbox"
                  id="activeCheck"
                  checked={formData.active}
                  onChange={(e) => setFormData({ ...formData, active: e.target.checked })}
                />
                <label htmlFor="activeCheck" style={{ fontSize: '0.9rem', cursor: 'pointer' }}>Operario activo</label>
              </div>

              {error && (
                <div style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{error}</div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1rem' }}>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="btn"
                  style={{ backgroundColor: 'transparent' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                >
                  {editingOperator ? 'Guardar Cambios' : 'Crear Operario'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
