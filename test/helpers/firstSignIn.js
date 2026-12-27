import fs from 'node:fs';
import path from 'node:path';

/** The code a server just started has written for its first administrator. */
export const firstCode = (dataDir) => /code\s+([A-Z0-9-]{10,})/.exec(fs.readFileSync(path.join(dataDir, 'first-sign-in.txt'), 'utf8'))[1];
