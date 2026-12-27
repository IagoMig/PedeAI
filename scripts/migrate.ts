import { db } from '../src/server/db/index.js';

async function main() {
  await db.init();
  console.log('Migrations applied successfully using engine:', db.getEngineName());
  await db.close();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
