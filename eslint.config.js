// Linter: solo reglas que detectan errores. El formato es cosa de Prettier.
import tseslint from 'typescript-eslint';
import hooks from 'eslint-plugin-react-hooks';

const names = (list, value = 'readonly') => Object.fromEntries(list.split(' ').map(n => [n, value]));
const shared = names(
  'URL URLSearchParams Request Response fetch crypto console setTimeout clearTimeout setInterval clearInterval TextEncoder TextDecoder btoa atob structuredClone AbortController AbortSignal Blob ReadableStream WritableStream'
);
const browser = names(
  'window document location history navigator localStorage sessionStorage screen Node NodeFilter Element HTMLElement Event MouseEvent MessageEvent CustomEvent MutationObserver IntersectionObserver XMLHttpRequest PerformanceObserver Storage DOMException parent FormData CSS getComputedStyle innerWidth innerHeight scrollX scrollY prompt confirm alert matchMedia requestAnimationFrame performance Image FileReader addEventListener dispatchEvent dataLayer'
);
const rules = Object.fromEntries(
  [
    'constructor-super',
    'for-direction',
    'getter-return',
    'no-class-assign',
    'no-compare-neg-zero',
    'no-const-assign',
    'no-constant-binary-expression',
    'no-debugger',
    'no-delete-var',
    'no-dupe-args',
    'no-dupe-class-members',
    'no-dupe-else-if',
    'no-dupe-keys',
    'no-duplicate-case',
    'no-empty-pattern',
    'no-ex-assign',
    'no-func-assign',
    'no-import-assign',
    'no-invalid-regexp',
    'no-irregular-whitespace',
    'no-loss-of-precision',
    'no-new-native-nonconstructor',
    'no-obj-calls',
    'no-self-assign',
    'no-setter-return',
    'no-sparse-arrays',
    'no-this-before-super',
    'no-undef',
    'no-unreachable',
    'no-unsafe-finally',
    'no-unsafe-negation',
    'no-unsafe-optional-chaining',
    'no-unused-labels',
    'no-useless-backreference',
    'use-isnan',
    'valid-typeof'
  ].map(r => [r, 'error'])
);
rules['no-unused-vars'] = ['error', { vars: 'local', args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }];
// TypeScript: los tipos se comprueban de verdad. Nada de any, de avisos callados ni de "as" para tapar un error; lo que llega de fuera
// es unknown hasta que un validador de src/shared/ dice qué es. Lo que ya comprueba el compilador no se repite aquí.
const strict = Object.fromEntries(
  [
    'no-explicit-any',
    'no-non-null-assertion',
    'no-unsafe-argument',
    'no-unsafe-assignment',
    'no-unsafe-call',
    'no-unsafe-member-access',
    'no-unsafe-return',
    'no-floating-promises',
    'only-throw-error',
    'switch-exhaustiveness-check'
  ].map(r => ['@typescript-eslint/' + r, 'error'])
);
strict['@typescript-eslint/consistent-type-assertions'] = ['error', { assertionStyle: 'never' }];
strict['@typescript-eslint/ban-ts-comment'] = ['error', { 'ts-expect-error': true, 'ts-ignore': true, 'ts-nocheck': true }];
strict['@typescript-eslint/no-misused-promises'] = ['error', { checksVoidReturn: false }];
strict['no-restricted-syntax'] = [
  'error',
  { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: 'El texto se pinta como texto.' },
  { selector: "MemberExpression[property.name='innerHTML']", message: 'El texto se pinta como texto.' }
];
strict['no-eval'] = strict['no-implied-eval'] = strict['no-new-func'] = 'error';
const typed = Object.fromEntries(Object.entries(rules).filter(([name]) => !['no-undef', 'no-unused-vars'].includes(name)));
export default [
  {
    ignores: ['public/argoz.js', 'public/dashboard.js', 'public/app/', '.agents/', '.claude/', '.wrangler/', 'test-site/', 'test-pagos/']
  },
  {
    files: ['**/*.{js,mjs}'],
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    languageOptions: { sourceType: 'module', globals: shared },
    rules
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    languageOptions: { parser: tseslint.parser, parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    plugins: { '@typescript-eslint': tseslint.plugin, 'react-hooks': hooks },
    rules: { ...typed, ...strict, 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error' }
  },
  { files: ['src/*.js'], rules: { 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }] } },
  { files: ['public/*.js'], languageOptions: { sourceType: 'script', globals: browser } },
  {
    files: ['scripts/*.mjs', 'tests/**/*.js'],
    languageOptions: { globals: names('process Buffer') },
    rules: { 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }] }
  },
  { files: ['tests/**/*.js'], languageOptions: { globals: { ...browser, ...names('argozFlush l b0') } } }
];
