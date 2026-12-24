import React from 'react';
import { AlertTriangle, Clock, Plus, Trash2 } from 'lucide-react';
import { Branch } from '../types';

export interface EditableSchedulePeriod {
  localKey: string;
  id?: string;
  dayOfWeek: number;
  branchId: string | null;
  startTime: string;
  endTime: string;
  breakStartTime: string;
  breakEndTime: string;
  slotIntervalMinutes: string;
  isActive: boolean;
}

const ORDERED_WEEKDAYS: Array<{ dayOfWeek: number; label: string; short: string }> = [
  { dayOfWeek: 1, label: 'Segunda-feira', short: 'Seg' },
  { dayOfWeek: 2, label: 'Terça-feira', short: 'Ter' },
  { dayOfWeek: 3, label: 'Quarta-feira', short: 'Qua' },
  { dayOfWeek: 4, label: 'Quinta-feira', short: 'Qui' },
  { dayOfWeek: 5, label: 'Sexta-feira', short: 'Sex' },
  { dayOfWeek: 6, label: 'Sábado', short: 'Sáb' },
  { dayOfWeek: 0, label: 'Domingo', short: 'Dom' },
];

export const makeScheduleLocalKey = () =>
  `sched_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

interface ProfessionalScheduleEditorProps {
  periods: EditableSchedulePeriod[];
  onChange: (next: EditableSchedulePeriod[]) => void;
  branches: Branch[];
  defaultBranchId?: string | null;
  isLoading?: boolean;
  errorMessage?: string | null;
}

export const ProfessionalScheduleEditor: React.FC<ProfessionalScheduleEditorProps> = ({
  periods,
  onChange,
  branches,
  defaultBranchId = null,
  isLoading = false,
  errorMessage,
}) => {
  const activeCount = periods.filter((p) => p.isActive).length;

  const updatePeriod = (
    localKey: string,
    patch: Partial<EditableSchedulePeriod>
  ) => {
    onChange(
      periods.map((item) => (item.localKey === localKey ? { ...item, ...patch } : item))
    );
  };

  const removePeriod = (localKey: string) => {
    onChange(periods.filter((item) => item.localKey !== localKey));
  };

  const addPeriodForDay = (dayOfWeek: number) => {
    const existingForDay = periods.filter((p) => p.dayOfWeek === dayOfWeek);
    const hasMorning = existingForDay.some((p) => p.endTime <= '13:00');
    const nextStart = existingForDay.length === 0 ? '08:00' : hasMorning ? '14:00' : '18:00';
    const nextEnd = existingForDay.length === 0 ? '18:00' : hasMorning ? '18:00' : '21:00';
    onChange([
      ...periods,
      {
        localKey: makeScheduleLocalKey(),
        dayOfWeek,
        branchId: defaultBranchId || null,
        startTime: nextStart,
        endTime: nextEnd,
        breakStartTime: existingForDay.length === 0 ? '12:00' : '',
        breakEndTime: existingForDay.length === 0 ? '13:30' : '',
        slotIntervalMinutes: '',
        isActive: true,
      },
    ]);
  };

  const handleToggleDay = (dayOfWeek: number, enabled: boolean) => {
    const dayItems = periods.filter((p) => p.dayOfWeek === dayOfWeek);
    if (enabled) {
      if (dayItems.length === 0) {
        addPeriodForDay(dayOfWeek);
      } else {
        onChange(
          periods.map((item) =>
            item.dayOfWeek === dayOfWeek ? { ...item, isActive: true } : item
          )
        );
      }
    } else {
      onChange(
        periods.map((item) =>
          item.dayOfWeek === dayOfWeek ? { ...item, isActive: false } : item
        )
      );
    }
  };

  const handleApplyWeekdaysPreset = () => {
    const keptOtherDays = periods.filter((p) => p.dayOfWeek === 0 || p.dayOfWeek === 6);
    const weekdayPreset: EditableSchedulePeriod[] = [1, 2, 3, 4, 5].map((dayOfWeek) => {
      const existing = periods.find((p) => p.dayOfWeek === dayOfWeek && p.id);
      return {
        localKey: existing?.localKey || makeScheduleLocalKey(),
        id: existing?.id,
        dayOfWeek,
        branchId: existing?.branchId ?? (defaultBranchId || null),
        startTime: '08:00',
        endTime: '18:00',
        breakStartTime: '12:00',
        breakEndTime: '13:30',
        slotIntervalMinutes: existing?.slotIntervalMinutes || '',
        isActive: true,
      };
    });
    onChange([...weekdayPreset, ...keptOtherDays]);
  };

  const handleClearAll = () => {
    onChange([]);
  };

  return (
    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 font-bold text-slate-900">
            <Clock className="w-4 h-4 text-sky-600" />
            <span>Dias e horários de trabalho (America/Sao_Paulo)</span>
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Defina manualmente os dias, turnos e intervalos do profissional. Não existe horário padrão automático.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleApplyWeekdaysPreset}
            className="px-2 py-1 text-[10px] font-semibold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-md transition"
          >
            Preencher seg–sex (08:00–18:00)
          </button>
          {periods.length > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              className="px-2 py-1 text-[10px] font-semibold text-slate-600 bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition"
            >
              Limpar dias
            </button>
          )}
        </div>
      </div>

      {errorMessage && (
        <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-800 flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {isLoading ? (
        <p className="text-[11px] text-slate-500 py-2">Carregando regras de expediente...</p>
      ) : (
        <>
          {activeCount === 0 && (
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Nenhum dia ativo configurado. Enquanto não houver expediente salvo, a agenda exibirá{' '}
                <strong>“Profissional sem agenda aberta para o período desejado”</strong>.
              </span>
            </div>
          )}

          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {ORDERED_WEEKDAYS.map(({ dayOfWeek, label }) => {
              const dayPeriods = periods.filter((p) => p.dayOfWeek === dayOfWeek);
              const isDayEnabled = dayPeriods.some((p) => p.isActive);

              return (
                <div
                  key={dayOfWeek}
                  className={`p-2.5 rounded-lg border transition ${
                    isDayEnabled
                      ? 'bg-white border-sky-200'
                      : 'bg-slate-100/70 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={isDayEnabled}
                        onChange={(e) => handleToggleDay(dayOfWeek, e.target.checked)}
                        className="rounded text-sky-600 focus:ring-sky-500"
                      />
                      <span
                        className={`text-xs font-bold ${
                          isDayEnabled ? 'text-slate-900' : 'text-slate-500'
                        }`}
                      >
                        {label}
                      </span>
                    </label>

                    <button
                      type="button"
                      onClick={() => addPeriodForDay(dayOfWeek)}
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-sky-700 hover:text-sky-900 px-1.5 py-0.5 rounded hover:bg-sky-50"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Período</span>
                    </button>
                  </div>

                  {dayPeriods.length > 0 && (
                    <div className="mt-2 space-y-2">
                      {dayPeriods.map((period) => (
                        <div
                          key={period.localKey}
                          className={`grid grid-cols-2 sm:grid-cols-12 gap-1.5 items-end text-[11px] ${
                            period.isActive ? '' : 'opacity-50'
                          }`}
                        >
                          <div className="sm:col-span-2">
                            <span className="block text-[10px] text-slate-500 mb-0.5">Início</span>
                            <input
                              type="time"
                              value={period.startTime}
                              onChange={(e) =>
                                updatePeriod(period.localKey, { startTime: e.target.value })
                              }
                              className="w-full px-1.5 py-1 border border-slate-300 rounded bg-white font-mono"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <span className="block text-[10px] text-slate-500 mb-0.5">Fim</span>
                            <input
                              type="time"
                              value={period.endTime}
                              onChange={(e) =>
                                updatePeriod(period.localKey, { endTime: e.target.value })
                              }
                              className="w-full px-1.5 py-1 border border-slate-300 rounded bg-white font-mono"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <span className="block text-[10px] text-slate-500 mb-0.5">
                              Pausa iníc.
                            </span>
                            <input
                              type="time"
                              value={period.breakStartTime}
                              onChange={(e) =>
                                updatePeriod(period.localKey, {
                                  breakStartTime: e.target.value,
                                })
                              }
                              className="w-full px-1.5 py-1 border border-slate-300 rounded bg-white font-mono"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <span className="block text-[10px] text-slate-500 mb-0.5">
                              Pausa fim
                            </span>
                            <input
                              type="time"
                              value={period.breakEndTime}
                              onChange={(e) =>
                                updatePeriod(period.localKey, {
                                  breakEndTime: e.target.value,
                                })
                              }
                              className="w-full px-1.5 py-1 border border-slate-300 rounded bg-white font-mono"
                            />
                          </div>
                          {branches.length > 1 ? (
                            <div className="col-span-2 sm:col-span-3">
                              <span className="block text-[10px] text-slate-500 mb-0.5">
                                Filial
                              </span>
                              <select
                                value={period.branchId || ''}
                                onChange={(e) =>
                                  updatePeriod(period.localKey, {
                                    branchId: e.target.value || null,
                                  })
                                }
                                className="w-full px-1.5 py-1 border border-slate-300 rounded bg-white"
                              >
                                <option value="">Todas</option>
                                {branches.map((b) => (
                                  <option key={b.id} value={b.id}>
                                    {b.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          ) : (
                            <div className="col-span-1 sm:col-span-3">
                              <span className="block text-[10px] text-slate-500 mb-0.5">
                                Intervalo (min)
                              </span>
                              <input
                                type="number"
                                min={5}
                                max={120}
                                placeholder="Auto"
                                value={period.slotIntervalMinutes}
                                onChange={(e) =>
                                  updatePeriod(period.localKey, {
                                    slotIntervalMinutes: e.target.value,
                                  })
                                }
                                className="w-full px-1.5 py-1 border border-slate-300 rounded bg-white font-mono"
                              />
                            </div>
                          )}
                          <div className="sm:col-span-1 flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => removePeriod(period.localKey)}
                              title="Remover período"
                              className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
