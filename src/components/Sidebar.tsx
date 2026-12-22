import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  CalendarDays,
  ClipboardList,
  Megaphone,
  Users,
  FileText,
  MessageSquare,
  DollarSign,
  UserCog,
  Building2,
  Globe,
  Clock,
  PanelLeftClose,
  PanelLeftOpen,
  Stethoscope,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTenant } from '../contexts/TenantContext';
import { StorageService } from '../services/storage';
import { Professional } from '../types';
import { ClinicBrandLogo, CLINIC_OFFICIAL_DATA, isNewtonMurebTenant } from './ClinicBrandLogo';

export type ClinicTab =
  | 'dashboard'
  | 'appointments'
  | 'services'
  | 'specialties'
  | 'call_panel'
  | 'patients'
  | 'medical_records'
  | 'communication'
  | 'financial'
  | 'users'
  | 'settings'
  | 'website_builder';

interface SidebarProps {
  activeTab: ClinicTab;
  onTabChange: (tab: ClinicTab) => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onTabChange,
  isCollapsed = false,
  onToggleCollapse,
  isMobileOpen = false,
  onCloseMobile,
}) => {
  const { canViewMenu } = useAuth();
  const { organization, clinic, branches, activeBranch } = useTenant();
  const [professionals, setProfessionals] = useState<Professional[]>(() =>
    StorageService.getProfessionals().filter((p) => p.isActive)
  );

  useEffect(() => {
    const syncProfs = () => {
      setProfessionals(StorageService.getProfessionals().filter((p) => p.isActive));
    };
    syncProfs();
    window.addEventListener('medsync_storage_update', syncProfs);
    return () => window.removeEventListener('medsync_storage_update', syncProfs);
  }, [organization.id, clinic.id]);

  const isMureb = isNewtonMurebTenant(organization, clinic);
  const hqBranch = activeBranch || branches.find((b) => b.isHeadquarters) || branches[0];
  const primaryProf = professionals[0];

  const navItems: Array<{
    id: ClinicTab;
    label: string;
    icon: React.ReactNode;
    badge?: string;
    visible: boolean;
  }> = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: <LayoutDashboard className="w-4 h-4 shrink-0" />,
      visible: canViewMenu('dashboard'),
    },
    {
      id: 'appointments',
      label: 'Agenda de Consultas',
      icon: <CalendarDays className="w-4 h-4 shrink-0" />,
      badge: 'Prioritário',
      visible: canViewMenu('appointments'),
    },
    {
      id: 'services',
      label: 'Procedimentos e Serviços',
      icon: <ClipboardList className="w-4 h-4 shrink-0" />,
      visible: canViewMenu('services'),
    },
    {
      id: 'specialties',
      label: 'Especialidades Médicas',
      icon: <Stethoscope className="w-4 h-4 shrink-0" />,
      visible: canViewMenu('specialties'),
    },
    {
      id: 'call_panel',
      label: 'Painel de Chamada',
      icon: <Megaphone className="w-4 h-4 shrink-0" />,
      badge: 'TV / Fila',
      visible: canViewMenu('call_panel'),
    },
    {
      id: 'patients',
      label: 'Gestão de Pacientes',
      icon: <Users className="w-4 h-4 shrink-0" />,
      visible: canViewMenu('patients'),
    },
    {
      id: 'medical_records',
      label: 'Prontuário Eletrônico',
      icon: <FileText className="w-4 h-4 shrink-0" />,
      visible: canViewMenu('medical_records'),
    },
    {
      id: 'communication',
      label: 'Central WhatsApp',
      icon: <MessageSquare className="w-4 h-4 shrink-0" />,
      badge: 'Automações',
      visible: canViewMenu('communication'),
    },
    {
      id: 'financial',
      label: 'Módulo Financeiro',
      icon: <DollarSign className="w-4 h-4 shrink-0" />,
      visible: canViewMenu('financial'),
    },
    {
      id: 'users',
      label: 'Equipe & Permissões',
      icon: <UserCog className="w-4 h-4 shrink-0" />,
      visible: canViewMenu('users'),
    },
    {
      id: 'settings',
      label: 'Clínica & Filiais',
      icon: <Building2 className="w-4 h-4 shrink-0" />,
      visible: canViewMenu('settings'),
    },
    {
      id: 'website_builder',
      label: 'Site Institucional',
      icon: <Globe className="w-4 h-4 shrink-0" />,
      badge: '5 Cores',
      visible: canViewMenu('website_builder'),
    },
  ];

  const renderSidebarContent = (compact: boolean, mobileMode: boolean) => (
    <div className="flex flex-col justify-between h-full">
      <div className={`${compact ? 'p-3' : 'p-4'} space-y-5`}>
        {/* Top Control Row (Collapse / Mobile Close) */}
        <div
          className={`flex items-center ${
            compact ? 'justify-center' : 'justify-between px-2'
          }`}
        >
          {!compact && (
            <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Menu Operacional
            </span>
          )}
          {mobileMode ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Fechar menu"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            onToggleCollapse && (
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-expanded={!compact}
                aria-label={compact ? 'Expandir barra lateral' : 'Recolher barra lateral'}
                title={compact ? 'Expandir barra lateral' : 'Ocultar barra lateral'}
                className="p-1.5 rounded-lg text-slate-500 hover:text-sky-700 hover:bg-sky-50 border border-slate-200/80 transition"
              >
                {compact ? (
                  <PanelLeftOpen className="w-4 h-4" />
                ) : (
                  <PanelLeftClose className="w-4 h-4" />
                )}
              </button>
            )
          )}
        </div>

        {/* Navigation Section */}
        <nav className="space-y-1">
          {navItems
            .filter((item) => item.visible)
            .map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={compact ? item.label : undefined}
                  aria-label={item.label}
                  onClick={() => {
                    onTabChange(item.id);
                    if (mobileMode) onCloseMobile?.();
                  }}
                  className={`w-full flex items-center ${
                    compact ? 'justify-center px-2 py-2.5' : 'justify-between px-3 py-2.5'
                  } rounded-xl text-xs font-semibold transition-all ${
                    isActive
                      ? 'bg-sky-50 text-sky-700 font-bold border border-sky-100 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={isActive ? 'text-sky-600' : 'text-slate-400'}>
                      {item.icon}
                    </span>
                    {!compact && <span className="truncate">{item.label}</span>}
                  </div>
                  {!compact && item.badge && (
                    <span className="text-[10px] font-medium text-slate-400 shrink-0 ml-1">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
        </nav>

        {/* Clinic Identity Card (strictly isolated per tenant) */}
        {isMureb ? (
          <div
            className={`${
              compact ? 'p-2 flex justify-center' : 'p-3 space-y-2.5'
            } rounded-2xl border border-[#D4AF37]/35 bg-[#081B33] text-xs shadow-sm`}
          >
            <ClinicBrandLogo
              variant="dark"
              layout={compact ? 'horizontal' : 'stacked'}
              shape={compact ? 'square' : 'rectangular'}
              size={compact ? 'sm' : 'lg'}
              hideText={compact}
              clinic={clinic}
              organization={organization}
              className={compact ? '' : 'w-full'}
            />
            {!compact && (
              <div className="pt-2 border-t border-[#D4AF37]/20 text-[10px] text-slate-300 space-y-0.5 leading-snug">
                <p className="font-semibold text-[#E5C158]">
                  {primaryProf?.councilNumber || CLINIC_OFFICIAL_DATA.crm}
                </p>
                <p className="truncate">
                  {clinic.institutionalBio || CLINIC_OFFICIAL_DATA.specialty}
                </p>
                <p className="text-slate-400">
                  {hqBranch?.city || CLINIC_OFFICIAL_DATA.city} -{' '}
                  {hqBranch?.state || CLINIC_OFFICIAL_DATA.state}
                  {hqBranch?.postalCode ? ` · CEP ${hqBranch.postalCode}` : ''}
                </p>
              </div>
            )}
          </div>
        ) : (
          <div
            className={`${
              compact ? 'p-2 flex justify-center' : 'p-3.5 space-y-2.5'
            } rounded-2xl border border-slate-800 bg-slate-900 text-xs shadow-sm`}
          >
            <ClinicBrandLogo
              variant="dark"
              layout="horizontal"
              shape={compact ? 'square' : 'rectangular'}
              size="sm"
              hideText={compact}
              clinic={clinic}
              organization={organization}
            />
            {!compact && (
              <div className="pt-2 border-t border-slate-800 text-[10px] text-slate-300 space-y-0.5 leading-snug">
                {(hqBranch?.documentNumber || clinic.documentNumber) && (
                  <p className="font-semibold text-sky-300 font-mono">
                    CNPJ {hqBranch?.documentNumber || clinic.documentNumber}
                  </p>
                )}
                {primaryProf?.councilNumber && (
                  <p className="font-semibold text-slate-200 truncate">
                    {primaryProf.fullName} · {primaryProf.councilNumber}
                  </p>
                )}
                {clinic.institutionalBio && (
                  <p className="truncate text-slate-400">{clinic.institutionalBio}</p>
                )}
                {(hqBranch?.city || hqBranch?.state) && (
                  <p className="text-slate-400">
                    {[hqBranch.city, hqBranch.state].filter(Boolean).join(' - ')}
                    {hqBranch.postalCode ? ` · CEP ${hqBranch.postalCode}` : ''}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer System Indicator */}
      <div
        className={`p-4 border-t border-slate-100 text-[11px] text-slate-500 flex items-center ${
          compact ? 'justify-center' : 'justify-between'
        }`}
      >
        <span className="flex items-center gap-1.5" title="Sincronizado com o servidor">
          <Clock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          {!compact && <span>Sincronizado</span>}
        </span>
        {!compact && <span className="font-mono text-[10px] text-slate-400">v1.0-prod</span>}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`${
          isCollapsed ? 'w-[76px]' : 'w-64'
        } bg-white border-r border-slate-200 shrink-0 hidden md:flex flex-col justify-between min-h-[calc(100vh-4rem)] transition-all duration-200 print:hidden`}
      >
        {renderSidebarContent(isCollapsed, false)}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex print:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-white border-r border-slate-200 h-full overflow-y-auto shadow-2xl">
            {renderSidebarContent(false, true)}
          </aside>
        </div>
      )}
    </>
  );
};
