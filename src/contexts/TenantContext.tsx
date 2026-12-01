import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Organization, Clinic, Branch, Plan, ResolvedTenantContext } from '../types';
import { StorageService } from '../services/storage';
import { DomainResolver } from '../services/domainResolver';
import { computeTrialLicenseState, TrialLicenseState } from '../services/saasCommercialUtils';
import { CLINIC_TENANT_SYNC_CHANNEL, ClinicIdentityBroadcastPayload } from '../services/clinicBrandingService';
import { getSupabase, hasCloudBackend } from '../services/supabaseClient';
import {
  HostnameResolutionResult,
  resolveClinicWebsiteByHostname,
} from '../services/websiteTemplateService';

interface TenantContextType {
  organization: Organization;
  clinic: Clinic;
  branches: Branch[];
  plans: Plan[];
  activeBranchId: string; // 'all' or specific branch ID
  activeBranch: Branch | null;
  tenantContext: ResolvedTenantContext;
  isResolvingDomain: boolean;
  publicHostnameResolution: HostnameResolutionResult | null;
  licenseState: TrialLicenseState;
  setActiveBranchId: (id: string) => void;
  updateClinic: (data: Partial<Clinic>) => void;
  updateOrganization: (data: Partial<Organization>) => void;
  refreshData: () => void;
  refreshClinicFromCloud: () => Promise<void>;
  refreshPublicHostname: () => Promise<void>;
}

export const TenantContext = createContext<TenantContextType | undefined>(undefined);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const TenantProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [organization, setOrganization] = useState<Organization>(StorageService.getOrganization());
  const [clinic, setClinic] = useState<Clinic>(StorageService.getClinic());
  const [branches, setBranches] = useState<Branch[]>(StorageService.getBranches());
  const [plans, setPlans] = useState<Plan[]>(StorageService.getPlans());
  const [activeBranchId, setActiveBranchIdState] = useState<string>(StorageService.getActiveBranchId());
  const [publicHostnameResolution, setPublicHostnameResolution] =
    useState<HostnameResolutionResult | null>(null);
  const [isResolvingDomain, setIsResolvingDomain] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return hasCloudBackend() && DomainResolver.shouldResolvePublicHostname();
  });
  const [tenantContext, setTenantContext] = useState<ResolvedTenantContext>(() =>
    DomainResolver.resolveTenant()
  );

  const cloudResolutionRef = useRef<HostnameResolutionResult | null>(null);
  const lookupSeqRef = useRef(0);

  const refreshData = useCallback(() => {
    setOrganization(StorageService.getOrganization());
    setClinic(StorageService.getClinic());
    setBranches(StorageService.getBranches());
    setPlans(StorageService.getPlans());
    setActiveBranchIdState(StorageService.getActiveBranchId());
    setTenantContext(DomainResolver.resolveTenant(cloudResolutionRef.current));
  }, []);

  const refreshPublicHostname = useCallback(async () => {
    if (typeof window === 'undefined') return;
    const seq = ++lookupSeqRef.current;

    if (!hasCloudBackend() || !DomainResolver.shouldResolvePublicHostname()) {
      cloudResolutionRef.current = null;
      setPublicHostnameResolution(null);
      setIsResolvingDomain(false);
      setTenantContext(DomainResolver.resolveTenant(null));
      return;
    }

    const effectiveHost = DomainResolver.getEffectiveHostname();
    setIsResolvingDomain(true);

    try {
      const result = await resolveClinicWebsiteByHostname(effectiveHost);
      if (seq !== lookupSeqRef.current) return;

      cloudResolutionRef.current = result;
      setPublicHostnameResolution(result);

      if (result.found) {
        if (result.organization) {
          StorageService.updateOrganizationCache(result.organization);
          setOrganization(result.organization);
        }
        if (result.clinic) {
          StorageService.updateClinicCacheDirect(result.clinic);
          setClinic(result.clinic);
        }
        if (result.website) {
          StorageService.updateWebsite(result.website);
        }
        if (Array.isArray(result.branches)) {
          StorageService.replaceBranchesCache(result.branches);
          setBranches(result.branches);
        }
        if (Array.isArray(result.professionals)) {
          StorageService.replaceProfessionalsCache(result.professionals);
        }
        if (Array.isArray(result.services)) {
          StorageService.replaceServicesCache(result.services);
        }
      }

      setTenantContext(DomainResolver.resolveTenant(result));
    } catch {
      if (seq !== lookupSeqRef.current) return;
      const failResult: HostnameResolutionResult = {
        found: false,
        reason: 'DOMAIN_NOT_FOUND',
        hostname: effectiveHost,
      };
      cloudResolutionRef.current = failResult;
      setPublicHostnameResolution(failResult);
      setTenantContext(DomainResolver.resolveTenant(failResult));
    } finally {
      if (seq === lookupSeqRef.current) {
        setIsResolvingDomain(false);
      }
    }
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
    void refreshPublicHostname();
  }, [refreshPublicHostname]);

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

    const handleDomainChange = () => {
      void refreshPublicHostname();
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
    window.addEventListener('medsync_domain_simulation_changed', handleDomainChange);
    window.addEventListener('popstate', handleDomainChange);
    window.addEventListener('storage', handleCrossTabStorage);

    return () => {
      window.removeEventListener('medsync_storage_update', refreshData);
      window.removeEventListener('medsync-clinic-updated', refreshData);
      window.removeEventListener('medsync-website-updated', refreshData);
      window.removeEventListener('medsync-plans-updated', refreshData);
      window.removeEventListener('medsync_domain_simulation_changed', handleDomainChange);
      window.removeEventListener('popstate', handleDomainChange);
      window.removeEventListener('storage', handleCrossTabStorage);
      if (channel) {
        channel.close();
      }
    };
  }, [refreshData, refreshClinicFromCloud, refreshPublicHostname]);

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
        isResolvingDomain,
        publicHostnameResolution,
        licenseState,
        setActiveBranchId,
        updateClinic,
        updateOrganization,
        refreshData,
        refreshClinicFromCloud,
        refreshPublicHostname,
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
