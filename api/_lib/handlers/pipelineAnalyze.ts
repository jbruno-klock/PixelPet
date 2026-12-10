import { GoogleGenAI, Type } from '@google/genai';
import {
  DEFAULT_PALETTES,
  SECONDARY_DUO_PALETTE,
  parseRequestBody,
  resolveBackendOrderPetsForDuo,
  sanitizeCustomActions,
  sanitizePalette,
  sanitizeSpeciesProfile,
  sanitizeVisualTraits,
} from '../defaults.js';
import {
  callGeminiWithRetryAndFallback,
  formatPipelineErrorResponse,
} from '../geminiRetry.js';
import {
  assertOrderAuthorizedForPipeline,
  commitOrderGenerationAttempt,
  downloadOrderPhotosFromStorage,
} from '../orderGuard.js';
import { createCompactAnchorJpeg } from '../spriteProcessor.js';
import {
  buildStrictAccessoryPromptDirective,
  resolvePetSelectedAccessoryNames,
} from '../storeCatalog.js';
import type {
  AnimalTypeId,
  ApiRequest,
  ApiResponse,
  CustomActionDef,
  PetPalette,
  SpeciesProfile,
} from '../types.js';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ANALYZE_STAGE = 'Análise multimodal das fotos';
const DEFAULT_ANALYZE_MODEL_CHAIN = ['gemini-3.5-flash-lite'] as const;

export function getAnalyzeModelFallbackChain(): string[] {
  const custom = (
    process.env.GEMINI_ANALYSIS_MODEL ||
    process.env.GEMINI_ANALYZE_MODEL ||
    ''
  ).trim();
  const ordered = custom
    ? [custom, ...DEFAULT_ANALYZE_MODEL_CHAIN]
    : [...DEFAULT_ANALYZE_MODEL_CHAIN];
  return Array.from(new Set(ordered));
}

export interface CustomActionRequestCheckInput {
  customBehaviors?: string[];
  customDescription?: string;
  notes?: string;
  customActions?: CustomActionDef[];
}

/**
 * Hard server-side opt-in gate: returns true ONLY when the customer explicitly
 * provided custom behaviors, notes/description, or pre-selected custom actions.
 * When false, the pipeline MUST return customActions: [] and NEVER invent tricks.
 */
export function hasExplicitCustomActionRequest(
  pet: CustomActionRequestCheckInput | undefined,
  orderNotes?: string
): boolean {
  if (!pet) return false;
  if (Array.isArray(pet.customActions) && pet.customActions.length > 0) {
    return true;
  }
  if (
    Array.isArray(pet.customBehaviors) &&
    pet.customBehaviors.some((b) => typeof b === 'string' && b.trim().length > 0)
  ) {
    return true;
  }
  if (typeof pet.customDescription === 'string' && pet.customDescription.trim().length > 0) {
    return true;
  }
  if (typeof pet.notes === 'string' && pet.notes.trim().length > 0) {
    return true;
  }
  if (typeof orderNotes === 'string' && orderNotes.trim().length > 0) {
    return true;
  }
  return false;
}

export function parseAnalyzeJsonResponse(rawText: string): Record<string, unknown> {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return {};

  const fencedMatch = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(trimmed);
  const candidate = fencedMatch
    ? fencedMatch[1].trim()
    : trimmed
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    } else {
      throw new Error('Resposta JSON inválida retornada pelo modelo na análise multimodal.');
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Estrutura JSON inesperada retornada pelo modelo na análise multimodal.');
  }

  return parsed as Record<string, unknown>;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export default async function pipelineAnalyzeHandler(req: ApiRequest, res: ApiResponse) {
  const invocationStartedAt = Date.now();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    res.status(204);
    res.end?.();
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Método não permitido. Use POST.' });
    return;
  }

  const modelChain = getAnalyzeModelFallbackChain();

  try {
    const parsedBody = parseRequestBody(req.body);
    const { orderId, accessToken, pets, packageType, photos, toys, orderNotes, selectedAccessory } =
      parsedBody as {
        orderId?: string;
        accessToken?: string;
        packageType?: 'individual' | 'duo';
        pets?: Array<{
          name: string;
          animalType: AnimalTypeId;
          customAnimalLabel?: string;
          size?: string;
          accessories?: string[];
          selectedAccessory?: string;
          personality?: string;
          customDescription?: string;
          customBehaviors?: string[];
          notes?: string;
        }>;
        photos?: Array<{ mimeType: string; base64: string }>;
        toys?: string[];
        orderNotes?: string;
        selectedAccessory?: string;
      };

    if (!Array.isArray(pets) || pets.length === 0 || pets.length > 2) {
      res.status(400).json({ error: 'Informe entre 1 e 2 pets válidos para análise.' });
      return;
    }

    // HARD PAYMENT & QUOTA GUARD: Must run BEFORE any Gemini API call.
    // Quota is checked here without incrementing yet so HTTP 404 model-config errors
    // or missing API keys never consume the customer's generation attempts.
    const auth = await assertOrderAuthorizedForPipeline(req, orderId, accessToken, {
      isNewRun: false,
      enforceQuotaOnly: true,
    });
    if (!auth.authorized) {
      res.status(auth.statusCode).json({
        error: auth.error || 'Acesso não autorizado para executar a fábrica de sprites.',
        stage: ANALYZE_STAGE,
        retryable: false,
      });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Chave GEMINI_API_KEY não configurada no servidor. Configure GEMINI_API_KEY nas variáveis de ambiente da Vercel ou do servidor.',
        stage: ANALYZE_STAGE,
        model: modelChain[0],
        retryable: false,
      });
      return;
    }

    const safeParts: Array<
      { inlineData: { mimeType: string; data: string } } | { text: string }
    > = [];

    const normalizedPets = resolveBackendOrderPetsForDuo(packageType, pets);
    const effectiveIsDuo = packageType === 'duo' && normalizedPets.length >= 2;

    const pushOptimizedPhotoPart = (mimeType: string, base64: string) => {
      // Server-side safety net: if an incoming or Supabase-stored photo is still large (>260KB base64),
      // shrink to <=768px JPEG quality 80 so Gemini multimodal analysis never stalls with HTTP 503.
      if (base64.length > 260_000) {
        try {
          const compact = createCompactAnchorJpeg(Buffer.from(base64, 'base64'), 768, 80);
          safeParts.push({
            inlineData: {
              mimeType: compact.mimeType,
              data: compact.base64,
            },
          });
          return;
        } catch {
          // Fall back to original photo if decode fails (e.g. WebP)
        }
      }
      safeParts.push({
        inlineData: {
          mimeType,
          data: base64,
        },
      });
    };

    if (Array.isArray(photos)) {
      for (const photo of photos.slice(0, 6)) {
        if (
          photo &&
          typeof photo.mimeType === 'string' &&
          ALLOWED_IMAGE_MIMES.has(photo.mimeType) &&
          typeof photo.base64 === 'string' &&
          photo.base64.length > 32 &&
          photo.base64.length < 6_000_000
        ) {
          pushOptimizedPhotoPart(photo.mimeType, photo.base64);
        }
      }
    }

    // If customer returned from Mercado Pago Checkout Pro without in-memory base64 photos,
    // load the already-uploaded photos directly from Supabase private "pet-photos" bucket.
    if (safeParts.length === 0 && auth.order?.photo_paths?.length) {
      const storedPhotos = await downloadOrderPhotosFromStorage(auth.order.photo_paths, 6);
      for (const photo of storedPhotos) {
        pushOptimizedPhotoPart(photo.mimeType, photo.base64);
      }
    }

    const orderSelectedAccessory =
      typeof selectedAccessory === 'string' && selectedAccessory.trim()
        ? selectedAccessory.trim()
        : typeof auth.order?.selected_accessory === 'string' && auth.order.selected_accessory.trim()
          ? auth.order.selected_accessory.trim()
          : undefined;

    const petSummary = normalizedPets
      .map((p, idx) => {
        const behaviors = Array.isArray(p.customBehaviors) ? p.customBehaviors.join(', ') : '';
        const extraNotes = [p.customDescription, p.notes]
          .filter((v) => typeof v === 'string' && v.trim().length > 0)
          .join(' | ');
        const speciesText =
          p.customAnimalLabel?.trim() ||
          (p.animalType === 'outro' ? 'Detectar automaticamente pela foto' : p.animalType);
        const petChosenAccs = resolvePetSelectedAccessoryNames(
          p.accessories,
          p.selectedAccessory ?? orderSelectedAccessory
        );
        const accDirective = buildStrictAccessoryPromptDirective(
          p.accessories,
          p.selectedAccessory ?? orderSelectedAccessory
        );
        return `Pet ${idx + 1}: Nome="${String(p.name || 'Pet').slice(0, 60)}", Espécie informada="${speciesText}", Porte="${
          p.size || 'medio'
        }", Personalidade="${p.personality || 'carinhoso'}", Acessórios escolhidos="${
          petChosenAccs.length > 0 ? petChosenAccs.join(', ') : 'Nenhum'
        }", REGRA ESTRITA DE ACESSÓRIO="${accDirective}", Comportamentos marcados="${behaviors}", Observações livres e manias="${extraNotes.slice(
          0,
          600
        )}"`;
      })
      .join('\n');

    const toysLine =
      Array.isArray(toys) && toys.length > 0 ? `Brinquedos do pedido: ${toys.join(', ')}.` : '';
    const extraOrderNotes =
      typeof orderNotes === 'string' && orderNotes.trim()
        ? `Observações gerais do pedido: ${orderNotes.trim().slice(0, 300)}.`
        : '';

    const pet1AllowsCustomActions = hasExplicitCustomActionRequest(normalizedPets[0], orderNotes);
    const pet2AllowsCustomActions =
      effectiveIsDuo && normalizedPets[1]
        ? hasExplicitCustomActionRequest(normalizedPets[1], orderNotes)
        : false;

    const customActionsPolicyPrompt =
      !pet1AllowsCustomActions && !pet2AllowsCustomActions
        ? `5. "customActions" (e "secondaryCustomActions" se Dupla): REGRA BLOQUEADORA OBRIGATÓRIA — O cliente NÃO solicitou nenhuma ação ou truque customizado neste pedido. Retorne OBRIGATORIAMENTE "customActions": []${effectiveIsDuo ? ' e "secondaryCustomActions": []' : ''}. É TERMINANTEMENTE PROIBIDO inventar truques, ações mágicas, estrelas, dois pets abraçados ou comportamentos extras por conta própria!`
        : `5. "customActions" (e "secondaryCustomActions" se Dupla): SOMENTE inclua até 3 truques exclusivos se o cliente tiver pedido EXPLICITAMENTE uma ação/truque nos campos "Comportamentos marcados" ou "Observações livres e manias" daquele pet específico.
   - ${pet1AllowsCustomActions ? 'Pet 1: só crie itens em "customActions" para truques/ações explicitamente pedidos pelo cliente; se o texto do Pet 1 descrever APENAS aparência física/marcas/pelagem (sem pedir truque), retorne OBRIGATORIAMENTE "customActions": []. NUNCA invente truques.' : 'Pet 1: o cliente NÃO pediu ações customizadas para o Pet 1 — retorne OBRIGATORIAMENTE "customActions": [].'}
   ${effectiveIsDuo ? `- ${pet2AllowsCustomActions ? 'Pet 2: só crie itens em "secondaryCustomActions" para truques/ações explicitamente pedidos para o Pet 2; se o texto descrever apenas aparência física, retorne []. NUNCA invente truques.' : 'Pet 2: o cliente NÃO pediu ações customizadas para o Pet 2 — retorne OBRIGATORIAMENTE "secondaryCustomActions": [].'}` : ''}
   Quando houver truque explicitamente pedido, cada item DEVE conter:
   - "id": "custom1", "custom2" ou "custom3"
   - "label": nome curto em português para o menu (ex.: "Cantar levantando a crista", "Entrar no casco", "Soltar bolhas girando", "Rolar no chão")
   - "frame1Prompt" e "frame2Prompt": descrições visuais precisas em INGLÊS respeitando a anatomia real do animal (SEMPRE apenas 1 animal isolado por célula, NUNCA 2 pets abraçados) para 2 quadros em pixel art 16-bit sobre fundo #FF00FF puro (sem texto/moldura/vidro).
   - "motionType": escolha o mais adequado entre os 7 tipos:
     * "stationary" (parado alternando 2 quadros — cantar, entrar no casco, barriga para cima, dar patinha)
     * "roll" (rolando/deslizando na horizontal)
     * "hop" (pulinhos animados)
     * "dart" (arrancada rápida horizontal — bote, mergulho, corrida curta)
     * "fly_loop" (voo em arco/círculo pela tela e pouso — ideal para aves ou truques aéreos)
     * "float_spin" (flutuar girando/ondulando com bolhas ou estrelas — ideal para aquáticos/mágicos)
     * "tremble" (balançar/vibrar rápido no lugar — chacoalhar penas/pelo, balançar cauda/chocalho)
   - "reactionText": texto curto flutuante (ex.: "♪ FIU FIU!", "BLUB!", "ROLA!", "SNAP!", "♥").
   - "triggerOnPet": true se fizer sentido disparar também ao fazer carinho, senão false.`;

    safeParts.push({
      text: `Você é um diretor de arte, biólogo de animação e designer de comportamento especializado em Pixel Art 16-bit/32-bit para Desktop Pets de Windows que suportam QUALQUER espécie de animal (mamíferos, aves/voadores, peixes/aquáticos, répteis/rastejadores, anfíbios/saltadores, exóticos ou até pelúcias/personagens).
Analise cuidadosamente TODAS as fotos enviadas (se houver) e TODOS os campos do pedido abaixo.
Pacote: ${effectiveIsDuo ? 'Dupla (2 pets)' : 'Individual (1 pet)'}.
${petSummary}
${toysLine}
${extraOrderNotes}

INSTRUÇÕES OBRIGATÓRIAS:
1. "characterSheet" (e "secondaryCharacterSheet" se Dupla): descrição técnica visual completa em português do Brasil (3 a 5 frases) para cada pet separadamente, capturando a anatomia REAL do ser na foto (penas, crista, bico, escamas, casco, barbatanas, pelagem, brânquias ou tecido de pelúcia), cores, marcas e olhos. OBEDEÇA ESTRITAMENTE à "REGRA ESTRITA DE ACESSÓRIO": se o cliente escolheu "Nenhum", NUNCA mencione nem inclua coleira, laço, bandana, óculos, chapéu, cachecol ou roupinha (mesmo que apareçam na foto) — descreva apenas pelagem/corpo natural puro. Se escolheu um acessório específico, inclua EXCLUSIVAMENTE esse acessório. NUNCA presuma pelos, 4 patas ou orelhas pontudas se o animal da foto não tiver.
2. "palette" (e "secondaryPalette" se Dupla): cores hexadecimais reais (#RRGGBB) fiéis às fotos e contorno escuro (#1E1B18 ou semelhante).
3. "speciesProfile" (e "secondarySpeciesProfile" se Dupla): perfil biomecânico e anatômico completo da espécie detectada na foto/texto:
   - "speciesLabel": nome amigável curto em português (ex.: "Calopsita", "Peixe Betta", "Axolote", "Tartaruga", "Cobra", "Coelho", "Cachorro", "Gato", "Coruja").
   - "locomotionType": um entre "quadruped" | "hopper" | "flyer" | "crawler" | "aquatic".
   - "anatomySummary": descrição fiel em INGLÊS da anatomia real do animal na foto (ex.: feathers, yellow crest, curved beak, 2 small bird feet, folded/spread wings for a cockatiel; iridescent scales and long flowing dorsal/tail fins, NO legs/fur for a betta fish; hard domed shell and short sturdy feet for a turtle; long limbless scaled body for a snake). SEMPRE deixe claro o que o animal TEM e o que NÃO TEM se não for mamífero quadrúpede.
   - "speedMultiplier": número entre 0.35 (tartaruga/caracol) e 1.35 (ave/esquilo).
   - "speciesScale": número decimal (float entre 0.42 e 1.15) proporcional ao porte real da espécie (usado APENAS nos metadados de escala na tela — NUNCA reduz a resolução dos PNGs 16-bit HD):
     * Insetos pequenos (abelha, joaninha, borboleta, besouro, libélula, formiga): 0.45
     * Animais bem pequenos (hamster, ratinho, periquito, calopsita pequena, peixe betta, sapinho, tartaruguinha): 0.68
     * Animais médios (gato, coelho, cão pequeno/médio, furão, porquinho-da-índia, coruja, papagaio): 0.95 a 1.00
     * Animais grandes (cão grande, lobo, capivara, cavalo, dragão): 1.10
   - "canJumpHigh": false para tartaruga, caracol, cobra, peixe/aquático; true para os demais.
   - "toyStyle": um entre "ball_yarn" | "ball_tennis" | "seed_treat" | "bubble_orb" | "insect_toy".
   - "toyLabelPt": rótulo curto em português para o brinquedo no menu (ex.: "Jogar semente / petisco", "Soltar bolhas de ar", "Soltar inseto", "Jogar bolinha").
   - "moveParticle": "dust" (terrestres) | "bubbles" (aquáticos) | "feathers_notes" (voadores/aves).
   - "sounds": objeto com textos curtos naturais da espécie para partículas flutuantes:
     * "happy" (ex.: "PIU! ♪", "BLUB! ♥", "PURR! ♥", "AU! ♥", "BOING! ♥")
     * "angry" (ex.: "KRAK!", "SPLASH!", "SZZZ!", "HISS!", "GRRR!")
     * "tap" (ex.: "BIC BIC!", "BLUB!", "TOC TOC!", "PAT PAT!")
     * "action" (ex.: "WOOSH!", "BOING!", "SPLASH!", "SNAP!", "POW!")
   - "poseOverrides": instruções curtas em INGLÊS adaptando cada grupo de poses para aquela espécie (idle, walk, run, sleep, fall, screenTap, stretch, happy, hiss, jump) mantendo os MESMOS nomes de slots (ex.: para flyer: walk = hopping/stepping perched, run = full wing-flap flying cycle, fall = gliding with wings open, screenTap = facing forward pecking curiously with NO glass; para aquatic: walk = gentle swimming fin strokes, run = fast darting swim, sleep = floating calmly with eyes closed, screenTap = facing viewer pressing mouth softly with NO glass; para crawler: walk = slithering/crawling low to ground, sleep = coiled up or tucked inside shell).
4. "visualTraits" (e "secondaryVisualTraits" se Dupla): lista de detalhes físicos e acessórios obrigatórios (ex.: "crista amarela arrepiada", "bandana vermelha", "mancha branca na nadadeira") que DEVEM aparecer em TODAS as 3 folhas de sprites.
${customActionsPolicyPrompt}

Retorne estritamente JSON no schema especificado.`,
    });

    const paletteSchema = {
      type: Type.OBJECT,
      properties: {
        primary: { type: Type.STRING, description: 'Cor principal do corpo/penas/escamas/pelagem em #RRGGBB' },
        secondary: { type: Type.STRING, description: 'Cor de manchas/listras/sombras em #RRGGBB' },
        accent: { type: Type.STRING, description: 'Cor de destaque (crista/barbatanas/detalhes) em #RRGGBB' },
        belly: { type: Type.STRING, description: 'Cor da barriga/peito/ventre em #RRGGBB' },
        outline: { type: Type.STRING, description: 'Contorno pixel art escuro em #RRGGBB' },
        eyes: { type: Type.STRING, description: 'Cor dos olhos em #RRGGBB' },
        nose: { type: Type.STRING, description: 'Cor do bico/focinho/boca em #RRGGBB' },
        collar: { type: Type.STRING, description: 'Cor da coleira ou acessório em #RRGGBB' },
        pattern: {
          type: Type.STRING,
          description: 'Padrão visual: solid, tabby, spotted, tuxedo ou calico',
        },
      },
      required: [
        'primary',
        'secondary',
        'accent',
        'belly',
        'outline',
        'eyes',
        'nose',
        'collar',
        'pattern',
      ],
    };

    const speciesProfileSchema = {
      type: Type.OBJECT,
      properties: {
        speciesLabel: { type: Type.STRING, description: 'Nome amigável em português (ex.: Calopsita, Peixe Betta, Tartaruga)' },
        locomotionType: {
          type: Type.STRING,
          description: 'Um entre: quadruped, hopper, flyer, crawler, aquatic',
        },
        anatomySummary: {
          type: Type.STRING,
          description: 'Descrição fiel em inglês da anatomia real na foto (sem presumir pelo/4 patas se não tiver)',
        },
        speedMultiplier: {
          type: Type.NUMBER,
          description: 'Multiplicador de velocidade entre 0.35 (tartaruga/caracol) e 1.35 (ave/esquilo)',
        },
        speciesScale: {
          type: Type.NUMBER,
          description:
            'Proporção de tamanho na tela entre 0.42 e 1.15 (insetos pequenos: 0.45; animais bem pequenos: 0.68; médios: 0.95 a 1.00; grandes: 1.10). Apenas metadado, não reduz resolução dos PNGs.',
        },
        canJumpHigh: {
          type: Type.BOOLEAN,
          description: 'false para tartaruga, caracol, cobra, peixe; true para os demais',
        },
        toyStyle: {
          type: Type.STRING,
          description: 'Um entre: ball_yarn, ball_tennis, seed_treat, bubble_orb, insect_toy',
        },
        toyLabelPt: {
          type: Type.STRING,
          description: 'Texto do brinquedo no menu em português (ex.: Jogar semente / petisco)',
        },
        moveParticle: {
          type: Type.STRING,
          description: 'Um entre: dust, bubbles, feathers_notes',
        },
        sounds: {
          type: Type.OBJECT,
          properties: {
            happy: { type: Type.STRING },
            angry: { type: Type.STRING },
            tap: { type: Type.STRING },
            action: { type: Type.STRING },
          },
          required: ['happy', 'angry', 'tap', 'action'],
        },
        poseOverrides: {
          type: Type.OBJECT,
          properties: {
            idle: { type: Type.STRING },
            walk: { type: Type.STRING },
            run: { type: Type.STRING },
            sleep: { type: Type.STRING },
            fall: { type: Type.STRING },
            screenTap: { type: Type.STRING },
            stretch: { type: Type.STRING },
            happy: { type: Type.STRING },
            hiss: { type: Type.STRING },
            jump: { type: Type.STRING },
          },
        },
      },
      required: [
        'speciesLabel',
        'locomotionType',
        'anatomySummary',
        'speedMultiplier',
        'speciesScale',
        'canJumpHigh',
        'toyStyle',
        'toyLabelPt',
        'moveParticle',
        'sounds',
        'poseOverrides',
      ],
    };

    const customActionSchema = {
      type: Type.OBJECT,
      properties: {
        id: {
          type: Type.STRING,
          description: 'Identificador sequencial: custom1, custom2 ou custom3',
        },
        label: {
          type: Type.STRING,
          description: 'Nome curto em português para o menu do pet',
        },
        frame1Prompt: {
          type: Type.STRING,
          description: 'Descrição visual detalhada em inglês do Quadro 1 respeitando a anatomia real do animal',
        },
        frame2Prompt: {
          type: Type.STRING,
          description: 'Descrição visual detalhada em inglês do Quadro 2 respeitando a anatomia real do animal',
        },
        motionType: {
          type: Type.STRING,
          description: 'Um entre: stationary, roll, hop, dart, fly_loop, float_spin, tremble',
        },
        reactionText: {
          type: Type.STRING,
          description: 'Texto curto flutuante exibido durante a ação',
        },
        triggerOnPet: {
          type: Type.BOOLEAN,
          description: 'true se deve poder ser disparado também ao fazer carinho',
        },
      },
      required: [
        'id',
        'label',
        'frame1Prompt',
        'frame2Prompt',
        'motionType',
        'reactionText',
        'triggerOnPet',
      ],
    };

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        characterSheet: {
          type: Type.STRING,
          description:
            'Especificação visual completa em português do Pet 1 descrevendo anatomia real, cores, marcas, olhos, acessórios e diretrizes de animação (3 a 5 frases).',
        },
        secondaryCharacterSheet: {
          type: Type.STRING,
          description:
            'Especificação visual completa em português do Pet 2 descrevendo anatomia real, cores, marcas, olhos e acessórios (somente em pacote Dupla).',
        },
        palette: paletteSchema,
        secondaryPalette: paletteSchema,
        speciesProfile: speciesProfileSchema,
        secondarySpeciesProfile: speciesProfileSchema,
        speciesScale: {
          type: Type.NUMBER,
          description:
            'Proporção de tamanho sugerida do Pet 1 entre 0.42 e 1.15 (insetos pequenos: 0.45; bem pequenos: 0.68; médios: 0.95..1.00; grandes: 1.10).',
        },
        secondarySpeciesScale: {
          type: Type.NUMBER,
          description:
            'Proporção de tamanho sugerida do Pet 2 entre 0.42 e 1.15 (somente em pacote Dupla).',
        },
        visualTraits: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            'Lista de detalhes físicos e acessórios obrigatórios do Pet 1 que devem aparecer em todas as 3 folhas.',
        },
        customActions: {
          type: Type.ARRAY,
          items: customActionSchema,
          description:
            'Até 3 truques/comportamentos exclusivos pedidos pelo cliente para o Pet 1 (ou array vazio).',
        },
        secondaryVisualTraits: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description:
            'Lista de detalhes físicos e acessórios obrigatórios do Pet 2 (somente em pacote Dupla).',
        },
        secondaryCustomActions: {
          type: Type.ARRAY,
          items: customActionSchema,
          description:
            'Até 3 truques/comportamentos exclusivos do Pet 2 (somente em pacote Dupla).',
        },
      },
      required: ['characterSheet', 'palette', 'speciesProfile', 'speciesScale', 'visualTraits', 'customActions'],
    };

    const candidates = modelChain.map((modelName) => ({
      model: modelName,
      execute: (model: string, signal?: AbortSignal) =>
        ai.models.generateContent({
          model,
          contents: { parts: safeParts },
          config: {
            abortSignal: signal,
            responseMimeType: 'application/json',
            responseSchema,
          },
        }),
    }));

    const { result: response, modelUsed, usedFallback } =
      await callGeminiWithRetryAndFallback(candidates, {
        stage: ANALYZE_STAGE,
        maxAttemptsPerModel: 2,
        backoffMs: [1200],
        startedAtMs: invocationStartedAt,
        totalBudgetMs: 45_000,
        attemptTimeoutMs: 45_000,
        maxElapsedForRetryMs: 20_000,
        minRemainingForRetryMs: 18_000,
        timeoutErrorMessage: 'A IA demorou mais que o esperado na análise. Reprocessando...',
      });

    const rawText = (response.text || '{}').trim();
    const parsed = parseAnalyzeJsonResponse(rawText) as {
      characterSheet?: string;
      secondaryCharacterSheet?: string;
      palette?: Partial<PetPalette>;
      secondaryPalette?: Partial<PetPalette>;
      speciesProfile?: Partial<SpeciesProfile>;
      secondarySpeciesProfile?: Partial<SpeciesProfile>;
      speciesScale?: number;
      secondarySpeciesScale?: number;
      visualTraits?: string[];
      customActions?: CustomActionDef[];
      secondaryVisualTraits?: string[];
      secondaryCustomActions?: CustomActionDef[];
    };

    // Only commit the generation attempt & transition to "gerando_sprites"
    // once the multimodal analysis call succeeds without 404/config errors.
    await commitOrderGenerationAttempt(auth.order, auth.isAdmin);

    const fallback1 = DEFAULT_PALETTES[normalizedPets[0].animalType] || DEFAULT_PALETTES.gato;
    const fallback2 = normalizedPets[1]
      ? DEFAULT_PALETTES[normalizedPets[1].animalType] || SECONDARY_DUO_PALETTE
      : SECONDARY_DUO_PALETTE;

    const speciesProfile = sanitizeSpeciesProfile(
      parsed.speciesProfile,
      normalizedPets[0].animalType,
      normalizedPets[0].customAnimalLabel,
      normalizedPets[0].size,
      parsed.speciesScale
    );
    const secondarySpeciesProfile =
      effectiveIsDuo && normalizedPets[1]
        ? sanitizeSpeciesProfile(
            parsed.secondarySpeciesProfile,
            normalizedPets[1].animalType,
            normalizedPets[1].customAnimalLabel,
            normalizedPets[1].size,
            parsed.secondarySpeciesScale
          )
        : undefined;

    const ACCESSORY_LEAK_RE =
      /\b(coleira|collar|bandana|lacinho|laço|bow|óculos|oculos|glasses|chapéu|chapeu|hat|cachecol|scarf|roupa|roupinha|clothing|gravata|coroa|crown)\b/i;

    const filterVisualTraitsForAccessoryLock = (
      rawTraits: string[] | undefined,
      petAccs: string[] | undefined,
      petSelectedAcc?: string
    ): string[] => {
      const chosen = resolvePetSelectedAccessoryNames(petAccs, petSelectedAcc);
      const sanitized = sanitizeVisualTraits(rawTraits, chosen);
      if (chosen.length === 0) {
        return sanitized.filter((trait) => !ACCESSORY_LEAK_RE.test(trait));
      }
      return sanitized;
    };

    const visualTraits = filterVisualTraitsForAccessoryLock(
      parsed.visualTraits,
      normalizedPets[0].accessories,
      normalizedPets[0].selectedAccessory ?? orderSelectedAccessory
    );
    const customActions = pet1AllowsCustomActions ? sanitizeCustomActions(parsed.customActions) : [];
    const secondaryVisualTraits =
      effectiveIsDuo && normalizedPets[1]
        ? filterVisualTraitsForAccessoryLock(
            parsed.secondaryVisualTraits,
            normalizedPets[1].accessories,
            normalizedPets[1].selectedAccessory ?? orderSelectedAccessory
          )
        : undefined;
    const secondaryCustomActions =
      effectiveIsDuo && normalizedPets[1]
        ? pet2AllowsCustomActions
          ? sanitizeCustomActions(parsed.secondaryCustomActions)
          : []
        : undefined;

    res.status(200).json({
      model: modelUsed,
      usedFallback,
      characterSheet:
        typeof parsed.characterSheet === 'string' && parsed.characterSheet.trim().length > 0
          ? parsed.characterSheet.trim().slice(0, 3500)
          : `Folha de personagem Pixel Art 16-bit gerada para ${normalizedPets[0].name} (${speciesProfile.speciesLabel}) com contorno escuro limpo para fundos escuros e animações adaptadas à espécie.`,
      secondaryCharacterSheet:
        effectiveIsDuo && normalizedPets[1]
          ? typeof parsed.secondaryCharacterSheet === 'string' &&
            parsed.secondaryCharacterSheet.trim().length > 0
            ? parsed.secondaryCharacterSheet.trim().slice(0, 3500)
            : `Folha de personagem Pixel Art 16-bit gerada para ${normalizedPets[1].name} (${secondarySpeciesProfile?.speciesLabel || normalizedPets[1].animalType}) com contorno escuro limpo para fundos escuros e animações adaptadas à espécie.`
          : undefined,
      palette: sanitizePalette(parsed.palette, fallback1),
      secondaryPalette: effectiveIsDuo
        ? sanitizePalette(parsed.secondaryPalette, fallback2)
        : undefined,
      speciesProfile,
      secondarySpeciesProfile,
      speciesScale: speciesProfile.speciesScale,
      secondarySpeciesScale: secondarySpeciesProfile?.speciesScale,
      visualTraits,
      customActions,
      secondaryVisualTraits,
      secondaryCustomActions,
    });
  } catch (error) {
    console.error('Gemini pipeline analyze error:', error);
    const formatted = formatPipelineErrorResponse(error, ANALYZE_STAGE, modelChain[0]);
    res.status(formatted.statusCode).json(formatted.payload);
  }
}
