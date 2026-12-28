// Test-Runner für die schnellen Node-Tests (Store + Logik). Aufruf: `node tests/run.mjs`
// Exit-Code 0 = alles grün, 1 = mindestens ein Fehler (für CI/Pre-Push nutzbar).
// ERWEITERN: neue *.test.mjs hier in SUITES eintragen.

const SUITES = ['./store.test.mjs', './logic.test.mjs', './demo.test.mjs'];

let totalPass = 0, totalFail = 0;
for (const path of SUITES) {
  let res;
  try {
    const mod = await import(path);
    res = await mod.run();
  } catch (e) {
    console.log(`\n✗ ${path} — Lauf abgebrochen: ${e && e.stack || e}`);
    totalFail++;
    continue;
  }
  totalPass += res.pass;
  totalFail += res.fail;
  const mark = res.fail ? '✗' : '✓';
  console.log(`\n${mark} ${res.name}: ${res.pass} ok, ${res.fail} fail`);
  res.fails.forEach(f => console.log(`    FAIL  ${f}`));
}

console.log(`\n──────────\nGESAMT: ${totalPass} ok, ${totalFail} fail`);
process.exit(totalFail ? 1 : 0);
