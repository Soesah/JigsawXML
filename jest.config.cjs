module.exports = {
  preset: 'ts-jest/presets/js-with-ts',
  testEnvironment: 'jsdom',
  testMatch: ['<rootDir>/src/**/*.spec.ts'],
  moduleNameMapper: { '^(.*\\.xsl)\\?raw$': '$1', '^(.*\\.css)\\?inline$': '$1' },
  transform: { '^.+\\.(xsl|css)$': '<rootDir>/xsl-transformer.cjs', '^.+\\.[tj]sx?$': 'ts-jest' },
};
