import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Organization, Clinic, Branch, Plan, ResolvedTenantContext } from '../types';
import { StorageService } from '../services/storage';
import { DomainResolver } from '../services/domainResolver';
import { computeTrialLicenseState, TrialLicenseState } from '../services/saasCommercialUtils';
import { CLINIC_TENANT_SYNC_CHANNEL, ClinicIdentityBroadcastPayload } from '../services/clinicBrandingService';
import { getSupabase } from '../services/supabaseClient';

interface TenantContextType {
  organization: Organization;
  clinic: Clinic;
  branches: Branch[];
  plans: Plan[];
  activeBranchId: string; // 'all' or specific branch ID
  activeBranch: Branch | null;
  tenantContext: ResolvedTenantContext;
  licenseState: TrialLicenseState;
  setActiveBranchId: (id: string) => void;
  updateClinic: (data: Partial<Clinic>) => void;
  updateOrganization: (data: Partial<Organization>) => void;
  refreshData: () => void;
  refreshClinicFromCloud: () => Promise<void>;
}

export const TenantContext = createContext<TenantContextType | undefined>(undefined);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const TenantProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [organization, setOrganization] = useState<Organization>(StorageService.getOrganization());
  const [clinic, setClinic] = useState<Clinic>(StorageService.getClinic());
  const [branches, setBranches] = useState<Branch[]>(StorageService.getBranches());
  const [plans, setPlans] = useState<Plan[]>(StorageService.getPlans());
  const [activeBranchId, setActiveBranchIdState] = useState<string>(StorageService.getActiveBranchId());
  const [tenantContext, setTenantContext] = useState<ResolvedTenantContext>(DomainResolver.resolveTenant());

  const refreshData = useCallback(() => {
    setOrganization(StorageService.getOrganization());
    setClinic(StorageService.getClinic());
    setBranches(StorageService.getBranches());
    setPlans(StorageService.getPlans());
    setActiveBranchIdState(StorageService.getActiveBranchId());
    setTenantContext(DomainResolver.resolveTenant());
  }, []);

  const refreshClinicFromCloud = useCallback(async () => {
    const currentOrg = StorageService.getOrganization();
    const currentClinic = StorageService.getClinic();
    const orgId = currentClinic.organizationId || currentOrg.id;
    if (orgId && UUID_REGEX.test(orgId)) {
      await StorageService.hydrateClinicCoreCatalogFromCloud(orgId);
    } else if (currentOrg.slug) {
      await StorageService.fetchClinicFromCloud({ slug: currentOrg.slug });
    }
    refreshData();
  }, [refreshData]);

  useEffect(() => {
    if (typeof window !== 'undefined' && import.meta.env.PROD) {
      localStorage.removeItem('medsync_is_logged_in');
    }

    const handleCrossTabStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === 'medsync_clinic' ||
        event.key === 'medsync_org' ||
        event.key === 'medsync_branches' ||
        event.key === 'medsync_website' ||
        event.key === 'medsync_active_branch' ||
        event.key === 'medsync_saas_plans'
      ) {
        refreshData();
      }
    };

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(CLINIC_TENANT_SYNC_CHANNEL);
        channel.onmessage = (event: MessageEvent<ClinicIdentityBroadcastPayload>) => {
          const payload = event.data;
          if (!payload || payload.type !== 'clinic_identity_updated') return;
          const activeOrgId = StorageService.getOrganization().id;
          if (!payload.organizationId || !activeOrgId || payload.organizationId === activeOrgId) {
            void refreshClinicFromCloud();
          }
        };
      }
    } catch {
      // BroadcastChannel não suportado neste contexto
    }

    window.addEventListener('medsync_storage_update', refreshData);
    window.addEventListener('medsync-clinic-updated', refreshData);
    window.addEventListener('medsync-website-updated', refreshData);
    window.addEventListener('medsync-plans-updated', refreshData);
    window.addEventListener('medsync_domain_simulation_changed', refreshData);
    window.addEventListener('popstate', refreshData);
    window.addEventListener('storage', handleCrossTabStorage);

    return () => {
      window.removeEventListener('medsync_storage_update', refreshData);
      window.removeEventListener('medsync-clinic-updated', refreshData);
      window.removeEventListener('medsync-website-updated', refreshData);
      window.removeEventListener('medsync-plans-updated', refreshData);
      window.removeEventListener('medsync_domain_simulation_changed', refreshData);
      window.removeEventListener('popstate', refreshData);
      window.removeEventListener('storage', handleCrossTabStorage);
      if (channel) {
        channel.close();
      }
    };
  }, [refreshData, refreshClinicFromCloud]);

  // Sincronização em tempo real com Supabase para alterações em clinics / branches da organização ativa
  useEffect(() => {
    const supabase = getSupabase();
    const orgId = organization.id;
    if (!supabase || !orgId || !UUID_REGEX.test(orgId)) {
      return;
    }

    const realtimeChannel = supabase
      .channel(`tenant-identity-sync-${orgId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'clinics',
          filter: `organization_id=eq.${orgId}`,
        },
        () => {
          void refreshClinicFromCloud();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'branches',
          filter: `organization_id=eq.${orgId}`,
        },
        () => {
          void refreshClinicFromCloud();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(realtimeChannel);
    };
  }, [organization.id, refreshClinicFromCloud]);

  const setActiveBranchId = (id: string) => {
    StorageService.setActiveBranchId(id);
    setActiveBranchIdState(id);
  };

  const updateClinic = (data: Partial<Clinic>) => {
    const updated = StorageService.updateClinic(data);
    setClinic(updated);
  };

  const updateOrganization = (data: Partial<Organization>) => {
    const updated = StorageService.updateOrganization(data);
    setOrganization(updated);
  };

  const activeBranch = activeBranchId === 'all'
    ? null
    : branches.find(b => b.id === activeBranchId) || null;

  const licenseState = useMemo(() => computeTrialLicenseState(organization), [organization]);

  return (
    <TenantContext.Provider
      value={{
        organization,
        clinic,
        branches,
        plans,
        activeBranchId,
        activeBranch,
        tenantContext,
        licenseState,
        setActiveBranchId,
        updateClinic,
        updateOrganization,
        refreshData,
        refreshClinicFromCloud,
      }}
    >
      {children}
    </TenantContext.Provider>
  );
};

export function useTenant() {
  const context = useContext(TenantContext);
  if (!context) {
    throw new Error('useTenant must be used within a TenantProvider');
  }
  return context;
}

export function useOptionalTenant() {
  return useContext(TenantContext);
}
