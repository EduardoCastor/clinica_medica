import React, { useEffect, useState } from 'react';
import { ShieldCheck, Lock } from 'lucide-react';
import type { Clinic, Branch, Organization } from '../types';
import { useOptionalTenant } from '../contexts/TenantContext';

import {
  CLINIC_OFFICIAL_DATA,
  CLINIC_LOGO_DATA_URI,
  NEWTON_MUREB_ORG_UUID,
  NEWTON_MUREB_LOGO_RECTANGULAR_URL,
  NEWTON_MUREB_LOGO_SQUARE_URL,
  NEWTON_MUREB_LOGO_NAVY_BG,
  isNewtonMurebTenant,
  resolveClinicLogoAsset,
  type ClinicLogoFormat,
} from '../config/newtonMurebIdentity';

export {
  CLINIC_OFFICIAL_DATA,
  CLINIC_LOGO_DATA_URI,
  NEWTON_MUREB_ORG_UUID,
  NEWTON_MUREB_LOGO_RECTANGULAR_URL,
  NEWTON_MUREB_LOGO_SQUARE_URL,
  NEWTON_MUREB_LOGO_NAVY_BG,
  isNewtonMurebTenant,
  resolveClinicLogoAsset,
  type ClinicLogoFormat,
};

export interface ClinicBrandLogoProps {
  variant?: 'dark' | 'light' | 'print';
  size?: 'sm' | 'md' | 'lg';
  layout?: 'stacked' | 'horizontal';
  shape?: 'auto' | ClinicLogoFormat;
  showSubtitle?: boolean;
  subtitle?: string;
  hideText?: boolean;
  className?: string;
}

export const ClinicBrandLogo: React.FC<
  ClinicBrandLogoProps & { clinic?: Clinic | null; organization?: Organization | null }
> = ({
  variant = 'dark',
  size = 'md',
  layout = 'stacked',
  shape = 'auto',
  showSubtitle = false,
  subtitle,
  hideText = false,
  clinic: clinicProp,
  organization: organizationProp,
  className = '',
}) => {
  const tenant = useOptionalTenant();
  const clinic = clinicProp !== undefined ? clinicProp : tenant?.clinic;
  const organization = organizationProp !== undefined ? organizationProp : tenant?.organization;

  const isNewtonMureb = isNewtonMurebTenant(organization, clinic);
  const preferredFormat: ClinicLogoFormat =
    shape === 'auto'
      ? hideText
        ? 'square'
        : 'rectangular'
      : shape;
  const resolvedLogo = resolveClinicLogoAsset(clinic, organization, preferredFormat);
  const logoUrl = resolvedLogo.url;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logoUrl]);

  const clinicName =
    clinic?.tradeName?.trim() ||
    clinic?.legalName?.trim() ||
    organization?.name?.trim() ||
    (isNewtonMureb ? CLINIC_OFFICIAL_DATA.displayTitle : 'Clínica Médica');

  const isDarkNeutral = variant === 'dark';

  if (logoUrl && !imgFailed) {
    const isOfficialNavy = resolvedLogo.isOfficialNewtonMureb;
    const isRectLogo = resolvedLogo.format === 'rectangular';
    const frameBgClass = isOfficialNavy
      ? 'bg-[#081B33] border-[#D4AF37]/30'
      : isDarkNeutral
        ? 'border-white/15 bg-white/95'
        : 'border-slate-200 bg-white';

    const isNewtonPrintHeaderBoost =
      variant === 'print' && isNewtonMureb && isOfficialNavy && isRectLogo && hideText && shape === 'rectangular';

    const imgSizeClasses =
      hideText
        ? isRectLogo && shape === 'rectangular'
          ? isNewtonPrintHeaderBoost
            ? 'h-[78px] max-w-[160px] print:h-[21.5mm] print:max-w-[38mm]'
            : size === 'lg'
              ? 'h-16 max-w-[220px]'
              : size === 'sm'
                ? 'h-12 max-w-[175px]'
                : 'h-14 max-w-[200px]'
          : size === 'lg'
            ? 'w-12 h-12'
            : size === 'sm'
              ? 'w-10 h-10'
              : 'w-11 h-11'
        : layout === 'stacked'
          ? isRectLogo
            ? size === 'lg'
              ? 'w-full max-w-[220px] max-h-[130px]'
              : size === 'sm'
                ? 'h-12 max-w-[155px]'
                : 'h-16 max-w-[195px]'
            : size === 'lg'
              ? 'h-20 w-20'
              : size === 'sm'
                ? 'h-11 w-11'
                : 'h-14 w-14'
          : isRectLogo
            ? size === 'lg'
              ? 'h-14 max-w-[205px]'
              : size === 'sm'
                ? 'h-11 max-w-[155px]'
                : 'h-12 max-w-[180px]'
            : size === 'lg'
              ? 'h-12 w-12'
              : size === 'sm'
                ? 'h-10 w-10'
                : 'h-11 w-11';

    if (layout === 'horizontal' && !hideText) {
      return (
        <div className={`inline-flex items-center gap-3 min-w-0 ${className}`}>
          <div
            className={`${imgSizeClasses} shrink-0 rounded-xl overflow-hidden flex items-center justify-center border ${frameBgClass} shadow-2xs`}
          >
            <img
              src={logoUrl}
              alt={clinicName}
              onError={() => setImgFailed(true)}
              className={`h-full w-auto max-w-full object-contain ${isOfficialNavy ? 'p-0' : 'p-0.5'}`}
            />
          </div>
          <div className="min-w-0 text-left">
            <span
              className={`block font-bold truncate leading-tight ${
                size === 'lg' ? 'text-base' : size === 'sm' ? 'text-sm' : 'text-base'
              } ${isDarkNeutral ? 'text-white' : 'text-slate-900'}`}
            >
              {clinicName}
            </span>
            {showSubtitle && subtitle && (
              <span
                className={`block text-[10px] uppercase tracking-wider truncate mt-0.5 ${
                  isDarkNeutral ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                {subtitle}
              </span>
            )}
          </div>
        </div>
      );
    }

    return (
      <div className={`inline-flex flex-col items-center justify-center ${className}`}>
        <div
          className={`${imgSizeClasses} rounded-xl overflow-hidden inline-flex items-center justify-center border ${frameBgClass} shadow-2xs`}
        >
          <img
            src={logoUrl}
            alt={clinicName}
            onError={() => setImgFailed(true)}
            className={`max-h-full max-w-full ${isRectLogo && layout === 'stacked' && !hideText ? 'w-full h-auto' : 'h-full w-auto'} object-contain ${isOfficialNavy ? 'p-0' : 'p-0.5'}`}
          />
        </div>
        {!hideText && showSubtitle && subtitle && (
          <span
            className={`block text-[10px] uppercase tracking-wider truncate mt-1.5 ${
              isDarkNeutral ? 'text-slate-300' : 'text-slate-500'
            }`}
          >
            {subtitle}
          </span>
        )}
      </div>
    );
  }

  if (!isNewtonMureb) {
    const initials =
      clinicName
        .split(/\s+/)
        .map((w) => w[0])
        .filter((ch) => Boolean(ch && /[a-zA-ZÀ-ÿ0-9]/.test(ch)))
        .slice(0, 2)
        .join('')
        .toUpperCase() || 'CM';

    const dimensions = {
      sm: { badgeW: 'w-9 h-9', badgeText: 'text-xs', title: 'text-sm' },
      md: { badgeW: 'w-12 h-12', badgeText: 'text-base', title: 'text-base' },
      lg: { badgeW: 'w-14 h-14', badgeText: 'text-lg', title: 'text-lg' },
    }[size];

    return (
      <div className={`inline-flex items-center gap-3 min-w-0 ${className}`}>
        <div
          className={`${dimensions.badgeW} ${dimensions.badgeText} shrink-0 rounded-xl flex items-center justify-center font-extrabold tracking-wider shadow-xs ${
            isDarkNeutral
              ? 'bg-sky-600/20 border border-sky-400/35 text-sky-300'
              : 'bg-sky-700 border border-sky-800 text-white'
          }`}
        >
          {initials}
        </div>
        {!hideText && (
          <div className="min-w-0 text-left">
            <span
              className={`block font-bold truncate leading-tight ${dimensions.title} ${
                isDarkNeutral ? 'text-white' : 'text-slate-900'
              }`}
            >
              {clinicName}
            </span>
            {showSubtitle && subtitle && (
              <span
                className={`block text-[10px] uppercase tracking-wider truncate mt-0.5 ${
                  isDarkNeutral ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                {subtitle}
              </span>
            )}
          </div>
        )}
      </div>
    );
  }

  const isDark = variant === 'dark';

  const dimensions = {
    sm: { box: 'px-3 py-2', monogram: 'text-xl', lineW: 'w-14', title: 'text-xs', badgeW: 'w-10 h-10', badgeText: 'text-base' },
    md: { box: 'px-5 py-3.5', monogram: 'text-3xl', lineW: 'w-24', title: 'text-sm', badgeW: 'w-12 h-12', badgeText: 'text-lg' },
    lg: { box: 'px-7 py-5', monogram: 'text-4xl', lineW: 'w-32', title: 'text-lg', badgeW: 'w-16 h-16', badgeText: 'text-2xl' },
  }[size];

  const serifStyle: React.CSSProperties = {
    fontFamily: "'Cormorant Garamond', 'Playfair Display', Georgia, serif",
  };

  if (layout === 'horizontal') {
    return (
      <div className={`inline-flex items-center gap-3 min-w-0 ${className}`}>
        {/* Marbled Graphite & Gold Monogram Emblem */}
        <div
          className={`${dimensions.badgeW} rounded-xl relative overflow-hidden shrink-0 flex flex-col items-center justify-center border shadow-xs ${
            isDark
              ? 'border-[#D4AF37]/45 bg-[#1E2024]'
              : 'border-[#9A7B2C]/50 bg-[#23262A]'
          }`}
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 20%, rgba(255,255,255,0.08) 0%, transparent 55%), radial-gradient(circle at 80% 80%, rgba(212,175,55,0.12) 0%, transparent 50%), linear-gradient(135deg, #1E2024 0%, #2A2D32 55%, #17191C 100%)',
          }}
        >
          <span
            style={serifStyle}
            className={`${dimensions.badgeText} font-semibold leading-none tracking-[-0.10em] text-[#E5C158] select-none`}
          >
            NM
          </span>
          <span className="w-6 h-[1px] bg-[#D4AF37]/80 mt-1" />
        </div>

        {!hideText && (
          <div className="min-w-0">
            <span
              style={serifStyle}
              className={`block font-semibold tracking-wide leading-tight truncate ${
                size === 'lg' ? 'text-xl' : size === 'sm' ? 'text-base' : 'text-lg'
              } ${isDark ? 'text-[#E5C158]' : 'text-[#1E2024]'}`}
            >
              Dr. Newton Mureb
            </span>
            {showSubtitle && (
              <span
                className={`block text-[10px] tracking-wider uppercase truncate mt-0.5 ${
                  isDark ? 'text-slate-300' : 'text-[#9A7B2C] font-semibold'
                }`}
              >
                {subtitle}
              </span>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`inline-flex flex-col items-center justify-center rounded-2xl relative overflow-hidden ${dimensions.box} ${
        isDark
          ? 'border border-[#D4AF37]/40 shadow-md text-[#E5C158]'
          : 'border border-[#9A7B2C]/35 bg-white text-[#1E2024]'
      } ${className}`}
      style={
        isDark
          ? {
              backgroundImage:
                'radial-gradient(circle at 25% 20%, rgba(255,255,255,0.07) 0%, transparent 55%), radial-gradient(circle at 75% 85%, rgba(212,175,55,0.14) 0%, transparent 50%), linear-gradient(145deg, #1E2024 0%, #2A2D32 50%, #17191C 100%)',
            }
          : undefined
      }
    >
      {isDark && (
        <div className="absolute inset-1.5 rounded-xl border border-[#D4AF37]/20 pointer-events-none" />
      )}

      <div
        style={serifStyle}
        className={`${dimensions.monogram} font-semibold tracking-[-0.10em] leading-none select-none relative z-10 ${
          isDark ? 'text-[#E5C158]' : 'text-[#1E2024]'
        }`}
      >
        NM
      </div>

      <div
        className={`${dimensions.lineW} h-[1.5px] my-1.5 relative z-10 ${
          isDark ? 'bg-[#D4AF37]/85' : 'bg-[#9A7B2C]'
        }`}
      />

      <div
        style={serifStyle}
        className={`${dimensions.title} font-semibold tracking-[0.06em] leading-tight relative z-10 ${
          isDark ? 'text-[#E5C158]' : 'text-[#1E2024]'
        }`}
      >
        Dr. Newton Mureb
      </div>

      {showSubtitle && (
        <span
          className={`text-[10px] tracking-widest uppercase mt-1 relative z-10 ${
            isDark ? 'text-slate-300' : 'text-[#9A7B2C] font-semibold'
          }`}
        >
          {subtitle}
        </span>
      )}
    </div>
  );
};

interface MedicalDocumentHeaderProps {
  badgeTitle: string;
  badgeSubtitle?: string;
  badgeTone?: 'dark' | 'sky' | 'gold';
  clinic?: Clinic | null;
  branch?: Branch | null;
  organization?: Organization | null;
}

export const MedicalDocumentHeader: React.FC<MedicalDocumentHeaderProps> = ({
  badgeTitle,
  badgeSubtitle,
  badgeTone = 'dark',
  clinic: clinicProp,
  branch,
  organization: organizationProp,
}) => {
  const tenant = useOptionalTenant();
  const clinic = clinicProp !== undefined ? clinicProp : tenant?.clinic;
  const organization = organizationProp !== undefined ? organizationProp : tenant?.organization;

  const isNewtonMureb = isNewtonMurebTenant(organization, clinic);

  const badgeClasses =
    badgeTone === 'sky'
      ? 'bg-sky-800 text-white'
      : badgeTone === 'gold' && isNewtonMureb
        ? 'bg-[#23262A] text-[#E5C158] border border-[#D4AF37]/50'
        : isNewtonMureb
          ? 'bg-[#1E2024] text-[#E5C158]'
          : 'bg-slate-900 text-white';

  const legalName =
    clinic?.legalName ||
    clinic?.tradeName ||
    organization?.name ||
    (isNewtonMureb ? CLINIC_OFFICIAL_DATA.legalName : 'Clínica Médica');
  const cnpj =
    branch?.documentNumber ||
    clinic?.documentNumber ||
    (isNewtonMureb ? CLINIC_OFFICIAL_DATA.cnpj : 'CNPJ a informar');
  const specialtyText = isNewtonMureb
    ? CLINIC_OFFICIAL_DATA.specialty
    : 'Atendimento Médico Ambulatorial';

  const addressText = branch?.street
    ? [
        `${branch.street}${branch.number ? `, ${branch.number}` : ''}${branch.complement ? `, ${branch.complement}` : ''}`,
        branch.neighborhood,
        branch.city && branch.state ? `${branch.city} - ${branch.state}` : branch.city || branch.state,
        branch.postalCode ? `CEP: ${branch.postalCode}` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : isNewtonMureb
      ? `${CLINIC_OFFICIAL_DATA.street}, ${CLINIC_OFFICIAL_DATA.number}, ${CLINIC_OFFICIAL_DATA.complement} · ${CLINIC_OFFICIAL_DATA.neighborhood}, ${CLINIC_OFFICIAL_DATA.city} - ${CLINIC_OFFICIAL_DATA.state} · CEP: ${CLINIC_OFFICIAL_DATA.cep}`
      : [
          clinic?.phone ? `Tel: ${clinic.phone}` : '',
          clinic?.email ? `E-mail: ${clinic.email}` : '',
        ]
          .filter(Boolean)
          .join(' · ') || 'Clínica especializada';

  const phone = branch?.phone || clinic?.phone || (isNewtonMureb ? CLINIC_OFFICIAL_DATA.phone : '');
  const whatsapp =
    branch?.whatsapp || clinic?.whatsapp || (isNewtonMureb ? CLINIC_OFFICIAL_DATA.whatsapp : '');
  const email = branch?.email || clinic?.email || (isNewtonMureb ? CLINIC_OFFICIAL_DATA.email : '');

  const hasHeaderLogo = Boolean(
    resolveClinicLogoAsset(clinic, organization, 'rectangular').url
  );

  return (
    <div className="medsync-break-avoid flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-slate-800 pb-3.5 print:pb-2.5">
      <div className="flex items-start gap-3.5">
        <ClinicBrandLogo
          variant="print"
          layout="horizontal"
          shape="rectangular"
          size="md"
          hideText={hasHeaderLogo}
          clinic={clinic}
          organization={organization}
          className="shrink-0"
        />
        <div className="border-l border-slate-200 pl-3.5 space-y-0.5">
          <h1 className="text-xs font-extrabold tracking-tight text-slate-900 uppercase">
            {legalName}
          </h1>
          <p className="text-[11px] font-semibold text-sky-900">
            CNPJ: {cnpj} · {specialtyText}
          </p>
          <p className="text-[10px] text-slate-600 leading-snug">{addressText}</p>
          {(phone || email) && (
            <p className="text-[10px] text-slate-500">
              {phone ? `Tel: ${phone}` : ''} {whatsapp ? `· WhatsApp: ${whatsapp}` : ''}{' '}
              {email ? `· E-mail: ${email}` : ''}
            </p>
          )}
        </div>
      </div>

      <div className="text-left sm:text-right shrink-0">
        <span className={`inline-block px-3 py-1 text-xs font-bold uppercase tracking-wider rounded ${badgeClasses}`}>
          {badgeTitle}
        </span>
        {badgeSubtitle && (
          <span className="block text-[10px] font-semibold text-slate-500 mt-1">
            {badgeSubtitle}
          </span>
        )}
      </div>
    </div>
  );
};

interface MedicalDocumentFooterProps {
  dateLabel?: string;
  dateValue: string;
  extraLeftText?: string;
  signatureHash?: string;
  useLockIcon?: boolean;
  roleSubtitle?: string;
  professionalName?: string;
  professionalCouncil?: string;
  cityState?: string;
  clinicLegalName?: string;
  clinic?: Clinic | null;
  organization?: Organization | null;
}

export const MedicalDocumentFooter: React.FC<MedicalDocumentFooterProps> = ({
  dateLabel = 'Data de Emissão',
  dateValue,
  extraLeftText,
  signatureHash,
  useLockIcon = false,
  roleSubtitle = 'Médico Responsável',
  professionalName,
  professionalCouncil,
  cityState,
  clinicLegalName,
  clinic: clinicProp,
  organization: organizationProp,
}) => {
  const tenant = useOptionalTenant();
  const clinic = clinicProp !== undefined ? clinicProp : tenant?.clinic;
  const organization = organizationProp !== undefined ? organizationProp : tenant?.organization;

  const isNewtonMureb = isNewtonMurebTenant(organization, clinic);

  const displayPhysician =
    professionalName?.trim() ||
    (isNewtonMureb ? CLINIC_OFFICIAL_DATA.physicianName : 'Profissional Responsável');
  const displayCouncil =
    professionalCouncil?.trim() ||
    (isNewtonMureb ? CLINIC_OFFICIAL_DATA.crm : 'CRM a informar');
  const displayCityState =
    cityState?.trim() ||
    (isNewtonMureb ? `${CLINIC_OFFICIAL_DATA.city} - ${CLINIC_OFFICIAL_DATA.state}` : 'Localidade');
  const displayLegalName =
    clinicLegalName?.trim() ||
    (isNewtonMureb
      ? CLINIC_OFFICIAL_DATA.legalName
      : clinic?.legalName || clinic?.tradeName || organization?.name || 'Clínica Médica');

  return (
    <div className="medsync-break-avoid medsync-signature-block pt-6 mt-6 print:pt-3 print:mt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-4 text-xs">
      <div className="space-y-1">
        <p className="text-[11px] text-slate-600">
          {displayCityState} · {dateLabel}:{' '}
          <strong className="text-slate-900">{dateValue}</strong>
        </p>
        {extraLeftText && (
          <p className="text-[10px] text-slate-500">{extraLeftText}</p>
        )}
        {signatureHash && (
          <div className="mt-1.5 text-[10px] font-mono text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 inline-flex items-center gap-1">
            {useLockIcon ? (
              <Lock className="w-3 h-3 text-emerald-600" />
            ) : (
              <ShieldCheck className="w-3 h-3 text-emerald-600" />
            )}
            <span>Assinatura Digital ICP-Brasil: {signatureHash}</span>
          </div>
        )}
      </div>

      <div className="text-center w-64 shrink-0 self-end">
        <div className="border-b border-slate-800 pb-1 mb-1 font-bold text-slate-900 text-sm">
          {displayPhysician}
        </div>
        <span className="block text-xs font-semibold text-slate-800">
          Médico · {displayCouncil}
        </span>
        <span
          className={`block text-[10px] font-medium ${
            isNewtonMureb ? 'text-[#9A7B2C]' : 'text-slate-600'
          }`}
        >
          {roleSubtitle} · {displayLegalName}
        </span>
      </div>
    </div>
  );
};
