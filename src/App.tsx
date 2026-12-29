import React, { useEffect, useMemo, useState } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { TenantProvider, useTenant } from './contexts/TenantContext';
import { Navbar } from './components/Navbar';
import { Sidebar, ClinicTab } from './components/Sidebar';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SupabaseConfigModal } from './components/SupabaseConfigModal';
import { TrialStatusBanner } from './components/TrialStatusBanner';
import { ClinicOnboardingWizard } from './components/ClinicOnboardingWizard';
import { ClinicSubscriptionModal } from './components/ClinicSubscriptionModal';

// Modules
import { ClinicDashboard } from './modules/clinic/ClinicDashboard';
import { AppointmentsModule } from './modules/appointments/AppointmentsModule';
import { ServicesModule } from './modules/services/ServicesModule';
import { SpecialtiesModule } from './modules/specialties/SpecialtiesModule';
import { CallPanelModule } from './modules/call-panel/CallPanelModule';
import { PublicAttendanceDisplayPage } from './modules/call-panel/PublicAttendanceDisplayPage';
import { PatientsModule } from './modules/patients/PatientsModule';
import { MedicalRecordsModule } from './modules/medical-records/MedicalRecordsModule';
import { CommunicationModule } from './modules/communication/CommunicationModule';
import { FinancialDeepLink, FinancialModule } from './modules/financial/FinancialModule';
import { ClinicSettings } from './modules/clinic/ClinicSettings';
import { TeamManagement } from './modules/clinic/TeamManagement';
import { WebsiteEditor } from './modules/website-builder/WebsiteEditor';
import { ClinicWebsitePreview } from './modules/website-builder/ClinicWebsitePreview';
import { PatientPortal } from './modules/patient-portal/PatientPortal';
import { LandingPage } from './modules/landing/LandingPage';
import { HelpCenterApp } from './modules/help-center/HelpCenterApp';
import { SaasAdminDashboard } from './modules/saas-admin/SaasAdminDashboard';
import { SaasAdminLoginScreen } from './modules/saas-admin/SaasAdminLoginScreen';
import { ClinicLoginScreen } from './modules/clinic/ClinicLoginScreen';
import { DomainSimulatorBanner } from './components/DomainSimulatorBanner';
import { ResetPasswordScreen } from './components/ResetPasswordScreen';
import { UnknownClinicDomainPage } from './components/UnknownClinicDomainPage';
import { DomainResolver } from './services/domainResolver';
import { isAttendanceDisplayPath } from './services/attendanceQueueUtils';
import { MENU_DEFINITIONS } from './services/rbacConfig';
import { useAttendanceAutoStartWatcher } from './hooks/useAttendanceAutoStartWatcher';
import { APP_BRAND, APP_DOMAINS } from './config/appConfig';
import { syncNexClinHeadSeo } from './services/seoHead';

import { Patient } from './types';
import { ShieldCheck, LogOut, Database, X, Lock, Loader2 } from 'lucide-react';

const MainAppContent: React.FC = () => {
  const {
    tenantContext,
    isResolvingDomain,
    organization,
    clinic,
    activeBranchId,
    licenseState,
  } = useTenant();
  const {
    isAuthenticated,
    isAuthLoading,
    isSuperAdmin,
    isPlatformSuperAdmin,
    requiresOrganizationSelection,
    noClinicLinked,
    isPasswordRecovery,
    logout,
    canViewMenu,
    canCreateInMenu,
    canEditInMenu,
    canAdminMenu,
    currentUser,
    currentRole,
  } = useAuth();

  const [activeClinicTab, setActiveClinicTab] = useState<ClinicTab>(() => {
    if (typeof window === 'undefined') return 'dashboard';
    const params = new URLSearchParams(window.location.search);
    if (params.get('gcal_tab') === 'settings' || params.has('gcal_oauth')) {
      return 'settings';
    }
    return 'dashboard';
  });
  const [isSupabaseModalOpen, setIsSupabaseModalOpen] = useState(false);
  const [targetPatientForRecord, setTargetPatientForRecord] = useState<Patient | null>(null);
  const [targetFinancialDeepLink, setTargetFinancialDeepLink] = useState<FinancialDeepLink | null>(null);
  const [isWebsitePreviewModalOpen, setIsWebsitePreviewModalOpen] = useState(false);
  const [isOnboardingWizardOpen, setIsOnboardingWizardOpen] = useState(false);
  const [isSubscriptionModalOpen, setIsSubscriptionModalOpen] = useState(false);
  const [onboardingAutoOpenedOrgId, setOnboardingAutoOpenedOrgId] = useState<string | null>(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('nexclin_sidebar_collapsed') === 'true';
  });
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const handleToggleSidebarCollapse = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        localStorage.setItem('nexclin_sidebar_collapsed', String(next));
      }
      return next;
    });
  };

  const firstAllowedTab = useMemo<ClinicTab>(() => {
    const first = MENU_DEFINITIONS.find((m) => canViewMenu(m.key));
    return (first?.key as ClinicTab) || 'dashboard';
  }, [canViewMenu]);

  useEffect(() => {
    if (isAuthenticated && !canViewMenu(activeClinicTab)) {
      setActiveClinicTab(firstAllowedTab);
    }
  }, [isAuthenticated, activeClinicTab, canViewMenu, firstAllowedTab, currentUser.id]);

  useEffect(() => {
    if (
      tenantContext.mode === 'CLINIC_APP' &&
      isAuthenticated &&
      currentRole !== 'patient' &&
      organization.id &&
      organization.onboardingCompleted === false &&
      !organization.onboardingProgress?.skipped &&
      onboardingAutoOpenedOrgId !== organization.id
    ) {
      setIsOnboardingWizardOpen(true);
      setOnboardingAutoOpenedOrgId(organization.id);
    }
  }, [
    tenantContext.mode,
    isAuthenticated,
    currentRole,
    organization.id,
    organization.onboardingCompleted,
    organization.onboardingProgress?.skipped,
    onboardingAutoOpenedOrgId,
  ]);

  const handleTabChange = (tab: ClinicTab) => {
    if (!canViewMenu(tab)) return;
    setActiveClinicTab(tab);
    setTargetPatientForRecord(null);
    if (tab !== 'financial') {
      setTargetFinancialDeepLink(null);
    }
  };

  const handleNavigateToRecord = (patient: Patient) => {
    if (!canViewMenu('medical_records')) return;
    setTargetPatientForRecord(patient);
    setActiveClinicTab('medical_records');
  };

  const handleNavigateToSchedule = (patient: Patient) => {
    if (!canViewMenu('appointments')) return;
    if (patient.isActive === false) return;
    setActiveClinicTab('appointments');
  };

  const handleOpenFinancialTransaction = (link: FinancialDeepLink) => {
    if (!canViewMenu('financial')) return;
    setTargetFinancialDeepLink(link);
    setActiveClinicTab('financial');
  };

  const currentMode = tenantContext.mode;
  const isCurrentTabAuthorized = canViewMenu(activeClinicTab);
  const isStandaloneDisplayRoute =
    typeof window !== 'undefined' &&
    isAttendanceDisplayPath(window.location.pathname, import.meta.env.BASE_URL || '/');

  const canOperateCallPanel =
    canCreateInMenu('call_panel') ||
    canEditInMenu('call_panel') ||
    canAdminMenu('call_panel');

  const isStandaloneResetPasswordRoute =
    isPasswordRecovery ||
    (typeof window !== 'undefined' && DomainResolver.isResetPasswordRoute());

  useAttendanceAutoStartWatcher({
    enabled:
      currentMode === 'CLINIC_APP' &&
      isAuthenticated &&
      !isStandaloneDisplayRoute &&
      !isStandaloneResetPasswordRoute &&
      activeClinicTab !== 'call_panel' &&
      canOperateCallPanel,
    organizationId: organization.id,
    branchId: activeBranchId,
  });

  useEffect(() => {
    if (isStandaloneDisplayRoute || isStandaloneResetPasswordRoute) {
      syncNexClinHeadSeo('CLINIC_APP');
      return;
    }
    if (isResolvingDomain) return;
    syncNexClinHeadSeo(currentMode);
  }, [currentMode, isResolvingDomain, isStandaloneDisplayRoute, isStandaloneResetPasswordRoute]);

  if (isStandaloneDisplayRoute) {
    return <PublicAttendanceDisplayPage />;
  }

  if (isStandaloneResetPasswordRoute) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
        <DomainSimulatorBanner
          tenantContext={tenantContext}
          onDomainChange={(domain) => DomainResolver.setSimulatedDomain(domain)}
        />
        <main className="flex-1 flex flex-col">
          <ResetPasswordScreen />
        </main>
        <OfflineIndicator />
      </div>
    );
  }

  if (isResolvingDomain) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
        <DomainSimulatorBanner
          tenantContext={tenantContext}
          onDomainChange={(domain) => DomainResolver.setSimulatedDomain(domain)}
        />
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="flex flex-col items-center gap-3 text-slate-600 text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-sky-600" />
            <span>Identificando domínio e carregando portal...</span>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      
      {/* Domain Simulator Banner: Automatically hidden on verified production domains */}
      <DomainSimulatorBanner
        tenantContext={tenantContext}
        onDomainChange={(domain) => DomainResolver.setSimulatedDomain(domain)}
      />

      {/* =========================================================================
          MODE 0: SITE_UNAVAILABLE (unknown, unverified, disabled, or unpublished)
          ========================================================================= */}
      {currentMode === 'SITE_UNAVAILABLE' && (
        <main className="flex-1 flex flex-col">
          <UnknownClinicDomainPage
            hostname={tenantContext.hostname}
            reason={tenantContext.unknownReason}
          />
        </main>
      )}

      {/* =========================================================================
          MODE 1: SAAS_LANDING (nexclin.com.br)
          Exclusively renders the commercial landing page for NexClin
          ========================================================================= */}
      {currentMode === 'SAAS_LANDING' && (
        <main className="flex-1 flex flex-col">
          <LandingPage
            onAccessClinic={() => DomainResolver.navigateToClinicApp()}
            onAccessSuperAdmin={() => DomainResolver.navigateToSuperAdmin()}
          />
        </main>
      )}

      {/* =========================================================================
          MODE 1.5: CENTRAL_DE_AJUDA (ajuda.nexclin.com.br)
          Public independent Help Center & product documentation
          ========================================================================= */}
      {currentMode === 'CENTRAL_DE_AJUDA' && (
        <main className="flex-1 flex flex-col">
          <HelpCenterApp />
        </main>
      )}

      {/* =========================================================================
          MODE 2: SAAS_ADMIN (admin.nexclin.com.br)
          Exclusively renders the Super Admin Login or SaasAdminDashboard
          ========================================================================= */}
      {currentMode === 'SAAS_ADMIN' && (
        <main className="flex-1 flex flex-col">
          {isAuthLoading ? (
            <div className="min-h-[85vh] flex items-center justify-center bg-slate-950 text-slate-300 text-xs gap-2">
              <Loader2 className="w-5 h-5 animate-spin text-purple-400" />
              <span>Verificando sessão autenticada...</span>
            </div>
          ) : (!isAuthenticated || !isSuperAdmin || !isPlatformSuperAdmin) ? (
            <SaasAdminLoginScreen />
          ) : (
            <div className="flex-1 flex flex-col">
              {/* SaaS Super Admin Dedicated Top Bar */}
              <header className="bg-slate-900 border-b border-purple-500/30 text-white px-4 sm:px-6 h-16 flex items-center justify-between sticky top-0 z-40">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-purple-600 rounded-xl text-white shadow-xs">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h1 className="text-sm sm:text-base font-extrabold tracking-tight">
                      {APP_BRAND.name} <span className="text-purple-400 font-semibold">Administração</span>
                    </h1>
                    <span className="text-[10px] text-slate-400 font-mono block">
                      {APP_DOMAINS.adminHost} · Gestão Multi-Tenant
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setIsSupabaseModalOpen(true)}
                    className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition border border-slate-700"
                    title="Configurar conexão na nuvem"
                  >
                    <Database className="w-4 h-4 text-emerald-400" />
                  </button>

                  <button
                    onClick={() => {
                      void logout();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:text-rose-100 hover:bg-rose-950/40 rounded-lg border border-rose-900 transition"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sair</span>
                  </button>
                </div>
              </header>

              <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto w-full flex-1">
                <SaasAdminDashboard onSimulateDomain={(d) => DomainResolver.setSimulatedDomain(d)} />
              </div>
            </div>
          )}
        </main>
      )}

      {/* =========================================================================
          MODE 3: CLINIC_APP (app.drnewtonmureb.com.br)
          Exclusively renders Clinic White-Label Login or the Operational Clinic ERP
          ========================================================================= */}
      {currentMode === 'CLINIC_APP' && (
        <main className="flex-1 flex flex-col">
          {isAuthLoading ? (
            <div className="min-h-[85vh] flex items-center justify-center bg-slate-50 text-slate-600 text-xs gap-2">
              <Loader2 className="w-5 h-5 animate-spin text-sky-600" />
              <span>Validando sessão e permissões de acesso...</span>
            </div>
          ) : (!isAuthenticated ||
            requiresOrganizationSelection ||
            noClinicLinked ||
            (currentRole === 'super_admin' && !currentUser.organizationId)) ? (
            <ClinicLoginScreen />
          ) : (
            <div className="flex-1 flex flex-col">
              {/* White-Label Clinic Topbar without cross-domain pills */}
              <Navbar
                onOpenSupabaseConfig={() => setIsSupabaseModalOpen(true)}
                onOpenWebsitePreview={() => setIsWebsitePreviewModalOpen(true)}
                onToggleMobileSidebar={() => setIsMobileSidebarOpen((v) => !v)}
              />

              <TrialStatusBanner
                organization={organization}
                licenseState={licenseState}
                onOpenUpgradeModal={() => setIsSubscriptionModalOpen(true)}
                onOpenOnboardingWizard={() => setIsOnboardingWizardOpen(true)}
              />

              <div className="flex-1 flex flex-col md:flex-row">
                <Sidebar
                  activeTab={activeClinicTab}
                  onTabChange={handleTabChange}
                  isCollapsed={isSidebarCollapsed}
                  onToggleCollapse={handleToggleSidebarCollapse}
                  isMobileOpen={isMobileSidebarOpen}
                  onCloseMobile={() => setIsMobileSidebarOpen(false)}
                />

                <section
                  className={`flex-1 min-w-0 p-4 sm:p-5 lg:p-5 xl:p-6 mx-auto w-full ${
                    activeClinicTab === 'call_panel' ? 'max-w-[1680px]' : 'max-w-7xl'
                  }`}
                >
                  {!isCurrentTabAuthorized ? (
                    <div className="max-w-lg mx-auto mt-12 p-8 bg-white rounded-2xl border border-slate-200 shadow-xs text-center space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
                        <Lock className="w-6 h-6" />
                      </div>
                      <h2 className="text-base font-bold text-slate-900">
                        Acesso não autorizado a este módulo
                      </h2>
                      <p className="text-xs text-slate-500">
                        Seu perfil ({currentUser.fullName}) não possui permissão de visualização para esta área. Solicite ao administrador da clínica caso precise de acesso.
                      </p>
                    </div>
                  ) : (
                    <>
                      {activeClinicTab === 'dashboard' && (
                        <ClinicDashboard
                          onNavigateTab={handleTabChange}
                          onNavigateToRecord={handleNavigateToRecord}
                          onOpenFinancialTransaction={handleOpenFinancialTransaction}
                        />
                      )}
                      {activeClinicTab === 'appointments' && (
                        <AppointmentsModule
                          onNavigateToRecord={handleNavigateToRecord}
                          onNavigateTab={handleTabChange}
                        />
                      )}
                      {activeClinicTab === 'services' && <ServicesModule />}
                      {activeClinicTab === 'specialties' && <SpecialtiesModule />}
                      {activeClinicTab === 'call_panel' && <CallPanelModule />}
                      {activeClinicTab === 'patients' && (
                        <PatientsModule
                          onNavigateToRecord={handleNavigateToRecord}
                          onNavigateToSchedule={handleNavigateToSchedule}
                        />
                      )}
                      {activeClinicTab === 'medical_records' && (
                        <MedicalRecordsModule initialPatient={targetPatientForRecord} />
                      )}
                      {activeClinicTab === 'communication' && (
                        <CommunicationModule />
                      )}
                      {activeClinicTab === 'financial' && (
                        <FinancialModule
                          initialDeepLink={targetFinancialDeepLink}
                          onClearDeepLink={() => setTargetFinancialDeepLink(null)}
                        />
                      )}
                      {activeClinicTab === 'users' && (
                        <TeamManagement />
                      )}
                      {activeClinicTab === 'settings' && (
                        <ClinicSettings />
                      )}
                      {activeClinicTab === 'website_builder' && (
                        <WebsiteEditor onOpenPreview={() => setIsWebsitePreviewModalOpen(true)} />
                      )}
                    </>
                  )}
                </section>
              </div>
            </div>
          )}
        </main>
      )}

      {/* =========================================================================
          MODE 4: CLINIC_WEBSITE (www.drnewtonmureb.com.br / drnewtonmureb.com.br)
          Exclusively renders the public institutional website in production mode
          ========================================================================= */}
      {currentMode === 'CLINIC_WEBSITE' && (
        <main className="flex-1 flex flex-col">
          <ClinicWebsitePreview isProduction={true} />
        </main>
      )}

      {/* =========================================================================
          MODE 5: CLINIC_BOOKING (agenda.drnewtonmureb.com.br)
          Exclusively renders the standalone n8n Online Booking Portal
          ========================================================================= */}
      {currentMode === 'CLINIC_BOOKING' && (
        <main className="flex-1 flex flex-col">
          <PatientPortal isStandaloneBooking={true} />
        </main>
      )}

      {/* Website Preview Modal when invoked inside Clinic ERP Website Builder */}
      {isWebsitePreviewModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-6xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden my-4 flex flex-col max-h-[92vh]">
            <div className="p-3 bg-slate-900 text-white flex items-center justify-between px-5">
              <span className="text-xs font-bold uppercase tracking-wider text-sky-400">
                Visualização do Site Institucional ({clinic.tradeName || clinic.legalName || organization.name || 'Clínica'})
              </span>
              <button
                onClick={() => setIsWebsitePreviewModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                title="Fechar visualização"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <ClinicWebsitePreview onBackToPanel={() => setIsWebsitePreviewModalOpen(false)} />
            </div>
          </div>
        </div>
      )}

      {/* Supabase / PostgreSQL Configuration Modal */}
      <SupabaseConfigModal
        isOpen={isSupabaseModalOpen}
        onClose={() => setIsSupabaseModalOpen(false)}
      />

      <ClinicOnboardingWizard
        isOpen={isOnboardingWizardOpen}
        organization={organization}
        onClose={() => setIsOnboardingWizardOpen(false)}
        onNavigateTab={handleTabChange}
      />

      <ClinicSubscriptionModal
        isOpen={isSubscriptionModalOpen}
        organization={organization}
        licenseState={licenseState}
        onClose={() => setIsSubscriptionModalOpen(false)}
      />

      {/* Offline Status Toast */}
      <OfflineIndicator />

    </div>
  );
};

export default function App() {
  return (
    <TenantProvider>
      <AuthProvider>
        <MainAppContent />
      </AuthProvider>
    </TenantProvider>
  );
}
