// Writes sandbox.json: SANDBOX_THEME as JSON, the fixture both theme.test.ts and the Go tests
// (tick/present/theme/themejson) read. theme.test.ts fails when it is out of date.
//
//   bun tick/present/theme/testdata/record.ts

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SANDBOX_THEME } from '../../../../theme';

writeFileSync(join(import.meta.dir, 'sandbox.json'), `${JSON.stringify(SANDBOX_THEME, null, 2)}\n`);
