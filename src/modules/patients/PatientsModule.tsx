import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Eye,
  FileText,
  MapPin,
  Pencil,
  X,
  MousePointerClick,
  Loader2,
  AlertTriangle,
  RefreshCw,
  UserX,
  UserCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
} from 'lucide-react';
import { Patient } from '../../types';
import { ClinicalCloudService } from '../../services/clinicalCloudService';
import { useTenant } from '../../contexts/TenantContext';
import { useAuth } from '../../contexts/AuthContext';
import { PatientFormModal } from './PatientFormModal';
import { PatientDetailsModal } from './PatientDetailsModal';
import { PatientStatusModal } from './PatientStatusModal';
import {
  comparePatientNamesPtBr,
  formatPatientNameUppercase,
} from '../../services/patientFormatting';

interface PatientsModuleProps {
  onNavigateToSchedule?: (patient: Patient) => void;
  onNavigateToRecord?: (patient: Patient) => void;
}

const PAGE_SIZE = 20;

const isInteractiveTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('button, a, input, select, textarea, [role="button"], [role="switch"]'));
};

export const PatientsModule: React.FC<PatientsModuleProps> = ({
  onNavigateToSchedule,
  onNavigateToRecord,
}) => {
  const { activeBranchId, branches } = useTenant();
  const {
    isImpersonating,
    currentUser,
    currentRole,
    canCreateInMenu,
    canEditInMenu,
    canAdminMenu,
    canViewMenu,
    canConsultMenu,
  } = useAuth();
  const canCreatePatient = canCreateInMenu('patients');
  const canEditPatient = canEditInMenu('patients');
  const canManagePatientStatus = canAdminMenu('patients');
  const canOpenMedicalRecords = canViewMenu('medical_records') || canConsultMenu('medical_records');
  const canOpenAppointments = canViewMenu('appointments');

  const [patients, setPatients] = useState<Patient[]>([]);
  const [isLoadingPatients, setIsLoadingPatients] = useState(true);
  const [syncError, setSyncError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sharingFilter, setSharingFilter] = useState<string>('all');
  const [showInactive, setShowInactive] = useState(false);
  const [sortBy, setSortBy] = useState<'recent' | 'name_asc' | 'name_desc'>('name_asc');
  const [currentPage, setCurrentPage] = useState(1);

  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [selectedPatientForEdit, setSelectedPatientForEdit] = useState<Patient | null>(null);
  const [selectedPatientForDetails, setSelectedPatientForDetails] = useState<Patient | null>(null);

  const [statusModalState, setStatusModalState] = useState<{
    isOpen: boolean;
    mode: 'inactivate' | 'reactivate';
    patient: Patient | null;
  }>({
    isOpen: false,
    mode: 'inactivate',
    patient: null,
  });

  const [statusFeedback, setStatusFeedback] = useState<{
    type: 'success' | 'info';
    message: string;
  } | null>(null);

  const loadPatients = async (includeInactiveFlag = showInactive) => {
    setIsLoadingPatients(true);
    setSyncError('');
    try {
      const res = await ClinicalCloudService.fetchPatientsFromCloud(activeBranchId, {
        includeInactive: includeInactiveFlag,
      });
      setPatients(res.patients);
      if (res.error) {
        setSyncError(res.error);
      }
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Erro ao sincronizar pacientes.');
    } finally {
      setIsLoadingPatients(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setIsLoadingPatients(true);
    setSyncError('');
    ClinicalCloudService.fetchPatientsFromCloud(activeBranchId, {
      includeInactive: showInactive,
    })
      .then((res) => {
        if (cancelled) return;
        setPatients(res.patients);
        if (res.error) setSyncError(res.error);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingPatients(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeBranchId, showInactive]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, sharingFilter, showInactive, sortBy, activeBranchId]);

  const refreshList = (savedPatient?: Patient) => {
    if (savedPatient) {
      setSelectedPatientId(savedPatient.id);
      if (selectedPatientForEdit?.id === savedPatient.id) {
        setSelectedPatientForEdit(savedPatient);
      }
      if (selectedPatientForDetails?.id === savedPatient.id) {
        setSelectedPatientForDetails(savedPatient);
      }
    }
    void loadPatients(showInactive);
  };

  const openEditModal = (patient: Patient) => {
    if (!canEditPatient) return;
    setSelectedPatientId(patient.id);
    setSelectedPatientForEdit(patient);
    setIsFormOpen(true);
  };

  const openStatusModal = (patient: Patient, mode: 'inactivate' | 'reactivate') => {
    if (!canManagePatientStatus) return;
    setSelectedPatientId(patient.id);
    setStatusModalState({
      isOpen: true,
      mode,
      patient,
    });
  };

  const handlePatientStatusChanged = (
    updatedPatient: Patient,
    action: 'inactivated' | 'reactivated'
  ) => {
    setPatients((prev) => {
      if (action === 'inactivated' && !showInactive) {
        return prev.filter((item) => item.id !== updatedPatient.id);
      }
      return prev.map((item) => (item.id === updatedPatient.id ? updatedPatient : item));
    });

    if (selectedPatientForDetails?.id === updatedPatient.id) {
      setSelectedPatientForDetails(updatedPatient);
    }
    if (action === 'inactivated' && !showInactive && selectedPatientId === updatedPatient.id) {
      setSelectedPatientId(null);
    }

    setStatusFeedback({
      type: action === 'inactivated' ? 'info' : 'success',
      message:
        action === 'inactivated'
          ? `Paciente "${formatPatientNameUppercase(updatedPatient.fullName)}" inativado com sucesso. Todos os dados e histórico clínico permanecem preservados.`
          : `Paciente "${formatPatientNameUppercase(updatedPatient.fullName)}" reativado com sucesso e disponível novamente para novos atendimentos.`,
    });

    void loadPatients(showInactive);
  };

  const handleRowClick = (e: React.MouseEvent, patient: Patient) => {
    if (isInteractiveTarget(e.target)) return;
    setSelectedPatientId(patient.id);
  };

  const handleRowDoubleClick = (e: React.MouseEvent, patient: Patient) => {
    if (!canEditPatient) return;
    if (isInteractiveTarget(e.target)) return;
    openEditModal(patient);
  };

  const handleRowKeyDown = (e: React.KeyboardEvent, patient: Patient) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSelectedPatientId(patient.id);
    } else if (e.key === 'F2' && canEditPatient) {
      e.preventDefault();
      openEditModal(patient);
    }
  };

  const filteredPatients = useMemo(() => {
    const base = patients.filter((p) => {
      if (!showInactive && p.isActive === false) return false;

      if (
        currentRole !== 'super_admin' &&
        currentRole !== 'clinic_admin' &&
        currentUser.authorizedBranchIds &&
        currentUser.authorizedBranchIds.length > 0 &&
        p.sharingMode !== 'model_b_shared'
      ) {
        const allowedSet = new Set(currentUser.authorizedBranchIds);
        const hasBranchMatch =
          allowedSet.has(p.originBranchId) ||
          (p.authorizedBranchIds || []).some((bid) => allowedSet.has(bid));
        if (!hasBranchMatch) return false;
      }

      if (sharingFilter !== 'all' && p.sharingMode !== sharingFilter) return false;

      if (searchQuery) {
        const q = searchQuery.toLowerCase().replace(/\D/g, '');
        const qText = searchQuery.toLowerCase();
        const matchName = p.fullName.toLowerCase().includes(qText);
        const matchSocial = (p.socialName || '').toLowerCase().includes(qText);
        const matchCpf = q.length > 0 && p.documentCpf.replace(/\D/g, '').includes(q);
        const matchPhone = q.length > 0 && p.phone.replace(/\D/g, '').includes(q);
        if (!matchName && !matchSocial && !matchCpf && !matchPhone) return false;
      }
      return true;
    });

    if (sortBy === 'name_asc') {
      return [...base].sort((a, b) => comparePatientNamesPtBr(a.fullName, b.fullName));
    }
    if (sortBy === 'name_desc') {
      return [...base].sort((a, b) => comparePatientNamesPtBr(b.fullName, a.fullName));
    }
    return [...base].sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    );
  }, [patients, showInactive, currentRole, currentUser.authorizedBranchIds, sharingFilter, searchQuery, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredPatients.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedPatients = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredPatients.slice(start, start + PAGE_SIZE);
  }, [filteredPatients, safePage]);

  const activeCount = useMemo(
    () => patients.filter((p) => p.isActive !== false).length,
    [patients]
  );
  const inactiveCount = useMemo(
    () => patients.filter((p) => p.isActive === false).length,
    [patients]
  );

  const selectedPatient =
    filteredPatients.find((p) => p.id === selectedPatientId) ||
    patients.find((p) => p.id === selectedPatientId) ||
    null;

  const stickyOffsetClass = isImpersonating ? 'top-[6.25rem]' : 'top-[4.25rem]';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
              Gestão de Pacientes
            </h1>
            <span className="text-xs font-semibold text-sky-700 bg-sky-50 px-2.5 py-0.5 rounded-full border border-sky-200 inline-flex items-center gap-1.5">
              {isLoadingPatients && <Loader2 className="w-3 h-3 animate-spin" />}
              <span>
                {showInactive
                  ? `${activeCount} Ativos · ${inactiveCount} Inativos`
                  : `${activeCount} Pacientes Ativos`}
              </span>
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Cadastro completo, controle de duplicidades por CPF, compartilhamento entre filiais e gestão de ciclo de vida sem perda de histórico.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadPatients(showInactive)}
            disabled={isLoadingPatients}
            title="Atualizar lista de pacientes"
            className="p-2 text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl transition disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isLoadingPatients ? 'animate-spin' : ''}`} />
          </button>

          {canCreatePatient && (
            <button
              type="button"
              onClick={() => {
                setSelectedPatientForEdit(null);
                setIsFormOpen(true);
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-xl shadow-xs transition flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Cadastrar Novo Paciente</span>
            </button>
          )}
        </div>
      </div>

      {statusFeedback && (
        <div
          role="status"
          className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            statusFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-slate-100 border-slate-300 text-slate-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <UserX className="w-4 h-4 text-slate-700 shrink-0" />
            )}
            <span className="font-medium">{statusFeedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusFeedback(null)}
            aria-label="Fechar aviso"
            className="p-1 text-slate-500 hover:text-slate-800 rounded-lg"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {syncError && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>Erro ao carregar pacientes do banco de dados: {syncError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadPatients(showInactive)}
            className="px-2.5 py-1 text-[11px] font-semibold bg-white border border-rose-300 text-rose-700 rounded-lg hover:bg-rose-100 shrink-0"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {/* Filter, Search and Show Inactive Switch */}
      <div className="p-4 bg-white rounded-2xl border border-slate-200 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
        <div className="relative flex-1 max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            aria-label="Pesquisar pacientes por nome, CPF ou telefone"
            placeholder="Pesquisar por Nome, CPF ou Telefone..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Switch Exibir pacientes inativos (Padrão: DESLIGADA) */}
          <button
            type="button"
            role="switch"
            aria-checked={showInactive}
            onClick={() => setShowInactive((prev) => !prev)}
            className={`inline-flex items-center gap-2.5 px-3 py-2 rounded-xl border text-xs font-semibold transition ${
              showInactive
                ? 'bg-slate-800 text-white border-slate-800 shadow-xs'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <span
              className={`w-8 h-4.5 rounded-full p-0.5 transition-colors flex items-center ${
                showInactive ? 'bg-sky-500 justify-end' : 'bg-slate-300 justify-start'
              }`}
            >
              <span className="w-3.5 h-3.5 rounded-full bg-white shadow-xs" />
            </span>
            <span>Exibir pacientes inativos</span>
          </button>

          <select
            aria-label="Filtrar por modelo de compartilhamento"
            value={sharingFilter}
            onChange={(e) => setSharingFilter(e.target.value)}
            className="w-full sm:w-auto px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-sky-500 font-medium text-slate-700"
          >
            <option value="all">Todos os Modelos de Compartilhamento</option>
            <option value="model_b_shared">Modelo B: Compartilhado entre Filiais</option>
            <option value="model_a_exclusive">Modelo A: Exclusivo da Filial</option>
          </select>

          <div className="relative flex items-center">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
            <select
              aria-label="Ordenar pacientes"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'recent' | 'name_asc' | 'name_desc')}
              className="pl-8 pr-3 py-2 text-xs border border-slate-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-sky-500 font-medium text-slate-700"
            >
              <option value="recent">Mais recentes</option>
              <option value="name_asc">Nome (A-Z)</option>
              <option value="name_desc">Nome (Z-A)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Sticky Selected Patient Actions Bar (Always visible without scrolling) */}
      {selectedPatient && (
        <div
          role="region"
          aria-label={`Ações para o paciente selecionado ${selectedPatient.fullName}`}
          className={`sticky ${stickyOffsetClass} z-30 p-3 sm:px-4 backdrop-blur-md rounded-2xl border shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            selectedPatient.isActive === false
              ? 'bg-slate-100/95 border-slate-400'
              : 'bg-white/95 border-sky-300'
          }`}
        >
          <div className="min-w-0 flex items-center gap-3">
            <div
              className={`w-9 h-9 rounded-xl text-white font-bold text-xs flex items-center justify-center shrink-0 ${
                selectedPatient.isActive === false ? 'bg-slate-600' : 'bg-sky-600'
              }`}
            >
              {selectedPatient.fullName.split(' ').map((n) => n[0]).slice(0, 2).join('').toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-bold uppercase tracking-wider text-sky-700 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded">
                  Selecionado
                </span>
                {selectedPatient.isActive === false && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-700 text-white text-[10px] font-extrabold uppercase tracking-wider">
                    <UserX className="w-3 h-3" />
                    <span>INATIVO</span>
                  </span>
                )}
                <span
                  className={`text-sm font-bold truncate ${
                    selectedPatient.isActive === false ? 'text-slate-600' : 'text-slate-900'
                  }`}
                >
                  {formatPatientNameUppercase(selectedPatient.fullName)}
                </span>
                {selectedPatient.allergies && selectedPatient.allergies.length > 0 && (
                  <span className="text-[10px] bg-rose-100 text-rose-700 font-bold px-1.5 py-0.5 rounded border border-rose-200">
                    ⚠️ {selectedPatient.allergies.length} Alergia(s)
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 truncate mt-0.5">
                CPF: <span className="font-mono text-slate-700">{selectedPatient.documentCpf}</span> · {selectedPatient.phone}
                {selectedPatient.healthPlanType === 'convenio'
                  ? ` · ${selectedPatient.healthPlanOperator || 'Convênio'}`
                  : ' · Particular'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap sm:justify-end">
            {canEditPatient && (
              <button
                type="button"
                onClick={() => openEditModal(selectedPatient)}
                aria-label={`Editar cadastro de ${selectedPatient.fullName}`}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-xl shadow-xs transition flex items-center gap-1.5"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Editar Paciente</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSelectedPatientForDetails(selectedPatient)}
              aria-label={`Ver cadastro completo de ${selectedPatient.fullName}`}
              className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition flex items-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Ver Cadastro</span>
            </button>

            {onNavigateToRecord && canOpenMedicalRecords && (
              <button
                type="button"
                onClick={() => onNavigateToRecord(selectedPatient)}
                className="px-3 py-2 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-xl transition flex items-center gap-1.5"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Prontuário (PEP)</span>
              </button>
            )}

            {canManagePatientStatus && (
              selectedPatient.isActive === false ? (
                <button
                  type="button"
                  onClick={() => openStatusModal(selectedPatient, 'reactivate')}
                  className="px-3 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition flex items-center gap-1.5"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Reativar Paciente</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openStatusModal(selectedPatient, 'inactivate')}
                  className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-200 hover:bg-slate-300 border border-slate-300 rounded-xl transition flex items-center gap-1.5"
                >
                  <UserX className="w-3.5 h-3.5" />
                  <span>Inativar Paciente</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={() => setSelectedPatientId(null)}
              aria-label="Limpar seleção de paciente"
              title="Limpar seleção"
              className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Subtle Quick-Edit Hint */}
      <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-slate-500">
        <div className="flex items-center gap-1.5">
          <MousePointerClick className="w-3.5 h-3.5 text-sky-600 shrink-0" />
          <span>
            {canEditPatient ? (
              <>
                Clique em um paciente para fixar as ações no topo · <strong>Duplo clique</strong> (ou <kbd className="px-1.5 py-0.5 text-[10px] font-semibold bg-slate-100 border border-slate-200 rounded">F2</kbd>) na linha para editar diretamente.
              </>
            ) : (
              'Clique em um paciente para fixar as ações no topo e visualizar os detalhes cadastrais.'
            )}
          </span>
        </div>
        <span className="hidden sm:inline text-slate-400 shrink-0">
          {filteredPatients.length} {filteredPatients.length === 1 ? 'resultado' : 'resultados'}
        </span>
      </div>

      {/* Desktop Patients Table (md and up) */}
      <div className="hidden md:block bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50/90 border-b border-slate-200 text-slate-600 font-semibold uppercase tracking-wider text-[11px]">
                <th className="py-3 px-4">Paciente</th>
                <th className="py-3 px-4">Documento / CPF</th>
                <th className="py-3 px-4">Contato</th>
                <th className="py-3 px-4">Filial de Referência</th>
                <th className="py-3 px-4">Compartilhamento</th>
                <th className="py-3 px-4 text-right sticky right-0 bg-slate-50 border-l border-slate-200 z-10">
                  Ações
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoadingPatients && patients.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
                      <span>Carregando pacientes do Supabase...</span>
                    </span>
                  </td>
                </tr>
              ) : paginatedPatients.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    {patients.length === 0
                      ? 'Nenhum paciente ativo cadastrado nesta unidade ainda.'
                      : 'Nenhum paciente localizado com os filtros selecionados.'}
                  </td>
                </tr>
              ) : (
                paginatedPatients.map((p) => {
                  const branch = branches.find((b) => b.id === p.originBranchId);
                  const isSelected = selectedPatientId === p.id;
                  const isInactive = p.isActive === false;
                  return (
                    <tr
                      key={p.id}
                      tabIndex={0}
                      aria-selected={isSelected}
                      aria-label={`Paciente ${p.fullName}${isInactive ? ' (INATIVO)' : ''}, CPF ${p.documentCpf}. Pressione Enter para selecionar ou F2 para editar.`}
                      title="Clique para selecionar · Duplo clique ou F2 para editar"
                      onClick={(e) => handleRowClick(e, p)}
                      onDoubleClick={(e) => handleRowDoubleClick(e, p)}
                      onKeyDown={(e) => handleRowKeyDown(e, p)}
                      className={`group cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500 ${
                        isInactive
                          ? isSelected
                            ? 'bg-slate-200/90'
                            : 'bg-slate-100/90 hover:bg-slate-200/60'
                          : isSelected
                            ? 'bg-sky-50/90'
                            : 'bg-white hover:bg-slate-50/80'
                      }`}
                    >
                      {/* Name & Clinical Tags */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`font-bold ${
                              isInactive
                                ? 'text-slate-600'
                                : isSelected
                                  ? 'text-sky-950'
                                  : 'text-slate-900'
                            }`}
                          >
                            {formatPatientNameUppercase(p.fullName)}
                          </span>
                          {isInactive && (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider bg-slate-700 text-white border border-slate-800"
                              title={p.deactivationReason || 'Paciente inativo'}
                            >
                              <UserX className="w-3 h-3" />
                              <span>INATIVO</span>
                            </span>
                          )}
                          {canEditPatient && !isInactive && (
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded transition-opacity ${
                                isSelected
                                  ? 'text-sky-700 bg-sky-100/80 opacity-100'
                                  : 'text-slate-400 bg-slate-100 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
                              }`}
                            >
                              <Pencil className="w-2.5 h-2.5" />
                              <span>Duplo clique edita</span>
                            </span>
                          )}
                          {p.allergies && p.allergies.length > 0 && (
                            <span
                              className="text-[10px] bg-rose-100 text-rose-700 font-bold px-1.5 py-0.5 rounded border border-rose-200"
                              title={`Alergias: ${p.allergies.join(', ')}`}
                            >
                              ⚠️ {p.allergies.length} Alergia(s)
                            </span>
                          )}
                        </div>
                        {p.socialName && (
                          <div className={`text-[11px] italic ${isInactive ? 'text-slate-500' : 'text-sky-700'}`}>
                            Nome Social: {formatPatientNameUppercase(p.socialName)}
                          </div>
                        )}
                        <span className="text-[11px] text-slate-500 block">
                          {p.birthDate
                            ? `${new Date(p.birthDate + 'T00:00:00').toLocaleDateString('pt-BR')} · ${p.gender}`
                            : p.gender}
                          {p.bloodType && p.bloodType !== 'desconhecido' && ` · Tipo ${p.bloodType}`}
                        </span>
                        {isInactive && p.deactivatedAt && (
                          <span className="text-[10px] text-slate-500 block mt-0.5">
                            Inativado em {new Date(p.deactivatedAt).toLocaleDateString('pt-BR')}
                            {p.deactivatedByName ? ` por ${p.deactivatedByName}` : ''}
                          </span>
                        )}
                      </td>

                      {/* CPF & Convênio */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className={`font-mono font-medium ${isInactive ? 'text-slate-500' : 'text-slate-700'}`}>
                          {p.documentCpf}
                        </div>
                        <span className="text-[10px] text-slate-500">
                          {p.healthPlanType === 'convenio' ? `${p.healthPlanOperator || 'Convênio'}` : 'Particular'}
                        </span>
                      </td>

                      {/* Contact */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className={`font-medium block ${isInactive ? 'text-slate-600' : 'text-slate-800'}`}>
                          {p.phone}
                        </span>
                        <span className="text-[11px] text-slate-400 block">{p.email || 'Sem e-mail'}</span>
                      </td>

                      {/* Branch */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className={`flex items-center gap-1.5 font-medium ${isInactive ? 'text-slate-600' : 'text-slate-800'}`}>
                          <MapPin className={`w-3.5 h-3.5 ${isInactive ? 'text-slate-500' : 'text-sky-600'}`} />
                          <span>{branch?.name || 'Matriz'}</span>
                        </div>
                      </td>

                      {/* Sharing Mode */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {p.sharingMode === 'model_b_shared' ? (
                          <span
                            className={`text-xs font-semibold px-2.5 py-0.5 rounded-full border ${
                              isInactive
                                ? 'text-slate-600 bg-slate-200/80 border-slate-300'
                                : 'text-teal-700 bg-teal-50 border-teal-200'
                            }`}
                          >
                            Modelo B: Compartilhado
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-slate-700 bg-slate-100 px-2.5 py-0.5 rounded-full border border-slate-200">
                            Modelo A: Exclusivo
                          </span>
                        )}
                      </td>

                      {/* Actions (Sticky Right so Editar never scrolls off-screen horizontally) */}
                      <td
                        className={`py-3.5 px-4 text-right whitespace-nowrap sticky right-0 border-l transition-colors ${
                          isInactive
                            ? isSelected
                              ? 'bg-slate-200 border-slate-300'
                              : 'bg-slate-100 group-hover:bg-slate-200/70 border-slate-200'
                            : isSelected
                              ? 'bg-sky-50 border-sky-200'
                              : 'bg-white group-hover:bg-slate-50 border-slate-100'
                        }`}
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedPatientId(p.id);
                              setSelectedPatientForDetails(p);
                            }}
                            onDoubleClick={(e) => e.stopPropagation()}
                            className="p-1.5 text-slate-500 hover:text-sky-600 hover:bg-slate-100 rounded-lg transition"
                            title="Ver Cadastro Completo"
                            aria-label={`Ver cadastro completo de ${p.fullName}`}
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {onNavigateToRecord && canOpenMedicalRecords && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedPatientId(p.id);
                                onNavigateToRecord(p);
                              }}
                              onDoubleClick={(e) => e.stopPropagation()}
                              className="px-2.5 py-1 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition flex items-center gap-1"
                              title="Abrir no Prontuário Eletrônico (PEP)"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>Prontuário (PEP)</span>
                            </button>
                          )}

                          {canEditPatient && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditModal(p);
                              }}
                              onDoubleClick={(e) => e.stopPropagation()}
                              aria-label={`Editar cadastro de ${p.fullName}`}
                              className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition flex items-center gap-1 ${
                                isSelected
                                  ? 'bg-sky-600 text-white border-sky-600 hover:bg-sky-700'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                              }`}
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Editar</span>
                            </button>
                          )}

                          {canManagePatientStatus && (
                            isInactive ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openStatusModal(p, 'reactivate');
                                }}
                                onDoubleClick={(e) => e.stopPropagation()}
                                aria-label={`Reativar paciente ${p.fullName}`}
                                className="px-2.5 py-1 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition flex items-center gap-1"
                              >
                                <UserCheck className="w-3 h-3" />
                                <span>Reativar</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openStatusModal(p, 'inactivate');
                                }}
                                onDoubleClick={(e) => e.stopPropagation()}
                                aria-label={`Inativar paciente ${p.fullName}`}
                                title="Inativar Paciente"
                                className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition flex items-center gap-1"
                              >
                                <UserX className="w-3 h-3" />
                                <span>Inativar</span>
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Responsive Mobile Cards (< md) so Editar & actions require zero horizontal scroll */}
      <div className="md:hidden space-y-3">
        {isLoadingPatients && patients.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
            <span>Carregando pacientes...</span>
          </div>
        ) : paginatedPatients.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-400">
            {patients.length === 0
              ? 'Nenhum paciente ativo cadastrado nesta unidade ainda.'
              : 'Nenhum paciente localizado com os filtros selecionados.'}
          </div>
        ) : (
          paginatedPatients.map((p) => {
            const branch = branches.find((b) => b.id === p.originBranchId);
            const isSelected = selectedPatientId === p.id;
            const isInactive = p.isActive === false;
            return (
              <div
                key={p.id}
                tabIndex={0}
                aria-selected={isSelected}
                aria-label={`Paciente ${p.fullName}${isInactive ? ' (INATIVO)' : ''}, CPF ${p.documentCpf}. Pressione Enter para selecionar ou F2 para editar.`}
                onClick={(e) => handleRowClick(e, p)}
                onDoubleClick={(e) => handleRowDoubleClick(e, p)}
                onKeyDown={(e) => handleRowKeyDown(e, p)}
                className={`rounded-2xl border p-4 shadow-xs transition-colors cursor-pointer space-y-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                  isInactive
                    ? isSelected
                      ? 'bg-slate-200/90 border-slate-400'
                      : 'bg-slate-100/95 border-slate-300 hover:bg-slate-200/70'
                    : isSelected
                      ? 'bg-sky-50/70 border-sky-300'
                      : 'bg-white border-slate-200 hover:bg-slate-50/60'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`font-bold text-sm ${
                          isInactive ? 'text-slate-600' : 'text-slate-900'
                        }`}
                      >
                        {formatPatientNameUppercase(p.fullName)}
                      </span>
                      {isInactive && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider bg-slate-700 text-white border border-slate-800">
                          <UserX className="w-3 h-3" />
                          <span>INATIVO</span>
                        </span>
                      )}
                      {p.allergies && p.allergies.length > 0 && (
                        <span className="text-[10px] bg-rose-100 text-rose-700 font-bold px-1.5 py-0.5 rounded border border-rose-200">
                          ⚠️ {p.allergies.length} Alergia(s)
                        </span>
                      )}
                    </div>
                    {p.socialName && (
                      <div className={`text-[11px] italic ${isInactive ? 'text-slate-500' : 'text-sky-700'}`}>
                        Nome Social: {formatPatientNameUppercase(p.socialName)}
                      </div>
                    )}
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {p.birthDate
                        ? `${new Date(p.birthDate + 'T00:00:00').toLocaleDateString('pt-BR')} · ${p.gender}`
                        : p.gender}
                      {p.bloodType && p.bloodType !== 'desconhecido' && ` · Tipo ${p.bloodType}`}
                    </p>
                  </div>

                  {p.sharingMode === 'model_b_shared' ? (
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${
                        isInactive
                          ? 'text-slate-600 bg-slate-200 border-slate-300'
                          : 'text-teal-700 bg-teal-50 border-teal-200'
                      }`}
                    >
                      Compartilhado
                    </span>
                  ) : (
                    <span className="text-[10px] font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200 shrink-0">
                      Exclusivo
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 pt-2 border-t border-slate-200/70">
                  <div>
                    <span className="text-slate-400 block">CPF / Modalidade</span>
                    <span className="font-mono font-medium text-slate-800 block">{p.documentCpf}</span>
                    <span>
                      {p.healthPlanType === 'convenio' ? `${p.healthPlanOperator || 'Convênio'}` : 'Particular'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Contato / Filial</span>
                    <span className="font-medium text-slate-800 block">{p.phone}</span>
                    <span className="inline-flex items-center gap-1 text-slate-600">
                      <MapPin className="w-3 h-3 text-sky-600 shrink-0" />
                      <span className="truncate">{branch?.name || 'Matriz'}</span>
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-200/70 flex-wrap">
                  {canEditPatient && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditModal(p);
                      }}
                      onDoubleClick={(e) => e.stopPropagation()}
                      aria-label={`Editar cadastro de ${p.fullName}`}
                      className="flex-1 min-w-[100px] px-3 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-xl transition flex items-center justify-center gap-1.5"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Editar</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedPatientId(p.id);
                      setSelectedPatientForDetails(p);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    aria-label={`Ver cadastro completo de ${p.fullName}`}
                    className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-200/70 hover:bg-slate-200 rounded-xl transition flex items-center justify-center gap-1"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Cadastro</span>
                  </button>

                  {onNavigateToRecord && canOpenMedicalRecords && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedPatientId(p.id);
                        onNavigateToRecord(p);
                      }}
                      onDoubleClick={(e) => e.stopPropagation()}
                      className="px-3 py-2 text-xs font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-xl transition flex items-center justify-center gap-1"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>PEP</span>
                    </button>
                  )}

                  {canManagePatientStatus && (
                    isInactive ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openStatusModal(p, 'reactivate');
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                        className="px-3 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition flex items-center justify-center gap-1"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Reativar</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openStatusModal(p, 'inactivate');
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                        className="px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-200 hover:bg-slate-300 rounded-xl transition flex items-center justify-center gap-1"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        <span>Inativar</span>
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Pagination Bar (when needed) */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between px-4 py-3 bg-white rounded-2xl border border-slate-200 text-xs text-slate-600">
          <span>
            Página <strong>{safePage}</strong> de <strong>{totalPages}</strong> ({filteredPatients.length} pacientes)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 inline-flex items-center gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Anterior</span>
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 inline-flex items-center gap-1"
            >
              <span>Próxima</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Patient Form Modal */}
      <PatientFormModal
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        existingPatient={selectedPatientForEdit}
        onSaveSuccess={refreshList}
      />

      {/* Patient Details Modal */}
      <PatientDetailsModal
        isOpen={Boolean(selectedPatientForDetails)}
        onClose={() => setSelectedPatientForDetails(null)}
        patient={selectedPatientForDetails}
        onEdit={canEditPatient ? (p) => openEditModal(p) : undefined}
        onNewAppointment={
          canOpenAppointments && onNavigateToSchedule
            ? (p) => onNavigateToSchedule(p)
            : undefined
        }
        onOpenRecord={
          canOpenMedicalRecords && onNavigateToRecord
            ? (p) => onNavigateToRecord(p)
            : undefined
        }
        onStatusChanged={handlePatientStatusChanged}
      />

      {/* Patient Inactivation / Reactivation Confirmation Modal */}
      <PatientStatusModal
        isOpen={statusModalState.isOpen}
        mode={statusModalState.mode}
        patient={statusModalState.patient}
        onClose={() => setStatusModalState((prev) => ({ ...prev, isOpen: false }))}
        onSuccess={handlePatientStatusChanged}
      />
    </div>
  );
};

