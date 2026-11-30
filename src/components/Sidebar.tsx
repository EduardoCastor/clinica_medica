import React from 'react';
import { 
  LayoutDashboard, 
  CalendarDays, 
  Megaphone,
  Users, 
  FileText, 
  MessageSquare, 
  DollarSign, 
  UserCog, 
  Building2, 
  Globe,
  Clock
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useTenant } from '../contexts/TenantContext';
import { StorageService } from '../services/storage';
import { ClinicBrandLogo, CLINIC_OFFICIAL_DATA, isNewtonMurebTenant } from './ClinicBrandLogo';

export type ClinicTab = 
  | 'dashboard'
  | 'appointments'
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
}

export const Sidebar: React.FC<SidebarProps> = ({ activeTab, onTabChange }) => {
  const { canViewMenu } = useAuth();
  const { organization, clinic, branches } = useTenant();
  const isMureb = isNewtonMurebTenant(organization, clinic);
  const hqBranch = branches.find((b) => b.isHeadquarters) || branches[0];
  const professionals = StorageService.getProfessionals().filter((p) => p.isActive);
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
      icon: <LayoutDashboard className="w-4 h-4" />,
      visible: canViewMenu('dashboard'),
    },
    {
      id: 'appointments',
      label: 'Agenda de Consultas',
      icon: <CalendarDays className="w-4 h-4" />,
      badge: 'Prioritário',
      visible: canViewMenu('appointments'),
    },
    {
      id: 'call_panel',
      label: 'Painel de Chamada',
      icon: <Megaphone className="w-4 h-4" />,
      badge: 'TV / Fila',
      visible: canViewMenu('call_panel'),
    },
    {
      id: 'patients',
      label: 'Gestão de Pacientes',
      icon: <Users className="w-4 h-4" />,
      visible: canViewMenu('patients'),
    },
    {
      id: 'medical_records',
      label: 'Prontuário Eletrônico',
      icon: <FileText className="w-4 h-4" />,
      visible: canViewMenu('medical_records'),
    },
    {
      id: 'communication',
      label: 'Central WhatsApp',
      icon: <MessageSquare className="w-4 h-4" />,
      badge: 'Automações',
      visible: canViewMenu('communication'),
    },
    {
      id: 'financial',
      label: 'Módulo Financeiro',
      icon: <DollarSign className="w-4 h-4" />,
      visible: canViewMenu('financial'),
    },
    {
      id: 'users',
      label: 'Equipe & Permissões',
      icon: <UserCog className="w-4 h-4" />,
      visible: canViewMenu('users'),
    },
    {
      id: 'settings',
      label: 'Clínica & Filiais',
      icon: <Building2 className="w-4 h-4" />,
      visible: canViewMenu('settings'),
    },
    {
      id: 'website_builder',
      label: 'Site Institucional',
      icon: <Globe className="w-4 h-4" />,
      badge: '5 Cores',
      visible: canViewMenu('website_builder'),
    },
  ];

  return (
    <aside className="w-64 bg-white border-r border-slate-200 shrink-0 hidden md:flex flex-col justify-between min-h-[calc(100vh-4rem)] print:hidden">
      <div className="p-4 space-y-6">
        
        {/* Navigation Section */}
        <div>
          <div className="px-3 pb-2 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
            Menu Operacional
          </div>
          <nav className="space-y-1">
            {navItems.filter(item => item.visible).map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onTabChange(item.id)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                    isActive
                      ? 'bg-sky-50 text-sky-700 font-bold border border-sky-100 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className={isActive ? 'text-sky-600' : 'text-slate-400'}>
                      {item.icon}
                    </span>
                    <span>{item.label}</span>
                  </div>
                  {item.badge && (
                    <span className="text-[10px] font-medium text-slate-400">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Clinic Identity Card (strictly isolated per tenant) */}
        {isMureb ? (
          <div
            className="p-3.5 rounded-2xl border border-[#D4AF37]/35 text-xs space-y-2.5 shadow-sm"
            style={{
              backgroundImage:
                'linear-gradient(145deg, #1E2024 0%, #2A2D32 55%, #17191C 100%)',
            }}
          >
            <ClinicBrandLogo variant="dark" layout="horizontal" size="sm" />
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
          </div>
        ) : (
          <div className="p-3.5 rounded-2xl border border-slate-800 bg-slate-900 text-xs space-y-2.5 shadow-sm">
            <ClinicBrandLogo variant="dark" layout="horizontal" size="sm" />
            <div className="pt-2 border-t border-slate-800 text-[10px] text-slate-300 space-y-0.5 leading-snug">
              {clinic.documentNumber && (
                <p className="font-semibold text-sky-300 font-mono">
                  CNPJ {clinic.documentNumber}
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
          </div>
        )}
      </div>

      {/* Footer System Indicator */}
      <div className="p-4 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
        <span className="flex items-center gap-1.5">
          <Clock className="w-3 h-3 text-emerald-600" />
          <span>Sincronizado</span>
        </span>
        <span className="font-mono text-[10px] text-slate-400">v1.0-prod</span>
      </div>
    </aside>
  );
};
