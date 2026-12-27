// Papeles de una persona. El propietario lo puede todo; quien edita cambia los sitios que tiene asignados; quien lee solo los ve.
export const ROLES = ['viewer', 'editor', 'owner'] as const;
export type Role = (typeof ROLES)[number];
export const isRole = (x: unknown): x is Role => ROLES.some(r => r === x);
export const atLeast = (role: Role, needs: Role): boolean => ROLES.indexOf(role) >= ROLES.indexOf(needs);
