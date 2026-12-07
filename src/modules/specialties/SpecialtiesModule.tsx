import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Edit3,
  Eye,
  Info,
  Loader2,
  Lock,
  Plus,
  Power,
  RefreshCw,
  Search,
  ShieldAlert,
  Stethoscope,
  Trash2,
  X,
} from 'lucide-react';
import {
  Specialty,
  SpecialtyBranchScope,
  SpecialtyClassification,
} from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { useTenant } from '../../contexts/TenantContext';
import { StorageService } from '../../services/storage';
import {
  CLASSIFICATION_LABELS,
  SPECIALTY_CATEGORIES,
  SpecialtiesCloudService,
  isSpecialtyVisibleToOrgAndBranch,
} from '../../services/specialtiesCloudService';

const PAGE_SIZE = 15;

export const SpecialtiesModule: React.FC = () => {
  const { organization, branches, activeBranchId } = useTenant();
  const {
    currentUser,
    currentRole,
    canCreateInMenu,
    canEditInMenu,
    canDeleteInMenu,
    canAdminMenu,
    isSupabaseAuthMode,
    isDevSimulationMode,
  } = useAuth();

  const canCreateSpecialty = canCreateInMenu('specialties') || canAdminMenu('specialties');
  const canEditSpecialty = canEditInMenu('specialties') || canAdminMenu('specialties');
  const canDeleteSpecialty = canDeleteInMenu('specialties') || canAdminMenu('specialties');

  const orgBranches = useMemo(() => {
    const scoped = organization.id
      ? branches.filter((b) => b.organizationId === organization.id)
      : branches;
    if (
      currentRole !== 'super_admin' &&
      currentRole !== 'clinic_admin' &&
      currentUser.authorizedBranchIds &&
      currentUser.authorizedBranchIds.length > 0
    ) {
      return scoped.filter((b) => currentUser.authorizedBranchIds?.includes(b.id));
    }
    return scoped;
  }, [branches, organization.id, currentRole, currentUser.authorizedBranchIds]);

  const [specialties, setSpecialties] = useState<Specialty[]>(() =>
    StorageService.getSpecialties(organization.id)
  );
  const [isLoading, setIsLoading] = useState(false);
  const [bannerError, setBannerError] = useState('');
  const [bannerSuccess, setBannerSuccess] = useState('');

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [originFilter, setOriginFilter] = useState<'all' | 'global' | 'custom'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [classificationFilter, setClassificationFilter] = useState<
    'all' | SpecialtyClassification
  >('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('active');
  const [branchScopeFilter, setBranchScopeFilter] = useState<string>(
    activeBranchId !== 'all' ? activeBranchId : 'all'
  );
  const [currentPage, setCurrentPage] = useState(1);

  // Create / Edit Modal
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingSpecialty, setEditingSpecialty] = useState<Specialty | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [categoryInput, setCategoryInput] = useState<string>('Personalizada da Clínica');
  const [classificationInput, setClassificationInput] =
    useState<SpecialtyClassification>('specialty');
  const [councilTypeInput, setCouncilTypeInput] = useState<Specialty['councilType']>('CRM');
  const [descriptionInput, setDescriptionInput] = useState('');
  const [branchScopeInput, setBranchScopeInput] =
    useState<SpecialtyBranchScope>('all_branches');
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>([]);
  const [isActiveInput, setIsActiveInput] = useState(true);
  const [formError, setFormError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Detail View Modal
  const [viewingSpecialty, setViewingSpecialty] = useState<Specialty | null>(null);

  // Delete Guard Modal
  const [specialtyToDelete, setSpecialtyToDelete] = useState<Specialty | null>(null);
  const [deleteUsageReason, setDeleteUsageReason] = useState('');
  const [isCheckingUsage, setIsCheckingUsage] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const loadSpecialties = useCallback(async () => {
    setIsLoading(true);
    setBannerError('');
    try {
      const res = await SpecialtiesCloudService.fetchSpecialtiesFromCloud({
        organizationId: organization.id,
        includeInactive: true,
        allowedBranchIds:
          currentRole !== 'super_admin' && currentRole !== 'clinic_admin'
            ? currentUser.authorizedBranchIds
            : undefined,
      });
      if (res.error && isSupabaseAuthMode) {
        setBannerError(res.error);
      }
      setSpecialties(res.specialties);
    } finally {
      setIsLoading(false);
    }
  }, [organization.id, currentRole, currentUser.authorizedBranchIds, isSupabaseAuthMode]);

  useEffect(() => {
    void loadSpecialties();
  }, [loadSpecialties]);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchTerm,
    originFilter,
    categoryFilter,
    classificationFilter,
    statusFilter,
    branchScopeFilter,
  ]);

  const branchNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of orgBranches) {
      map.set(b.id, b.name);
    }
    return map;
  }, [orgBranches]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>(SPECIALTY_CATEGORIES);
    for (const s of specialties) {
      if (s.category?.trim()) set.add(s.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [specialties]);

  const filteredSpecialties = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return specialties.filter((s) => {
      if (
        !isSpecialtyVisibleToOrgAndBranch(
          s,
          organization.id,
          branchScopeFilter !== 'all' ? branchScopeFilter : undefined,
          currentRole !== 'super_admin' && currentRole !== 'clinic_admin'
            ? currentUser.authorizedBranchIds
            : undefined
        )
      ) {
        return false;
      }
      if (originFilter === 'global' && !s.isGlobalCatalog) return false;
      if (originFilter === 'custom' && s.isGlobalCatalog) return false;
      if (categoryFilter !== 'all' && (s.category || '') !== categoryFilter) return false;
      if (classificationFilter !== 'all' && (s.classification || 'specialty') !== classificationFilter)
        return false;
      if (statusFilter === 'active' && s.isActive === false) return false;
      if (statusFilter === 'inactive' && s.isActive !== false) return false;

      if (q) {
        const matchName = s.name.toLowerCase().includes(q);
        const matchCode = (s.code || '').toLowerCase().includes(q);
        const matchCat = (s.category || '').toLowerCase().includes(q);
        const matchDesc = (s.description || '').toLowerCase().includes(q);
        if (!matchName && !matchCode && !matchCat && !matchDesc) return false;
      }
      return true;
    });
  }, [
    specialties,
    organization.id,
    branchScopeFilter,
    currentRole,
    currentUser.authorizedBranchIds,
    originFilter,
    categoryFilter,
    classificationFilter,
    statusFilter,
    searchTerm,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredSpecialties.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedSpecialties = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredSpecialties.slice(start, start + PAGE_SIZE);
  }, [filteredSpecialties, safePage]);

  const stats = useMemo(() => {
    const globalCount = specialties.filter((s) => Boolean(s.isGlobalCatalog)).length;
    const customList = specialties.filter(
      (s) => !s.isGlobalCatalog && s.organizationId === organization.id
    );
    const customActive = customList.filter((s) => s.isActive !== false).length;
    const customInactive = customList.length - customActive;
    return {
      total: specialties.length,
      globalCount,
      customCount: customList.length,
      customActive,
      customInactive,
    };
  }, [specialties, organization.id]);

  const openCreateModal = () => {
    setEditingSpecialty(null);
    setNameInput('');
    setCodeInput('');
    setCategoryInput('Personalizada da Clínica');
    setClassificationInput('specialty');
    setCouncilTypeInput('CRM');
    setDescriptionInput('');
    setBranchScopeInput('all_branches');
    setSelectedBranchIds(
      activeBranchId !== 'all'
        ? [activeBranchId]
        : orgBranches[0]?.id
        ? [orgBranches[0].id]
        : []
    );
    setIsActiveInput(true);
    setFormError('');
    setIsFormOpen(true);
  };

  const openEditModal = (spec: Specialty) => {
    if (spec.isGlobalCatalog || !spec.organizationId) return;
    setEditingSpecialty(spec);
    setNameInput(spec.name);
    setCodeInput(spec.code || '');
    setCategoryInput(spec.category || 'Personalizada da Clínica');
    setClassificationInput(spec.classification || 'specialty');
    setCouncilTypeInput(spec.councilType || 'CRM');
    setDescriptionInput(spec.description || '');
    setBranchScopeInput(spec.branchScope === 'specific_branches' ? 'specific_branches' : 'all_branches');
    setSelectedBranchIds(
      spec.branchIds && spec.branchIds.length > 0
        ? spec.branchIds
        : orgBranches[0]?.id
        ? [orgBranches[0].id]
        : []
    );
    setIsActiveInput(spec.isActive !== false);
    setFormError('');
    setIsFormOpen(true);
  };

  const handleSaveSpecialty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setFormError('');
    setBannerSuccess('');

    if (nameInput.trim().length < 2) {
      setFormError('Informe o nome da especialidade (mínimo 2 caracteres).');
      return;
    }

    if (branchScopeInput === 'specific_branches' && selectedBranchIds.length === 0) {
      setFormError('Selecione ao menos uma filial quando a abrangência for restrita.');
      return;
    }

    setIsSaving(true);
    try {
      if (isSupabaseAuthMode) {
        const res = await SpecialtiesCloudService.saveSpecialtyToCloud({
          id: editingSpecialty?.id,
          organizationId: organization.id,
          name: nameInput.trim(),
          code: codeInput.trim() || undefined,
          category: categoryInput.trim() || 'Personalizada da Clínica',
          classification: classificationInput,
          councilType: councilTypeInput,
          description: descriptionInput.trim() || undefined,
          branchScope: branchScopeInput,
          branchIds: branchScopeInput === 'specific_branches' ? selectedBranchIds : [],
          isActive: isActiveInput,
        });

        if (!res.success) {
          setFormError(res.error || 'Erro ao salvar especialidade.');
          return;
        }

        setBannerSuccess(
          editingSpecialty
            ? `Especialidade "${res.specialty?.name}" atualizada com sucesso.`
            : `Especialidade "${res.specialty?.name}" cadastrada para a clínica.`
        );
        setIsFormOpen(false);
        await loadSpecialties();
      } else if (isDevSimulationMode) {
        const localSpec: Specialty = {
          id: editingSpecialty?.id || `spec_${Date.now()}`,
          organizationId: organization.id,
          name: nameInput.trim(),
          code: codeInput.trim() || undefined,
          category: categoryInput.trim() || 'Personalizada da Clínica',
          classification: classificationInput,
          councilType: councilTypeInput,
          description: descriptionInput.trim() || undefined,
          isGlobalCatalog: false,
          branchScope: branchScopeInput,
          branchIds: branchScopeInput === 'specific_branches' ? selectedBranchIds : [],
          isActive: isActiveInput,
          createdAt: editingSpecialty?.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        StorageService.saveSpecialty(localSpec);
        setSpecialties(StorageService.getSpecialties(organization.id));
        setIsFormOpen(false);
        setBannerSuccess(`Especialidade "${localSpec.name}" salva localmente.`);
      } else {
        setFormError('Conexão com o banco de dados necessária para salvar especialidades.');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleStatus = async (spec: Specialty) => {
    if (spec.isGlobalCatalog) return;
    setBannerError('');
    setBannerSuccess('');
    const nextActive = spec.isActive === false;

    if (isSupabaseAuthMode) {
      const res = await SpecialtiesCloudService.toggleSpecialtyStatusInCloud(
        spec,
        organization.id,
        nextActive
      );
      if (!res.success) {
        setBannerError(res.error || 'Não foi possível alterar o status da especialidade.');
        return;
      }
      setBannerSuccess(
        nextActive
          ? `Especialidade "${spec.name}" reativada para novos vínculos.`
          : `Especialidade "${spec.name}" inativada. Vínculos históricos foram preservados.`
      );
      await loadSpecialties();
    } else if (isDevSimulationMode) {
      StorageService.saveSpecialty({ ...spec, isActive: nextActive });
      setSpecialties(StorageService.getSpecialties(organization.id));
    }
  };

  const openDeleteModal = async (spec: Specialty) => {
    if (spec.isGlobalCatalog) return;
    setSpecialtyToDelete(spec);
    setDeleteUsageReason('');
    setIsCheckingUsage(true);
    try {
      const usage = await SpecialtiesCloudService.checkSpecialtyUsageInCloud(
        spec.id,
        organization.id
      );
      if (usage.inUse && usage.usageReason) {
        setDeleteUsageReason(usage.usageReason);
      }
    } finally {
      setIsCheckingUsage(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!specialtyToDelete || isDeleting) return;
    setIsDeleting(true);
    setBannerError('');
    try {
      const res = await SpecialtiesCloudService.deleteSpecialtyInCloud(
        specialtyToDelete,
        organization.id
      );
      if (!res.success) {
        if (res.blockedByUsage) {
          setDeleteUsageReason(
            res.error || 'Especialidade vinculada a profissionais ou procedimentos. Utilize Inativar.'
          );
        } else {
          setBannerError(res.error || 'Erro ao excluir especialidade.');
          setSpecialtyToDelete(null);
        }
        return;
      }
      setBannerSuccess(`Especialidade "${specialtyToDelete.name}" removida da clínica.`);
      setSpecialtyToDelete(null);
      await loadSpecialties();
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 flex items-center gap-2">
            <Stethoscope className="w-5 h-5 text-sky-600" />
            <span>Especialidades Médicas</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Catálogo padrão de referência clínica e especialidades personalizadas isoladas por clínica e filial.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadSpecialties()}
            disabled={isLoading}
            className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl transition inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>

          {canCreateSpecialty && (
            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-xl shadow-xs transition inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Nova Especialidade</span>
            </button>
          )}
        </div>
      </div>

      {/* Reference Scope Notice */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl flex items-start gap-2.5 text-xs text-slate-600">
        <Info className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          O <strong>Catálogo Padrão</strong> traz nomenclaturas médicas comuns no Brasil (referência conceitual CFM/CME, sem caráter exaustivo) em modo somente leitura. Utilize{' '}
          <strong>Nova Especialidade</strong> para criar subespecialidades ou serviços exclusivos da clínica com abrangência para todas as unidades ou filiais específicas.
        </p>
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

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Disponíveis na Clínica
          </span>
          <span className="text-xl font-extrabold text-slate-900 tabular-nums">
            {stats.total}
          </span>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Catálogo Padrão Global
          </span>
          <span className="text-xl font-extrabold text-sky-700 tabular-nums">
            {stats.globalCount}
          </span>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Personalizadas Ativas
          </span>
          <span className="text-xl font-extrabold text-emerald-700 tabular-nums">
            {stats.customActive}
          </span>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Personalizadas Inativas
          </span>
          <span className="text-xl font-extrabold text-slate-600 tabular-nums">
            {stats.customInactive}
          </span>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-xs flex flex-col lg:flex-row gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por nome, código ou categoria..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>

        <select
          value={originFilter}
          onChange={(e) => setOriginFilter(e.target.value as 'all' | 'global' | 'custom')}
          aria-label="Filtrar por origem"
          className="px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
        >
          <option value="all">Todas as origens</option>
          <option value="global">Catálogo Padrão</option>
          <option value="custom">Personalizadas da Clínica</option>
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filtrar por categoria"
          className="px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
        >
          <option value="all">Todas as categorias</option>
          {availableCategories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>

        <select
          value={classificationFilter}
          onChange={(e) =>
            setClassificationFilter(e.target.value as 'all' | SpecialtyClassification)
          }
          aria-label="Filtrar por classificação"
          className="px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
        >
          <option value="all">Todas as classificações</option>
          <option value="specialty">Especialidade Médica</option>
          <option value="practice_area">Área de Atuação</option>
          <option value="custom">Personalizada</option>
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
          aria-label="Filtrar por status"
          className="px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
        >
          <option value="active">Somente Ativas</option>
          <option value="all">Todos os status</option>
          <option value="inactive">Somente Inativas</option>
        </select>

        {orgBranches.length > 1 && (
          <select
            value={branchScopeFilter}
            onChange={(e) => setBranchScopeFilter(e.target.value)}
            aria-label="Filtrar por filial"
            className="px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
          >
            <option value="all">Todas as filiais</option>
            {orgBranches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        {paginatedSpecialties.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Stethoscope className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-xs font-semibold text-slate-600">
              Nenhuma especialidade encontrada com os filtros selecionados.
            </p>
            {canCreateSpecialty && (
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-2 px-4 py-2 text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 rounded-xl inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Cadastrar Especialidade Personalizada</span>
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Especialidade</th>
                    <th className="py-3 px-3">Categoria & Classificação</th>
                    <th className="py-3 px-3">Origem & Abrangência</th>
                    <th className="py-3 px-3 whitespace-nowrap">Status</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedSpecialties.map((spec) => {
                    const isGlobal = Boolean(spec.isGlobalCatalog) || !spec.organizationId;
                    const scopeNames =
                      !isGlobal && spec.branchScope === 'specific_branches'
                        ? (spec.branchIds || [])
                            .map((id) => branchNameById.get(id) || '')
                            .filter(Boolean)
                        : [];

                    return (
                      <tr key={spec.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4 max-w-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">{spec.name}</span>
                            {spec.code && (
                              <span className="font-mono text-[10px] text-slate-400">
                                {spec.code}
                              </span>
                            )}
                          </div>
                          {spec.description && (
                            <span className="text-[11px] text-slate-500 line-clamp-1 mt-0.5 block">
                              {spec.description}
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3">
                          <span className="font-semibold text-slate-700 block">
                            {spec.category || 'Sem categoria'}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {CLASSIFICATION_LABELS[spec.classification || 'specialty']} ·{' '}
                            {spec.councilType}
                          </span>
                        </td>

                        <td className="py-3 px-3">
                          {isGlobal ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-800">
                              <Lock className="w-3 h-3 text-sky-600" />
                              <span>Catálogo padrão</span>
                            </span>
                          ) : (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-800">
                                <Building2 className="w-3 h-3 text-slate-500" />
                                <span>Personalizada da Clínica</span>
                              </span>
                              <span className="block text-[10px] text-slate-500">
                                {spec.branchScope === 'specific_branches'
                                  ? scopeNames.length > 0
                                    ? `Filiais: ${scopeNames.join(', ')}`
                                    : `${spec.branchIds?.length || 0} filial(is)`
                                  : 'Todas as filiais'}
                              </span>
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase ${
                              spec.isActive !== false
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-300'
                            }`}
                          >
                            {spec.isActive !== false ? 'Ativa' : 'Inativa'}
                          </span>
                        </td>

                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setViewingSpecialty(spec)}
                              className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg inline-flex items-center gap-1 transition"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Detalhes</span>
                            </button>

                            {!isGlobal && canEditSpecialty && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(spec)}
                                  className="px-2.5 py-1 text-[11px] font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg inline-flex items-center gap-1 transition"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>Editar</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => void handleToggleStatus(spec)}
                                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border inline-flex items-center gap-1 transition ${
                                    spec.isActive !== false
                                      ? 'text-amber-700 bg-amber-50 hover:bg-amber-100 border-amber-200'
                                      : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border-emerald-200'
                                  }`}
                                >
                                  <Power className="w-3 h-3" />
                                  <span>{spec.isActive !== false ? 'Inativar' : 'Ativar'}</span>
                                </button>
                              </>
                            )}

                            {!isGlobal && canDeleteSpecialty && (
                              <button
                                type="button"
                                onClick={() => void openDeleteModal(spec)}
                                title="Excluir (permitido apenas se não vinculada)"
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

            {/* Pagination Footer */}
            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs text-slate-600">
              <span className="tabular-nums">
                Exibindo {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, filteredSpecialties.length)} de{' '}
                {filteredSpecialties.length} especialidade(s)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 font-semibold"
                >
                  Anterior
                </button>
                <span className="px-2 font-mono tabular-nums">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 font-semibold"
                >
                  Próxima
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Modal: Create / Edit Custom Specialty */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-6">
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-sky-500/20 text-sky-400 rounded-lg">
                  <Stethoscope className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    {editingSpecialty
                      ? 'Editar Especialidade da Clínica'
                      : 'Nova Especialidade Personalizada'}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Registro privado e isolado para a organização {organization.name}.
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

            <form onSubmit={handleSaveSpecialty} className="p-5 space-y-4 text-xs max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nome da Especialidade *
                  </label>
                  <input
                    type="text"
                    required
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    placeholder="Ex: Endocrinologia Esportiva"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Código (opcional)
                  </label>
                  <input
                    type="text"
                    value={codeInput}
                    onChange={(e) => setCodeInput(e.target.value)}
                    placeholder="Ex: CL-ENDO"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Categoria</label>
                  <select
                    value={categoryInput}
                    onChange={(e) => setCategoryInput(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {availableCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Classificação</label>
                  <select
                    value={classificationInput}
                    onChange={(e) =>
                      setClassificationInput(e.target.value as SpecialtyClassification)
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="specialty">Especialidade Médica</option>
                    <option value="practice_area">Área de Atuação / Subespecialidade</option>
                    <option value="custom">Classificação Personalizada</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Conselho</label>
                  <select
                    value={councilTypeInput}
                    onChange={(e) =>
                      setCouncilTypeInput(e.target.value as Specialty['councilType'])
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="CRM">CRM</option>
                    <option value="CREFITO">CREFITO</option>
                    <option value="CRN">CRN</option>
                    <option value="CRP">CRP</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Descrição Clínica (opcional)
                </label>
                <textarea
                  rows={2}
                  value={descriptionInput}
                  onChange={(e) => setDescriptionInput(e.target.value)}
                  placeholder="Escopo de atendimento ou foco clínico..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              {/* Branch Scope */}
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5">
                <span className="font-bold text-slate-800 block">
                  Abrangência por Filial
                </span>
                <div className="flex flex-wrap gap-3">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="branchScope"
                      checked={branchScopeInput === 'all_branches'}
                      onChange={() => setBranchScopeInput('all_branches')}
                      className="text-sky-600"
                    />
                    <span>Todas as filiais da clínica</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="branchScope"
                      checked={branchScopeInput === 'specific_branches'}
                      onChange={() => setBranchScopeInput('specific_branches')}
                      className="text-sky-600"
                    />
                    <span>Somente filiais selecionadas</span>
                  </label>
                </div>

                {branchScopeInput === 'specific_branches' && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {orgBranches.map((b) => {
                      const checked = selectedBranchIds.includes(b.id);
                      return (
                        <label
                          key={b.id}
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border cursor-pointer ${
                            checked
                              ? 'bg-sky-50 border-sky-300 text-sky-900 font-semibold'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedBranchIds((prev) =>
                                checked ? prev.filter((id) => id !== b.id) : [...prev, b.id]
                              )
                            }
                            className="rounded text-sky-600"
                          />
                          <span>{b.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Active status */}
              <label className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between cursor-pointer">
                <div>
                  <span className="font-bold text-slate-800 block">Status Ativo</span>
                  <span className="text-[11px] text-slate-500">
                    Especialidades inativas não ficam disponíveis para novos vínculos, mantendo histórico anterior.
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
                  <span>
                    {isSaving
                      ? 'Salvando...'
                      : editingSpecialty
                      ? 'Salvar Alterações'
                      : 'Cadastrar Especialidade'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Detail View */}
      {viewingSpecialty && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 p-6 space-y-4 text-xs">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">{viewingSpecialty.name}</h3>
                <span className="text-[11px] font-mono text-slate-500">
                  {viewingSpecialty.code || 'Sem código'} ·{' '}
                  {viewingSpecialty.isGlobalCatalog
                    ? 'Catálogo Padrão Global (Somente Leitura)'
                    : 'Personalizada da Clínica'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setViewingSpecialty(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2 text-slate-700">
              <p>
                <strong>Categoria:</strong> {viewingSpecialty.category || '—'}
              </p>
              <p>
                <strong>Classificação:</strong>{' '}
                {CLASSIFICATION_LABELS[viewingSpecialty.classification || 'specialty']}
              </p>
              <p>
                <strong>Conselho:</strong> {viewingSpecialty.councilType}
              </p>
              <p>
                <strong>Status:</strong> {viewingSpecialty.isActive !== false ? 'Ativa' : 'Inativa'}
              </p>
              <p>
                <strong>Abrangência:</strong>{' '}
                {viewingSpecialty.isGlobalCatalog
                  ? 'Disponível para todas as unidades'
                  : viewingSpecialty.branchScope === 'specific_branches'
                  ? (viewingSpecialty.branchIds || [])
                      .map((id) => branchNameById.get(id) || id)
                      .join(', ') || 'Filiais selecionadas'
                  : 'Todas as filiais da clínica'}
              </p>
              <p>
                <strong>Descrição:</strong> {viewingSpecialty.description || '—'}
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setViewingSpecialty(null)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 font-semibold text-slate-700"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Delete Guard */}
      {specialtyToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 p-5 space-y-3 text-xs">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-rose-50 text-rose-600">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Excluir Especialidade</h3>
                <p className="text-xs text-slate-500">{specialtyToDelete.name}</p>
              </div>
            </div>

            {isCheckingUsage ? (
              <div className="p-3 bg-slate-50 rounded-xl text-slate-600 flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
                <span>Verificando vínculos com profissionais e procedimentos...</span>
              </div>
            ) : deleteUsageReason ? (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 space-y-1">
                <strong className="block">Exclusão física bloqueada</strong>
                <p>{deleteUsageReason}</p>
              </div>
            ) : (
              <p className="text-slate-600">
                Esta especialidade personalizada não possui vínculos com profissionais, procedimentos ou lista de espera. Deseja removê-la permanentemente?
              </p>
            )}

            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSpecialtyToDelete(null)}
                className="px-4 py-2 font-semibold text-slate-600 hover:text-slate-900"
              >
                Fechar
              </button>
              {deleteUsageReason ? (
                <button
                  type="button"
                  onClick={() => {
                    const target = specialtyToDelete;
                    setSpecialtyToDelete(null);
                    if (target.isActive !== false) void handleToggleStatus(target);
                  }}
                  className="px-4 py-2 font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-xl"
                >
                  Inativar Especialidade
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isCheckingUsage || isDeleting}
                  onClick={() => void handleConfirmDelete()}
                  className="px-4 py-2 font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl inline-flex items-center gap-1.5 disabled:opacity-60"
                >
                  {isDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Confirmar Exclusão</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
