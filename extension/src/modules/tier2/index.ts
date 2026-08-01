import { database } from './database';
import { errorlog } from './errorlog';
import { htaccess } from './htaccess';
import { SIMPLE_TIER2 } from './simple';
import type { Tier2Def } from './common';

export type { Tier2Def } from './common';
export { t2FromError } from './common';

// Urutan = urutan render kartu di tab cPanel.
export const TIER2_MODULES: Tier2Def[] = [database, errorlog, ...SIMPLE_TIER2, htaccess];
