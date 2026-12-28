module.exports = {
  preset: 'jest-expo',
  testMatch: ['<rootDir>/tests/native/**/*.test.tsx'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
};
