module.exports = {
  preset: 'ts-jest/presets/js-with-ts',
  testEnvironment: 'jsdom',
  testMatch: ['<rootDir>/src/**/*.spec.ts'],
  moduleNameMapper: { '^(.*\\.xsl)\\?raw$': '$1' },
  transform: { '^.+\\.xsl$': '<rootDir>/xsl-transformer.cjs', '^.+\\.[tj]sx?$': 'ts-jest' },
};
