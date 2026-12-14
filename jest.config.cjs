module.exports = {
  preset: 'ts-jest/presets/js-with-ts',
  testEnvironment: 'jsdom',
  moduleNameMapper: { '^(.*\\.xsl)\\?raw$': '$1' },
  transform: { '^.+\\.xsl$': '<rootDir>/xsl-transformer.cjs', '^.+\\.[tj]sx?$': 'ts-jest' },
};
