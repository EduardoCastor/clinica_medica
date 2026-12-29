export const BEAVER_ORG_NAME = 'Beaver Tecnologia';
export const BEAVER_SITE_URL = 'https://beaverstraining.com.br';
export const BEAVER_ORG_ID = `${BEAVER_SITE_URL}/#organization`;
export const BEAVER_INSTAGRAM_URL = 'https://www.instagram.com/beavertecnologia/';
export const BEAVER_LINKEDIN_URL =
  'https://www.linkedin.com/company/beaver-consultoria-e-treinamento/';
export const BEAVER_SAME_AS = [BEAVER_INSTAGRAM_URL, BEAVER_LINKEDIN_URL] as const;

export const NEXCLIN_CANONICAL_SITE_URL = 'https://www.nexclin.com.br/';
export const NEXCLIN_SOFTWARE_ID = `${NEXCLIN_CANONICAL_SITE_URL}#software`;
export const NEXCLIN_INSTITUTIONAL_JSON_LD_ID = 'nexclin-institutional-jsonld';

export const NEXCLIN_INSTITUTIONAL_TITLE =
  'NexClin — Gestão de Clínicas e Consultórios | Beaver Tecnologia';
export const NEXCLIN_INSTITUTIONAL_DESCRIPTION =
  'NexClin é uma plataforma SaaS da Beaver Tecnologia para gestão de clínicas e consultórios, com agenda, prontuário eletrônico, financeiro e atendimento.';

export const NEXCLIN_FOOTER_ATTRIBUTION_PREFIX =
  'NexClin é uma plataforma de gestão para clínicas e consultórios, desenvolvida e comercializada pela ';

export interface InstitutionalJsonLdGraph {
  '@context': 'https://schema.org';
  '@graph': [
    {
      '@type': 'Organization';
      '@id': string;
      name: string;
      url: string;
      sameAs: string[];
    },
    {
      '@type': 'SoftwareApplication';
      '@id': string;
      name: string;
      url: string;
      applicationCategory: 'BusinessApplication';
      operatingSystem: string;
      inLanguage: string;
      description: string;
      brand: {
        '@type': 'Brand';
        name: string;
      };
      publisher: {
        '@id': string;
      };
    },
  ];
}

export function buildInstitutionalJsonLd(): InstitutionalJsonLdGraph {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': BEAVER_ORG_ID,
        name: BEAVER_ORG_NAME,
        url: BEAVER_SITE_URL,
        sameAs: [...BEAVER_SAME_AS],
      },
      {
        '@type': 'SoftwareApplication',
        '@id': NEXCLIN_SOFTWARE_ID,
        name: 'NexClin',
        url: NEXCLIN_CANONICAL_SITE_URL,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web Browser',
        inLanguage: 'pt-BR',
        description: NEXCLIN_INSTITUTIONAL_DESCRIPTION,
        brand: {
          '@type': 'Brand',
          name: 'NexClin',
        },
        publisher: {
          '@id': BEAVER_ORG_ID,
        },
      },
    ],
  };
}

export function serializeInstitutionalJsonLd(): string {
  return JSON.stringify(buildInstitutionalJsonLd()).replace(/</g, '\\u003c');
}
