import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  Edit3,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  Professional,
  ProfessionalAvailabilityRule,
  ProfessionalTimeBlock,
  Service,
  Specialty,
} from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { useTenant } from '../../contexts/TenantContext';
import { StorageService } from '../../services/storage';
import {
  BLOCK_TYPE_LABELS,
  DURATION_PRESETS_MINUTES,
  ServicesCloudService,
  WEEKDAY_LABELS,
  formatBrlCurrency,
  formatDurationLabel,
  parseBrlPriceInput,
} from '../../services/servicesCloudService';
import { SpecialtiesCloudService } from '../../services/specialtiesCloudService';
import { SpecialtyMultiSelector } from '../../components/SpecialtyMultiSelector';
import { toLocalDateTimeInputValue } from '../../services/pepClinicalUtils';

export const ServicesModule: React.FC = () => {
  const { organization, activeBranchId } = useTenant();
  const { canCreateInMenu, canEditInMenu, canDeleteInMenu, canAdminMenu } = useAuth();

  const canCreateService = canCreateInMenu('services') || canAdminMenu('services');
  const canEditService = canEditInMenu('services') || canAdminMenu('services');
  const canDeleteService = canDeleteInMenu('services') || canAdminMenu('services');

  const [activeSubTab, setActiveSubTab] = useState<'catalog' | 'schedule'>('catalog');
  const [services, setServices] = useState<Service[]>(() => StorageService.getServices());
  const [professionals, setProfessionals] = useState<Professional[]>(() =>
    StorageService.getProfessionals(organization.id).filter((p) => p.isActive !== false)
  );
  const [availabilityRules, setAvailabilityRules] = useState<ProfessionalAvailabilityRule[]>([]);
  const [timeBlocks, setTimeBlocks] = useState<ProfessionalTimeBlock[]>([]);
  const [specialties, setSpecialties] = useState<Specialty[]>(() =>
    StorageService.getSpecialties(organization.id)
  );

  const [isLoading, setIsLoading] = useState(false);
  const [bannerError, setBannerError] = useState('');
  const [bannerSuccess, setBannerSuccess] = useState('');

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [profFilter, setProfFilter] = useState<string>('all');
  const [specialtyFilter, setSpecialtyFilter] = useState<string>('all');

  // Create / Edit Procedure Modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingService, setEditingService] = useState<Service | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [descriptionInput, setDescriptionInput] = useState('');
  const [durationInput, setDurationInput] = useState<number>(30);
  const [priceInput, setPriceInput] = useState('350,00');
  const [selectedProfIds, setSelectedProfIds] = useState<string[]>([]);
  const [selectedSpecialtyIds, setSelectedSpecialtyIds] = useState<string[]>([]);
  const [isActiveInput, setIsActiveInput] = useState(true);
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Confirm Delete Modal
  const [serviceToDelete, setServiceToDelete] = useState<Service | null>(null);
  const [deleteUsageWarning, setDeleteUsageWarning] = useState('');
  const [isCheckingUsage, setIsCheckingUsage] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Schedule Rules & Blocks State
  const [selectedScheduleProfId, setSelectedScheduleProfId] = useState<string>('');
  const [ruleDayOfWeek, setRuleDayOfWeek] = useState<number>(1);
  const [ruleStartHm, setRuleStartHm] = useState('08:00');
  const [ruleEndHm, setRuleEndHm] = useState('18:00');
  const [ruleBreakStartHm, setRuleBreakStartHm] = useState('12:00');
  const [ruleBreakEndHm, setRuleBreakEndHm] = useState('13:30');
  const [isSavingRule, setIsSavingRule] = useState(false);

  const [blockType, setBlockType] = useState<ProfessionalTimeBlock['blockType']>('block');
  const [blockTitle, setBlockTitle] = useState('');
  const [blockStartLocal, setBlockStartLocal] = useState(() => toLocalDateTimeInputValue());
  const [blockEndLocal, setBlockEndLocal] = useState(() =>
    toLocalDateTimeInputValue(new Date(Date.now() + 3600_000))
  );
  const [blockNotes, setBlockNotes] = useState('');
  const [isSavingBlock, setIsSavingBlock] = useState(false);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setBannerError('');
    try {
      const cachedProfs = StorageService.getProfessionals(organization.id).filter(
        (p) => p.isActive !== false
      );
      setProfessionals(cachedProfs);
      setSelectedScheduleProfId((prev) =>
        prev && cachedProfs.some((p) => p.id === prev) ? prev : cachedProfs[0]?.id || ''
      );

      const [profResCloud, srvRes, schedRes, specRes] = await Promise.all([
        ServicesCloudService.fetchActiveProfessionalsFromCloud({
          organizationId: organization.id,
        }),
        ServicesCloudService.fetchServicesWithProfessionalsFromCloud({
          organizationId: organization.id,
          includeInactive: true,
        }),
        ServicesCloudService.fetchAvailabilityAndBlocksFromCloud({
          organizationId: organization.id,
        }),
        SpecialtiesCloudService.fetchSpecialtiesFromCloud({
          organizationId: organization.id,
          branchId: activeBranchId,
          includeInactive: true,
        }),
      ]);

      const freshProfs =
        profResCloud.professionals.length > 0 ? profResCloud.professionals : cachedProfs;
      setProfessionals(freshProfs);
      setSelectedScheduleProfId((prev) =>
        prev && freshProfs.some((p) => p.id === prev) ? prev : freshProfs[0]?.id || ''
      );

      setSpecialties(specRes.specialties);
      if (srvRes.error) {
        setBannerError(srvRes.error);
      } else {
        setServices(srvRes.services);
      }

      if (schedRes.error && !srvRes.error) {
        setBannerError(schedRes.error);
      }
      setAvailabilityRules(schedRes.rules);
      setTimeBlocks(schedRes.blocks);
    } finally {
      setIsLoading(false);
    }
  }, [organization.id, activeBranchId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const profNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of professionals) {
      map.set(p.id, p.fullName);
    }
    return map;
  }, [professionals]);

  const specNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const sp of specialties) {
      map.set(sp.id, sp.name);
    }
    return map;
  }, [specialties]);

  const filteredServices = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return services.filter((srv) => {
      if (statusFilter === 'active' && srv.isActive === false) return false;
      if (statusFilter === 'inactive' && srv.isActive !== false) return false;
      if (profFilter !== 'all') {
        const linked = srv.professionalIds || [];
        if (linked.length > 0 && !linked.includes(profFilter)) return false;
      }
      if (specialtyFilter !== 'all') {
        const linkedSpecs = srv.specialtyIds || (srv.specialtyId ? [srv.specialtyId] : []);
        if (!linkedSpecs.includes(specialtyFilter)) return false;
      }
      if (q) {
        const matchName = srv.name.toLowerCase().includes(q);
        const matchDesc = (srv.description || '').toLowerCase().includes(q);
        const linkedSpecNames = (srv.specialtyIds || (srv.specialtyId ? [srv.specialtyId] : []))
          .map((id) => specNameById.get(id) || '')
          .filter(Boolean);
        const matchSpec = linkedSpecNames.some((n) => n.toLowerCase().includes(q));
        if (!matchName && !matchDesc && !matchSpec) return false;
      }
      return true;
    });
  }, [services, searchTerm, statusFilter, profFilter, specialtyFilter, specNameById]);

  const stats = useMemo(() => {
    const activeCount = services.filter((s) => s.isActive !== false).length;
    const inactiveCount = services.length - activeCount;
    const avgDuration =
      activeCount > 0
        ? Math.round(
            services
              .filter((s) => s.isActive !== false)
              .reduce((sum, s) => sum + Number(s.durationMinutes || 0), 0) / activeCount
          )
        : 0;
    return {
      total: services.length,
      activeCount,
      inactiveCount,
      avgDuration,
    };
  }, [services]);

  const openCreateModal = () => {
    setEditingService(null);
    setNameInput('');
    setDescriptionInput('');
    setDurationInput(30);
    setPriceInput('350,00');
    setSelectedProfIds(professionals.length === 1 ? [professionals[0].id] : []);
    setSelectedSpecialtyIds([]);
    setIsActiveInput(true);
    setFormError('');
    setIsFormOpen(true);
  };

  const openEditModal = (srv: Service) => {
    setEditingService(srv);
    setNameInput(srv.name);
    setDescriptionInput(srv.description || '');
    setDurationInput(srv.durationMinutes || 30);
    setPriceInput(
      Number(srv.price || 0).toLocaleString('pt-BR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
    setSelectedProfIds(srv.professionalIds || (srv.defaultProfessionalId ? [srv.defaultProfessionalId] : []));
    setSelectedSpecialtyIds(
      srv.specialtyIds || (srv.specialtyId ? [srv.specialtyId] : [])
    );
    setIsActiveInput(srv.isActive !== false);
    setFormError('');
    setIsFormOpen(true);
  };

  const toggleProfSelection = (profId: string) => {
    setSelectedProfIds((prev) =>
      prev.includes(profId) ? prev.filter((id) => id !== profId) : [...prev, profId]
    );
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setFormError('');

    const priceRes = parseBrlPriceInput(priceInput);
    if (priceRes.error) {
      setFormError(priceRes.error);
      return;
    }

    if (selectedProfIds.length === 0) {
      setFormError('Selecione pelo menos um profissional habilitado para este procedimento.');
      return;
    }

    setIsSaving(true);
    try {
      const res = await ServicesCloudService.saveServiceToCloud({
        id: editingService?.id,
        organizationId: organization.id,
        name: nameInput,
        description: descriptionInput,
        durationMinutes: durationInput,
        price: priceRes.value,
        professionalIds: selectedProfIds,
        specialtyIds: selectedSpecialtyIds,
        isActive: isActiveInput,
      });

      if (!res.success) {
        setFormError(res.error || 'Falha ao salvar procedimento.');
        return;
      }

      setBannerSuccess(
        editingService
          ? `Procedimento "${res.service?.name}" atualizado com sucesso.`
          : `Procedimento "${res.service?.name}" cadastrado com sucesso.`
      );
      setIsFormOpen(false);
      await loadData();
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleStatus = async (srv: Service) => {
    setBannerError('');
    setBannerSuccess('');
    const nextActive = srv.isActive === false;
    const res = await ServicesCloudService.toggleServiceStatusInCloud(srv, nextActive);
    if (!res.success) {
      setBannerError(res.error || 'Não foi possível alterar o status do procedimento.');
      return;
    }
    setBannerSuccess(
      nextActive
        ? `Procedimento "${srv.name}" reativado para novos agendamentos.`
        : `Procedimento "${srv.name}" inativado. O histórico anterior foi preservado.`
    );
    await loadData();
  };

  const openDeleteConfirmation = async (srv: Service) => {
    setServiceToDelete(srv);
    setDeleteUsageWarning('');
    setIsCheckingUsage(true);
    try {
      const usage = await ServicesCloudService.checkServiceUsageInCloud(srv.id);
      if (usage.used) {
        const parts: string[] = [];
        if (usage.appointmentCount > 0) parts.push(`${usage.appointmentCount} agendamento(s)`);
        if (usage.attendanceCount > 0) parts.push(`${usage.attendanceCount} atendimento(s)`);
        if (usage.financialCount > 0) parts.push(`${usage.financialCount} lançamento(s) financeiro(s)`);
        setDeleteUsageWarning(
          `Este procedimento já está vinculado a ${parts.join(', ')}. Por integridade histórica, a exclusão física está bloqueada — utilize "Inativar".`
        );
      }
    } finally {
      setIsCheckingUsage(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!serviceToDelete || isDeleting) return;
    setIsDeleting(true);
    setBannerError('');
    try {
      const res = await ServicesCloudService.deleteServiceInCloud(serviceToDelete);
      if (!res.success) {
        if (res.blockedByUsage) {
          setDeleteUsageWarning(
            res.error || 'Procedimento já utilizado no histórico. Utilize Inativar.'
          );
        } else {
          setBannerError(res.error || 'Erro ao excluir procedimento.');
          setServiceToDelete(null);
        }
        return;
      }
      setBannerSuccess(`Procedimento "${serviceToDelete.name}" excluído do catálogo.`);
      setServiceToDelete(null);
      await loadData();
    } finally {
      setIsDeleting(false);
    }
  };

  const handleAddAvailabilityRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedScheduleProfId || isSavingRule) return;
    setBannerError('');
    setBannerSuccess('');
    setIsSavingRule(true);
    try {
      const res = await ServicesCloudService.saveAvailabilityRuleToCloud({
        organizationId: organization.id,
        branchId: activeBranchId !== 'all' ? activeBranchId : null,
        professionalId: selectedScheduleProfId,
        dayOfWeek: ruleDayOfWeek,
        startTime: ruleStartHm,
        endTime: ruleEndHm,
        breakStartTime: ruleBreakStartHm || null,
        breakEndTime: ruleBreakEndHm || null,
      });
      if (!res.success) {
        setBannerError(res.error || 'Erro ao salvar regra de expediente.');
        return;
      }
      setBannerSuccess('Regra de expediente salva com sucesso.');
      await loadData();
    } finally {
      setIsSavingRule(false);
    }
  };

  const handleDeleteAvailabilityRule = async (ruleId: string) => {
    setBannerError('');
    const res = await ServicesCloudService.deleteAvailabilityRuleInCloud(ruleId);
    if (!res.success) {
      setBannerError(res.error || 'Erro ao remover regra de expediente.');
      return;
    }
    await loadData();
  };

  const handleAddTimeBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedScheduleProfId || isSavingBlock) return;
    setBannerError('');
    setBannerSuccess('');
    setIsSavingBlock(true);
    try {
      const res = await ServicesCloudService.saveTimeBlockToCloud({
        organizationId: organization.id,
        branchId: activeBranchId !== 'all' ? activeBranchId : null,
        professionalId: selectedScheduleProfId,
        blockType,
        title: blockTitle,
        startTime: new Date(blockStartLocal).toISOString(),
        endTime: new Date(blockEndLocal).toISOString(),
        notes: blockNotes,
      });
      if (!res.success) {
        setBannerError(res.error || 'Erro ao registrar bloqueio de agenda.');
        return;
      }
      setBlockTitle('');
      setBlockNotes('');
      setBannerSuccess('Bloqueio de agenda registrado com sucesso.');
      await loadData();
    } finally {
      setIsSavingBlock(false);
    }
  };

  const handleDeleteTimeBlock = async (blockId: string) => {
    setBannerError('');
    const res = await ServicesCloudService.deleteTimeBlockInCloud(blockId);
    if (!res.success) {
      setBannerError(res.error || 'Erro ao remover bloqueio.');
      return;
    }
    await loadData();
  };

  const selectedProfRules = useMemo(
    () => availabilityRules.filter((r) => r.professionalId === selectedScheduleProfId),
    [availabilityRules, selectedScheduleProfId]
  );

  const selectedProfBlocks = useMemo(
    () => timeBlocks.filter((b) => b.professionalId === selectedScheduleProfId),
    [timeBlocks, selectedScheduleProfId]
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-sky-600" />
            <span>Procedimentos e Serviços</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Catálogo clínico, durações padrão para cálculo automático da agenda, valores e vínculos por profissional.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={isLoading}
            className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl transition inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>

          {activeSubTab === 'catalog' && canCreateService && (
            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-xl shadow-xs transition inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Novo Procedimento</span>
            </button>
          )}
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-0">
        <button
          type="button"
          onClick={() => setActiveSubTab('catalog')}
          className={`px-4 py-2.5 text-xs font-bold border-b-2 transition inline-flex items-center gap-1.5 ${
            activeSubTab === 'catalog'
              ? 'border-sky-600 text-sky-700'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <ClipboardList className="w-3.5 h-3.5" />
          <span>Catálogo de Procedimentos</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('schedule')}
          className={`px-4 py-2.5 text-xs font-bold border-b-2 transition inline-flex items-center gap-1.5 ${
            activeSubTab === 'schedule'
              ? 'border-sky-600 text-sky-700'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <CalendarClock className="w-3.5 h-3.5" />
          <span>Expediente & Bloqueios da Agenda</span>
        </button>
      </div>

      {/* Feedback Banners */}
      {bannerError && (
        <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{bannerError}</span>
          </div>
          <button type="button" onClick={() => setBannerError('')} className="text-rose-500 hover:text-rose-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {bannerSuccess && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{bannerSuccess}</span>
          </div>
          <button type="button" onClick={() => setBannerSuccess('')} className="text-emerald-600 hover:text-emerald-900">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TAB 1: CATÁLOGO DE PROCEDIMENTOS */}
      {activeSubTab === 'catalog' && (
        <div className="space-y-4">
          {/* Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                Procedimentos Ativos
              </span>
              <span className="text-xl font-extrabold text-slate-900 tabular-nums">
                {stats.activeCount}
              </span>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                Inativos (Histórico Preservado)
              </span>
              <span className="text-xl font-extrabold text-slate-600 tabular-nums">
                {stats.inactiveCount}
              </span>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                Total no Catálogo
              </span>
              <span className="text-xl font-extrabold text-slate-900 tabular-nums">
                {stats.total}
              </span>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                Duração Média (Ativos)
              </span>
              <span className="text-xl font-extrabold text-sky-700 tabular-nums">
                {stats.avgDuration > 0 ? `${stats.avgDuration} min` : '—'}
              </span>
            </div>
          </div>

          {/* Search & Filter Bar */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por nome ou descrição do procedimento..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
              aria-label="Filtrar por status"
              className="px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              <option value="all">Todos os status</option>
              <option value="active">Somente Ativos</option>
              <option value="inactive">Somente Inativos</option>
            </select>

            <select
              value={profFilter}
              onChange={(e) => setProfFilter(e.target.value)}
              aria-label="Filtrar por profissional"
              className="px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              <option value="all">Todos os profissionais</option>
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                </option>
              ))}
            </select>

            <select
              value={specialtyFilter}
              onChange={(e) => setSpecialtyFilter(e.target.value)}
              aria-label="Filtrar por especialidade"
              className="px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              <option value="all">Todas as especialidades</option>
              {specialties
                .filter((s) => s.isActive !== false)
                .map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.name}
                  </option>
                ))}
            </select>
          </div>

          {/* Procedures Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            {filteredServices.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <ClipboardList className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs font-semibold text-slate-600">
                  Nenhum procedimento encontrado com os filtros aplicados.
                </p>
                {canCreateService && services.length === 0 && (
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="mt-2 px-4 py-2 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-xl inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Cadastrar Primeiro Procedimento</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4">Procedimento / Descrição</th>
                      <th className="py-3 px-3 whitespace-nowrap">Duração</th>
                      <th className="py-3 px-3 text-right whitespace-nowrap">Valor</th>
                      <th className="py-3 px-4">Profissionais Habilitados</th>
                      <th className="py-3 px-3 whitespace-nowrap">Status</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredServices.map((srv) => {
                      const linkedProfs = (srv.professionalIds || [])
                        .map((id) => profNameById.get(id))
                        .filter((n): n is string => Boolean(n));

                      return (
                        <tr key={srv.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3 px-4 max-w-xs">
                            <span className="font-bold text-slate-900 block">{srv.name}</span>
                            {srv.description && (
                              <span className="text-[11px] text-slate-500 line-clamp-2 mt-0.5 block">
                                {srv.description}
                              </span>
                            )}
                            {(() => {
                              const specNames = (
                                srv.specialtyIds || (srv.specialtyId ? [srv.specialtyId] : [])
                              )
                                .map((id) => specNameById.get(id) || '')
                                .filter(Boolean);
                              return specNames.length > 0 ? (
                                <span className="text-[10px] font-medium text-sky-700 mt-1 block">
                                  Especialidade: {specNames.join(', ')}
                                </span>
                              ) : null;
                            })()}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap font-semibold text-slate-700 tabular-nums">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5 text-slate-400" />
                              {formatDurationLabel(srv.durationMinutes)}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap font-bold text-slate-900 tabular-nums">
                            {formatBrlCurrency(srv.price)}
                          </td>
                          <td className="py-3 px-4">
                            {linkedProfs.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {linkedProfs.map((pName) => (
                                  <span
                                    key={pName}
                                    className="px-2 py-0.5 bg-slate-100 text-slate-700 border border-slate-200 rounded-md text-[10px] font-semibold"
                                  >
                                    {pName}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                Todos os profissionais ativos
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {srv.isActive !== false ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold uppercase">
                                Ativo
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-300 text-[10px] font-bold uppercase">
                                Inativo
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {canEditService && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(srv)}
                                    className="px-2.5 py-1 text-[11px] font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg inline-flex items-center gap-1 transition"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    <span>Editar</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => void handleToggleStatus(srv)}
                                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border inline-flex items-center gap-1 transition ${
                                      srv.isActive !== false
                                        ? 'text-amber-700 bg-amber-50 hover:bg-amber-100 border-amber-200'
                                        : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                                    }`}
                                  >
                                    <Power className="w-3 h-3" />
                                    <span>{srv.isActive !== false ? 'Inativar' : 'Ativar'}</span>
                                  </button>
                                </>
                              )}

                              {canDeleteService && (
                                <button
                                  type="button"
                                  onClick={() => void openDeleteConfirmation(srv)}
                                  title="Excluir (permitido apenas se nunca utilizado)"
                                  className="p-1.5 text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 rounded-lg transition"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: EXPEDIENTE & BLOQUEIOS DA AGENDA */}
      {activeSubTab === 'schedule' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-xs font-bold text-slate-900 block">
                Profissional Selecionado
              </span>
              <span className="text-[11px] text-slate-500">
                Defina os horários de atendimento semanais, intervalos e bloqueios/férias validados automaticamente na Agenda.
              </span>
            </div>
            <select
              value={selectedScheduleProfId}
              onChange={(e) => setSelectedScheduleProfId(e.target.value)}
              className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-xl bg-white min-w-[240px]"
            >
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName} ({p.councilNumber})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Regras de Expediente Semanal */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-4">
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  Horários de Expediente e Intervalos
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Quando há regras configuradas, a agenda aceita atendimentos somente dentro destas janelas (respeitando intervalos).
                </p>
              </div>

              {canEditService && (
                <form onSubmit={handleAddAvailabilityRule} className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Dia da Semana
                      </label>
                      <select
                        value={ruleDayOfWeek}
                        onChange={(e) => setRuleDayOfWeek(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                      >
                        {Object.entries(WEEKDAY_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Início Expediente
                      </label>
                      <input
                        type="time"
                        required
                        value={ruleStartHm}
                        onChange={(e) => setRuleStartHm(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Fim Expediente
                      </label>
                      <input
                        type="time"
                        required
                        value={ruleEndHm}
                        onChange={(e) => setRuleEndHm(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Intervalo Início (opc.)
                      </label>
                      <input
                        type="time"
                        value={ruleBreakStartHm}
                        onChange={(e) => setRuleBreakStartHm(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Intervalo Fim (opc.)
                      </label>
                      <input
                        type="time"
                        value={ruleBreakEndHm}
                        onChange={(e) => setRuleBreakEndHm(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isSavingRule || !selectedScheduleProfId}
                      className="px-3 py-2 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-lg inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    >
                      {isSavingRule ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                      <span>Adicionar Regra</span>
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-2">
                {selectedProfRules.length === 0 ? (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl py-3 px-3 text-center">
                    Nenhuma regra semanal cadastrada. Enquanto não houver horários ativos, o profissional aparecerá como{' '}
                    <strong>“Profissional sem agenda aberta para o período desejado”</strong>.
                  </p>
                ) : (
                  selectedProfRules.map((rule) => (
                    <div
                      key={rule.id}
                      className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-bold text-slate-900">
                          {WEEKDAY_LABELS[rule.dayOfWeek] || `Dia ${rule.dayOfWeek}`}
                        </span>
                        <span className="text-slate-600 ml-2 font-mono tabular-nums">
                          {rule.startTime} – {rule.endTime}
                        </span>
                        {rule.breakStartTime && rule.breakEndTime && (
                          <span className="block text-[11px] text-slate-500 font-mono tabular-nums">
                            Intervalo: {rule.breakStartTime} – {rule.breakEndTime}
                          </span>
                        )}
                      </div>
                      {canEditService && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteAvailabilityRule(rule.id)}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                          title="Remover regra"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Bloqueios, Ausências e Férias */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-4">
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  Bloqueios, Ausências e Férias
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Intervalos bloqueados impedem novos agendamentos para o profissional selecionado.
                </p>
              </div>

              {canEditService && (
                <form onSubmit={handleAddTimeBlock} className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Tipo de Bloqueio
                      </label>
                      <select
                        value={blockType}
                        onChange={(e) =>
                          setBlockType(e.target.value as ProfessionalTimeBlock['blockType'])
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="block">Bloqueio pontual</option>
                        <option value="absence">Ausência / Congresso</option>
                        <option value="vacation">Férias / Recesso</option>
                        <option value="maintenance">Manutenção / Reunião</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Motivo / Título *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Ex: Congresso SBEM / Almoço estendido"
                        value={blockTitle}
                        onChange={(e) => setBlockTitle(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Início *
                      </label>
                      <input
                        type="datetime-local"
                        required
                        value={blockStartLocal}
                        onChange={(e) => setBlockStartLocal(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Término *
                      </label>
                      <input
                        type="datetime-local"
                        required
                        value={blockEndLocal}
                        onChange={(e) => setBlockEndLocal(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white font-mono"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isSavingBlock || !selectedScheduleProfId}
                      className="px-3.5 py-2 text-xs font-bold text-white bg-slate-800 hover:bg-slate-900 rounded-lg inline-flex items-center gap-1.5 disabled:opacity-60"
                    >
                      {isSavingBlock ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                      <span>Registrar Bloqueio</span>
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-2 max-h-72 overflow-y-auto">
                {selectedProfBlocks.length === 0 ? (
                  <p className="text-xs text-slate-400 italic py-4 text-center">
                    Nenhum bloqueio ou ausência registrado para este profissional.
                  </p>
                ) : (
                  selectedProfBlocks.map((blk) => (
                    <div
                      key={blk.id}
                      className="p-2.5 bg-amber-50/60 rounded-xl border border-amber-200 flex items-center justify-between text-xs gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase bg-amber-100 text-amber-800 rounded">
                            {BLOCK_TYPE_LABELS[blk.blockType] || blk.blockType}
                          </span>
                          <span className="font-bold text-slate-900 truncate">{blk.title}</span>
                        </div>
                        <span className="text-[11px] text-slate-600 font-mono tabular-nums block mt-0.5">
                          {new Date(blk.startTime).toLocaleString('pt-BR')} até{' '}
                          {new Date(blk.endTime).toLocaleString('pt-BR')}
                        </span>
                      </div>
                      {canEditService && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteTimeBlock(blk.id)}
                          className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg shrink-0"
                          title="Remover bloqueio"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Service Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-6">
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-sky-500/20 text-sky-400 rounded-lg">
                  <ClipboardList className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    {editingService ? 'Editar Procedimento / Serviço' : 'Novo Procedimento / Serviço'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Defina duração padrão para cálculo da agenda, valor financeiro e profissionais habilitados.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="p-1 text-slate-400 hover:text-white rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="p-3 bg-rose-50 border-b border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSaveService} className="p-5 space-y-4 text-xs max-h-[80vh] overflow-y-auto">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Nome do Procedimento / Serviço *
                </label>
                <input
                  type="text"
                  required
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Ex: Consulta Endocrinológica Completa + Bioimpedância"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Descrição Completa
                </label>
                <textarea
                  rows={2}
                  value={descriptionInput}
                  onChange={(e) => setDescriptionInput(e.target.value)}
                  placeholder="Orientações clínicas, preparo ou detalhes do serviço..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Duração Padrão (minutos) *
                  </label>
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {DURATION_PRESETS_MINUTES.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setDurationInput(preset)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition tabular-nums ${
                          durationInput === preset
                            ? 'bg-sky-600 text-white border-sky-600'
                            : 'bg-slate-50 text-slate-700 border-slate-300 hover:border-sky-400'
                        }`}
                      >
                        {preset} min
                      </button>
                    ))}
                  </div>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    required
                    value={durationInput}
                    onChange={(e) => setDurationInput(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Valor do Procedimento (R$) *
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-semibold">
                      R$
                    </span>
                    <input
                      type="text"
                      required
                      value={priceInput}
                      onChange={(e) => setPriceInput(e.target.value)}
                      placeholder="350,00"
                      className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                  </div>
                  <span className="block text-[10px] text-slate-400 mt-1">
                    Utilizado exclusivamente no catálogo e módulo financeiro (oculto na tela de agendamento).
                  </span>
                </div>
              </div>

              {/* Especialidades Médicas Relacionadas (opcional) */}
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200">
                <SpecialtyMultiSelector
                  label="Especialidades Relacionadas (opcional)"
                  helperText="Opcional para organização e filtros. Os profissionais habilitados abaixo continuam definindo quem pode executar o procedimento."
                  specialties={specialties}
                  selectedIds={selectedSpecialtyIds}
                  onChange={setSelectedSpecialtyIds}
                  organizationId={organization.id}
                  targetBranchIds={activeBranchId !== 'all' ? [activeBranchId] : []}
                  existingLinkedIds={
                    editingService?.specialtyIds ||
                    (editingService?.specialtyId ? [editingService.specialtyId] : [])
                  }
                  enforceBranchOverlap={false}
                  showPrimaryBadge={false}
                  allowEmpty={true}
                  emptyPlaceholder="Opcional — nenhuma especialidade associada"
                />
              </div>

              {/* Profissionais Habilitados (N:N) */}
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-sky-600" />
                    <span>Profissional(is) Habilitado(s) *</span>
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setSelectedProfIds(professionals.map((p) => p.id))}
                      className="text-sky-700 hover:underline font-semibold"
                    >
                      Marcar todos
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedProfIds([])}
                      className="text-slate-500 hover:underline font-semibold"
                    >
                      Limpar
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto">
                  {professionals.map((p) => {
                    const checked = selectedProfIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className={`p-2.5 rounded-lg border flex items-center gap-2 cursor-pointer transition ${
                          checked
                            ? 'bg-sky-50 border-sky-300 text-sky-900 font-semibold'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleProfSelection(p.id)}
                          className="w-4 h-4 text-sky-600 rounded"
                        />
                        <div className="min-w-0">
                          <span className="block truncate">{p.fullName}</span>
                          <span className="block text-[10px] text-slate-400">{p.councilNumber}</span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Status */}
              <label className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between cursor-pointer">
                <div>
                  <span className="font-bold text-slate-800 block">Status do Procedimento</span>
                  <span className="text-[11px] text-slate-500">
                    Procedimentos inativos não aparecem para novos agendamentos, preservando consultas anteriores.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={isActiveInput}
                  onChange={(e) => setIsActiveInput(e.target.checked)}
                  className="w-4 h-4 text-sky-600 rounded"
                />
              </label>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-xl shadow-xs inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isSaving ? 'Salvando...' : editingService ? 'Salvar Alterações' : 'Cadastrar Procedimento'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Guard Confirmation Modal */}
      {serviceToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 space-y-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-rose-50 text-rose-600">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Excluir Procedimento
                  </h3>
                  <p className="text-xs text-slate-500">{serviceToDelete.name}</p>
                </div>
              </div>

              {isCheckingUsage ? (
                <div className="p-3 bg-slate-50 rounded-xl text-xs text-slate-600 flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
                  <span>Verificando vínculos em agendamentos e atendimentos...</span>
                </div>
              ) : deleteUsageWarning ? (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1.5">
                  <strong className="block">Exclusão física bloqueada</strong>
                  <p>{deleteUsageWarning}</p>
                </div>
              ) : (
                <p className="text-xs text-slate-600">
                  Este procedimento nunca foi utilizado em agendamentos ou atendimentos. Deseja removê-lo permanentemente do catálogo?
                </p>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setServiceToDelete(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  Fechar
                </button>
                {deleteUsageWarning ? (
                  <button
                    type="button"
                    onClick={() => {
                      const srv = serviceToDelete;
                      setServiceToDelete(null);
                      if (srv.isActive !== false) void handleToggleStatus(srv);
                    }}
                    className="px-4 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-xl"
                  >
                    Inativar Procedimento
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isCheckingUsage || isDeleting}
                    onClick={() => void handleConfirmDelete()}
                    className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Confirmar Exclusão</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
