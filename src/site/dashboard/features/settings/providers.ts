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
    how: 'Pulse «Create key». Si pregunta dónde la usará, elija «Somewhere else».',
    needs: 'Puede pedirle añadir saldo.'
  },
  openai: {
    what: 'La empresa de ChatGPT, con pago por uso',
    url: 'https://platform.openai.com/api-keys',
    how: 'Cree una clave nueva.',
    needs: 'Pide verificar su teléfono y puede pedirle añadir saldo. Es aparte de su plan de ChatGPT.'
  },
  gemini: {
    what: 'La IA de Google',
    url: 'https://aistudio.google.com/apikey',
    how: 'Pulse «Create API key».',
    needs: 'Tiene un nivel gratuito.'
  },
  openrouter: {
    what: 'Muchas IA con una sola clave',
    url: 'https://openrouter.ai/keys',
    how: 'Cree una clave y póngale un nombre.',
    needs: 'Necesita saldo.'
  },
  mistral: {
    what: 'IA europea',
    url: 'https://console.mistral.ai/api-keys',
    how: 'Pulse «New key» y póngale un nombre.',
    needs: 'Necesita un plan con acceso a la API.'
  },
  deepseek: {
    what: 'De bajo coste',
    url: 'https://platform.deepseek.com/api_keys',
    how: 'Cree una clave nueva.',
    needs: 'Necesita saldo.'
  },
  groq: {
    what: 'Respuestas muy rápidas',
    url: 'https://console.groq.com/keys',
    how: 'Cree una clave nueva.',
    needs: 'Tiene un plan gratuito.'
  },
  xai: {
    what: 'La IA de xAI',
    url: 'https://console.x.ai/team/default/api-keys',
    how: 'Cree una clave nueva.',
    needs: 'Necesita saldo.'
  },
  custom: { what: 'Un servicio propio o de su empresa' }
};
// Un error de la IA, dicho con lo que hay que hacer.
const WHY: Record<string, string> = {
  401: 'La clave ya no funciona. Quítela y pegue una nueva.',
  402: 'Su cuenta no tiene saldo. Añádalo en la web del proveedor y vuelva a probar.',
  403: 'La clave no tiene permiso o llegó a su tope de gasto. Revísela en la web del proveedor.',
  404: 'Ese modelo no está disponible. Elija otro en Opciones avanzadas.',
  429: 'Su cuenta no tiene saldo o llegó a su límite. Revíselo en la web del proveedor y vuelva a probar.'
};
export const whyItFailed = (error: string): string =>
  WHY[/^LLM (\d+)/.exec(error)?.[1] || ''] || 'La IA no respondió bien. Vuelva a probar o elija otro modelo en Opciones avanzadas.';
