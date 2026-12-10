const { copyFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

// Forge serves the validated OpenMined browser runtime from this app's own
// static resource. No CDN or network request to a third party is needed.
copyFileSync(join(resolve(__dirname, '../..'), 'node_modules', '@openmined', 'psi.js', 'psi_wasm_web.js'),
  join(__dirname, 'public', 'psi_wasm_web.js'));
