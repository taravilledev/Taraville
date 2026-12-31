// Takes the pictures of the pages named, in that order: node scripts/manual/take.mts stock-catalog stock-opening
// One process for all of them, so Node, sharp and the status of the local stack load once. The first page that fails ends the run.
for (const page of process.argv.slice(2)) {
  console.log(`== ${page}`);
  await import(`./${page}.mts`);
}
