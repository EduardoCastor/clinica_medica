import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Loader2, Search, X } from 'lucide-react';
import {
  PatientSearchOption,
  buildPatientSubtitle,
  dedupePatientOptions,
  filterPatientSearchOptions,
  formatPatientOptionPrimaryLabel,
} from '../services/patientSearch';

export type PatientAutocompleteSubtitleMode = 'full' | 'phone' | 'cpf' | 'none';

export interface PatientAutocompleteProps {
  options: readonly PatientSearchOption[];
  value: string;
  onChange: (patientId: string, option?: PatientSearchOption) => void;
  /** Guarda defensiva extra contra mistura de pacientes entre clínicas. */
  organizationId?: string;
  placeholder?: string;
  /** Opção fixa opcional de valor vazio/filtro (ex.: "Sem vínculo / Avulso" ou "Todos os Pacientes"). */
  emptyOption?: { value: string; label: string };
  emptyListMessage?: string;
  noResultsMessage?: string;
  loading?: boolean;
  disabled?: boolean;
  required?: boolean;
  allowClear?: boolean;
  clearValue?: string;
  /**
   * Quando verdadeiro (ex.: Prontuário Eletrônico), limpar ou apagar o texto permite
   * pesquisar outro paciente sem descarregar o prontuário ativo até que um novo seja selecionado.
   */
  preserveSelectionOnEmptyClear?: boolean;
  maxResults?: number;
  subtitleMode?: PatientAutocompleteSubtitleMode;
  accent?: 'sky' | 'emerald';
  size?: 'sm' | 'md';
  id?: string;
  name?: string;
  ariaLabel?: string;
  className?: string;
  inputClassName?: string;
  /** Busca remota opcional (com debounce) para bases muito grandes. */
  onRemoteSearch?: (query: string) => Promise<PatientSearchOption[]>;
  remoteSearchMinLength?: number;
  remoteSearchThreshold?: number;
}

interface DropdownPosition {
  top: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

type RenderEntry =
  | { kind: 'empty'; id: string; label: string }
  | { kind: 'patient'; id: string; option: PatientSearchOption };

const DEFAULT_MAX_RESULTS = 60;
const REMOTE_DEBOUNCE_MS = 250;

export const PatientAutocomplete: React.FC<PatientAutocompleteProps> = ({
  options,
  value,
  onChange,
  organizationId,
  placeholder = 'Digite o nome do paciente para buscar...',
  emptyOption,
  emptyListMessage = 'Nenhum paciente disponível.',
  noResultsMessage = 'Nenhum paciente encontrado para esta busca.',
  loading = false,
  disabled = false,
  required = false,
  allowClear = true,
  clearValue = '',
  preserveSelectionOnEmptyClear = false,
  maxResults = DEFAULT_MAX_RESULTS,
  subtitleMode = 'full',
  accent = 'sky',
  size = 'md',
  id,
  name,
  ariaLabel,
  className = '',
  inputClassName = '',
  onRemoteSearch,
  remoteSearchMinLength = 2,
  remoteSearchThreshold = 500,
}) => {
  const reactId = useId();
  const inputId = id || `patient-autocomplete-${reactId}`;
  const listboxId = `${inputId}-listbox`;

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const remoteSeqRef = useRef(0);
  const skipBlurResetRef = useRef(false);

  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [remoteOptions, setRemoteOptions] = useState<PatientSearchOption[]>([]);
  const [isRemoteSearching, setIsRemoteSearching] = useState(false);
  const [dropdownPos, setDropdownPos] = useState<DropdownPosition | null>(null);

  // Merge opções locais e eventuais resultados remotos mantendo isolamento por clínica e dedup por ID
  const mergedOptions = useMemo(() => {
    const combined = remoteOptions.length > 0 ? [...options, ...remoteOptions] : options;
    const tenantSafe = organizationId
      ? combined.filter((opt) => !opt.organizationId || opt.organizationId === organizationId)
      : combined;
    return dedupePatientOptions(tenantSafe);
  }, [options, remoteOptions, organizationId]);

  const selectedOption = useMemo(() => {
    if (!value || (emptyOption && value === emptyOption.value)) return undefined;
    return mergedOptions.find((opt) => opt.id === value);
  }, [mergedOptions, value, emptyOption]);

  const selectedDisplayText = useMemo(() => {
    if (emptyOption && value === emptyOption.value) {
      return '';
    }
    if (selectedOption) {
      return formatPatientOptionPrimaryLabel(selectedOption);
    }
    return '';
  }, [selectedOption, emptyOption, value]);

  // Sincroniza o texto exibido com a seleção externa quando o usuário não está digitando
  useEffect(() => {
    if (!isTyping) {
      setSearchQuery(selectedDisplayText);
    }
  }, [selectedDisplayText, isTyping]);

  // Limpa resultados remotos se a clínica ativa mudar
  useEffect(() => {
    setRemoteOptions([]);
    remoteSeqRef.current += 1;
  }, [organizationId]);

  // Dispara busca remota debounced apenas quando configurada e aplicável ao tamanho da base
  useEffect(() => {
    if (!isOpen || !isTyping || !onRemoteSearch) return;
    const trimmed = searchQuery.trim();
    const shouldQueryRemote =
      trimmed.length >= remoteSearchMinLength &&
      (remoteSearchThreshold <= 0 || options.length >= remoteSearchThreshold);

    if (!shouldQueryRemote) {
      setIsRemoteSearching(false);
      return;
    }

    const seq = ++remoteSeqRef.current;
    setIsRemoteSearching(true);

    const timer = window.setTimeout(() => {
      void onRemoteSearch(trimmed)
        .then((rows) => {
          if (seq !== remoteSeqRef.current) return;
          const safeRows = organizationId
            ? rows.filter((r) => !r.organizationId || r.organizationId === organizationId)
            : rows;
          setRemoteOptions((prev) => dedupePatientOptions([...safeRows, ...prev]));
        })
        .catch(() => {
          // Mantém resultados locais caso a consulta remota falhe momentaneamente
        })
        .finally(() => {
          if (seq === remoteSeqRef.current) {
            setIsRemoteSearching(false);
          }
        });
    }, REMOTE_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    isOpen,
    isTyping,
    searchQuery,
    onRemoteSearch,
    remoteSearchMinLength,
    remoteSearchThreshold,
    options.length,
    organizationId,
  ]);

  const effectiveQuery = isTyping ? searchQuery : '';

  const filteredResult = useMemo(
    () =>
      filterPatientSearchOptions(mergedOptions, effectiveQuery, {
        organizationId,
        limit: maxResults,
      }),
    [mergedOptions, effectiveQuery, organizationId, maxResults]
  );

  const renderEntries = useMemo<RenderEntry[]>(() => {
    const entries: RenderEntry[] = [];
    if (emptyOption && (!effectiveQuery.trim() || emptyOption.label.toLowerCase().includes(effectiveQuery.trim().toLowerCase()))) {
      entries.push({ kind: 'empty', id: emptyOption.value, label: emptyOption.label });
    }
    for (const option of filteredResult.items) {
      entries.push({ kind: 'patient', id: option.id, option });
    }
    return entries;
  }, [emptyOption, effectiveQuery, filteredResult.items]);

  // Calcula posição fixa do dropdown para nunca ser cortado por overflow-hidden/scroll de modais
  const updateDropdownPosition = useCallback(() => {
    const anchor = containerRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
    const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
    const spaceBelow = viewportHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const placeAbove = spaceBelow < 210 && spaceAbove > spaceBelow;
    const availableSpace = Math.max(140, Math.min(280, placeAbove ? spaceAbove : spaceBelow));
    const width = Math.min(Math.max(rect.width, 240), viewportWidth - 16);
    const clampedLeft = Math.max(8, Math.min(rect.left, viewportWidth - width - 8));

    if (placeAbove) {
      setDropdownPos({
        top: 0,
        bottom: viewportHeight - rect.top + 6,
        left: clampedLeft,
        width,
        maxHeight: availableSpace,
        placement: 'top',
      });
    } else {
      setDropdownPos({
        top: rect.bottom + 6,
        left: clampedLeft,
        width,
        maxHeight: availableSpace,
        placement: 'bottom',
      });
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    updateDropdownPosition();
    const handleScrollOrResize = () => updateDropdownPosition();
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [isOpen, updateDropdownPosition, renderEntries.length]);

  // Fecha o dropdown ao clicar fora do campo ou da lista
  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (containerRef.current?.contains(target)) return;
      if (dropdownRef.current?.contains(target)) return;
      setIsOpen(false);
      setIsTyping(false);
      setSearchQuery(selectedDisplayText);
      setHighlightedIndex(-1);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
    };
  }, [isOpen, selectedDisplayText]);

  // Mantém a opção destacada visível ao navegar com setas do teclado
  useEffect(() => {
    if (!isOpen || highlightedIndex < 0) return;
    const node = optionRefs.current[highlightedIndex];
    if (node && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex, isOpen]);

  // Posiciona destaque inicial no item selecionado ou primeiro resultado
  useEffect(() => {
    if (!isOpen) {
      setHighlightedIndex(-1);
      return;
    }
    if (isTyping) {
      const firstEnabled = renderEntries.findIndex(
        (entry) => entry.kind === 'empty' || !entry.option.disabled
      );
      setHighlightedIndex(firstEnabled);
    } else {
      const currentIdx = renderEntries.findIndex((entry) => entry.id === value);
      setHighlightedIndex(currentIdx >= 0 ? currentIdx : -1);
    }
  }, [isOpen, isTyping, searchQuery, renderEntries, value]);

  const commitSelection = useCallback(
    (entry: RenderEntry) => {
      if (entry.kind === 'patient' && entry.option.disabled) return;
      skipBlurResetRef.current = true;
      if (entry.kind === 'empty') {
        onChange(entry.id, undefined);
        setSearchQuery('');
      } else {
        onChange(entry.option.id, entry.option);
        setSearchQuery(formatPatientOptionPrimaryLabel(entry.option));
      }
      setIsTyping(false);
      setIsOpen(false);
      setHighlightedIndex(-1);
      window.setTimeout(() => {
        skipBlurResetRef.current = false;
      }, 0);
    },
    [onChange]
  );

  const handleClear = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (disabled) return;
      setSearchQuery('');
      setIsTyping(true);
      setIsOpen(true);
      if (!preserveSelectionOnEmptyClear) {
        onChange(clearValue, undefined);
      }
      inputRef.current?.focus();
    },
    [disabled, preserveSelectionOnEmptyClear, onChange, clearValue]
  );

  const handleInputFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    if (disabled) return;
    setIsOpen(true);
    updateDropdownPosition();
    // Seleciona o texto existente para que digitar substitua imediatamente sem exigir backspace
    if (!isTyping && e.target.value) {
      e.target.select();
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextValue = e.target.value;
    setSearchQuery(nextValue);
    setIsTyping(true);
    setIsOpen(true);
    if (!nextValue.trim() && !preserveSelectionOnEmptyClear) {
      onChange(clearValue, undefined);
    }
  };

  const handleInputBlur = () => {
    if (skipBlurResetRef.current) return;
    // Fecha e restaura o rótulo correspondente ao ID real selecionado (evita texto livre desvinculado)
    window.setTimeout(() => {
      const activeEl = document.activeElement;
      if (
        (activeEl && containerRef.current?.contains(activeEl)) ||
        (activeEl && dropdownRef.current?.contains(activeEl))
      ) {
        return;
      }
      setIsOpen(false);
      setIsTyping(false);
      setSearchQuery(selectedDisplayText);
      setHighlightedIndex(-1);
    }, 120);
  };

  const findNextEnabledIndex = (start: number, direction: 1 | -1): number => {
    if (renderEntries.length === 0) return -1;
    let idx = start;
    for (let step = 0; step < renderEntries.length; step++) {
      idx = (idx + direction + renderEntries.length) % renderEntries.length;
      const entry = renderEntries[idx];
      if (entry.kind === 'empty' || !entry.option.disabled) {
        return idx;
      }
    }
    return -1;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      setHighlightedIndex((prev) => findNextEnabledIndex(prev, 1));
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      setHighlightedIndex((prev) =>
        findNextEnabledIndex(prev < 0 ? 0 : prev, -1)
      );
      return;
    }

    if (e.key === 'Enter') {
      if (isOpen) {
        e.preventDefault();
        const candidate =
          highlightedIndex >= 0 ? renderEntries[highlightedIndex] : undefined;
        if (candidate && (candidate.kind === 'empty' || !candidate.option.disabled)) {
          commitSelection(candidate);
        }
      }
      return;
    }

    if (e.key === 'Escape') {
      if (isOpen || isTyping) {
        e.preventDefault();
        e.stopPropagation();
        setIsOpen(false);
        setIsTyping(false);
        setSearchQuery(selectedDisplayText);
        setHighlightedIndex(-1);
      }
      return;
    }
  };

  const showClearButton =
    allowClear &&
    !disabled &&
    (Boolean(searchQuery) ||
      (Boolean(value) && (!emptyOption || value !== emptyOption.value)));

  const ringClass =
    accent === 'emerald'
      ? 'focus:ring-emerald-500 focus:border-emerald-500'
      : 'focus:ring-sky-500 focus:border-sky-500';
  const activeOptionBg =
    accent === 'emerald'
      ? 'bg-emerald-50 text-emerald-900'
      : 'bg-sky-50 text-sky-900';
  const selectedCheckClass =
    accent === 'emerald' ? 'text-emerald-600' : 'text-sky-600';

  const sizeInputClass =
    size === 'sm'
      ? 'py-1.5 pl-8 pr-14 text-xs rounded-lg'
      : 'py-2 pl-9 pr-14 text-xs sm:text-sm rounded-lg';

  const displayPlaceholder =
    loading && mergedOptions.length === 0
      ? 'Carregando pacientes...'
      : emptyOption && (!value || value === emptyOption.value) && !isTyping
        ? `${emptyOption.label} — clique ou digite para buscar`
        : placeholder;

  const isBusy = loading || isRemoteSearching;

  const activeDescendantId =
    isOpen && highlightedIndex >= 0 && renderEntries[highlightedIndex]
      ? `${listboxId}-opt-${highlightedIndex}`
      : undefined;

  const dropdownContent =
    isOpen && dropdownPos && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={dropdownRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel || 'Lista de pacientes'}
            style={{
              position: 'fixed',
              top: dropdownPos.placement === 'bottom' ? dropdownPos.top : undefined,
              bottom: dropdownPos.placement === 'top' ? dropdownPos.bottom : undefined,
              left: dropdownPos.left,
              width: dropdownPos.width,
              maxHeight: dropdownPos.maxHeight,
              zIndex: 9999,
            }}
            className="bg-white border border-slate-200 rounded-xl shadow-xl overflow-y-auto overscroll-contain divide-y divide-slate-100"
          >
            {isBusy && renderEntries.length === 0 ? (
              <div className="px-3.5 py-4 text-xs text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin text-sky-600 shrink-0" />
                <span>Buscando pacientes...</span>
              </div>
            ) : renderEntries.length === 0 ? (
              <div className="px-3.5 py-4 text-xs text-slate-500 text-center space-y-1">
                <p className="font-medium text-slate-600">
                  {mergedOptions.length === 0 ? emptyListMessage : noResultsMessage}
                </p>
                {isTyping && searchQuery.trim() && (
                  <p className="text-[11px] text-slate-400">
                    Nenhum cadastro corresponde a &ldquo;{searchQuery.trim()}&rdquo;.
                  </p>
                )}
              </div>
            ) : (
              <>
                {isRemoteSearching && (
                  <div className="px-3 py-1.5 bg-slate-50 text-[11px] text-slate-500 flex items-center gap-1.5 sticky top-0 z-10 border-b border-slate-100">
                    <Loader2 className="w-3 h-3 animate-spin text-sky-600 shrink-0" />
                    <span>Refinando resultados na nuvem...</span>
                  </div>
                )}

                {renderEntries.map((entry, idx) => {
                  const isHighlighted = idx === highlightedIndex;
                  const isSelected = entry.id === value;

                  if (entry.kind === 'empty') {
                    return (
                      <button
                        key={`empty:${entry.id}`}
                        ref={(el) => {
                          optionRefs.current[idx] = el;
                        }}
                        id={`${listboxId}-opt-${idx}`}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() => setHighlightedIndex(idx)}
                        onClick={() => commitSelection(entry)}
                        className={`w-full text-left px-3 py-2.5 min-h-[40px] flex items-center justify-between gap-2 text-xs transition-colors ${
                          isHighlighted
                            ? activeOptionBg
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="font-medium">{entry.label}</span>
                        {isSelected && (
                          <Check className={`w-3.5 h-3.5 shrink-0 ${selectedCheckClass}`} />
                        )}
                      </button>
                    );
                  }

                  const opt = entry.option;
                  const label = formatPatientOptionPrimaryLabel(opt);
                  const subtitle = buildPatientSubtitle(opt, subtitleMode);

                  return (
                    <button
                      key={opt.id}
                      ref={(el) => {
                        optionRefs.current[idx] = el;
                      }}
                      id={`${listboxId}-opt-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      aria-disabled={Boolean(opt.disabled)}
                      disabled={Boolean(opt.disabled)}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => !opt.disabled && setHighlightedIndex(idx)}
                      onClick={() => commitSelection(entry)}
                      className={`w-full text-left px-3 py-2 min-h-[40px] flex items-center justify-between gap-2 transition-colors ${
                        opt.disabled
                          ? 'opacity-60 cursor-not-allowed bg-slate-50 text-slate-500'
                          : isHighlighted
                            ? activeOptionBg
                            : 'text-slate-900 hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold truncate">{label}</div>
                        {subtitle && (
                          <div className="text-[11px] text-slate-500 font-mono truncate mt-0.5">
                            {subtitle}
                          </div>
                        )}
                      </div>
                      {isSelected && (
                        <Check className={`w-3.5 h-3.5 shrink-0 ${selectedCheckClass}`} />
                      )}
                    </button>
                  );
                })}

                {filteredResult.truncated && (
                  <div className="px-3 py-2 bg-slate-50 text-[11px] text-slate-500 text-center">
                    Exibindo {filteredResult.items.length} de {filteredResult.totalMatches}{' '}
                    pacientes. Digite mais caracteres para refinar.
                  </div>
                )}
              </>
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={containerRef} className={`relative w-full ${className}`}>
      {/* Campo oculto para validação nativa HTML5 quando required=true */}
      {required && (
        <input
          type="text"
          name={name}
          value={value}
          onChange={() => {}}
          required
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only pointer-events-none"
        />
      )}

      <div className="relative flex items-center">
        <Search
          className={`absolute left-2.5 text-slate-400 pointer-events-none shrink-0 ${
            size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4'
          }`}
          aria-hidden="true"
        />

        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-activedescendant={activeDescendantId}
          aria-label={ariaLabel || placeholder}
          disabled={disabled}
          value={searchQuery}
          placeholder={displayPlaceholder}
          onFocus={handleInputFocus}
          onClick={() => {
            if (!disabled && !isOpen) {
              setIsOpen(true);
              updateDropdownPosition();
            }
          }}
          onChange={handleInputChange}
          onBlur={handleInputBlur}
          onKeyDown={handleKeyDown}
          className={`w-full border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors ${sizeInputClass} ${ringClass} ${inputClassName}`}
        />

        <div className="absolute right-2 flex items-center gap-0.5">
          {isBusy ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600" aria-hidden="true" />
          ) : (
            showClearButton && (
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={handleClear}
                aria-label="Limpar seleção de paciente"
                title="Limpar e buscar outro paciente"
                className="p-1 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )
          )}
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (disabled) return;
              if (isOpen) {
                setIsOpen(false);
                setIsTyping(false);
                setSearchQuery(selectedDisplayText);
              } else {
                inputRef.current?.focus();
                setIsOpen(true);
                updateDropdownPosition();
              }
            }}
            aria-label={isOpen ? 'Fechar lista de pacientes' : 'Abrir lista de pacientes'}
            className="p-1 text-slate-400 hover:text-slate-700 rounded-md disabled:opacity-50"
          >
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`}
            />
          </button>
        </div>
      </div>

      {dropdownContent}
    </div>
  );
};
