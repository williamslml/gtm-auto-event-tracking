// Qué se lee de cada proveedor, dónde se crea su clave, qué botón se pulsa allí y qué pide antes. Revisado en su documentación el 2026-12-26.
interface Help {
  what: string;
  url?: string;
  how?: string;
  needs?: string;
}
export const HELP: Record<string, Help> = {
  anthropic: {
    what: 'La IA de Anthropic',
    url: 'https://platform.claude.com/keys/api-keys',
    how: 'Pulsa «Create key». Si pregunta dónde la usarás, elige «Somewhere else».',
    needs: 'Puede pedirte añadir saldo.'
  },
  openai: {
    what: 'La empresa de ChatGPT, con pago por uso',
    url: 'https://platform.openai.com/api-keys',
    how: 'Crea una clave nueva.',
    needs: 'Pide verificar tu teléfono y puede pedirte añadir saldo. Es aparte de tu plan de ChatGPT.'
  },
  gemini: {
    what: 'La IA de Google',
    url: 'https://aistudio.google.com/apikey',
    how: 'Pulsa «Create API key».',
    needs: 'Tiene un nivel gratuito.'
  },
  openrouter: {
    what: 'Muchas IA con una sola clave',
    url: 'https://openrouter.ai/keys',
    how: 'Crea una clave y ponle un nombre.',
    needs: 'Necesita saldo.'
  },
  mistral: {
    what: 'IA europea',
    url: 'https://console.mistral.ai/api-keys',
    how: 'Pulsa «New key» y ponle un nombre.',
    needs: 'Necesita un plan con acceso a la API.'
  },
  deepseek: {
    what: 'De bajo coste',
    url: 'https://platform.deepseek.com/api_keys',
    how: 'Crea una clave nueva.',
    needs: 'Necesita saldo.'
  },
  groq: {
    what: 'Respuestas muy rápidas',
    url: 'https://console.groq.com/keys',
    how: 'Crea una clave nueva.',
    needs: 'Tiene un plan gratuito.'
  },
  xai: {
    what: 'La IA de xAI',
    url: 'https://console.x.ai/team/default/api-keys',
    how: 'Crea una clave nueva.',
    needs: 'Necesita saldo.'
  },
  custom: { what: 'Un servicio propio o de tu empresa' }
};
// Un error de la IA, dicho con lo que hay que hacer.
const WHY: Record<string, string> = {
  401: 'La clave ya no funciona. Quítala y pega una nueva.',
  402: 'Tu cuenta no tiene saldo. Añádelo en la web del proveedor y vuelve a probar.',
  403: 'La clave no tiene permiso o llegó a su tope de gasto. Revísala en la web del proveedor.',
  404: 'Ese modelo no está disponible. Elige otro en Opciones avanzadas.',
  429: 'Tu cuenta no tiene saldo o llegó a su límite. Revísalo en la web del proveedor y vuelve a probar.'
};
export const whyItFailed = (error: string): string =>
  WHY[/^LLM (\d+)/.exec(error)?.[1] || ''] || 'La IA no respondió bien. Vuelve a probar o elige otro modelo en Opciones avanzadas.';
