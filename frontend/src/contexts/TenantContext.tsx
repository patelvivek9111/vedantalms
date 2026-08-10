import React, { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import api from '../services/api';
import { useBrandTheme } from '../hooks/useBrandTheme';
import {
  resolveInstitutionCodeFromLocation,
  setStoredInstitutionCode,
} from '../utils/institutionSession';

export type TenantBrand = {
  displayName?: string;
  wordmark?: string;
  logoUrl?: string;
  faviconUrl?: string;
  loginBackgroundUrl?: string;
  loginTagline?: string;
  primaryColor?: string;
  secondaryColor?: string;
};

export type TenantInfo = {
  portal?: 'marketing' | 'school';
  rootAccountId: string | null;
  name: string;
  code: string | null;
  institutionMode?: string;
  timezone?: string;
  studentEmailMode?: 'auto-generate' | 'already-provided';
  studentActivationEnabled?: boolean;
  brand?: TenantBrand;
  authProviders?: Array<{ _id?: string; authType: string; name: string }>;
  publicRegistrationDisabled?: boolean;
};

type TenantContextValue = {
  tenant: TenantInfo | null;
  loading: boolean;
  isMarketingPortal: boolean;
  refresh: () => Promise<void>;
};

const TenantContext = createContext<TenantContextValue | undefined>(undefined);

export function TenantProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const institutionCode = resolveInstitutionCodeFromLocation(location.search);

  const refresh = async () => {
    try {
      const code = resolveInstitutionCodeFromLocation(location.search);
      if (code) setStoredInstitutionCode(code);

      const res = await api.get('/tenant/current', {
        params: code ? { account: code } : undefined,
      });
      if (res.data?.success && res.data.data) {
        setTenant(res.data.data as TenantInfo);
      } else {
        setTenant(null);
      }
    } catch {
      setTenant(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    void refresh();
    // Re-resolve when the school code in the URL changes (Find Your School → login).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: location.search drives tenant
  }, [location.search, institutionCode]);

  useBrandTheme(tenant?.portal === 'marketing' ? undefined : tenant?.brand);

  return (
    <TenantContext.Provider
      value={{
        tenant,
        loading,
        isMarketingPortal: tenant?.portal === 'marketing',
        refresh,
      }}
    >
      {children}
    </TenantContext.Provider>
  );
}

export function useTenant() {
  const ctx = useContext(TenantContext);
  if (!ctx) {
    throw new Error('useTenant must be used within TenantProvider');
  }
  return ctx;
}

/** For chrome that only decorates with branding — renders fine with no tenant loaded. */
export function useOptionalTenant(): TenantContextValue | undefined {
  return useContext(TenantContext);
}
