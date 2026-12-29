import { HelpCategory } from '../types';

export const HELP_CATEGORIES: HelpCategory[] = [
  {
    slug: 'primeiros-passos',
    title: 'Primeiros Passos',
    shortTitle: 'Primeiros Passos',
    description:
      'Acesso inicial à plataforma, criação da conta de teste, recuperação de senha, navegação e configuração guiada.',
    iconName: 'rocket',
    order: 1,
    subcategories: [
      {
        slug: 'acesso-e-conta',
        title: 'Acesso e Conta',
        description: 'Primeiro acesso, login e recuperação de senha.',
      },
      {
        slug: 'conhecendo-o-sistema',
        title: 'Conhecendo o Sistema',
        description: 'Interface principal, menu lateral e assistente inicial.',
      },
    ],
  },
  {
    slug: 'configuracao-da-clinica',
    title: 'Configuração da Clínica',
    shortTitle: 'Clínica e Filiais',
    description:
      'Dados cadastrais, matriz e filiais, consultórios, regra de seleção automática de profissional e integrações.',
    iconName: 'building',
    order: 2,
    subcategories: [
      {
        slug: 'unidades-e-estrutura',
        title: 'Unidades e Estrutura',
        description: 'Dados institucionais, filiais, salas e compartilhamento de pacientes.',
      },
      {
        slug: 'preferencias-e-integracoes',
        title: 'Preferências e Integrações',
        description: 'Seleção de profissionais, Google Calendar e conexões avançadas.',
      },
    ],
  },
  {
    slug: 'profissionais-de-saude',
    title: 'Profissionais de Saúde',
    shortTitle: 'Profissionais',
    description:
      'Cadastro do corpo clínico, vínculos com unidades e especialidades, dias de atendimento, expediente e Google Agenda individual.',
    iconName: 'stethoscope',
    order: 3,
    subcategories: [
      {
        slug: 'cadastro-e-vinculos',
        title: 'Cadastro e Vínculos',
        description: 'Perfis clínicos, conselhos profissionais e filiais.',
      },
      {
        slug: 'expediente-e-agenda',
        title: 'Expediente e Agenda',
        description: 'Horários de trabalho, bloqueios e subagenda do Google Calendar.',
      },
    ],
  },
  {
    slug: 'pacientes',
    title: 'Pacientes',
    shortTitle: 'Pacientes',
    description:
      'Cadastro, busca, histórico, status ativo ou inativo e regras de compartilhamento entre filiais.',
    iconName: 'users',
    order: 4,
    subcategories: [
      {
        slug: 'cadastro-e-gestao',
        title: 'Cadastro e Gestão',
        description: 'Inclusão, edição, pesquisa e ativação/inativação de pacientes.',
      },
    ],
  },
  {
    slug: 'agenda-e-agendamentos',
    title: 'Agenda e Agendamentos',
    shortTitle: 'Agenda',
    description:
      'Agendamento de consultas, seleção de profissional, verificação de disponibilidade, lista de espera e confirmações.',
    iconName: 'calendar',
    order: 5,
    subcategories: [
      {
        slug: 'operacao-da-agenda',
        title: 'Operação da Agenda',
        description: 'Como agendar, remarcar, confirmar e cancelar atendimentos.',
      },
      {
        slug: 'disponibilidade-e-espera',
        title: 'Disponibilidade e Lista de Espera',
        description: 'Regras de horários abertos, reservas e fila de cancelamentos.',
      },
    ],
  },
  {
    slug: 'atendimento-clinico',
    title: 'Atendimento Clínico',
    shortTitle: 'Prontuário (PEP)',
    description:
      'Prontuário eletrônico com anamnese estruturada, evoluções, antropometria e bioimpedância, prescrições, atestados, exames e linha do tempo.',
    iconName: 'file-text',
    order: 6,
    subcategories: [
      {
        slug: 'registro-clinico',
        title: 'Registro Clínico',
        description: 'Anamnese, evoluções SOAP/livre, adendos e anexos.',
      },
      {
        slug: 'documentos-e-exames',
        title: 'Documentos e Exames',
        description: 'Antropometria, prescrições, atestados, pedidos e resultados de exames.',
      },
    ],
  },
  {
    slug: 'servicos-e-procedimentos',
    title: 'Serviços e Procedimentos',
    shortTitle: 'Serviços e Especialidades',
    description:
      'Catálogo de especialidades médicas, procedimentos, duração de atendimento, valores e vínculo com profissionais habilitados.',
    iconName: 'clipboard-list',
    order: 7,
    subcategories: [
      {
        slug: 'catalogo-clinico',
        title: 'Catálogo Clínico',
        description: 'Especialidades, procedimentos e regras de vinculação.',
      },
    ],
  },
  {
    slug: 'paineis-e-gestao',
    title: 'Painéis e Gestão',
    shortTitle: 'Painéis e Operação',
    description:
      'Dashboard gerencial, indicadores de atendimento, Painel de Chamada para TV/fila, Módulo Financeiro e Central WhatsApp.',
    iconName: 'layout-dashboard',
    order: 8,
    subcategories: [
      {
        slug: 'indicadores-e-fila',
        title: 'Indicadores e Fila',
        description: 'Dashboard e Painel de Chamada público.',
      },
      {
        slug: 'financeiro-e-comunicacao',
        title: 'Financeiro e Comunicação',
        description: 'Contas, baixas, categorias e disparos via WhatsApp.',
      },
    ],
  },
  {
    slug: 'site-e-presenca-digital',
    title: 'Site e Presença Digital',
    shortTitle: 'Site da Clínica',
    description:
      'Construtor de site institucional da clínica, identidade visual, conteúdo, SEO, subdomínio automático e domínio próprio.',
    iconName: 'globe',
    order: 9,
    subcategories: [
      {
        slug: 'editor-do-site',
        title: 'Editor do Site',
        description: 'Tema, banner, serviços, equipe e SEO.',
      },
      {
        slug: 'dominios-e-publicacao',
        title: 'Domínios e Publicação',
        description: 'Subdomínio NexClin, domínio personalizado e validação DNS.',
      },
    ],
  },
  {
    slug: 'administracao-e-seguranca',
    title: 'Administração e Segurança',
    shortTitle: 'Equipe e Segurança',
    description:
      'Usuários do sistema, acúmulo de múltiplas funções, matriz de permissões por módulo, autogerenciamento do administrador e isolamento de dados.',
    iconName: 'shield',
    order: 10,
    subcategories: [
      {
        slug: 'equipe-e-permissoes',
        title: 'Equipe e Permissões',
        description: 'Controle de acesso, papéis acumulados e privilégios clínicos.',
      },
      {
        slug: 'seguranca-e-assinatura',
        title: 'Segurança e Assinatura',
        description: 'Isolamento multi-tenant, auditoria e ciclo da licença.',
      },
    ],
  },
  {
    slug: 'solucao-de-problemas',
    title: 'Solução de Problemas',
    shortTitle: 'Resolução de Dúvidas',
    description:
      'Guias rápidos para diagnosticar horários indisponíveis, profissionais ocultos, erros de acesso, permissões e dúvidas frequentes.',
    iconName: 'life-buoy',
    order: 11,
    subcategories: [
      {
        slug: 'diagnosticos-frequentes',
        title: 'Diagnósticos Frequentes',
        description: 'Soluções diretas para os problemas mais comuns no dia a dia.',
      },
    ],
  },
];
