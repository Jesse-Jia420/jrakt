/* Quick verification script for getDirectorCompletions().
 *
 * This is a stand-alone script — not a unit test — that we can run
 * against the live DB to spot-check the home-page director section.
 *
 * Usage: node scripts/check-director-completion.mjs <userId>
 */

const { PrismaClient } = require("@prisma/client");

async function main() {
  const userId = process.argv[2];
  if (!userId) {
    console.error("Usage: check-director-completion.mjs <userId>");
    process.exit(1);
  }
  const prisma = new PrismaClient();
  const watched = await prisma.mediaItem.findMany({
    where: { mediaType: "movie", watchHistory: { some: { userId } }, tmdbId: { gt: 0, lt: 1000000 } },
    select: { tmdbId: true, title: true },
  });
  console.log(`Unique watched movies: ${watched.length}`);
  console.log("Sample:", JSON.stringify(watched.slice(0, 5).map(w => ({id: w.tmdbId, t: w.title})), null, 2));
  await prisma.$disconnect();
}

main().catch(e => { console.error(e); process.exit(1); });