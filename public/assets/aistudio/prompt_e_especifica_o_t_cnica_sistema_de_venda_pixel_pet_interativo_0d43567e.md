# Especificação Técnica & Prompt de Desenvolvimento: Plataforma de Venda e Geração Automática de Desktop Pets em Pixel Art

## 1. Visão Geral do Projeto
Desenvolver uma **plataforma web de vendas (e-commerce / SaaS)** onde clientes possam enviar fotos reais de seus animais de estimação (1 a 3 fotos), escolher o tipo de animal, personalidade, comportamentos e brinquedos, efetuar o pagamento online e receber automaticamente um **Desktop Pet Interativo em Pixel Art** pronto para rodar no Windows (sem precisar instalar dependências externas).

O sistema é dividido em **3 pilares principais**:
1. **Frontend (Tela de Venda e Configurador Interativo):** Experiência visual atraente, upload de fotos, seleção de opções e checkout.
2. **Backend & Pipeline de IA (Fábrica Automática):** Geração das folhas de sprites em Pixel Art via IA, recorte e limpeza automática em Python (pronto para fundos escuros) e empacotamento automático do executável/ZIP.
3. **Motor do Desktop Pet (Cliente Windows Nativo):** Aplicação ultraleve em C#/.NET (ou empacotada via PowerShell/EXE) com transparência real por pixel, física, animações fluidas e interações.

---

## 2. Como o Produto Final Funciona (O Desktop Pet)
O produto entregue ao cliente é um pacote `.zip` (ou instalador `.exe`) que roda nativamente no Windows **sem exigir Node.js, Electron ou internet**.

### 2.1. Arquitetura Técnica do Motor Windows
* **Tecnologia:** C# (.NET Framework nativo do Windows) com `System.Windows.Forms` e `System.Drawing` (pode ser compilado em `.exe` leve ou executado via script `.ps1` + lançador silencioso `.vbs`/`.bat`).
* **Transparência Real e Click-Through:** Utiliza APIs nativas do Windows (`user32.dll` / `gdi32.dll` — `UpdateLayeredWindow` com `WS_EX_LAYERED`, `WS_EX_TOOLWINDOW` e `WS_EX_TOPMOST`). Apenas os pixels opacos do pet interceptam cliques; o resto da tela continua 100% clicável.
* **Posicionamento:** Fica sempre acima das janelas comuns (`TopMost`), ancorado exatamente sobre a barra de tarefas (`Screen.PrimaryScreen.WorkingArea`), rodando a ~50 FPS (`Timer` de 20ms).
* **Bandeja do Sistema (`NotifyIcon`):** Ícone personalizado ao lado do relógio + menu de contexto completo ao clicar com o botão direito no pet ou no ícone.

### 2.2. Interações, Física e Comportamentos
* **Controles do Mouse:**
  * *Clique simples:* Carinho (animação feliz + partículas de corações `♥`).
  * *Clique duplo:* Salto brincalhão ou pirueta acrobática.
  * *Arrastar e soltar:* Pega o pet no colo (`grab`) e, ao soltar no ar, aplica gravidade (`fall1`/`fall2`) até pousar na barra de tarefas.
  * *Seguir o mouse:* Modo ativável no menu onde o pet persegue o cursor.
* **Animações Base (35 sprites por pet no padrão ouro v7):**
  * `idle1–3` (parado e piscando)
  * `walk1–8` (caminhada fluida em 8 quadros sincronizada com a velocidade real para não "patinar")
  * `run1–8` (galope/corrida em 8 quadros)
  * `stretch1–2` (espreguiçando)
  * `sleep1–2` (dormindo com partículas `Zzz`)
  * `happy1–3` (feliz/carinho)
  * `crouch`, `jump`, `grab`, `fall1–2`
* **Personalidades Dinâmicas (Sprites e Regras Extras):**
  * **Brabo / Marrento:** Sprites `hiss` (rosnar/arrepiar), `bite` (morder com `NHAC!`), `scratch_prep` e `scratch` (arranhar com `SLASH!`). Fica irritado se o mouse ficar parado em cima dele ou ao ser solto após arrastar.
  * **Elétrico / Acrobático:** Sprites `stalk` (espreita), `sprint` (modo *Zoomies* 60% mais rápido com faíscas `⚡`), `flip` e `spin_jump` (piruetas no ar).
  * **Carinhoso / Manso:** Maior frequência de poses felizes, corações e busca por atenção.
  * **Dorminhoco / Preguiçoso:** Passa mais tempo cochilando, espreguiçando e andando devagar.
* **Brinquedos e Interações em Dupla (11 sprites extras):**
  * **Bolinha (lã ou tênis):** 4 quadros de rotação (`ball1–4`), física de arremesso, gravidade e quique nas bordas da tela. Os pets correm atrás e rebatem com a patinha.
  * **Caça:** Ratinho de corda (`mouse1–2`) que foge e dribla nos cantos, e borboleta (`butterfly1–2`) que voa em trajetória senoidal.
  * **Modo Dupla (2 Pets):** Brincadeira de *Pega-pega* (trocam quem persegue e quem foge) e *Soneca Juntos* (`cuddle1–2`, onde caminham até se encontrar e dormem abraçados).

---

## 3. Especificação da Tela de Venda e Configurador (Frontend)

Crie uma aplicação web moderna, responsiva e focada em conversão (sugestão de stack: **Next.js / React + Tailwind CSS**).

### 3.1. Seções da Página de Venda (Landing + Configurador)
1. **Hero Section:**
   * Demonstração interativa ao vivo na própria página (um pet em pixel art andando no rodapé do site que o visitante pode clicar e testar!).
   * Chamada principal: *"Transforme seu pet real em um companheiro interativo em Pixel Art para a tela do seu computador."*
2. **Configurador Passo a Passo (Wizard ou Tela Única Interativa):**
   * **Passo 1 — Upload das Fotos:**
     * Área de *Drag & Drop* para subir **1, 2 ou 3 fotos** do pet (JPG, PNG, WEBP).
     * Dica visual: *"Envie de 1 a 3 fotos com boa iluminação mostrando o rosto, cores e manchas do seu bichinho."*
     * Opção de selecionar **Pacote Individual (1 Pet)** ou **Pacote Dupla (2 Pets que interagem entre si)** — se escolher dupla, libera o upload de fotos e nome para o segundo pet.
   * **Passo 2 — Identidade do Pet:**
     * **Nome do Pet** (ex.: Mostarda, Lily) — este nome será exibido no menu do Windows e na bandeja do sistema.
     * **Tipo de Animal** (cards clicáveis): Gato, Cachorro, Coelho, Pássaro, Hamster, Outro (campo de texto).
     * **Acessórios Opcionais** (checkboxes/tags): Coleira colorida, Lacinho, Bandana, Óculos, Chapéu, Nenhum.
   * **Passo 3 — Personalidade e Comportamento:**
     * Seleção de perfil principal (cards com ícones e prévia do comportamento):
       * *Carinhoso & Manso*
       * *Brabo & Marrento* (rosna, morde e arranha)
       * *Elétrico & Acrobático* (zoomies, espreita e piruetas)
       * *Dorminhoco & Tranquilo*
       * *Personalizado*
     * **Campo de Descrição Livre:** *"Conte alguma mania, marca especial ou personalidade diferente do seu pet (ex: tem uma mancha em forma de coração nas costas, adora perseguir o mouse, é ciumento)."*
   * **Passo 4 — Brinquedos e Extras:**
     * Seleção de brinquedos inclusos ou adicionais (*upsell*): Bolinha de Lã / Tênis, Ratinho de Corda, Borboleta Azul, Pacote Completo de Brincadeiras.
   * **Passo 5 — Resumo e Checkout:**
     * Resumo visual das escolhas + preço dinâmico (Individual vs. Dupla + Extras).
     * Campo de e-mail para recebimento do link de download.
     * Integração de pagamento (Pix e Cartão de Crédito via **Stripe** ou **Mercado Pago**).
3. **Tela de Acompanhamento do Pedido (Status em Tempo Real):**
   * Após confirmação do pagamento, exibe barra de progresso:
     1. *Analisando fotos do seu pet...*
     2. *Desenhando sprites em Pixel Art...*
     3. *Recortando e limpando animações...*
     4. *Empacotando seu Desktop Pet...*
     5. *Pronto! Botão de Download + envio automático por e-mail.*

---

## 4. Pipeline Automatizado de Geração (Backend & Workers)

Sugestão de stack: **Node.js ou Python (FastAPI)** + **Fila de Jobs (Redis + BullMQ ou Celery)** + **Storage (AWS S3 / Cloudflare R2)**.

### 4.1. Fluxo do Worker após Pagamento Aprovado (Webhook)
1. **Análise das Fotos (Visão Computacional / LLM Multimodal):**
   * Envia as 1–3 fotos + descrição do cliente para um modelo multimodal (ex.: Gemini / GPT-4o) para gerar uma **descrição visual consistente (Character Sheet Prompt)** detalhando pelagem, cores exatas, manchas, formato das orelhas, cor dos olhos e acessórios.
2. **Geração das Folhas de Sprites (IA Generativa de Imagem):**
   * Gera as folhas de sprites em estilo **Pixel Art 16-bit/32-bit com contorno escuro**, mantendo proporção fixa e **fundo cinza chapado uniforme (`RGB ~213,213,213`)** para facilitar o recorte perfeito:
     * *Folha 1 (Base):* `idle1–3`, `stretch1–2`, `sleep1–2`, `happy1–3`, `crouch`, `jump`, `grab`, `fall1–2`.
     * *Folha 2 (Locomoção Fluida):* `walk1–8` e `run1–8`.
     * *Folha 3 (Personalidade):* Poses específicas do perfil escolhido (ex.: `hiss`, `bite`, `scratch` ou `stalk`, `sprint`, `flip`, `spin_jump`).
     * *Folha 4 (Se for Dupla):* `cuddle1–2` com os dois pets juntos.
3. **Processamento e Limpeza de Sprites (Script Python — `Pillow`, `NumPy`, `SciPy`):**
   * **Remoção de fundo por Flood-Fill:** Remove o fundo cinza externo e bolsões internos (ex.: vãos entre as patas cruzadas na caminhada).
   * **Limpeza anti-halo para fundos escuros:** Remove pixels de anti-aliasing claros ao redor do contorno escuro e **zera os canais RGB (`0,0,0,0`) em toda área transparente**, evitando pontinhos brancos em papéis de parede pretos.
   * **Alinhamento em Canvas Uniforme:** Recorta cada pose, aplica redimensionamento `NEAREST` (preservando os pixels nítidos) e centraliza/alinha pela base (`align='bottom'`) em um canvas padrão (ex.: `268x198 px`), garantindo que o pet não "pule" nem mude de tamanho entre os quadros.
   * **Geração do Ícone:** Gera automaticamente o `icon.png` (`64x64`) para a bandeja do Windows.
4. **Injeção de Configuração e Empacotamento:**
   * Copia o motor base do Desktop Pet.
   * Gera um arquivo `config.json` (ou injeta variáveis no código C#) contendo:
     * `petName`, `animalType`, `personalityProfile`, `velocidades`, `probabilidadesDeComportamento`, `brinquedosAtivos`, `modoDupla`.
   * Organiza a pasta `sprites/` com todos os PNGs limpos + lançadores (`Abrir-Pet.bat`, `iniciar-silencioso.vbs`, `LEIA-ME.txt`) ou compila um `.exe` único com assinatura digital (recomendado para evitar alertas do Windows SmartScreen).
   * Compacta em `.zip`, faz upload para o S3/R2 e envia o link de download por e-mail ao cliente.

---

## 5. Entregáveis Esperados do Programador
1. **Repositório Frontend:** Landing page + Configurador completo (upload 1–3 fotos, seletores de animal, personalidade, texto livre, brinquedos, modo individual/dupla) + tela de status/download.
2. **Repositório Backend + Worker Python:** API de pedidos, integração de pagamento (Pix/Cartão), integração com API de IA de imagens, script Python de recorte/limpeza de sprites e gerador automático do pacote `.zip`/`.exe`.
3. **Motor Desktop Pet Parametrizável:** Refatorar o código C#/.NET para ler um arquivo `pet-config.json` externo (em vez de nomes/regras fixas no código), permitindo que qualquer animal e personalidade gerados pelo site funcionem automaticamente sem recompilar lógica customizada para cada cliente.
4. **Painel Administrativo Simples:** Para visualizar pedidos, reprocessar gerações caso alguma imagem da IA saia com defeito e acompanhar vendas.

---

## 6. Prompt Direto para Iniciar o Desenvolvimento (Copie e Cole se usar IA de Código)
> *"Atue como um Engenheiro Full-Stack Sênior e Arquiteto de Software. Com base na especificação acima, crie a estrutura inicial completa deste sistema de venda e geração automática de Desktop Pets em Pixel Art. Comece criando: (1) o schema do banco de dados (Pedidos, Pets, Configurações e Status do Job), (2) a interface completa do Configurador e Tela de Venda em Next.js + Tailwind CSS com upload de 1 a 3 fotos, seleção de tipo de animal, personalidade, descrição livre e brinquedos, e (3) a arquitetura da API e do Worker Python responsável por chamar a IA, recortar os sprites com limpeza para fundo escuro e gerar o pacote final parametrizado via `pet-config.json`."*