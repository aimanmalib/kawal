// Entry of the Kawal Guard extension's page script (bundled to guard.js by scripts/build-guard.mjs).
import { installGuard } from '../src/guard.js';

installGuard(window, { wrapOptions: { lang: navigator.language } });
