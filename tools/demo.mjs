/**
 * Every audit, run on the component as it usually ships and on the corrected
 * component, the same way the suite and tools/audit-verdicts.mjs run them.
 * The output is what the README image shows, produced by `npm run demo`.
 */
import { AUDITS } from '../audit/index.mjs';
import { runOnCorrected, runOnFailing } from '../test/_audit-runner.mjs';

const colour = process.stdout.isTTY || process.env.FORCE_COLOR;
const paint = (code, text) => (colour ? `\x1b[${code}m${text}\x1b[0m` : text);

let caught = 0;
let clean = 0;
let pattern = '';
for (const audit of AUDITS) {
  let corrected = true;
  let finding = null;
  try {
    await runOnCorrected(audit);
  } catch {
    corrected = false;
  }
  try {
    await runOnFailing(audit);
  } catch (error) {
    finding = error.name === 'AuditFailure' ? error.finding : `${error.name}: ${error.message}`;
  }
  if (finding) caught += 1;
  if (corrected) clean += 1;
  if (audit.component !== pattern) {
    console.log(paint(1, audit.pattern));
    pattern = audit.component;
  }
  const name = audit.id.slice(audit.component.length + 1).replace(/-/g, ' ');
  console.log(
    `  ${name.padEnd(40)}${finding ? paint(31, 'shipped  FAIL') : 'shipped  pass'}   ` +
      `${corrected ? paint(32, 'corrected  PASS') : paint(31, 'corrected FAIL')}  ${paint(2, finding ?? '')}`
  );
}
console.log(
  `\n${AUDITS.length} keyboard and ARIA audits. ${caught} catch the component as it usually ships, ${clean} pass on the corrected one.`
);
