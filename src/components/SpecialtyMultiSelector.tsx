import React, { useMemo, useState } from 'react';
import { Check, Search, Star, X } from 'lucide-react';
import { Specialty } from '../types';
import {
  CLASSIFICATION_LABELS,
  isSpecialtySelectableForProfessional,
  isSpecialtyVisibleToOrgAndBranch,
} from '../services/specialtiesCloudService';

interface SpecialtyMultiSelectorProps {
  label?: string;
  helperText?: string;
  specialties: Specialty[];
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  organizationId: string;
  targetBranchIds?: string[];
  existingLinkedIds?: string[];
  enforceBranchOverlap?: boolean;
  showPrimaryBadge?: boolean;
  allowEmpty?: boolean;
  emptyPlaceholder?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
}

export const SpecialtyMultiSelector: React.FC<SpecialtyMultiSelectorProps> = ({
  label = 'Especialidades Médicas',
  helperText,
  specialties,
  selectedIds,
  onChange,
  organizationId,
  targetBranchIds = [],
  existingLinkedIds = [],
  enforceBranchOverlap = true,
  showPrimaryBadge = false,
  allowEmpty = true,
  emptyPlaceholder = 'Nenhuma especialidade selecionada',
  searchPlaceholder = 'Buscar especialidade por nome, código ou categoria...',
  disabled = false,
}) => {
  const [query, setQuery] = useState('');

  const specById = useMemo(() => new Map(specialties.map((s) => [s.id, s])), [specialties]);

  const selectableSpecialties = useMemo(() => {
    const filtered = specialties.filter((spec) => {
      if (enforceBranchOverlap) {
        return isSpecialtySelectableForProfessional(
          spec,
          organizationId,
          targetBranchIds,
          existingLinkedIds
        );
      }
      const isAlreadyLinked = existingLinkedIds.includes(spec.id) || selectedIds.includes(spec.id);
      if (spec.isActive === false && !isAlreadyLinked) return false;
      return isSpecialtyVisibleToOrgAndBranch(spec, organizationId, undefined, targetBranchIds);
    });

    const q = query.trim().toLowerCase();
    const searched = q
      ? filtered.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            (s.code || '').toLowerCase().includes(q) ||
            (s.category || '').toLowerCase().includes(q)
        )
      : filtered;

    return [...searched].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [
    specialties,
    enforceBranchOverlap,
    organizationId,
    targetBranchIds,
    existingLinkedIds,
    selectedIds,
    query,
  ]);

  const selectedItems = useMemo(
    () =>
      selectedIds.map((id) => ({
        id,
        spec: specById.get(id),
      })),
    [selectedIds, specById]
  );

  const toggleSelection = (id: string) => {
    if (disabled) return;
    if (selectedIds.includes(id)) {
      if (!allowEmpty && selectedIds.length <= 1) return;
      onChange(selectedIds.filter((x) => x !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  const promoteToPrimary = (id: string) => {
    if (disabled || !selectedIds.includes(id)) return;
    onChange([id, ...selectedIds.filter((x) => x !== id)]);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-semibold text-slate-700">{label}</label>
        <span className="text-[11px] font-medium text-slate-500 tabular-nums">
          {selectedIds.length} selecionada{selectedIds.length === 1 ? '' : 's'}
        </span>
      </div>

      {helperText && <p className="text-[11px] text-slate-500 leading-snug">{helperText}</p>}

      {/* Selected chips */}
      <div className="min-h-[40px] p-2 rounded-lg border border-slate-200 bg-slate-50/70 flex flex-wrap gap-1.5 items-center">
        {selectedItems.length === 0 ? (
          <span className="text-[11px] text-slate-400 px-1">{emptyPlaceholder}</span>
        ) : (
          selectedItems.map(({ id, spec }, index) => {
            const isPrimary = showPrimaryBadge && index === 0;
            const isInactive = spec?.isActive === false;
            return (
              <span
                key={id}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
                  isInactive
                    ? 'bg-amber-50 text-amber-900 border-amber-200'
                    : isPrimary
                    ? 'bg-sky-50 text-sky-900 border-sky-200'
                    : 'bg-white text-slate-800 border-slate-200'
                }`}
              >
                {showPrimaryBadge && selectedItems.length > 1 && !isPrimary && !disabled && (
                  <button
                    type="button"
                    onClick={() => promoteToPrimary(id)}
                    title="Definir como especialidade principal"
                    className="text-slate-400 hover:text-sky-600 transition"
                  >
                    <Star className="w-3 h-3" />
                  </button>
                )}
                {isPrimary && (
                  <span
                    className="text-[10px] font-bold text-sky-700 uppercase tracking-wide"
                    title="Especialidade principal para exibição resumida"
                  >
                    Principal ·
                  </span>
                )}
                <span>{spec?.name || 'Especialidade vinculada'}</span>
                {isInactive && (
                  <span className="text-[10px] text-amber-700 font-medium">
                    [Inativa — histórico]
                  </span>
                )}
                {!disabled && (allowEmpty || selectedItems.length > 1) && (
                  <button
                    type="button"
                    onClick={() => toggleSelection(id)}
                    aria-label={`Remover ${spec?.name || 'especialidade'}`}
                    className="text-slate-400 hover:text-rose-600 transition"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            );
          })
        )}
      </div>

      {/* Searchable dropdown list */}
      <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
        <div className="relative border-b border-slate-200 bg-slate-50/50">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            disabled={disabled}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full pl-8 pr-8 py-1.5 text-xs bg-transparent focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Limpar busca de especialidades"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="max-h-44 overflow-y-auto divide-y divide-slate-100">
          {selectableSpecialties.length === 0 ? (
            <div className="p-3 text-center text-[11px] text-slate-500">
              {query.trim()
                ? 'Nenhuma especialidade compatível encontrada para este termo.'
                : 'Nenhuma especialidade disponível para as filiais selecionadas.'}
            </div>
          ) : (
            selectableSpecialties.map((spec) => {
              const isSelected = selectedIds.includes(spec.id);
              const isInactive = spec.isActive === false;
              const originLabel = spec.isGlobalCatalog ? 'Catálogo padrão' : 'Personalizada';
              const classLabel =
                spec.classification === 'practice_area'
                  ? 'Área de atuação'
                  : spec.classification === 'custom'
                  ? 'Personalizada'
                  : CLASSIFICATION_LABELS.specialty;

              return (
                <button
                  key={spec.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggleSelection(spec.id)}
                  className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition ${
                    isSelected
                      ? 'bg-sky-50/70 text-sky-950 font-semibold'
                      : 'hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="truncate">{spec.name}</span>
                      {spec.code && (
                        <span className="text-[10px] font-mono text-slate-400">{spec.code}</span>
                      )}
                      {isInactive && (
                        <span className="text-[10px] text-amber-700 font-semibold">
                          (Inativa — histórico)
                        </span>
                      )}
                    </div>
                    <span className="block text-[10px] text-slate-400 font-normal truncate">
                      {originLabel} · {spec.category || classLabel}
                      {!spec.isGlobalCatalog && spec.branchScope === 'specific_branches'
                        ? ` · ${spec.branchIds?.length || 0} filial(is)`
                        : ''}
                    </span>
                  </div>

                  <span
                    className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                      isSelected
                        ? 'bg-sky-600 border-sky-600 text-white'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {isSelected && <Check className="w-3 h-3" />}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
