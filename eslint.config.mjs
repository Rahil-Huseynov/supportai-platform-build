import nextWebVitals from 'eslint-config-next/core-web-vitals'

export default [
  ...nextWebVitals,
  {
    ignores: ['node_modules/**', 'apps/web/.next/**', 'apps/api/dist/**', 'coverage/**'],
  },
]
