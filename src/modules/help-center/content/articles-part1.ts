import { HelpArticle } from '../types';

export const HELP_ARTICLES_PART_1: HelpArticle[] = [
  // =========================================================================
  // 1. PRIMEIROS PASSOS
  // =========================================================================
  {
    slug: 'acessar-o-nexclin-e-criar-conta',
    title: 'Como acessar o NexClin e iniciar o teste gratuito',
    summary:
      'Passo a passo para entrar na sua clínica em app.nexclin.com.br ou criar uma nova organização com período de teste gratuito.',
    categorySlug: 'primeiros-passos',
    subcategorySlug: 'acesso-e-conta',
    moduleName: 'Acesso e Onboarding',
    status: 'published',
    audience: ['Administradores de clínica', 'Novos clientes', 'Recepção', 'Profissionais de saúde'],
    lastUpdated: '2026-12-29',
    readingMinutes: 3,
    keywords: ['login', 'entrar', 'primeiro acesso', 'teste grátis', 'trial', 'criar conta', 'app.nexclin.com.br'],
    synonyms: ['como entrar no sistema', 'abrir o nexclin', 'cadastrar minha clínica', 'endereço do sistema'],
    objective:
      'Orientar o acesso correto ao ambiente operacional da clínica e a criação de uma nova conta de teste sem confundir o site comercial com a aplicação.',
    prerequisites: [
      'Para acessar uma clínica já cadastrada: e-mail e senha criados pelo administrador da sua organização.',
      'Para iniciar um novo teste gratuito: nome da clínica, responsável, e-mail válido, telefone e senha de no mínimo 8 caracteres.',
    ],
    steps: [
      {
        title: 'Acesse o endereço correto',
        description:
          'Abra o navegador em https://app.nexclin.com.br para acessar o sistema operacional da clínica. O site institucional e comercial fica em https://www.nexclin.com.br.',
      },
      {
        title: 'Informe suas credenciais de acesso',
        description:
          'Na tela de login, preencha o e-mail corporativo ou cadastrado pela clínica e sua senha. Clique em entrar para carregar o ambiente da sua organização.',
      },
      {
        title: 'Se for um novo cliente, crie sua conta pelo site comercial',
        description:
          'Em https://www.nexclin.com.br, clique em "Teste grátis 10 dias" e preencha os dados da clínica, responsável, contato e senha. O servidor provisiona automaticamente a organização, a unidade matriz, uma sala inicial e o usuário administrador.',
      },
      {
        title: 'Conclua o assistente inicial',
        description:
          'No primeiro acesso do administrador, o assistente de implantação ajuda a revisar dados da clínica, especialidades, serviços e equipe antes de abrir a agenda.',
      },
    ],
    practicalExample: {
      title: 'Exemplo prático: clínica com mais de uma unidade',
      scenario:
        'Um gestor acabou de contratar o NexClin e quer que a recepcionista entre no sistema no computador da recepção.',
      outcome:
        'O gestor cadastra a recepcionista em Equipe & Permissões e envia apenas o endereço app.nexclin.com.br. A recepcionista faz login com seu próprio e-mail e senha, sem compartilhar a conta do administrador.',
    },
    expectedResult:
      'Você será direcionado ao Dashboard ou ao primeiro módulo liberado pelas suas permissões.',
    callouts: [
      {
        variant: 'info',
        title: 'Regra de teste gratuito',
        body: 'O prazo de 10 dias de teste gratuito é calculado no servidor. Cada e-mail ou documento (CNPJ/CPF) pode iniciar um único teste gratuito.',
      },
    ],
    troubleshooting: [
      {
        problem: 'Entrei em www.nexclin.com.br e não vejo minha agenda.',
        cause: 'O domínio principal exibe apenas o site comercial do NexClin.',
        solution: 'Clique em "Entrar na Clínica" no menu superior ou acesse diretamente https://app.nexclin.com.br.',
      },
      {
        problem: 'Mensagem informando que não há clínica vinculada ao usuário.',
        cause: 'O e-mail autenticado ainda não possui vínculo ativo com nenhuma organização.',
        solution: 'Peça ao administrador da clínica para confirmar o cadastro e o status ativo do usuário em Equipe & Permissões.',
      },
    ],
    relatedSlugs: ['recuperar-e-redefinir-senha', 'navegar-pelo-menu-e-filiais', 'cadastrar-usuarios-e-gerenciar-permissoes'],
    media: [
      {
        type: 'image',
        id: 'login-screen-guide',
        src: '/images/help/primeiros-passos/login-nexclin.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        pinsBakedIn: true,
        alt: 'Ilustração da tela de login do NexClin em app.nexclin.com.br com campos de e-mail, senha e botão Entrar na Clínica',
        caption: 'Tela de acesso operacional da clínica em app.nexclin.com.br/login.',
        annotations: [
          { number: 1, xPercent: 14, yPercent: 5, label: 'Confirme o endereço app.nexclin.com.br/login na barra do navegador' },
          { number: 2, xPercent: 35, yPercent: 44, label: 'Preencha o e-mail corporativo ou cadastrado pelo administrador' },
          { number: 3, xPercent: 65, yPercent: 51, label: 'Use "Esqueci minha senha" caso precise redefinir o acesso' },
          { number: 4, xPercent: 65, yPercent: 64, label: 'Clique em "Entrar na Clínica" para carregar seu ambiente' },
        ],
      },
    ],
    featured: true,
    order: 1,
  },
  {
    slug: 'recuperar-e-redefinir-senha',
    title: 'Como recuperar ou redefinir sua senha',
    summary:
      'Procedimento para solicitar link de recuperação de acesso quando você esquece a senha da sua conta NexClin.',
    categorySlug: 'primeiros-passos',
    subcategorySlug: 'acesso-e-conta',
    moduleName: 'Autenticação',
    status: 'published',
    audience: ['Todos os usuários'],
    lastUpdated: '2026-12-29',
    readingMinutes: 2,
    keywords: ['senha', 'esqueci minha senha', 'recuperar senha', 'redefinir senha', 'reset-password', 'token expirado'],
    synonyms: ['nao consigo entrar', 'esqueci a senha', 'trocar senha', 'link de senha nao chegou', 'desbloquear acesso'],
    objective:
      'Permitir que o próprio usuário redefina sua senha com segurança por meio do link enviado ao e-mail cadastrado.',
    prerequisites: [
      'Acesso à caixa de entrada do e-mail cadastrado no NexClin.',
    ],
    steps: [
      {
        title: 'Abra a tela de login',
        description:
          'Acesse https://app.nexclin.com.br/login e localize o botão "Esqueci minha senha" logo abaixo do campo de senha.',
      },
      {
        title: 'Solicite o e-mail de redefinição',
        description:
          'Informe exatamente o e-mail utilizado no seu login e envie a solicitação. O sistema enviará uma mensagem com o link seguro de recuperação.',
      },
      {
        title: 'Verifique sua caixa de entrada e spam',
        description:
          'Abra a mensagem recebida do remetente nao-responda@nexclin.com.br. Caso não encontre em alguns minutos, confira as pastas de Spam, Lixo Eletrônico ou Promoções.',
      },
      {
        title: 'Defina a nova senha',
        description:
          'Ao clicar no link do e-mail, você será levado à página de redefinição (/reset-password). Informe e confirme a nova senha e finalize para voltar ao login.',
      },
    ],
    expectedResult:
      'A senha antiga é substituída imediatamente e você pode entrar novamente em app.nexclin.com.br usando a nova senha.',
    troubleshooting: [
      {
        problem: 'O link de redefinição informa que expirou ou já foi usado.',
        cause: 'Links de recuperação são de uso único e possuem prazo de validade por segurança.',
        solution: 'Volte à tela de login, clique novamente em "Esqueci minha senha" e utilize apenas o link do e-mail mais recente.',
      },
      {
        problem: 'O e-mail não chega.',
        cause: 'O endereço informado pode estar diferente do cadastro ou ter sido filtrado pelo servidor de e-mail.',
        solution: 'Confira a grafia do e-mail, verifique a pasta de Spam e, se persistir, peça ao administrador da clínica para confirmar o e-mail cadastrado na aba Usuários do Sistema.',
      },
    ],
    relatedSlugs: ['acessar-o-nexclin-e-criar-conta', 'solucao-problemas-de-acesso-e-permissoes'],
    media: [
      {
        type: 'image',
        id: 'reset-password-flow-guide',
        src: '/images/help/primeiros-passos/redefinir-senha.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        pinsBakedIn: true,
        alt: 'Ilustração do fluxo em quatro etapas e da tela de redefinição de senha em app.nexclin.com.br/reset-password',
        caption: 'Fluxo de recuperação e tela para criação da nova senha com requisitos mínimos de segurança.',
        annotations: [
          { number: 1, xPercent: 35, yPercent: 50, label: 'Informe e confirme a nova senha' },
          { number: 2, xPercent: 35, yPercent: 71, label: 'Confira os requisitos mínimos de segurança exibidos na tela' },
          { number: 3, xPercent: 65, yPercent: 84, label: 'Salve a nova senha para retornar ao login' },
        ],
      },
    ],
    featured: true,
    order: 2,
  },
  {
    slug: 'navegar-pelo-menu-e-filiais',
    title: 'Navegando pelo menu operacional e trocando de filial',
    summary:
      'Conheça os módulos exibidos no menu lateral, como recolher a barra e como alternar entre matriz e filiais.',
    categorySlug: 'primeiros-passos',
    subcategorySlug: 'conhecendo-o-sistema',
    moduleName: 'Interface Principal',
    status: 'published',
    audience: ['Todos os usuários'],
    lastUpdated: '2026-12-29',
    readingMinutes: 3,
    keywords: ['menu', 'sidebar', 'barra lateral', 'filial ativa', 'navegação', 'módulos'],
    synonyms: ['onde fica', 'trocar unidade', 'recolher menu', 'não vejo um módulo'],
    objective:
      'Explicar a organização do menu lateral do NexClin e por que alguns módulos aparecem apenas para determinados perfis.',
    steps: [
      {
        title: 'Identifique os módulos disponíveis no menu lateral',
        description:
          'O menu operacional reúne: Dashboard, Agenda de Consultas, Procedimentos e Serviços, Especialidades Médicas, Painel de Chamada, Gestão de Pacientes, Prontuário Eletrônico, Central WhatsApp, Módulo Financeiro, Equipe & Permissões, Clínica & Filiais e Site Institucional.',
      },
      {
        title: 'Recolha ou expanda a barra lateral quando precisar de mais área',
        description:
          'No desktop, use o botão de recolher no topo do menu lateral para ganhar espaço na agenda ou no prontuário. Em telas menores, use o ícone de menu para abrir a gaveta lateral.',
      },
      {
        title: 'Confira sempre a unidade ativa',
        description:
          'Em clínicas com mais de uma unidade (matriz e filiais), verifique no topo da aplicação qual filial está selecionada antes de agendar consultas, cadastrar salas ou lançar movimentações financeiras.',
      },
    ],
    callouts: [
      {
        variant: 'permission',
        title: 'Por que um módulo pode não aparecer para mim?',
        body: 'O NexClin exibe no menu somente as áreas autorizadas para as suas funções e permissões. Caso precise acessar outro módulo, fale com o administrador da clínica.',
      },
    ],
    expectedResult:
      'Você consegue localizar rapidamente cada módulo da rotina e operar sempre na filial correta.',
    relatedSlugs: ['configurar-clinica-filiais-e-salas', 'cadastrar-usuarios-e-gerenciar-permissoes'],
    media: [
      {
        type: 'image',
        id: 'menu-and-branches-guide',
        src: '/images/help/primeiros-passos/menu-e-filiais.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        pinsBakedIn: true,
        alt: 'Ilustração da interface principal do NexClin destacando o menu lateral operacional e o seletor de filial ativa no topo',
        caption: 'Menu lateral agrupando os módulos autorizados e seletor de filial ativa na barra superior.',
        annotations: [
          { number: 1, xPercent: 18, yPercent: 21, label: 'Menu lateral com os módulos liberados para o seu perfil' },
          { number: 2, xPercent: 58, yPercent: 11, label: 'Identificação da organização e contexto atual' },
          { number: 3, xPercent: 74, yPercent: 11, label: 'Seletor de filial ativa — confira antes de agendar ou lançar registros' },
        ],
      },
    ],
    order: 1,
  },

  // =========================================================================
  // 2. CONFIGURAÇÃO DA CLÍNICA
  // =========================================================================
  {
    slug: 'configurar-clinica-filiais-e-salas',
    title: 'Como configurar dados da clínica, matriz, filiais e salas',
    summary:
      'Cadastre informações jurídicas, contato, endereço de cada unidade, salas de atendimento e regra de compartilhamento de pacientes.',
    categorySlug: 'configuracao-da-clinica',
    subcategorySlug: 'unidades-e-estrutura',
    moduleName: 'Clínica & Filiais',
    status: 'published',
    audience: ['Administradores de clínica'],
    requiredPermissions: ['Clínica & Filiais (Visualizar e Editar / Administrar)'],
    lastUpdated: '2026-12-29',
    readingMinutes: 5,
    keywords: ['clínica', 'filiais', 'matriz', 'salas', 'consultórios', 'cnpj', 'endereço', 'modelo a', 'modelo b'],
    synonyms: ['cadastrar unidade', 'nova filial', 'adicionar consultório', 'compartilhar pacientes entre unidades'],
    objective:
      'Estruturar corretamente os dados da organização, suas unidades físicas e a política de compartilhamento de base de pacientes.',
    prerequisites: [
      'Acesso ao módulo Clínica & Filiais.',
    ],
    steps: [
      {
        title: 'Abra Clínica & Filiais → Clínica & Unidades',
        description:
          'No menu lateral, clique em "Clínica & Filiais". Mantenha selecionada a aba "Clínica & Unidades".',
      },
      {
        title: 'Preencha os dados institucionais',
        description:
          'Atualize nome fantasia, razão social, CNPJ, telefone, e-mail, descrição institucional e demais informações exibidas no sistema e no site da clínica.',
      },
      {
        title: 'Gerencie matriz e filiais',
        description:
          'Cadastre ou edite cada unidade com endereço completo, cidade, estado, CEP e contato. Para clínicas multiunidade, escolha a política de pacientes de cada filial:',
        details: [
          'Modelo A (Exclusivo da filial): mantém os cadastros de pacientes isolados na própria unidade.',
          'Modelo B (Compartilhado com outras filiais): permite compartilhar a base de pacientes entre as unidades autorizadas da mesma organização.',
        ],
      },
      {
        title: 'Cadastre consultórios e salas',
        description:
          'Em cada filial, registre as salas ou consultórios disponíveis para uso na agenda e no painel de chamada.',
      },
      {
        title: 'Salve as alterações',
        description:
          'Confirme o salvamento e aguarde a confirmação visual antes de trocar de módulo.',
      },
    ],
    practicalExample: {
      title: 'Exemplo prático: rede com matriz e unidade bairro',
      scenario:
        'Uma clínica possui unidade Matriz e unidade Sul. Os mesmos pacientes costumam marcar retorno em qualquer uma das duas.',
      outcome:
        'O administrador configura as duas unidades como "Modelo B: Compartilhado com outras filiais", evitando duplicidade de fichas na recepção.',
    },
    expectedResult:
      'As unidades e salas passam a aparecer imediatamente nos filtros da agenda, vínculos de profissionais e formulários de atendimento.',
    troubleshooting: [
      {
        problem: 'Um paciente cadastrado na Matriz não aparece na Filial.',
        cause: 'Uma das unidades pode estar configurada como "Modelo A: Exclusivo da filial".',
        solution: 'Revise a política de compartilhamento da unidade em Clínica & Filiais → Clínica & Unidades (conforme recursos disponíveis no seu plano).',
      },
    ],
    relatedSlugs: ['configurar-selecao-automatica-e-google-calendar', 'gerenciar-pacientes'],
    media: [
      {
        type: 'image',
        id: 'clinic-settings-units',
        src: '/images/help/configuracao-clinica/clinica-e-filiais.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        pinsBakedIn: true,
        alt: 'Ilustração da aba Clínica e Unidades exibindo dados institucionais, matriz, filial, salas e regras Modelo A e Modelo B',
        caption: 'Gestão de dados jurídicos, matriz, filiais, consultórios e política de compartilhamento de pacientes.',
        annotations: [
          { number: 1, xPercent: 26, yPercent: 25, label: 'Aba "Clínica & Unidades" dentro de Clínica & Filiais' },
          { number: 2, xPercent: 90, yPercent: 66, label: 'Botão para cadastrar uma nova filial' },
          { number: 3, xPercent: 40, yPercent: 76, label: 'Definição da regra de compartilhamento de pacientes (Modelo A ou B)' },
        ],
      },
    ],
    order: 1,
  },
  {
    slug: 'configurar-selecao-automatica-e-google-calendar',
    title: 'Configurar seleção automática de profissional e Google Calendar',
    summary:
      'Entenda como habilitar ou desabilitar a seleção automática do profissional na agenda e como conectar a integração Google Agenda da clínica.',
    categorySlug: 'configuracao-da-clinica',
    subcategorySlug: 'preferencias-e-integracoes',
    moduleName: 'Clínica & Filiais → Integrações Avançadas',
    status: 'published',
    audience: ['Administradores de clínica'],
    requiredPermissions: ['Clínica & Filiais (Administrar / Editar)'],
    lastUpdated: '2026-12-29',
    readingMinutes: 5,
    keywords: ['seleção automática', 'autoSelectProfessional', 'google calendar', 'google agenda', 'oauth', 'integrações avançadas'],
    synonyms: ['escolher médico automaticamente', 'desabilitar seleção automática', 'conectar google agenda', 'sincronizar agenda'],
    objective:
      'Controlar se a tela de agendamento escolhe o profissional automaticamente pela especialidade/procedimento e configurar o OAuth 2.0 do Google Calendar da clínica.',
    steps: [
      {
        title: 'Acesse Clínica & Filiais → Integrações Avançadas',
        description:
          'No topo da tela "Clínica & Filiais", clique na aba "Integrações Avançadas".',
      },
      {
        title: 'Configure a regra de seleção automática de profissional',
        description:
          'Localize a opção de seleção automática do profissional na agenda. O comportamento padrão do NexClin é "Desabilitado (Padrão)".',
        details: [
          'Desabilitado (Padrão): a recepção sempre escolhe manualmente o profissional responsável pelo atendimento.',
          'Habilitado: ao selecionar um procedimento, o sistema pode pré-selecionar automaticamente o profissional conforme a regra de vínculo.',
        ],
      },
      {
        title: 'Conecte o Google Agenda (OAuth 2.0 por clínica)',
        description:
          'No cartão "Google Agenda Multi-Tenant (OAuth 2.0 por Clínica)", siga o fluxo de autorização da conta Google da clínica para permitir a criação e leitura das subagendas individuais dos profissionais.',
      },
      {
        title: 'Salve as configurações',
        description:
          'Após ajustar a opção ou concluir o OAuth, confira se o status foi salvo corretamente antes de testar um novo agendamento.',
      },
    ],
    callouts: [
      {
        variant: 'info',
        title: 'Segurança e validação dupla de disponibilidade',
        body: 'Quando a clínica utiliza o Google Calendar, o NexClin preserva a subagenda individual de cada profissional e valida conflitos em modo fail-closed: se não houver agenda aberta confirmada ou se a integração estiver inacessível, nenhum horário local é exibido falsamente como disponível.',
      },
    ],
    expectedResult:
      'A tela de agendamento passa a respeitar a política de seleção escolhida pela clínica e as subagendas dos profissionais podem ser sincronizadas.',
    relatedSlugs: ['configurar-expediente-e-agenda-do-profissional', 'como-agendar-consulta'],
    media: [
      {
        type: 'image',
        id: 'auto-select-google-calendar-guide',
        src: '/images/help/configuracao-clinica/selecao-automatica-e-google-calendar.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        pinsBakedIn: true,
        alt: 'Ilustração da aba Integrações Avançadas com opção de seleção automática de profissional e fluxo OAuth 2.0 do Google Agenda',
        caption: 'Preferência de seleção automática (Desabilitado por padrão) e conexão OAuth 2.0 por clínica com subagendas individuais.',
        annotations: [
          { number: 1, xPercent: 39, yPercent: 25, label: 'Acesse a aba "Integrações Avançadas"' },
          { number: 2, xPercent: 92, yPercent: 38, label: 'Chave para habilitar ou manter desabilitada a seleção automática' },
          { number: 3, xPercent: 88, yPercent: 57, label: 'Conexão da conta Google da clínica para sincronizar subagendas individuais' },
        ],
      },
    ],
    featured: true,
    order: 1,
  },

  // =========================================================================
  // 3. PROFISSIONAIS DE SAÚDE
  // =========================================================================
  {
    slug: 'cadastrar-profissional-de-saude',
    title: 'Como cadastrar e vincular profissionais de saúde',
    summary:
      'Adicione médicos e demais profissionais ao corpo clínico, vincule especialidades e defina em quais filiais eles atendem.',
    categorySlug: 'profissionais-de-saude',
    subcategorySlug: 'cadastro-e-vinculos',
    moduleName: 'Equipe & Permissões → Profissionais de Saúde',
    status: 'published',
    audience: ['Administradores de clínica', 'Gestores de operação'],
    requiredPermissions: ['Equipe & Permissões (Incluir / Editar)'],
    lastUpdated: '2026-12-29',
    readingMinutes: 4,
    keywords: ['profissional', 'médico', 'crm', 'conselho', 'especialidade', 'filiais', 'habilitado'],
    synonyms: ['cadastrar doutor', 'adicionar médico', 'corpo clínico', 'profissional não aparece na agenda'],
    objective:
      'Garantir que todos os profissionais de saúde ativos estejam corretamente cadastrados e vinculados às filiais e procedimentos que realizam.',
    steps: [
      {
        title: 'Abra Equipe & Permissões → Profissionais de Saúde',
        description:
          'No menu lateral, clique em "Equipe & Permissões" e selecione a aba "Profissionais de Saúde".',
      },
      {
        title: 'Inclua ou edite o profissional',
        description:
          'Preencha nome completo, número de conselho (ex.: CRM, CRO, CRP), contato e status ativo.',
      },
      {
        title: 'Vincule especialidades e filiais',
        description:
          'Associe as especialidades médicas e marque todas as unidades (matriz/filiais) onde o profissional atende.',
      },
      {
        title: 'Confira o vínculo com procedimentos',
        description:
          'No módulo "Procedimentos e Serviços", verifique se o profissional está habilitado para realizar os procedimentos desejados. Sem esse vínculo, ele poderá não ser listado ao agendar aquele procedimento específico.',
      },
    ],
    callouts: [
      {
        variant: 'tip',
        title: 'Profissional que também é administrador',
        body: 'Um administrador da clínica também pode ser cadastrado como médico ou outro profissional de saúde e acumular múltiplas funções na mesma organização.',
      },
    ],
    expectedResult:
      'O profissional ativo e vinculado aparece corretamente na seleção da agenda nas filiais e procedimentos habilitados.',
    relatedSlugs: ['configurar-expediente-e-agenda-do-profissional', 'gerenciar-servicos-e-especialidades', 'acumulo-de-funcoes-e-autogestao-admin'],
    media: [
      {
        type: 'image',
        id: 'professional-registration-guide',
        src: '/images/help/profissionais/cadastro-profissional.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        pinsBakedIn: true,
        alt: 'Ilustração da aba Profissionais de Saúde exibindo cartões fictícios com CRM, especialidades, filiais e procedimentos habilitados',
        caption: 'Listagem de profissionais de saúde com conselho, especialidades, filiais atendidas e atalho para expediente.',
        annotations: [
          { number: 1, xPercent: 42, yPercent: 25, label: 'Aba "Profissionais de Saúde" dentro de Equipe & Permissões' },
          { number: 2, xPercent: 90, yPercent: 17, label: 'Botão para incluir um novo profissional no corpo clínico' },
          { number: 3, xPercent: 30, yPercent: 79, label: 'Acesso rápido para editar dados cadastrais e expediente semanal' },
        ],
      },
    ],
    order: 1,
  },
  {
    slug: 'configurar-expediente-e-agenda-do-profissional',
    title: 'Como configurar dias de atendimento e expediente do profissional',
    summary:
      'Defina dias da semana, turnos de trabalho, intervalos e a situação da agenda aberta para liberar horários no agendamento.',
    categorySlug: 'profissionais-de-saude',
    subcategorySlug: 'expediente-e-agenda',
    moduleName: 'Equipe & Permissões / Editor de Expediente',
    status: 'published',
    audience: ['Administradores de clínica', 'Gestores de agenda', 'Profissionais de saúde'],
    requiredPermissions: ['Equipe & Permissões (Editar)'],
    lastUpdated: '2026-12-29',
    readingMinutes: 4,
    keywords: ['expediente', 'horário do médico', 'dias de atendimento', 'turno', 'agenda aberta', 'intervalo', 'bloqueio'],
    synonyms: ['horário do médico', 'configurar agenda do médico', 'liberar horários', 'abrir agenda', 'dias de trabalho'],
    objective:
      'Configurar corretamente a jornada semanal de atendimento do profissional para que o motor de disponibilidade calcule os horários livres reais.',
    steps: [
      {
        title: 'Abra o cadastro do profissional',
        description:
          'Vá em "Equipe & Permissões" → aba "Profissionais de Saúde" e clique para editar o profissional desejado.',
      },
      {
        title: 'Ative os dias da semana de atendimento',
        description:
          'No editor de expediente, selecione os dias em que o profissional atende na unidade (segunda a domingo) e defina horário de início e término de cada turno.',
      },
      {
        title: 'Informe intervalos e pausas',
        description:
          'Configure eventuais pausas de almoço ou intervalos entre turnos para evitar que a agenda ofereça horários indisponíveis.',
      },
      {
        title: 'Confirme a subagenda individual (se usar Google Calendar)',
        description:
          'Caso a clínica utilize o Google Calendar, verifique se a subagenda individual do profissional está conectada e sem bloqueios cobrindo o período.',
      },
      {
        title: 'Salve o cadastro e valide na Agenda de Consultas',
        description:
          'Salve o profissional e faça uma simulação rápida em "Agenda de Consultas" → Novo Agendamento para confirmar a exibição dos horários.',
      },
    ],
    callouts: [
      {
        variant: 'warning',
        title: 'Quando aparece "Profissional sem agenda aberta para o período desejado"',
        body: 'Essa mensagem significa que não existem turnos configurados ou horários abertos para o dia/período selecionado, ou que a agenda está integralmente bloqueada. Revise os dias da semana e horários do profissional.',
      },
    ],
    expectedResult:
      'Os horários livres correspondentes ao expediente e à duração do procedimento passam a aparecer no agendamento.',
    relatedSlugs: ['como-agendar-consulta', 'resolver-sem-horarios-e-profissionais-ocultos'],
    media: [
      {
        type: 'image',
        id: 'professional-schedule-editor-guide',
        src: '/images/help/profissionais/expediente-profissional.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        pinsBakedIn: true,
        alt: 'Ilustração do editor de expediente semanal do profissional com seleção de dias, turnos, intervalos e botão Salvar expediente',
        caption: 'Grade semanal de atendimento para configurar dias úteis, turnos, pausas e liberar horários na agenda.',
        annotations: [
          { number: 1, xPercent: 74, yPercent: 27, label: 'Atalho para preencher rapidamente de segunda a sexta' },
          { number: 2, xPercent: 24, yPercent: 35, label: 'Marque cada dia da semana em que o profissional atende na unidade' },
          { number: 3, xPercent: 45, yPercent: 35, label: 'Defina horários de início e fim de cada turno e intervalo' },
          { number: 4, xPercent: 90, yPercent: 17, label: 'Salve o expediente para atualizar imediatamente os horários livres' },
        ],
      },
    ],
    featured: true,
    order: 1,
  },

  // =========================================================================
  // 4. PACIENTES
  // =========================================================================
  {
    slug: 'gerenciar-pacientes',
    title: 'Como cadastrar, buscar, editar e inativar pacientes',
    summary:
      'Guia completo do módulo Gestão de Pacientes, incluindo consulta de histórico e comportamento de pacientes inativos.',
    categorySlug: 'pacientes',
    subcategorySlug: 'cadastro-e-gestao',
    moduleName: 'Gestão de Pacientes',
    status: 'published',
    audience: ['Recepção', 'Administradores de clínica', 'Profissionais de saúde'],
    requiredPermissions: ['Gestão de Pacientes (conforme operação: Ver / Incluir / Editar)'],
    lastUpdated: '2026-12-29',
    readingMinutes: 4,
    keywords: ['paciente', 'cadastro', 'cpf', 'telefone', 'whatsapp', 'status', 'inativo', 'buscar paciente'],
    synonyms: ['ficha do paciente', 'incluir paciente', 'alterar telefone', 'desativar paciente'],
    objective:
      'Manter a base de pacientes organizada, atualizada e pronta para agendamentos, comunicações e atendimento clínico.',
    steps: [
      {
        title: 'Acesse Gestão de Pacientes',
        description:
          'No menu lateral, clique em "Gestão de Pacientes". Use a barra de busca para evitar cadastros duplicados antes de incluir um novo registro.',
      },
      {
        title: 'Cadastre ou edite a ficha',
        description:
          'Clique para adicionar um novo paciente (ou abra um existente) e preencha os dados pessoais e de contato atualizados, especialmente telefone/WhatsApp e e-mail.',
      },
      {
        title: 'Consulte detalhes ou navegue para Agenda e Prontuário',
        description:
          'Na ficha do paciente, você pode visualizar os detalhes cadastrais e, conforme suas permissões, abrir diretamente o Prontuário Eletrônico ou iniciar um novo agendamento.',
      },
      {
        title: 'Ative ou inative um cadastro quando necessário',
        description:
          'Pacientes inativos preservam seu histórico clínico e financeiro, mas o sistema bloqueia novos agendamentos diretos para fichas inativas.',
      },
    ],
    callouts: [
      {
        variant: 'info',
        title: 'Compartilhamento entre filiais',
        body: 'A visibilidade do paciente entre unidades segue a política configurada em Clínica & Filiais (Modelo A exclusivo da filial ou Modelo B compartilhado).',
      },
    ],
    expectedResult:
      'O paciente fica disponível imediatamente para agendamento, prontuário (para perfis clínicos autorizados), financeiro e automações de WhatsApp.',
    relatedSlugs: ['configurar-clinica-filiais-e-salas', 'como-agendar-consulta', 'prontuario-eletronico-evolucao-e-anamnese'],
    media: [
      {
        type: 'image',
        id: 'patients-management-guide',
        src: '/images/help/pacientes/gestao-pacientes.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        pinsBakedIn: true,
        alt: 'Ilustração da tela Gestão de Pacientes com barra de busca, filtro de status, base compartilhada e ações rápidas fictícias',
        caption: 'Gestão de Pacientes com pesquisa por nome/CPF/telefone, status ativo/inativo e atalhos para Agenda e Prontuário.',
        annotations: [
          { number: 1, xPercent: 89, yPercent: 17, label: 'Botão para cadastrar um novo paciente' },
          { number: 2, xPercent: 42, yPercent: 27, label: 'Busque antes de cadastrar para evitar fichas duplicadas' },
          { number: 3, xPercent: 74, yPercent: 44, label: 'Ações rápidas para iniciar agendamento, abrir prontuário ou alterar status' },
        ],
      },
    ],
    order: 1,
  },

  // =========================================================================
  // 5. AGENDA E AGENDAMENTOS
  // =========================================================================
  {
    slug: 'como-agendar-consulta',
    title: 'Como agendar, confirmar, remarcar ou cancelar uma consulta',
    summary:
      'Fluxo completo na Agenda de Consultas: seleção de paciente, procedimento, profissional, horário disponível e status do atendimento.',
    categorySlug: 'agenda-e-agendamentos',
    subcategorySlug: 'operacao-da-agenda',
    moduleName: 'Agenda de Consultas',
    status: 'published',
    audience: ['Recepção', 'Administradores de clínica', 'Profissionais de saúde'],
    requiredPermissions: ['Agenda de Consultas (Incluir / Editar)'],
    lastUpdated: '2026-12-29',
    readingMinutes: 5,
    keywords: ['agendar', 'marcar consulta', 'novo agendamento', 'remarcar', 'confirmar', 'cancelar', 'status'],
    synonyms: ['marcar consulta', 'fazer agendamento', 'encaixar paciente', 'desmarcar consulta', 'reagendar'],
    objective:
      'Realizar agendamentos precisos evitando conflitos de horário e mantendo a agenda sincronizada com a disponibilidade real do profissional.',
    prerequisites: [
      'Paciente cadastrado e ativo.',
      'Procedimento/serviço cadastrado com duração definida.',
      'Profissional ativo, vinculado à filial e com expediente aberto.',
    ],
    steps: [
      {
        title: 'Abra Agenda de Consultas',
        description:
          'No menu lateral, acesse "Agenda de Consultas" e verifique se a filial selecionada no topo é a unidade correta do atendimento.',
      },
      {
        title: 'Inicie um Novo Agendamento',
        description:
          'Clique no botão de novo agendamento (ou em um horário livre na grade visual) para abrir o formulário.',
      },
      {
        title: 'Selecione paciente, procedimento e profissional',
        description:
          'Escolha o paciente ativo, o procedimento desejado e o profissional responsável. Com a seleção automática desabilitada (padrão), o usuário sempre escolhe manualmente o profissional.',
      },
      {
        title: 'Escolha a data e um horário disponível',
        description:
          'O sistema consulta a disponibilidade real considerando o expediente do profissional, reservas existentes, duração do procedimento e, quando ativo, a subagenda no Google Calendar.',
      },
      {
        title: 'Confirme e acompanhe o status',
        description:
          'Salve o agendamento. Depois, pela própria grade ou lista da agenda, atualize o status para confirmado, em atendimento, concluído, cancelado ou remarcado conforme a evolução do dia.',
      },
    ],
    practicalExample: {
      title: 'Exemplo prático: confirmação no dia anterior',
      scenario:
        'A recepção revisa todas as consultas do dia seguinte e precisa liberar um horário de desistência.',
      outcome:
        'Ao cancelar o atendimento na agenda, o horário volta a ficar livre conforme a política de disponibilidade e a recepção pode consultar a Lista de Espera para preencher a vaga.',
    },
    expectedResult:
      'A consulta fica registrada na grade visual da filial, pronta para chamada no Painel de Chamada e abertura do prontuário pelo profissional clínico.',
    troubleshooting: [
      {
        problem: 'Nenhum horário aparece ao selecionar o profissional.',
        cause: 'Expediente sem dias abertos, bloqueio no período ou falha na verificação do Google Calendar.',
        solution: 'Consulte o guia "Resolver horários indisponíveis e profissionais ausentes na agenda" na categoria Solução de Problemas.',
      },
    ],
    relatedSlugs: ['configurar-selecao-automatica-e-google-calendar', 'disponibilidade-e-lista-de-espera', 'resolver-sem-horarios-e-profissionais-ocultos'],
    media: [
      {
        type: 'image',
        id: 'appointments-modal-guide',
        src: '/images/help/agendamentos/agenda-e-novo-agendamento.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        pinsBakedIn: true,
        alt: 'Ilustração da Agenda de Consultas e do modal Novo Agendamento com seleção de paciente, procedimento, profissional e horários livres',
        caption: 'Grade visual da Agenda de Consultas com modal Novo Agendamento e validação dupla de horários disponíveis.',
        annotations: [
          { number: 1, xPercent: 57, yPercent: 37, label: 'Selecione um paciente com cadastro ativo' },
          { number: 2, xPercent: 95, yPercent: 45, label: 'Escolha o procedimento e o profissional manualmente (padrão)' },
          { number: 3, xPercent: 76, yPercent: 64, label: 'Escolha um dos horários confirmados livres para o período' },
          { number: 4, xPercent: 95, yPercent: 84, label: 'Confirme o agendamento para registrá-lo na grade da filial' },
        ],
      },
    ],
    featured: true,
    order: 1,
  },
  {
    slug: 'disponibilidade-e-lista-de-espera',
    title: 'Como funcionam a disponibilidade fail-closed e a Lista de Espera',
    summary:
      'Entenda por que o NexClin bloqueia horários não confirmados e como registrar pacientes aguardando encaixe ou cancelamento.',
    categorySlug: 'agenda-e-agendamentos',
    subcategorySlug: 'disponibilidade-e-espera',
    moduleName: 'Agenda de Consultas → Lista de Espera',
    status: 'published',
    audience: ['Recepção', 'Administradores de clínica', 'Gestores de agenda'],
    requiredPermissions: ['Agenda de Consultas (Ver / Incluir / Editar)'],
    lastUpdated: '2026-12-29',
    readingMinutes: 4,
    keywords: ['lista de espera', 'cancelamento', 'encaixe', 'fail-closed', 'sem agenda aberta', 'aguardar confirmação'],
    synonyms: ['fila de espera', 'paciente esperando vaga', 'desistência', 'profissional sem agenda aberta'],
    objective:
      'Gerenciar com transparência situações em que o profissional está sem horário livre e aproveitar vagas abertas por cancelamentos.',
    steps: [
      {
        title: 'Compreenda a regra de validação de horários',
        description:
          'O NexClin adota validação conservadora (fail-closed): se não houver agenda aberta confirmada para o período desejado ou se a validação externa com o Google Calendar falhar, nenhum horário é apresentado falsamente como confirmado.',
      },
      {
        title: 'Abra a Lista de Espera',
        description:
          'Em "Agenda de Consultas", clique no botão "Lista de Espera" para visualizar os pacientes aguardando horário na unidade ativa.',
      },
      {
        title: 'Registre um novo paciente na fila',
        description:
          'Clique em "Novo Paciente na Lista de Espera", informe paciente, preferência de atendimento e salve. A entrada é sincronizada com a nuvem da filial.',
      },
      {
        title: 'Converta em agendamento quando surgir uma vaga',
        description:
          'Quando houver um cancelamento ou abertura de agenda, use a lista de espera para contatar o paciente, efetuar o agendamento e remover o registro concluído da fila.',
      },
    ],
    expectedResult:
      'Sua equipe reduz ociosidade de agenda por desistências e evita prometer horários sem confirmação real.',
    relatedSlugs: ['como-agendar-consulta', 'configurar-expediente-e-agenda-do-profissional'],
    media: [
      {
        type: 'image',
        id: 'availability-failclosed-waitlist-guide',
        src: '/images/help/agendamentos/fluxo-disponibilidade-e-espera.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        alt: 'Diagrama explicando as três etapas da validação fail-closed de horários e o encaminhamento para a Lista de Espera',
        caption: 'Fluxo de validação conservadora (fail-closed) entre expediente, reservas locais e Google Calendar, conectado à Lista de Espera.',
      },
    ],
    order: 1,
  },

  // =========================================================================
  // 6. ATENDIMENTO CLÍNICO (PEP)
  // =========================================================================
  {
    slug: 'prontuario-eletronico-evolucao-e-anamnese',
    title: 'Prontuário Eletrônico: anamnese estruturada, evoluções e linha do tempo',
    summary:
      'Registre atendimentos clínicos com abas de anamnese, evoluções com anexos, adendos e histórico cronológico do paciente.',
    categorySlug: 'atendimento-clinico',
    subcategorySlug: 'registro-clinico',
    moduleName: 'Prontuário Eletrônico',
    status: 'published',
    audience: ['Médicos', 'Profissionais de saúde com permissão clínica'],
    requiredPermissions: ['Prontuário Eletrônico (acesso explícito concedido por função clínica)'],
    lastUpdated: '2026-12-29',
    readingMinutes: 5,
    keywords: ['prontuário', 'pep', 'anamnese', 'evolução', 'soap', 'adendo', 'anexos', 'timeline', 'linha do tempo'],
    synonyms: ['prontuário eletrônico', 'atender paciente', 'escrever evolução', 'ficha clínica', 'histórico médico'],
    objective:
      'Conduzir e documentar o atendimento clínico completo no prontuário eletrônico mantendo rastreabilidade e sigilo médico.',
    prerequisites: [
      'Usuário deve possuir permissão explícita para o módulo Prontuário Eletrônico (mesmo administradores não recebem acesso automático sem função clínica/permissão dedicada).',
      'Paciente cadastrado na clínica/filial.',
    ],
    steps: [
      {
        title: 'Abra o Prontuário Eletrônico',
        description:
          'Acesse "Prontuário Eletrônico" no menu lateral (ou clique diretamente no paciente a partir da Agenda de Consultas ou Gestão de Pacientes) e selecione o paciente.',
      },
      {
        title: 'Preencha a aba Anamnese',
        description:
          'Use a anamnese estruturada para registrar queixa principal, histórico clínico, alergias, antecedentes e demais campos clínicos do paciente.',
      },
      {
        title: 'Registre a evolução do atendimento',
        description:
          'Na aba "Evoluções", registre o atendimento clínico (inclusive anexos vinculados ao registro quando necessário).',
      },
      {
        title: 'Use adendos para retificações ou complementos',
        description:
          'Após o registro, utilize o fluxo de adendo para acrescentar informações complementares preservando o histórico original auditável.',
      },
      {
        title: 'Acompanhe a Linha do Tempo',
        description:
          'A aba de linha do tempo reúne cronologicamente os eventos clínicos registrados para leitura rápida antes de cada retorno.',
      },
    ],
    callouts: [
      {
        variant: 'permission',
        title: 'Sigilo clínico para administradores',
        body: 'Por segurança e conformidade, o perfil Administrador da Clínica (clinic_admin) não acessa prontuários automaticamente. Se o administrador também for médico, acumule a função de Médico (ou conceda explicitamente a permissão clínica em Equipe & Permissões).',
      },
    ],
    expectedResult:
      'O registro clínico fica salvo no histórico seguro do paciente, acessível apenas a usuários autorizados da clínica.',
    relatedSlugs: ['antropometria-prescricoes-atestados-e-exames', 'acumulo-de-funcoes-e-autogestao-admin'],
    media: [
      {
        type: 'image',
        id: 'medical-record-soap-guide',
        src: '/images/help/atendimento-clinico/prontuario-eletronico-anamnese-evolucao.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        pinsBakedIn: true,
        alt: 'Ilustração do Prontuário Eletrônico do NexClin com sete abas clínicas, evolução SOAP demonstrativa, adendo e linha do tempo',
        caption: 'Tela do Prontuário Eletrônico destacando as abas clínicas, registro de evolução com adendo auditável e linha do tempo.',
        annotations: [
          { number: 1, xPercent: 33, yPercent: 33, label: 'Navegue entre Anamnese, Evoluções, Antropometria, Prescrições, Atestados, Exames e Linha do Tempo' },
          { number: 2, xPercent: 64, yPercent: 82, label: 'Use "Adicionar Adendo" para complementos sem alterar o registro original' },
          { number: 3, xPercent: 85, yPercent: 40, label: 'Acompanhe o histórico cronológico completo do paciente' },
        ],
      },
    ],
    featured: true,
    order: 1,
  },
  {
    slug: 'antropometria-prescricoes-atestados-e-exames',
    title: 'Antropometria, bioimpedância, prescrições, atestados e exames',
    summary:
      'Como utilizar as abas complementares do Prontuário Eletrônico para avaliação física, emissão de documentos e controle de exames.',
    categorySlug: 'atendimento-clinico',
    subcategorySlug: 'documentos-e-exames',
    moduleName: 'Prontuário Eletrônico',
    status: 'published',
    audience: ['Médicos', 'Profissionais de saúde habilitados'],
    requiredPermissions: ['Prontuário Eletrônico (Incluir / Editar)'],
    lastUpdated: '2026-12-29',
    readingMinutes: 4,
    keywords: ['antropometria', 'bioimpedância', 'prescrição', 'receita', 'atestado', 'exames', 'pedido de exame'],
    synonyms: ['emitir receita', 'fazer atestado', 'registrar peso', 'lancar exame', 'receituario'],
    objective:
      'Reunir na mesma tela do paciente as medidas evolutivas, prescrições, atestados médicos e solicitações/resultados de exames.',
    steps: [
      {
        title: 'Selecione o paciente no Prontuário Eletrônico',
        description:
          'Com o prontuário do paciente aberto, utilize as abas superiores do módulo para navegar entre cada recurso clínico.',
      },
      {
        title: 'Registre medidas em Antropometria e Bioimpedância',
        description:
          'Informe peso, medidas corporais e indicadores disponíveis para acompanhar a evolução física do paciente ao longo das consultas.',
      },
      {
        title: 'Emita prescrições e atestados',
        description:
          'Use as abas "Prescrições" e "Atestados" para cadastrar os dados do receituário ou atestado e gerar o documento correspondente.',
      },
      {
        title: 'Gerencie pedidos e resultados de exames',
        description:
          'Na aba "Exames", registre solicitações laboratoriais e cadastre resultados recebidos para consulta rápida nos retornos.',
      },
    ],
    callouts: [
      {
        variant: 'limitation',
        title: 'Observação sobre assinatura digital ICP-Brasil e telemedicina',
        body: 'Este módulo gera e organiza os registros e documentos clínicos dentro da plataforma. Caso sua clínica exija assinatura digital externa com certificado ICP-Brasil ou integração com farmácias/laboratórios específicos, valide a disponibilidade antes da operação.',
      },
    ],
    expectedResult:
      'Todos os documentos, medidas e exames ficam associados ao paciente e visíveis na linha do tempo do prontuário.',
    relatedSlugs: ['prontuario-eletronico-evolucao-e-anamnese'],
    media: [
      {
        type: 'image',
        id: 'clinical-documents-exams-guide',
        src: '/images/help/atendimento-clinico/documentos-clinicos-e-exames.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        alt: 'Ilustração das abas complementares do Prontuário Eletrônico: Antropometria e Bioimpedância, Prescrições, Atestados e Exames',
        caption: 'Resumo visual das abas complementares do Prontuário Eletrônico e nota sobre integrações externas.',
      },
    ],
    order: 1,
  },
];
