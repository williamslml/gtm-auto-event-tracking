// Lo que recibe el Worker. Salvo la base, la caché y los archivos, todo es opcional: se pone al instalar o en wrangler.toml.
export interface Env {
  DB: D1Database;
  CACHE: KVNamespace;
  ASSETS: Fetcher;
  LIMIT?: RateLimit;
  ADMIN_TOKEN?: string;
  SETUP_KEY?: string;
  TOKEN_KEY?: string;
  DAILY_ROWS?: string;
  MODEL_FAMILY?: string;
  LLM_KEY?: string;
  LLM_URL?: string;
  LLM_MODEL?: string;
  AI_MOCK?: string;
}
