import React, { useEffect } from 'react';
import { Globe, AlertTriangle, ShieldAlert, ArrowRight, Home } from 'lucide-react';
import { UnknownDomainReason } from '../types';
import { NexClinBrandLogo } from './NexClinBrandLogo';
import { APP_BRAND, APP_DOMAINS } from '../config/appConfig';
import { DomainResolver } from '../services/domainResolver';

interface UnknownClinicDomainPageProps {
  hostname?: string;
  reason?: UnknownDomainReason;
}

const REASON_CONTENT: Record<
  UnknownDomainReason,
  { badge: string; title: string; description: string; guidance: string }
> = {
  DOMAIN_NOT_FOUND: {
    badge: 'Domínio não configurado',
    title: 'Site institucional indisponível neste endereço',
    description:
      'Este endereço ainda não está vinculado a nenhuma clínica ativa na plataforma ou o apontamento DNS ainda não foi associado.',
    guidance:
      'Se você é o administrador da clínica, acesse sua conta e vincule este subdomínio ou domínio próprio na aba Site Institucional.',
  },
  DOMAIN_NOT_VERIFIED: {
    badge: 'Aguardando validação DNS / SSL',
    title: 'Domínio pendente de verificação técnica',
    description:
      'Este domínio foi registrado, mas a verificação de propriedade DNS (TXT/CNAME) ou a emissão do certificado SSL ainda não foi concluída.',
    guidance:
      'Conclua a configuração dos registros DNS no provedor do domínio e clique em "Verificar DNS" no painel da clínica.',
  },
  DOMAIN_DISABLED: {
    badge: 'Domínio desativado',
    title: 'Endereço temporariamente desativado',
    description:
      'O acesso público por este endereço foi pausado pelo administrador responsável.',
    guidance:
      'Para restabelecer o site, reative o domínio no módulo Site Institucional do painel administrativo.',
  },
  SITE_UNPUBLISHED: {
    badge: 'Site em rascunho',
    title: 'Site institucional ainda não publicado',
    description:
      'A clínica vinculada a este endereço ainda está editando o portal em modo rascunho e optou por mantê-lo fora do ar no momento.',
    guidance:
      'Administradores podem publicar o site a qualquer instante utilizando o botão "Publicar no Ar".',
  },
  ORGANIZATION_INACTIVE: {
    badge: 'Portal suspenso',
    title: 'Portal público temporariamente indisponível',
    description:
      'Este portal não está ativo para acesso público no momento.',
    guidance:
      'Entre em contato com a administração da clínica ou acesse o painel da conta para verificar a situação da assinatura.',
  },
  RESERVED_HOST: {
    badge: 'Subdomínio reservado',
    title: 'Endereço reservado da infraestrutura',
    description:
      'O subdomínio informado pertence à estrutura reservada do sistema e não hospeda sites públicos de clínicas.',
    guidance:
      'Utilize o endereço oficial da aplicação ou do site institucional desejado.',
  },
};

export const UnknownClinicDomainPage: React.FC<UnknownClinicDomainPageProps> = ({
  hostname,
  reason = 'DOMAIN_NOT_FOUND',
}) => {
  const info = REASON_CONTENT[reason] || REASON_CONTENT.DOMAIN_NOT_FOUND;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = `Site Indisponível | ${APP_BRAND.name}`;
    let robots = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (!robots) {
      robots = document.createElement('meta');
      robots.name = 'robots';
      document.head.appendChild(robots);
    }
    robots.content = 'noindex, nofollow';
  }, []);

  const handleGoToApp = () => {
    if (DomainResolver.isSimulationAllowed()) {
      DomainResolver.navigateToClinicApp();
      return;
    }
    window.location.assign(`${APP_DOMAINS.appUrl}/login`);
  };

  const handleGoToPlatform = () => {
    if (DomainResolver.isSimulationAllowed()) {
      DomainResolver.navigateToLanding();
      return;
    }
    window.location.assign(APP_DOMAINS.siteUrl);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col justify-between px-4 py-10">
      <div className="max-w-xl w-full mx-auto my-auto bg-white border border-slate-200 rounded-3xl shadow-sm p-8 sm:p-10 space-y-6">
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-5">
          <NexClinBrandLogo variant="light" size="sm" />
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
            {info.badge}
          </span>
        </div>

        <div className="space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center border border-slate-200">
            <Globe className="w-6 h-6" />
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
            {info.title}
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">{info.description}</p>
        </div>

        {hostname && (
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 text-xs">
            <span className="text-slate-500 font-medium">Endereço consultado</span>
            <code className="font-mono font-semibold text-slate-800 bg-white px-2.5 py-1 rounded-md border border-slate-200">
              {hostname}
            </code>
          </div>
        )}

        <div className="p-4 rounded-xl bg-sky-50/70 border border-sky-200/80 text-xs text-slate-700 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
          <p className="leading-relaxed">{info.guidance}</p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
          <button
            type="button"
            onClick={handleGoToApp}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition"
          >
            <span>Acessar minha clínica</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleGoToPlatform}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-semibold transition"
          >
            <Home className="w-3.5 h-3.5" />
            <span>Conhecer o {APP_BRAND.name}</span>
          </button>
        </div>
      </div>

      <footer className="text-center text-[11px] text-slate-400 pt-6">
        {APP_BRAND.name} · Plataforma SaaS para Clínicas Médicas
      </footer>
    </div>
  );
};
