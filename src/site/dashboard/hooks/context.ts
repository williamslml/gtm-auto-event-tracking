import { createContext, use, type Context } from 'react';

// Un contexto que solo se puede leer donde alguien lo puso: fuera de ahí es un error del código, no un dato vacío.
export function required<T>(name: string): [Context<T | null>, () => T] {
  const context = createContext<T | null>(null);
  return [
    context,
    () => {
      const value = use(context);
      if (value === null) throw new Error(`Falta ${name}`);
      return value;
    }
  ];
}
