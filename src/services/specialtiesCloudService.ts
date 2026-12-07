import {
  Professional,
  ProfessionalSpecialtyLink,
  Specialty,
  SpecialtyBranchScope,
  SpecialtyClassification,
} from '../types';
import { StorageService } from './storage';
import { getSupabase } from './supabaseClient';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isSpecialtyUuid(val?: string | null): val is string {
  return Boolean(val && UUID_REGEX.test(val.trim()));
}

export interface CatalogSpecialtySeedItem {
  code: string;
  name: string;
  category: string;
  classification: SpecialtyClassification;
  councilType: Specialty['councilType'];
  description: string;
}

export const SPECIALTY_CATEGORIES = [
  'Clínica e Especialidades Gerais',
  'Especialidades Cirúrgicas',
  'Especialidades Clínicas',
  'Diagnóstico e Outras Áreas',
  'Áreas de Atuação e Subespecialidades',
  'Personalizada da Clínica',
] as const;

export const CLASSIFICATION_LABELS: Record<SpecialtyClassification, string> = {
  specialty: 'Especialidade Médica',
  practice_area: 'Área de Atuação / Subespecialidade',
  custom: 'Classificação Personalizada',
};

/**
 * Catálogo inicial de referência com nomenclaturas médicas comuns no Brasil
 * (referência conceitual CFM/CME, sem caráter normativo ou lista exaustiva).
 */
export const BRAZILIAN_MEDICAL_SPECIALTIES_CATALOG: CatalogSpecialtySeedItem[] = [
  // Clínica e especialidades gerais
  {
    code: 'BR-CLM',
    name: 'Clínica Médica',
    category: 'Clínica e Especialidades Gerais',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Atendimento clínico integral de adultos, diagnóstico e acompanhamento de doenças sistêmicas.',
  },
  {
    code: 'BR-MFC',
    name: 'Medicina de Família e Comunidade',
    category: 'Clínica e Especialidades Gerais',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Atenção primária à saúde, cuidado longitudinal de indivíduos e famílias.',
  },
  {
    code: 'BR-MPS',
    name: 'Medicina Preventiva e Social',
    category: 'Clínica e Especialidades Gerais',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Prevenção de agravos, epidemiologia clínica, promoção da saúde e gestão em saúde.',
  },
  {
    code: 'BR-GER',
    name: 'Geriatria',
    category: 'Clínica e Especialidades Gerais',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Cuidado clínico especializado à saúde e qualidade de vida da pessoa idosa.',
  },
  {
    code: 'BR-PED',
    name: 'Pediatria',
    category: 'Clínica e Especialidades Gerais',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Acompanhamento do desenvolvimento, prevenção e tratamento de crianças e adolescentes.',
  },
  {
    code: 'BR-MTR',
    name: 'Medicina do Trabalho',
    category: 'Clínica e Especialidades Gerais',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Saúde ocupacional, prevenção de doenças relacionadas ao trabalho e medicina preventiva laboral.',
  },
  {
    code: 'BR-MIT',
    name: 'Medicina Intensiva',
    category: 'Clínica e Especialidades Gerais',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Suporte clínico avançado e monitorização de pacientes graves em terapia intensiva.',
  },
  {
    code: 'BR-MEM',
    name: 'Medicina de Emergência',
    category: 'Clínica e Especialidades Gerais',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Atendimento imediato a quadros clínicos e cirúrgicos agudos em urgência e emergência.',
  },
  {
    code: 'BR-MFR',
    name: 'Medicina Física e Reabilitação',
    category: 'Clínica e Especialidades Gerais',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Reabilitação funcional, controle da dor musculoesquelética e recuperação motora.',
  },
  {
    code: 'BR-MLP',
    name: 'Medicina Legal e Perícia Médica',
    category: 'Clínica e Especialidades Gerais',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Avaliações médico-periciais, laudos técnicos e medicina legal.',
  },
  {
    code: 'BR-MES',
    name: 'Medicina Esportiva',
    category: 'Clínica e Especialidades Gerais',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Avaliação clínica de praticantes de atividade física, performance e prevenção de lesões esportivas.',
  },
  {
    code: 'BR-NUT',
    name: 'Nutrologia',
    category: 'Clínica e Especialidades Gerais',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Diagnóstico, prevenção e tratamento de distúrbios nutricionais e metabólicos.',
  },

  // Especialidades cirúrgicas
  {
    code: 'BR-CGE',
    name: 'Cirurgia Geral',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Procedimentos cirúrgicos gerais de parede abdominal, trauma e cirurgias de base.',
  },
  {
    code: 'BR-CAD',
    name: 'Cirurgia do Aparelho Digestivo',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Tratamento cirúrgico das doenças do esôfago, estômago, fígado, vias biliares e intestino.',
  },
  {
    code: 'BR-CCV',
    name: 'Cirurgia Cardiovascular',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Intervenções cirúrgicas sobre o coração e grandes vasos.',
  },
  {
    code: 'BR-CPE',
    name: 'Cirurgia Pediátrica',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Tratamento cirúrgico de malformações e doenças em recém-nascidos, crianças e adolescentes.',
  },
  {
    code: 'BR-CPL',
    name: 'Cirurgia Plástica',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Cirurgia reparadora, reconstrutiva e estética.',
  },
  {
    code: 'BR-CTO',
    name: 'Cirurgia Torácica',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Tratamento cirúrgico de doenças pulmonares, pleurais, mediastinais e da parede torácica.',
  },
  {
    code: 'BR-CVA',
    name: 'Cirurgia Vascular',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Tratamento clínico, cirúrgico e endovascular de doenças arteriais, venosas e linfáticas.',
  },
  {
    code: 'BR-NCR',
    name: 'Neurocirurgia',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Tratamento cirúrgico de patologias do sistema nervoso central, periférico e coluna vertebral.',
  },
  {
    code: 'BR-ORT',
    name: 'Ortopedia e Traumatologia',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Diagnóstico e tratamento clínico/cirúrgico do aparelho locomotor e traumas musculoesqueléticos.',
  },
  {
    code: 'BR-URO',
    name: 'Urologia',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Diagnóstico e tratamento clínico e cirúrgico do trato urinário e sistema reprodutor masculino.',
  },
  {
    code: 'BR-GIN',
    name: 'Ginecologia e Obstetrícia',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Saúde integral da mulher, acompanhamento pré-natal, parto e cirurgias ginecológicas.',
  },
  {
    code: 'BR-COL',
    name: 'Coloproctologia',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Diagnóstico e tratamento clínico e cirúrgico das doenças do intestino grosso, reto e ânus.',
  },
  {
    code: 'BR-MAS',
    name: 'Mastologia',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Prevenção, diagnóstico e tratamento das doenças benignas e malignas das mamas.',
  },
  {
    code: 'BR-OTO',
    name: 'Otorrinolaringologia',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Cuidado clínico e cirúrgico de ouvido, nariz, seios paranasais, faringe e laringe.',
  },
  {
    code: 'BR-OFT',
    name: 'Oftalmologia',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Diagnóstico, refração, tratamento clínico e cirúrgico das doenças oculares.',
  },
  {
    code: 'BR-CCP',
    name: 'Cirurgia de Cabeça e Pescoço',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Tratamento cirúrgico de tumores e afecções cervicais, tireoide, face e vias aéreas superiores.',
  },
  {
    code: 'BR-CON',
    name: 'Cirurgia Oncológica',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Ressecções oncológicas e abordagem cirúrgica multidisciplinar do câncer.',
  },
  {
    code: 'BR-CMA',
    name: 'Cirurgia da Mão',
    category: 'Especialidades Cirúrgicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Tratamento clínico e microcirúrgico das lesões e patologias da mão e punho.',
  },

  // Especialidades clínicas
  {
    code: 'BR-CAR',
    name: 'Cardiologia',
    category: 'Especialidades Clínicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Prevenção, diagnóstico e tratamento das doenças cardiovasculares.',
  },
  {
    code: 'BR-DER',
    name: 'Dermatologia',
    category: 'Especialidades Clínicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Diagnóstico e tratamento clínico, cirúrgico e estético da pele, cabelos e unhas.',
  },
  {
    code: 'BR-END',
    name: 'Endocrinologia e Metabologia',
    category: 'Especialidades Clínicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Acompanhamento de distúrbios hormonais, tireoide, diabetes, obesidade e metabolismo.',
  },
  {
    code: 'BR-GAS',
    name: 'Gastroenterologia',
    category: 'Especialidades Clínicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Diagnóstico e tratamento clínico das doenças do aparelho digestivo.',
  },
  {
    code: 'BR-HEM',
    name: 'Hematologia e Hemoterapia',
    category: 'Especialidades Clínicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Doenças do sangue, medula óssea, distúrbios de coagulação e medicina transfusional.',
  },
  {
    code: 'BR-INF',
    name: 'Infectologia',
    category: 'Especialidades Clínicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Diagnóstico, prevenção e tratamento de doenças infecciosas e parasitárias.',
  },
  {
    code: 'BR-NEF',
    name: 'Nefrologia',
    category: 'Especialidades Clínicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Cuidado das doenças renais, hipertensão secundária e terapias de substituição renal.',
  },
  {
    code: 'BR-NEU',
    name: 'Neurologia',
    category: 'Especialidades Clínicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Diagnóstico e tratamento clínico de doenças do sistema nervoso central, periférico e neuromuscular.',
  },
  {
    code: 'BR-ONC',
    name: 'Oncologia Clínica',
    category: 'Especialidades Clínicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Tratamento sistêmico multidisciplinar de neoplasias malignas.',
  },
  {
    code: 'BR-PNE',
    name: 'Pneumologia',
    category: 'Especialidades Clínicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Diagnóstico e tratamento das doenças respiratórias e pulmonares.',
  },
  {
    code: 'BR-REU',
    name: 'Reumatologia',
    category: 'Especialidades Clínicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Diagnóstico e tratamento das doenças autoimunes, inflamatórias e osteoarticulares.',
  },
  {
    code: 'BR-ALE',
    name: 'Alergia e Imunologia',
    category: 'Especialidades Clínicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Avaliação e tratamento de doenças alérgicas e imunodeficiências.',
  },
  {
    code: 'BR-ANG',
    name: 'Angiologia',
    category: 'Especialidades Clínicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Tratamento clínico das doenças vasculares arteriais, venosas e linfáticas.',
  },
  {
    code: 'BR-PSI',
    name: 'Psiquiatria',
    category: 'Especialidades Clínicas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Prevenção, diagnóstico e tratamento clínico dos transtornos mentais e emocionais.',
  },

  // Diagnóstico e outras áreas
  {
    code: 'BR-ANE',
    name: 'Anestesiologia',
    category: 'Diagnóstico e Outras Áreas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Medicina perioperatória, anestesia cirúrgica e analgesia.',
  },
  {
    code: 'BR-PAT',
    name: 'Patologia',
    category: 'Diagnóstico e Outras Áreas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Anatomia patológica, citopatologia e diagnóstico histopatológico.',
  },
  {
    code: 'BR-PCL',
    name: 'Patologia Clínica / Medicina Laboratorial',
    category: 'Diagnóstico e Outras Áreas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Gestão diagnóstica laboratorial, análises clínicas e interpretação de exames.',
  },
  {
    code: 'BR-RAD',
    name: 'Radiologia e Diagnóstico por Imagem',
    category: 'Diagnóstico e Outras Áreas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Diagnóstico por métodos de imagem (ultrassonografia, tomografia, ressonância, radiografia).',
  },
  {
    code: 'BR-RDT',
    name: 'Radioterapia',
    category: 'Diagnóstico e Outras Áreas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Tratamento oncológico e de afecções selecionadas por radiação ionizante.',
  },
  {
    code: 'BR-MNU',
    name: 'Medicina Nuclear',
    category: 'Diagnóstico e Outras Áreas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Diagnóstico funcional por radioisótopos e terapias com radiofármacos.',
  },
  {
    code: 'BR-GEN',
    name: 'Genética Médica',
    category: 'Diagnóstico e Outras Áreas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Aconselhamento genético, diagnóstico de doenças hereditárias e medicina genômica.',
  },
  {
    code: 'BR-MTF',
    name: 'Medicina de Tráfego',
    category: 'Diagnóstico e Outras Áreas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Avaliação de aptidão física e mental para condução e prevenção de acidentes no trânsito.',
  },
  {
    code: 'BR-ACU',
    name: 'Acupuntura',
    category: 'Diagnóstico e Outras Áreas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Modulação neurofuncional e tratamento complementar da dor e disfunções clínicas.',
  },
  {
    code: 'BR-EDO',
    name: 'Endoscopia',
    category: 'Diagnóstico e Outras Áreas',
    classification: 'specialty',
    councilType: 'CRM',
    description: 'Procedimentos endoscópicos diagnósticos e terapêuticos do aparelho digestivo e respiratório.',
  },

  // Áreas de atuação e subespecialidades relevantes
  {
    code: 'BR-AA-FIS',
    name: 'Fisiatria',
    category: 'Áreas de Atuação e Subespecialidades',
    classification: 'practice_area',
    councilType: 'CRM',
    description: 'Nomenclatura usual associada à Medicina Física e Reabilitação funcional.',
  },
  {
    code: 'BR-AA-HEP',
    name: 'Hepatologia',
    category: 'Áreas de Atuação e Subespecialidades',
    classification: 'practice_area',
    councilType: 'CRM',
    description: 'Área de atuação dedicada às doenças do fígado e vias biliares.',
  },
  {
    code: 'BR-AA-DOR',
    name: 'Dor',
    category: 'Áreas de Atuação e Subespecialidades',
    classification: 'practice_area',
    councilType: 'CRM',
    description: 'Área de atuação focada no diagnóstico e manejo multidisciplinar da dor aguda e crônica.',
  },
  {
    code: 'BR-AA-PAL',
    name: 'Medicina Paliativa',
    category: 'Áreas de Atuação e Subespecialidades',
    classification: 'practice_area',
    councilType: 'CRM',
    description: 'Área de atuação voltada ao alívio do sofrimento e qualidade de vida em doenças graves.',
  },
  {
    code: 'BR-AA-SON',
    name: 'Medicina do Sono',
    category: 'Áreas de Atuação e Subespecialidades',
    classification: 'practice_area',
    councilType: 'CRM',
    description: 'Área de atuação dedicada à investigação e tratamento dos distúrbios do sono.',
  },
];

export function mapDbSpecialtyRow(
  row: Record<string, unknown>,
  branchMap?: Map<string, string[]>
): Specialty {
  const id = String(row.id);
  const isGlobalCatalog = Boolean(row.is_global_catalog) || row.organization_id === null;
  const branchScopeRaw = String(row.branch_scope || 'all_branches');
  const branchScope: SpecialtyBranchScope =
    !isGlobalCatalog && branchScopeRaw === 'specific_branches' ? 'specific_branches' : 'all_branches';
  const classificationRaw = String(row.classification || 'specialty');
  const classification: SpecialtyClassification =
    classificationRaw === 'practice_area' || classificationRaw === 'custom'
      ? classificationRaw
      : 'specialty';
  const councilRaw = String(row.council_type || 'CRM');
  const councilType: Specialty['councilType'] =
    councilRaw === 'CREFITO' || councilRaw === 'CRN' || councilRaw === 'CRP' ? councilRaw : 'CRM';

  return {
    id,
    organizationId: row.organization_id ? String(row.organization_id) : null,
    code: row.code ? String(row.code) : undefined,
    name: String(row.name || ''),
    category: row.category ? String(row.category) : undefined,
    classification,
    councilType,
    description: row.description ? String(row.description) : undefined,
    isGlobalCatalog,
    branchScope,
    branchIds: branchScope === 'specific_branches' ? branchMap?.get(id) || [] : [],
    isActive: row.is_active !== false,
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

/**
 * Verifica se a especialidade pertence à organização (ou catálogo global)
 * e está disponível para a filial informada (ou conjunto de filiais autorizadas).
 */
export function isSpecialtyVisibleToOrgAndBranch(
  spec: Specialty,
  organizationId: string,
  branchId?: string,
  allowedBranchIds?: string[]
): boolean {
  const isGlobal = Boolean(spec.isGlobalCatalog) || spec.organizationId === null;
  if (isGlobal) {
    return true;
  }

  if (!organizationId || spec.organizationId !== organizationId) {
    return false;
  }

  if (spec.branchScope !== 'specific_branches') {
    return true;
  }

  const specBranches = spec.branchIds || [];
  if (branchId && branchId !== 'all') {
    return specBranches.includes(branchId);
  }

  if (allowedBranchIds && allowedBranchIds.length > 0) {
    return specBranches.some((bid) => allowedBranchIds.includes(bid));
  }

  return true;
}

/**
 * Verifica se a especialidade pode ser selecionada em um profissional:
 * - Deve pertencer à organização ou ao catálogo global;
 * - Deve ser compatível com ao menos uma filial do profissional (quando restrita);
 * - Especialidades inativas NÃO podem ser selecionadas para novos vínculos,
 *   mas permanecem válidas se já faziam parte dos vínculos históricos do profissional.
 */
export function isSpecialtySelectableForProfessional(
  spec: Specialty,
  professionalOrganizationId: string,
  professionalBranchIds: string[],
  existingLinkedIds: string[] = []
): boolean {
  const isAlreadyLinked = existingLinkedIds.includes(spec.id);
  const isGlobal = Boolean(spec.isGlobalCatalog) || spec.organizationId === null;

  if (!isGlobal && (!professionalOrganizationId || spec.organizationId !== professionalOrganizationId)) {
    return false;
  }

  if (spec.isActive === false && !isAlreadyLinked) {
    return false;
  }

  if (!isGlobal && spec.branchScope === 'specific_branches') {
    const specBranches = spec.branchIds || [];
    if (professionalBranchIds.length === 0) {
      return isAlreadyLinked;
    }
    const hasOverlap = specBranches.some((bid) => professionalBranchIds.includes(bid));
    return hasOverlap || isAlreadyLinked;
  }

  return true;
}

/**
 * Validação de integridade multi-tenant e de abrangência por filial antes de persistir vínculo.
 */
export function validateSpecialtyAssociationIntegrity(params: {
  specialty: Specialty | undefined;
  organizationId: string;
  targetBranchIds: string[];
  isNewAssociation: boolean;
}): { valid: boolean; reason?: string } {
  const { specialty, organizationId, targetBranchIds, isNewAssociation } = params;
  if (!specialty) {
    return { valid: false, reason: 'Especialidade selecionada não foi encontrada.' };
  }

  const isGlobal = Boolean(specialty.isGlobalCatalog) || specialty.organizationId === null;
  if (!isGlobal && specialty.organizationId !== organizationId) {
    return {
      valid: false,
      reason: 'Violação de isolamento: a especialidade pertence a outra organização.',
    };
  }

  if (isNewAssociation && specialty.isActive === false) {
    return {
      valid: false,
      reason: `A especialidade "${specialty.name}" está inativa e não pode receber novos vínculos.`,
    };
  }

  if (!isGlobal && specialty.branchScope === 'specific_branches') {
    const specBranches = specialty.branchIds || [];
    const overlap = targetBranchIds.some((bid) => specBranches.includes(bid));
    if (!overlap) {
      return {
        valid: false,
        reason: `A especialidade "${specialty.name}" é restrita a outras filiais desta clínica.`,
      };
    }
  }

  return { valid: true };
}

export function getProfessionalSpecialtyIds(
  prof: Pick<Professional, 'specialtyId' | 'specialtyIds' | 'professionalSpecialties'>
): string[] {
  const ordered: string[] = [];
  const pushUnique = (id?: string | null) => {
    const trimmed = String(id || '').trim();
    if (trimmed && !ordered.includes(trimmed)) {
      ordered.push(trimmed);
    }
  };

  if (Array.isArray(prof.professionalSpecialties) && prof.professionalSpecialties.length > 0) {
    const sorted = [...prof.professionalSpecialties].sort(
      (a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary))
    );
    for (const link of sorted) {
      pushUnique(link.specialtyId);
    }
  }

  if (Array.isArray(prof.specialtyIds)) {
    for (const id of prof.specialtyIds) {
      pushUnique(id);
    }
  }

  pushUnique(prof.specialtyId);
  return ordered;
}

export function getProfessionalSpecialtyNames(
  prof: Pick<
    Professional,
    'specialtyId' | 'specialtyName' | 'specialtyIds' | 'specialtyNames' | 'professionalSpecialties'
  >,
  specialties: Specialty[]
): string[] {
  const specMap = new Map(specialties.map((s) => [s.id, s]));
  const ids = getProfessionalSpecialtyIds(prof);
  const names: string[] = [];

  for (const id of ids) {
    const found = specMap.get(id);
    if (found?.name) {
      if (!names.includes(found.name)) names.push(found.name);
      continue;
    }
    const linkName = prof.professionalSpecialties?.find((l) => l.specialtyId === id)?.specialtyName;
    if (linkName && !names.includes(linkName)) {
      names.push(linkName);
    }
  }

  if (names.length === 0 && Array.isArray(prof.specialtyNames)) {
    for (const n of prof.specialtyNames) {
      if (n && !names.includes(n)) names.push(n);
    }
  }

  if (names.length === 0 && prof.specialtyName) {
    names.push(prof.specialtyName);
  }

  return names;
}

function translateSpecialtyPgError(message?: string, code?: string): string {
  const raw = message || '';
  if (raw.includes('GLOBAL_CATALOG_READONLY')) {
    return 'Especialidades do catálogo padrão global são somente leitura e não podem ser alteradas ou excluídas por clínicas.';
  }
  if (raw.includes('SPECIALTY_IN_USE')) {
    return 'Esta especialidade já possui vínculo com profissionais, procedimentos ou lista de espera e não pode ser excluída fisicamente. Utilize a opção Inativar.';
  }
  if (raw.includes('SPECIALTY_DUPLICATE_NAME')) {
    return 'Já existe uma especialidade cadastrada com este nome nesta clínica.';
  }
  if (raw.includes('CROSS_TENANT_FORBIDDEN')) {
    return 'Acesso negado por isolamento multi-tenant entre organizações.';
  }
  if (raw.includes('BRANCH_SCOPE_MISMATCH')) {
    return 'A especialidade selecionada é restrita a filiais nas quais o profissional não atua.';
  }
  if (raw.includes('INACTIVE_SPECIALTY_FORBIDDEN')) {
    return 'Especialidades inativas não podem receber novos vínculos.';
  }
  if (code === '42501' || raw.toLowerCase().includes('row-level security')) {
    return 'Seu perfil não possui permissão para alterar especialidades desta organização.';
  }
  return raw || 'Erro ao processar operação de especialidades.';
}

export const SpecialtiesCloudService = {
  async fetchSpecialtiesFromCloud(options: {
    organizationId: string;
    branchId?: string;
    allowedBranchIds?: string[];
    includeInactive?: boolean;
  }): Promise<{ specialties: Specialty[]; source: 'cloud' | 'local'; error?: string }> {
    const orgId = isSpecialtyUuid(options.organizationId) ? options.organizationId.trim() : '';
    const includeInactive = options.includeInactive !== false;
    const localList = StorageService.getSpecialties(orgId || undefined).filter(
      (s) =>
        isSpecialtyVisibleToOrgAndBranch(s, orgId, options.branchId, options.allowedBranchIds) &&
        (includeInactive || s.isActive !== false)
    );

    const supabase = getSupabase();
    if (!supabase) {
      return { specialties: localList, source: 'local' };
    }

    if (!orgId) {
      return {
        specialties: [],
        source: 'cloud',
        error: 'Organização inválida ou não identificada para carregar especialidades.',
      };
    }

    try {
      const [specsRes, specBranchesRes] = await Promise.all([
        supabase
          .from('specialties')
          .select('*')
          .or(`organization_id.eq.${orgId},is_global_catalog.eq.true`)
          .order('name', { ascending: true }),
        supabase
          .from('specialty_branches')
          .select('specialty_id, branch_id')
          .eq('organization_id', orgId),
      ]);

      let rows = specsRes.data as Array<Record<string, unknown>> | null;
      let specsErr = specsRes.error;

      // Compatibilidade caso a coluna is_global_catalog ainda não tenha sido aplicada no remoto
      if (specsErr && specsErr.message?.includes('is_global_catalog')) {
        const legacyRes = await supabase
          .from('specialties')
          .select('*')
          .eq('organization_id', orgId)
          .order('name', { ascending: true });
        rows = legacyRes.data as Array<Record<string, unknown>> | null;
        specsErr = legacyRes.error;
      }

      if (specsErr) {
        return {
          specialties: localList,
          source: 'local',
          error: translateSpecialtyPgError(specsErr.message, specsErr.code),
        };
      }

      const branchMap = new Map<string, string[]>();
      if (!specBranchesRes.error && Array.isArray(specBranchesRes.data)) {
        for (const row of specBranchesRes.data as Array<Record<string, unknown>>) {
          const sId = String(row.specialty_id || '');
          const bId = String(row.branch_id || '');
          if (!sId || !bId) continue;
          const cur = branchMap.get(sId) || [];
          if (!cur.includes(bId)) cur.push(bId);
          branchMap.set(sId, cur);
        }
      }

      const mapped = (rows || [])
        .map((r) => mapDbSpecialtyRow(r, branchMap))
        .filter((s) => Boolean(s.isGlobalCatalog) || s.organizationId === orgId)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

      StorageService.replaceSpecialtiesCache(mapped);

      const scoped = mapped.filter(
        (s) =>
          isSpecialtyVisibleToOrgAndBranch(s, orgId, options.branchId, options.allowedBranchIds) &&
          (includeInactive || s.isActive !== false)
      );

      return { specialties: scoped, source: 'cloud' };
    } catch (err) {
      return {
        specialties: localList,
        source: 'local',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  async saveSpecialtyToCloud(input: {
    id?: string;
    organizationId: string;
    name: string;
    code?: string;
    category?: string;
    classification?: SpecialtyClassification;
    councilType: Specialty['councilType'];
    description?: string;
    branchScope: SpecialtyBranchScope;
    branchIds: string[];
    isActive: boolean;
  }): Promise<{ success: boolean; specialty?: Specialty; error?: string }> {
    const supabase = getSupabase();
    if (!supabase) {
      return {
        success: false,
        error: 'Conexão com o banco de dados não configurada neste ambiente.',
      };
    }

    if (!isSpecialtyUuid(input.organizationId)) {
      return { success: false, error: 'Organização inválida para cadastro de especialidade.' };
    }
    const orgId = input.organizationId.trim();

    const trimmedName = input.name.trim();
    if (trimmedName.length < 2) {
      return { success: false, error: 'Informe o nome da especialidade (mínimo 2 caracteres).' };
    }

    const validBranchIds = Array.from(new Set((input.branchIds || []).filter(isSpecialtyUuid)));
    if (input.branchScope === 'specific_branches' && validBranchIds.length === 0) {
      return {
        success: false,
        error: 'Selecione ao menos uma filial quando a especialidade for restrita a unidades específicas.',
      };
    }

    try {
      const isUpdate = isSpecialtyUuid(input.id);

      if (isUpdate) {
        const { data: existingRow } = await supabase
          .from('specialties')
          .select('id, organization_id, is_global_catalog')
          .eq('id', input.id!)
          .maybeSingle();

        if (!existingRow) {
          return { success: false, error: 'Especialidade não encontrada.' };
        }
        if (existingRow.is_global_catalog === true || existingRow.organization_id === null) {
          return {
            success: false,
            error:
              'Especialidades do catálogo padrão global não podem ser editadas. Crie uma especialidade personalizada da sua clínica se desejar customizar.',
          };
        }
        if (String(existingRow.organization_id) !== orgId) {
          return {
            success: false,
            error: 'Acesso negado: esta especialidade pertence a outra organização.',
          };
        }
      }

      // Verificar duplicidade na própria organização (sem impedir uso de catálogo global distinto se intencional)
      const { data: dupRows } = await supabase
        .from('specialties')
        .select('id, name, organization_id, is_global_catalog')
        .eq('organization_id', orgId)
        .ilike('name', trimmedName);

      const dupConflict = (dupRows || []).find((r) => String(r.id) !== input.id);
      if (dupConflict) {
        return {
          success: false,
          error: `Já existe uma especialidade personalizada chamada "${dupConflict.name}" nesta clínica.`,
        };
      }

      const payload: Record<string, unknown> = {
        organization_id: orgId,
        code: input.code?.trim() || null,
        name: trimmedName,
        category: input.category?.trim() || 'Personalizada da Clínica',
        classification: input.classification || 'specialty',
        council_type: input.councilType || 'CRM',
        description: input.description?.trim() || null,
        is_global_catalog: false,
        branch_scope: input.branchScope,
        is_active: Boolean(input.isActive),
        updated_at: new Date().toISOString(),
      };

      let savedRow: Record<string, unknown> | null = null;
      if (isUpdate) {
        const { data, error } = await supabase
          .from('specialties')
          .update(payload)
          .eq('id', input.id!)
          .eq('organization_id', orgId)
          .eq('is_global_catalog', false)
          .select('*')
          .single();

        if (error || !data) {
          return {
            success: false,
            error: translateSpecialtyPgError(error?.message, error?.code),
          };
        }
        savedRow = data as Record<string, unknown>;
      } else {
        const { data, error } = await supabase
          .from('specialties')
          .insert(payload)
          .select('*')
          .single();

        if (error || !data) {
          return {
            success: false,
            error: translateSpecialtyPgError(error?.message, error?.code),
          };
        }
        savedRow = data as Record<string, unknown>;
      }

      const specialtyId = String(savedRow.id);

      // Sincronizar filiais autorizadas (specialty_branches)
      const { error: delBranchErr } = await supabase
        .from('specialty_branches')
        .delete()
        .eq('specialty_id', specialtyId)
        .eq('organization_id', orgId);

      if (delBranchErr && !delBranchErr.message?.includes('does not exist')) {
        return {
          success: false,
          error: translateSpecialtyPgError(delBranchErr.message, delBranchErr.code),
        };
      }

      if (input.branchScope === 'specific_branches' && validBranchIds.length > 0) {
        const { error: insBranchErr } = await supabase.from('specialty_branches').insert(
          validBranchIds.map((bid) => ({
            organization_id: orgId,
            specialty_id: specialtyId,
            branch_id: bid,
          }))
        );
        if (insBranchErr) {
          return {
            success: false,
            error: translateSpecialtyPgError(insBranchErr.message, insBranchErr.code),
          };
        }
      }

      const branchMap = new Map<string, string[]>();
      if (input.branchScope === 'specific_branches') {
        branchMap.set(specialtyId, validBranchIds);
      }

      const specialty = mapDbSpecialtyRow(savedRow, branchMap);
      StorageService.saveSpecialty(specialty);

      void StorageService.addAuditLogToCloud({
        organizationId: orgId,
        action: isUpdate ? 'update_specialty' : 'create_specialty',
        entity: 'Especialidades Médicas',
        entityId: specialtyId,
        details: `${specialty.name} (${specialty.branchScope === 'specific_branches' ? `${validBranchIds.length} filial(is)` : 'Todas as filiais'})`,
      });

      return { success: true, specialty };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  },

  async toggleSpecialtyStatusInCloud(
    specialty: Specialty,
    organizationId: string,
    nextActive: boolean
  ): Promise<{ success: boolean; error?: string }> {
    if (specialty.isGlobalCatalog || !specialty.organizationId) {
      return {
        success: false,
        error: 'Especialidades do catálogo padrão global não podem ser inativadas por clínicas individuais.',
      };
    }
    if (!isSpecialtyUuid(specialty.id) || !isSpecialtyUuid(organizationId)) {
      return { success: false, error: 'Identificadores inválidos para alteração de status.' };
    }
    if (specialty.organizationId !== organizationId) {
      return {
        success: false,
        error: 'Acesso negado: especialidade pertence a outra organização.',
      };
    }
    const supabase = getSupabase();
    if (!supabase) {
      return { success: false, error: 'Conexão com o banco de dados não configurada.' };
    }

    try {
      const { error } = await supabase
        .from('specialties')
        .update({ is_active: nextActive, updated_at: new Date().toISOString() })
        .eq('id', specialty.id)
        .eq('organization_id', organizationId)
        .eq('is_global_catalog', false);

      if (error) {
        return { success: false, error: translateSpecialtyPgError(error.message, error.code) };
      }

      StorageService.saveSpecialty({ ...specialty, isActive: nextActive });
      void StorageService.addAuditLogToCloud({
        organizationId,
        action: nextActive ? 'activate_specialty' : 'inactivate_specialty',
        entity: 'Especialidades Médicas',
        entityId: specialty.id,
        details: `${specialty.name} -> ${nextActive ? 'Ativa' : 'Inativa'}`,
      });

      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  },

  async checkSpecialtyUsageInCloud(
    specialtyId: string,
    organizationId: string
  ): Promise<{ inUse: boolean; usageReason?: string }> {
    const supabase = getSupabase();
    if (!supabase || !isSpecialtyUuid(specialtyId) || !isSpecialtyUuid(organizationId)) {
      return { inUse: false };
    }

    try {
      const [profLinksRes, profPrimaryRes, srvPrimaryRes, srvLinksRes, waitRes] =
        await Promise.all([
          supabase
            .from('professional_specialties')
            .select('id', { count: 'exact', head: true })
            .eq('specialty_id', specialtyId),
          supabase
            .from('professionals')
            .select('id', { count: 'exact', head: true })
            .eq('organization_id', organizationId)
            .eq('specialty_id', specialtyId),
          supabase
            .from('services')
            .select('id', { count: 'exact', head: true })
            .eq('organization_id', organizationId)
            .eq('specialty_id', specialtyId),
          supabase
            .from('service_specialties')
            .select('id', { count: 'exact', head: true })
            .eq('specialty_id', specialtyId),
          supabase
            .from('waitlist')
            .select('id', { count: 'exact', head: true })
            .eq('organization_id', organizationId)
            .eq('specialty_id', specialtyId),
        ]);

      const profCount = (profLinksRes.count || 0) + (profPrimaryRes.count || 0);
      const srvCount = (srvPrimaryRes.count || 0) + (srvLinksRes.count || 0);
      const waitCount = waitRes.count || 0;

      if (profCount > 0 || srvCount > 0 || waitCount > 0) {
        const parts: string[] = [];
        if (profCount > 0) parts.push('profissionais cadastrados');
        if (srvCount > 0) parts.push('procedimentos/serviços');
        if (waitCount > 0) parts.push('lista de espera');
        return {
          inUse: true,
          usageReason: `Esta especialidade está vinculada a ${parts.join(', ')}. Por segurança histórica, não é permitido excluí-la fisicamente — utilize a inativação.`,
        };
      }
      return { inUse: false };
    } catch {
      return { inUse: false };
    }
  },

  async deleteSpecialtyInCloud(
    specialty: Specialty,
    organizationId: string
  ): Promise<{ success: boolean; blockedByUsage?: boolean; error?: string }> {
    if (specialty.isGlobalCatalog || !specialty.organizationId) {
      return {
        success: false,
        blockedByUsage: true,
        error: 'Especialidades do catálogo padrão global não podem ser excluídas.',
      };
    }
    if (!isSpecialtyUuid(specialty.id) || !isSpecialtyUuid(organizationId)) {
      return { success: false, error: 'Identificadores inválidos.' };
    }
    if (specialty.organizationId !== organizationId) {
      return {
        success: false,
        error: 'Acesso negado: esta especialidade pertence a outra organização.',
      };
    }
    const supabase = getSupabase();
    if (!supabase) {
      return { success: false, error: 'Conexão com o banco de dados não configurada.' };
    }

    const usage = await SpecialtiesCloudService.checkSpecialtyUsageInCloud(specialty.id, organizationId);
    if (usage.inUse) {
      return {
        success: false,
        blockedByUsage: true,
        error: usage.usageReason,
      };
    }

    try {
      const { error } = await supabase
        .from('specialties')
        .delete()
        .eq('id', specialty.id)
        .eq('organization_id', organizationId)
        .eq('is_global_catalog', false);

      if (error) {
        const translated = translateSpecialtyPgError(error.message, error.code);
        return {
          success: false,
          blockedByUsage: error.message?.includes('SPECIALTY_IN_USE'),
          error: translated,
        };
      }

      const remaining = StorageService.getSpecialties(organizationId).filter(
        (s) => s.id !== specialty.id
      );
      StorageService.replaceSpecialtiesCache(remaining);

      void StorageService.addAuditLogToCloud({
        organizationId,
        action: 'delete_specialty',
        entity: 'Especialidades Médicas',
        entityId: specialty.id,
        details: `${specialty.name} removida do catálogo da clínica`,
      });

      return { success: true };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  },

  async syncProfessionalSpecialtiesInCloud(params: {
    organizationId: string;
    professionalId: string;
    specialtyIds: string[];
    professionalBranchIds: string[];
    availableSpecialties?: Specialty[];
  }): Promise<{
    success: boolean;
    links: ProfessionalSpecialtyLink[];
    primarySpecialtyId: string;
    error?: string;
  }> {
    const supabase = getSupabase();
    if (!supabase || !isSpecialtyUuid(params.organizationId) || !isSpecialtyUuid(params.professionalId)) {
      return {
        success: false,
        links: [],
        primarySpecialtyId: '',
        error: 'Parâmetros inválidos para associação de especialidades.',
      };
    }

    const orgId = params.organizationId.trim();
    const profId = params.professionalId.trim();
    const uniqueSpecIds = Array.from(new Set(params.specialtyIds.filter(isSpecialtyUuid)));

    try {
      const { data: existingRows } = await supabase
        .from('professional_specialties')
        .select('id, specialty_id')
        .eq('organization_id', orgId)
        .eq('professional_id', profId);

      const existingIds = new Set(
        ((existingRows || []) as Array<Record<string, unknown>>).map((r) => String(r.specialty_id))
      );

      let catalog = params.availableSpecialties;
      if (!catalog || catalog.length === 0) {
        const fetched = await SpecialtiesCloudService.fetchSpecialtiesFromCloud({
          organizationId: orgId,
          includeInactive: true,
        });
        catalog = fetched.specialties;
      }
      const catalogMap = new Map(catalog.map((s) => [s.id, s]));

      for (const specId of uniqueSpecIds) {
        const spec = catalogMap.get(specId);
        const check = validateSpecialtyAssociationIntegrity({
          specialty: spec,
          organizationId: orgId,
          targetBranchIds: params.professionalBranchIds,
          isNewAssociation: !existingIds.has(specId),
        });
        if (!check.valid) {
          return {
            success: false,
            links: [],
            primarySpecialtyId: uniqueSpecIds[0] || '',
            error: check.reason,
          };
        }
      }

      const { error: delErr } = await supabase
        .from('professional_specialties')
        .delete()
        .eq('organization_id', orgId)
        .eq('professional_id', profId);

      if (delErr && !delErr.message?.includes('does not exist')) {
        return {
          success: false,
          links: [],
          primarySpecialtyId: uniqueSpecIds[0] || '',
          error: translateSpecialtyPgError(delErr.message, delErr.code),
        };
      }

      const links: ProfessionalSpecialtyLink[] = [];
      if (uniqueSpecIds.length > 0 && !delErr?.message?.includes('does not exist')) {
        const rowsToInsert = uniqueSpecIds.map((specId, idx) => ({
          organization_id: orgId,
          professional_id: profId,
          specialty_id: specId,
          is_primary: idx === 0,
          branch_scope: 'inherit',
          branch_ids: [],
        }));

        const { data: insertedRows, error: insErr } = await supabase
          .from('professional_specialties')
          .insert(rowsToInsert)
          .select('*');

        if (insErr) {
          return {
            success: false,
            links: [],
            primarySpecialtyId: uniqueSpecIds[0] || '',
            error: translateSpecialtyPgError(insErr.message, insErr.code),
          };
        }

        for (const row of (insertedRows || []) as Array<Record<string, unknown>>) {
          const specId = String(row.specialty_id);
          const spec = catalogMap.get(specId);
          links.push({
            id: String(row.id),
            organizationId: orgId,
            professionalId: profId,
            specialtyId: specId,
            specialtyName: spec?.name,
            isPrimary: Boolean(row.is_primary),
            branchScope: 'inherit',
            isSpecialtyActive: spec?.isActive !== false,
            associatedAt: row.associated_at ? String(row.associated_at) : undefined,
            updatedAt: row.updated_at ? String(row.updated_at) : undefined,
            updatedBy: row.updated_by ? String(row.updated_by) : undefined,
          });
        }
      }

      const primarySpecialtyId = uniqueSpecIds[0] || '';
      await supabase
        .from('professionals')
        .update({ specialty_id: primarySpecialtyId || null, updated_at: new Date().toISOString() })
        .eq('id', profId)
        .eq('organization_id', orgId);

      void StorageService.addAuditLogToCloud({
        organizationId: orgId,
        action: 'update_professional_specialties',
        entity: 'Profissionais',
        entityId: profId,
        details: `Especialidades associadas (${uniqueSpecIds.length}): ${uniqueSpecIds
          .map((id) => catalogMap.get(id)?.name || id)
          .join(', ') || 'Nenhuma'}`,
      });

      return { success: true, links, primarySpecialtyId };
    } catch (err) {
      return {
        success: false,
        links: [],
        primarySpecialtyId: uniqueSpecIds[0] || '',
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },
};
