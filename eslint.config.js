// Linter: solo reglas que detectan errores. El formato es cosa de Prettier.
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
export default [
  {
    ignores: [
      'public/argoz.js',
      'public/dashboard.js',
      'public/access.js',
      'public/team.js',
      'public/webauthn.js',
      '.agents/',
      '.claude/',
      '.wrangler/',
      'test-site/',
      'test-pagos/'
    ]
  },
  {
    files: ['**/*.{js,mjs}'],
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    languageOptions: { sourceType: 'module', globals: shared },
    rules
  },
  { files: ['src/*.js'], rules: { 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }] } },
  { files: ['src/site/*.js', 'public/*.js'], languageOptions: { sourceType: 'script', globals: browser } },
  // access.js y dashboard.js comparten página: cada uno usa funciones del otro.
  {
    files: ['src/site/access.js'],
    languageOptions: { globals: names('$ esc modal toast callout ago accessLink inviteLink SimpleWebAuthnBrowser') },
    rules: { 'no-unused-vars': 'off' }
  },
  { files: ['src/site/dashboard.js'], languageOptions: { globals: names('showAccess showLogin showInvite drawDevices rTeam') } },
  {
    files: ['src/site/team.js'],
    languageOptions: {
      globals: { ...names('$ esc toast callout ago tip loadSites render setSite authPost confirmed dialog'), ...names('view', 'writable') }
    }
  },
  {
    files: ['scripts/*.mjs', 'tests/**/*.js'],
    languageOptions: { globals: names('process Buffer') },
    rules: { 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }] }
  },
  { files: ['tests/**/*.js'], languageOptions: { globals: { ...browser, ...names('argozFlush l b0 items openSite loadAll') } } }
];
