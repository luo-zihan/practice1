import type { Config } from 'drizzle-kit';

export default {
  dialect: 'sqlite',
  driver: 'expo',
  schema: './src/database/schema/index.ts',
  out: './drizzle',
} satisfies Config;
